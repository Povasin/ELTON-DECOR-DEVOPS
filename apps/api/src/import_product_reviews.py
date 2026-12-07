"""Import a verified Ozon review snapshot or merge public rows into the storefront database."""

import argparse
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Self

from pydantic import TypeAdapter, model_validator
from sqlalchemy import create_engine, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .catalog_reviews import merge_review_details, review_distribution
from .models import Product, ProductReviewSnapshot
from .schemas import OzonSku, ProductReview, ProductReviews
from .settings import Settings

MAX_IMPORT_BYTES = 16 * 1024 * 1024
REVIEW_SNAPSHOT_LOCK = 3191


class ReviewSnapshotInput(ProductReviews):
    sku: OzonSku

    @model_validator(mode="after")
    def distinct_review_ids(self) -> Self:
        if len({review.id for review in self.reviews}) != len(self.reviews):
            raise ValueError("Отзывы должны иметь разные идентификаторы")
        return self


class PublicReviewRow(ProductReview):
    sku: OzonSku


@dataclass(frozen=True)
class PublicReviewResult:
    products: int
    new_reviews: int
    updated_reviews: int
    total_reviews: int
    unknown_skus: tuple[str, ...]


def lock_review_snapshots(session: Session) -> None:
    # Serializes the two import paths while they read and merge existing snapshots.
    session.execute(
        text("SELECT pg_advisory_xact_lock(:namespace, :lock_id)"),
        {"namespace": 0x454C544F, "lock_id": REVIEW_SNAPSHOT_LOCK},
    )


def build_review_snapshot(
    sku: str, reviews: list[ProductReview]
) -> ReviewSnapshotInput:
    distribution = review_distribution(reviews)
    rated = sum(distribution)
    score = sum((5 - position) * count for position, count in enumerate(distribution))
    oldest = datetime.min.replace(tzinfo=UTC)
    return ReviewSnapshotInput(
        sku=sku,
        rating=round(score / rated, 2) if rated else None,
        review_count=len(reviews),
        distribution=distribution if rated else None,
        reviews=sorted(
            reviews, key=lambda row: row.published_at or oldest, reverse=True
        ),
    )


def store_snapshot(session: Session, snapshot: ReviewSnapshotInput) -> None:
    statement = insert(ProductReviewSnapshot).values(
        sku=snapshot.sku,
        payload=snapshot.model_dump(
            mode="json", exclude={"sku", "wildberries_reviews"}
        ),
    )
    session.execute(
        statement.on_conflict_do_update(
            index_elements=[ProductReviewSnapshot.sku],
            set_={"payload": statement.excluded.payload},
            where=ProductReviewSnapshot.payload.is_distinct_from(
                statement.excluded.payload
            ),
        )
    )


def merge_public_reviews(
    session: Session, rows: list[PublicReviewRow]
) -> PublicReviewResult:
    groups: dict[str, dict[str, ProductReview]] = {}
    review_skus: dict[str, str] = {}
    for row in rows:
        if review_skus.setdefault(row.id, row.sku) != row.sku:
            raise ValueError(f"Review {row.id} was assigned to multiple SKUs")
        group = groups.setdefault(row.sku, {})
        review = ProductReview.model_validate(row.model_dump(exclude={"sku"}))
        previous = group.get(row.id)
        group[row.id] = merge_review_details(previous, review) if previous else review

    lock_review_snapshots(session)
    known = set(session.scalars(select(Product.sku).where(Product.sku.in_(groups))))
    existing = {
        row.sku: ProductReviews.model_validate(row.payload)
        for row in session.scalars(
            select(ProductReviewSnapshot).where(ProductReviewSnapshot.sku.in_(known))
        )
    }
    added = updated = total = 0
    for sku in sorted(known):
        prior = existing.get(sku)
        combined = {row.id: row for row in prior.reviews} if prior else {}
        for review in groups[sku].values():
            previous = combined.get(review.id)
            if previous is None:
                combined[review.id] = review
                added += 1
            else:
                merged = merge_review_details(previous, review)
                combined[review.id] = merged
                if merged != previous:
                    updated += 1
        snapshot = build_review_snapshot(sku, list(combined.values()))
        if prior and prior.review_count > len(prior.reviews):
            # Rows missing from an older partial export may already be included in its totals.
            snapshot.review_count = max(snapshot.review_count, prior.review_count)
            if prior.rating is not None:
                snapshot.rating = prior.rating
                snapshot.distribution = prior.distribution
        store_snapshot(session, snapshot)
        total += snapshot.review_count
    return PublicReviewResult(
        len(known), added, updated, total, tuple(sorted(groups.keys() - known))
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "snapshot", nargs="?", default="-", help="UTF-8 JSON file or - for stdin"
    )
    parser.add_argument(
        "--merge-public",
        action="store_true",
        help="Merge an array of public reviews with exact SKUs",
    )
    args = parser.parse_args()
    try:
        if args.snapshot == "-":
            payload = sys.stdin.buffer.read(MAX_IMPORT_BYTES + 1)
        else:
            with Path(args.snapshot).open("rb") as source:
                payload = source.read(MAX_IMPORT_BYTES + 1)
        if len(payload) > MAX_IMPORT_BYTES:
            raise ValueError
        source_data = payload.decode("utf-8-sig")
        if args.merge_public:
            rows = TypeAdapter(list[PublicReviewRow]).validate_json(source_data)
        else:
            snapshot = ReviewSnapshotInput.model_validate_json(source_data)
    except (OSError, ValueError):
        print(
            "Invalid review snapshot. Expected sanitized UTF-8 JSON.", file=sys.stderr
        )
        return 1

    engine = create_engine(Settings().sqlalchemy_url, hide_parameters=True)
    try:
        with Session(engine) as session, session.begin():
            if args.merge_public:
                result = merge_public_reviews(session, rows)
            else:
                lock_review_snapshots(session)
                store_snapshot(session, snapshot)
    except ValueError as error:
        print(str(error), file=sys.stderr)
        return 1
    except SQLAlchemyError:
        print("Could not save the review snapshot.", file=sys.stderr)
        return 1
    finally:
        engine.dispose()
    if args.merge_public:
        print(
            f"Public reviews merged for {result.products} products: {result.new_reviews} new, "
            f"{result.updated_reviews} updated, {result.total_reviews} in snapshots."
        )
        if result.unknown_skus:
            print(
                f"SKUs without local products: {', '.join(result.unknown_skus)}.",
                file=sys.stderr,
            )
    else:
        print("Review snapshot saved.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
