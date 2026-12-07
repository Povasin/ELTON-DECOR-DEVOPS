"""Read Seller API reviews and save completed batches by SKU."""

import logging
from itertools import batched
from threading import Lock
from time import monotonic

from pydantic import BaseModel, ValidationError
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from .catalog_reviews import merge_review_details
from .import_product_reviews import (
    ReviewSnapshotInput,
    build_review_snapshot,
    lock_review_snapshots,
    store_snapshot,
)
from .models import Product, ProductReviewSnapshot
from .ozon import OzonClient, OzonNotConfigured, OzonReviewsRestricted, OzonUnavailable
from .schemas import ProductReview, ProductReviews, ReviewRating

logger = logging.getLogger(__name__)
REVIEW_REFRESH_SECONDS = 900
MAX_PAGES_PER_BATCH = 50


class SellerReview(ProductReview):
    sku: int
    rating: ReviewRating
    is_rating_participant: bool = True


class ReviewPage(BaseModel):
    has_next: bool
    last_id: str = ""
    reviews: list[dict]


def load_review_snapshots(
    ozon: OzonClient, skus: list[str]
) -> list[ReviewSnapshotInput]:
    reviews = {int(sku): {} for sku in skus}
    cursor = ""
    seen_cursors = {cursor}
    for _ in range(MAX_PAGES_PER_BATCH):
        page = ReviewPage.model_validate(ozon.read_review_page(skus, cursor))
        for item in page.reviews:
            row = SellerReview.model_validate(
                {
                    **{
                        field: item.get(field)
                        for field in ("sku", "id", "rating", "published_at")
                    },
                    "text": item.get("text") or "",
                    "photos": [],
                    "is_rating_participant": item.get("is_rating_participant", True),
                }
            )
            if row.sku in reviews and row.is_rating_participant:
                reviews[row.sku][row.id] = ProductReview.model_validate(
                    row.model_dump(exclude={"sku", "is_rating_participant"})
                )
        if not page.has_next:
            break
        cursor = page.last_id
        if cursor in seen_cursors:
            raise OzonUnavailable
        seen_cursors.add(cursor)
    else:
        raise OzonUnavailable

    return [
        build_review_snapshot(sku, list(reviews[int(sku)].values())) for sku in skus
    ]


class OzonReviewSync:
    def __init__(self, sessions: sessionmaker[Session], ozon: OzonClient):
        self.sessions = sessions
        self.ozon = ozon
        self.lock = Lock()
        self.retry_after = 0.0

    def refresh(self, skus: list[str] | None = None) -> None:
        if not self.ozon.configured:
            return
        with self.lock:
            if monotonic() < self.retry_after:
                return
            try:
                if skus is None:
                    with self.sessions() as session:
                        skus = list(
                            session.scalars(
                                select(Product.sku)
                                .where(Product.sku.is_not(None))
                                .distinct()
                            )
                        )
                valid_skus = [sku for sku in skus if 0 < int(sku) <= (2**63 - 1)]
                for batch in batched(valid_skus, 25):
                    snapshots = load_review_snapshots(self.ozon, list(batch))
                    with self.sessions.begin() as session:
                        self._save(session, snapshots)
            except OzonReviewsRestricted:
                self.retry_after = monotonic() + REVIEW_REFRESH_SECONDS
                logger.warning(
                    "Seller API review access is unavailable for this account"
                )
            except (
                OzonUnavailable,
                OzonNotConfigured,
                ValidationError,
                SQLAlchemyError,
            ):
                logger.warning("Could not refresh Ozon reviews")

    @staticmethod
    def _save(session: Session, snapshots: list[ReviewSnapshotInput]) -> None:
        lock_review_snapshots(session)
        sku_list = [snapshot.sku for snapshot in snapshots]
        saved = session.execute(
            select(ProductReviewSnapshot).where(ProductReviewSnapshot.sku.in_(sku_list))
        ).scalars()
        previous = {
            row.sku: ProductReviews.model_validate(row.payload) for row in saved
        }
        for snapshot in snapshots:
            old = previous.get(snapshot.sku)
            if old:
                if not snapshot.reviews:
                    continue
                by_id = {review.id: review for review in old.reviews}
                merged = {
                    review.id: review for review in old.reviews if review.rating is None
                }
                for review in snapshot.reviews:
                    prior = by_id.get(review.id)
                    merged[review.id] = (
                        merge_review_details(review, prior) if prior else review
                    )
                snapshot = build_review_snapshot(snapshot.sku, list(merged.values()))
            store_snapshot(session, snapshot)
