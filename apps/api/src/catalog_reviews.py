from collections.abc import Iterable
from datetime import UTC, datetime

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from .models import Product, ProductReviewSnapshot, WildberriesReviewSnapshot
from .schemas import ProductReview, ProductReviews, WildberriesReview


def with_review_snapshots(query: Select) -> Select:
    return (
        query.add_columns(
            ProductReviewSnapshot.payload, WildberriesReviewSnapshot.payload
        )
        .outerjoin(ProductReviewSnapshot, ProductReviewSnapshot.sku == Product.sku)
        .outerjoin(
            WildberriesReviewSnapshot, WildberriesReviewSnapshot.sku == Product.sku
        )
    )


def group_reviews(session: Session, group: str) -> ProductReviews:
    rows = session.execute(
        with_review_snapshots(select(Product.sku))
        .where(func.coalesce(Product.variant_root_offer_id, Product.offer_id) == group)
        .distinct()
        .order_by(Product.sku)
    )
    return combine_review_snapshots(
        (ozon, wildberries) for _, ozon, wildberries in rows
    )


def combine_review_snapshots(
    payloads: Iterable[tuple[dict | None, list[dict] | None]],
) -> ProductReviews:
    ozon = []
    wildberries = {}
    for ozon_payload, wildberries_payload in payloads:
        if ozon_payload is not None:
            ozon.append(ProductReviews.model_validate(ozon_payload))
        for item in wildberries_payload or []:
            selection = WildberriesReview.model_validate(item)
            if selection.review.rating is not None and selection.review.rating >= 3:
                wildberries.setdefault(selection.review.id, selection)
    oldest = datetime.min.replace(tzinfo=UTC)
    selected = sorted(
        wildberries.values(),
        key=lambda item: item.review.published_at or oldest,
        reverse=True,
    )
    return merge_reviews(ozon, selected)


def review_distribution(reviews: list[ProductReview]) -> list[int]:
    counts = [0] * 5
    for review in reviews:
        if review.rating is not None:
            counts[5 - review.rating] += 1
    return counts


def merge_review_details(
    preferred: ProductReview, other: ProductReview
) -> ProductReview:
    videos = {}
    for video in preferred.videos + other.videos:
        videos.setdefault(video.video_uuid, video)
    return preferred.model_copy(
        update={
            "rating": preferred.rating
            if preferred.rating is not None
            else other.rating,
            "author_name": preferred.author_name or other.author_name,
            "published_at": preferred.published_at or other.published_at,
            "text": max((preferred.text, other.text), key=len),
            "photos": list(dict.fromkeys(preferred.photos + other.photos)),
            "videos": list(videos.values())[:20],
        }
    )


def merge_reviews(
    snapshots: list[ProductReviews], wildberries_reviews: list[WildberriesReview]
) -> ProductReviews:
    if len(snapshots) == 1 and not wildberries_reviews:
        return snapshots[0]

    by_id: dict[str, ProductReview] = {}
    counts = review_distribution([item.review for item in wildberries_reviews])
    all_distributions = True
    review_count = len(wildberries_reviews)
    rating_count = sum(counts)
    rating_sum = float(
        sum((5 - position) * count for position, count in enumerate(counts))
    )
    for snapshot in snapshots:
        distribution = snapshot.distribution
        if distribution is not None:
            distribution = distribution.copy()
        elif snapshot.review_count == len(snapshot.reviews) or snapshot.rating is None:
            distribution = review_distribution(snapshot.reviews)

        review_count += snapshot.review_count
        repeated_ratings = []
        for review in snapshot.reviews:
            previous = by_id.get(review.id)
            if previous is None:
                by_id[review.id] = review
                continue
            review_count -= 1
            if review.rating is not None and previous.rating is not None:
                repeated_ratings.append(review.rating)
            by_id[review.id] = merge_review_details(previous, review)

        if distribution is not None:
            for rating in repeated_ratings:
                if distribution[5 - rating] > 0:
                    distribution[5 - rating] -= 1
            counts = [
                total + count for total, count in zip(counts, distribution, strict=True)
            ]
            rating_count += sum(distribution)
            rating_sum += sum(
                (5 - position) * count for position, count in enumerate(distribution)
            )
        else:
            all_distributions = False
            if snapshot.rating is not None:
                rated = snapshot.review_count - sum(
                    review.rating is None for review in snapshot.reviews
                )
                rating_count += max(0, rated - len(repeated_ratings))
                rating_sum += max(0, snapshot.rating * rated - sum(repeated_ratings))
    oldest = datetime.min.replace(tzinfo=UTC)
    reviews = sorted(
        by_id.values(), key=lambda review: review.published_at or oldest, reverse=True
    )
    return ProductReviews(
        rating=round(max(1, min(5, rating_sum / rating_count)), 2)
        if rating_count
        else None,
        review_count=max(review_count, len(reviews) + len(wildberries_reviews)),
        distribution=counts if all_distributions and rating_count else None,
        reviews=reviews,
        wildberries_reviews=wildberries_reviews,
    )
