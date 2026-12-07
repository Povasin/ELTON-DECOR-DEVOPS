"""Import selected public Wildberries reviews for verified ELTON products."""

import argparse
import re
import sys

import httpx2
from pydantic import AwareDatetime, BaseModel, Field
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .models import WildberriesReviewSnapshot
from .schemas import (
    WB_MEDIA_UUID,
    ProductReview,
    WildberriesReview,
    WildberriesReviewVideo,
)
from .settings import Settings

FEEDBACK_URL = "https://feedbacks2.wb.ru/feedbacks/v1/{}"
PRODUCT_URL = "https://www.wildberries.ru/catalog/{}/detail.aspx"
MAX_FEEDBACK_BYTES = 4 * 1024 * 1024
MEDIA_KEY = re.compile(rf"(0?[1-9]|[1-9][0-9])/({WB_MEDIA_UUID})")

# Wildberries group ID → exact Wildberries article → matching local Ozon SKU.
# Seller articles, photographs, and product variants were checked before mapping.
VERIFIED_SKUS = {
    348999131: {
        362456551: "1926534006",
        362456552: "1926533996",
        362497047: "1685621800",
        362497048: "1685621638",
        362497049: "1685652322",
        601128446: "3073431484",
    },
    348744230: {
        362372490: "1926502030",
        362372492: "1926524348",
        362497045: "1685621639",
        362497046: "1685651117",
        930307463: "3811774387",
        932812529: "3821249724",
    },
}


class SourceExclusion(BaseModel):
    is_excluded: bool = Field(validation_alias="isExcluded", strict=True)


class SourceReviewer(BaseModel):
    name: str | None = None


class SourcePhoto(BaseModel):
    key: str
    ready: bool = Field(validation_alias="isReady", strict=True)
    blurred: bool = Field(validation_alias="isBlurred", strict=True)

    def public_url(self) -> str | None:
        key = MEDIA_KEY.fullmatch(self.key)
        if not self.ready or self.blurred or key is None:
            return None
        return f"https://feedback-{int(key[1]):02d}.wbbasket.ru/{key[2]}/fs.webp"


class SourceVideo(BaseModel):
    id: str
    ready: bool = Field(validation_alias="isReady", strict=True)

    def public_video(self) -> WildberriesReviewVideo | None:
        key = MEDIA_KEY.fullmatch(self.id)
        if not self.ready or key is None:
            return None
        directory = f"https://videofeedback{int(key[1]):02d}.wbbasket.ru/{key[2]}"
        return WildberriesReviewVideo(
            source_url=f"{directory}/index.m3u8",
            thumbnail_url=f"{directory}/preview.webp",
        )


class SourceReview(BaseModel):
    id: str = Field(min_length=1)
    article: int = Field(validation_alias="nmId", strict=True, gt=0)
    rating: int = Field(validation_alias="productValuation", strict=True, ge=1, le=5)
    published_at: AwareDatetime = Field(validation_alias="createdDate")
    exclusion: SourceExclusion = Field(validation_alias="excludedFromRating")
    text: str | None = None
    pros: str | None = None
    cons: str | None = None
    reviewer: SourceReviewer | None = Field(
        default=None, validation_alias="wbUserDetails"
    )
    photos: list[SourcePhoto] | None = None
    video: SourceVideo | None = None


class SourceFeedback(BaseModel):
    feedbacks: list[SourceReview]


def read_group(client: httpx2.Client, group: int) -> SourceFeedback:
    data = bytearray()
    with client.stream("GET", FEEDBACK_URL.format(group)) as response:
        response.raise_for_status()
        for chunk in response.iter_bytes(chunk_size=65_536):
            if len(data) + len(chunk) > MAX_FEEDBACK_BYTES:
                raise ValueError("Wildberries feedback response is too large")
            data.extend(chunk)
    return SourceFeedback.model_validate_json(data)


