import { useId } from "react"
import { formatPickupDeliveryDate } from "./pickupDeliveryEstimate"

export function ProductAddButton({ offerId, title, deliveryDate, onAdd }: {
  offerId: string
  title: string
  deliveryDate: string | null | undefined
  onAdd: () => void
}) {
  const dateId = useId()
  const date = formatPickupDeliveryDate(deliveryDate)
  return (
    <>
      <button className="product-add" type="button" data-add={offerId} aria-label={"Добавить в корзину: " + title}
        aria-describedby={date ? dateId : undefined} onClick={onAdd}>
        <svg className="icon" aria-hidden="true"><use href="#icon-plus" /></svg>
        {date ? <time className="product-add-date" dateTime={deliveryDate ?? undefined}>{date}</time> : <span>В корзину</span>}
      </button>
      {date && <span id={dateId} hidden>Доставим {date}</span>}
    </>
  )
}

export function StoreDeliveryEstimate({ date }: { date: string | null | undefined }) {
  const formatted = formatPickupDeliveryDate(date)
  if (!formatted) return null
  return <p className="store-delivery-estimate" role="status">Доставим <time dateTime={date ?? undefined}>{formatted}</time></p>
}
