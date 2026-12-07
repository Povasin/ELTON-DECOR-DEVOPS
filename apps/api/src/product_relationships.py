from fastapi import HTTPException
from sqlalchemy import or_, select, text
from sqlalchemy.orm import Session

from .models import Product
from .schemas import ProductBundle, ProductUpdate

# Serializes product edits and their variant relationship changes across API workers.
VARIANT_GROUP_EDIT_LOCK = 3190


def lock_variant_edits(session: Session) -> None:
    session.execute(
        text("SELECT pg_advisory_xact_lock(:namespace, :lock_id)"),
        {"namespace": 0x454C544F, "lock_id": VARIANT_GROUP_EDIT_LOCK},
    )


def bundle_fields(
    session: Session, offer_id: str, bundle: ProductBundle | None
) -> dict[str, str | list[str] | None]:
    if bundle is None:
        return {"bundle_offer_id": None, "bundle_images": []}
    if (
        bundle.offer_id == offer_id
        or session.scalar(select(Product.id).where(Product.offer_id == bundle.offer_id))
        is None
    ):
        raise HTTPException(422, "Выберите другой опубликованный товар для комплекта")
    return {"bundle_offer_id": bundle.offer_id, "bundle_images": bundle.images}


def _variant_group(session: Session, root_offer_id: str) -> list[Product]:
    return list(
        session.scalars(
            select(Product).where(
                or_(
                    Product.offer_id == root_offer_id,
                    Product.variant_root_offer_id == root_offer_id,
                )
            )
        )
    )


def reconcile_variants(session: Session, product: Product, data: ProductUpdate) -> None:
    root_offer_id = product.variant_root_offer_id or product.offer_id
    target_offer_id = data.link_variant_offer_id
    detached_offer_id = data.unlink_variant_offer_id

    if target_offer_id is not None:
        if target_offer_id == product.offer_id:
            raise HTTPException(422, "Укажите артикул другого товара")
        target = session.scalar(
            select(Product).where(Product.offer_id == target_offer_id)
        )
        if target is None:
            raise HTTPException(422, "Товар с этим артикулом не найден")
        target_root = target.variant_root_offer_id or target.offer_id
        if target_root == root_offer_id:
            raise HTTPException(422, "Этот товар уже в группе")
        if target.category != data.category:
            raise HTTPException(422, "Выберите товар из той же категории")
        for member in _variant_group(session, target_root):
            member.variant_root_offer_id = root_offer_id

    if detached_offer_id is not None:
        group = _variant_group(session, root_offer_id)
        detached = next(
            (member for member in group if member.offer_id == detached_offer_id), None
        )
        if len(group) < 2 or detached is None:
            raise HTTPException(422, "Этот товар нельзя отделить от выбранной группы")
        detached.variant_root_offer_id = None
        if detached.offer_id == root_offer_id:
            group.remove(detached)
            new_root = min(group, key=lambda member: member.id)
            for member in group:
                member.variant_root_offer_id = (
                    None if member is new_root else new_root.offer_id
                )