def selected_reviews(
    feedback: SourceFeedback, articles: dict[int, str]
) -> dict[str, list[WildberriesReview]]:
    snapshots: dict[str, list[WildberriesReview]] = {
        sku: [] for sku in articles.values()
    }
    seen: set[tuple[int, str]] = set()
    for row in feedback.feedbacks:
        sku = articles.get(row.article)
        key = (row.article, row.id)
        if sku is None or row.rating < 3 or row.exclusion.is_excluded or key in seen:
            continue
        parts = []
        if row.text and row.text.strip():
            parts.append(row.text)
        if row.pros and row.pros.strip():
            parts.append(f"Плюсы: {row.pros}")
        if row.cons and row.cons.strip():
            parts.append(f"Минусы: {row.cons}")
        author = (row.reviewer.name or "").strip() if row.reviewer else ""
        photo_urls = dict.fromkeys(
            url for photo in row.photos or [] if (url := photo.public_url())
        )
        snapshots[sku].append(
            WildberriesReview(
                review=ProductReview(
                    id=row.id,
                    author_name=author[:120].strip() or None,
                    rating=row.rating,
                    published_at=row.published_at,
                    text="\n\n".join(parts),
                    photos=list(photo_urls),
                ),
                product_url=PRODUCT_URL.format(row.article),
                video=row.video.public_video() if row.video else None,
            )
        )
        seen.add(key)
    return snapshots


def save_snapshots(snapshots: dict[str, list[WildberriesReview]]) -> None:
    engine = create_engine(Settings().sqlalchemy_url, hide_parameters=True)
    try:
        with Session(engine) as session, session.begin():
            statement = insert(WildberriesReviewSnapshot).values(
                [
                    {
                        "sku": sku,
                        "payload": [row.model_dump(mode="json") for row in rows],
                    }
                    for sku, rows in snapshots.items()
                ]
            )
            session.execute(
                statement.on_conflict_do_update(
                    index_elements=[WildberriesReviewSnapshot.sku],
                    set_={"payload": statement.excluded.payload},
                    where=WildberriesReviewSnapshot.payload.is_distinct_from(
                        statement.excluded.payload
                    ),
                )
            )
    finally:
        engine.dispose()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true", help="Read and count only")
    args = parser.parse_args()
    snapshots: dict[str, list[WildberriesReview]] = {}
    failed_groups = 0
    with httpx2.Client(timeout=12, follow_redirects=False, trust_env=False) as client:
        for group, articles in VERIFIED_SKUS.items():
            try:
                feedback = read_group(client, group)
                if not any(row.article in articles for row in feedback.feedbacks):
                    raise ValueError("No verified articles found in feedback response")
                snapshots.update(selected_reviews(feedback, articles))
            except (httpx2.HTTPError, ValueError):
                failed_groups += 1
                print(
                    f"WB group {group} unavailable; existing reviews preserved.",
                    file=sys.stderr,
                )
    if not snapshots:
        return 1
    if not args.dry_run:
        try:
            save_snapshots(snapshots)
        except SQLAlchemyError:
            print("Could not save Wildberries reviews.", file=sys.stderr)
            return 1
    for sku, rows in snapshots.items():
        print(f"Ozon SKU {sku}: {len(rows)} selected Wildberries reviews")
    verb = "Found" if args.dry_run else "Saved"
    review_count = sum(map(len, snapshots.values()))
    named_count = sum(
        row.review.author_name is not None
        for rows in snapshots.values()
        for row in rows
    )
    photo_count = sum(
        len(row.review.photos) for rows in snapshots.values() for row in rows
    )
    video_count = sum(
        row.video is not None for rows in snapshots.values() for row in rows
    )
    print(f"{verb} {review_count} selected reviews for {len(snapshots)} products.")
    print(
        f"Reviewer names: {named_count}. Photos: {photo_count}. Videos: {video_count}."
    )
    return 1 if failed_groups else 0


if __name__ == "__main__":
    raise SystemExit(main())
