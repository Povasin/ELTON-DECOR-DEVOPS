import { useEffect, useRef, useState } from "react"
import type { FormEvent, ReactNode } from "react"
import { Link, Navigate } from "react-router"
import { isMediaUrl } from "./api"
import { CheckoutDelivery } from "./CheckoutDelivery"
import type { CheckoutDeliveryMethod } from "./CheckoutDelivery"
import { useCustomerSession } from "./CustomerSession"
import type { Customer, PickupPoint } from "./customerAuthApi"
import { displayCustomerPhone, getCustomerContactPhone, normalizeCustomerPhone } from "./customerPhone"
import { usePickupDeliveryEstimate } from "./pickupDeliveryEstimate"
import { readCheckoutSelection } from "./storeCheckoutSelection"
import { StoreDeliveryEstimate } from "./StoreDeliveryEstimate"
import { storefrontProductPath } from "./storefrontRoutes"
import { formatPrice } from "./StoreShopping"
import type { CartLine } from "./StoreShopping"
import "./store-checkout.css"

function checkoutInput(target: EventTarget | null) {
  if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return target
  if (target instanceof Element) {
    const label = target.closest("label")
    const control = label instanceof HTMLLabelElement ? label.control : null
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement) return control
  }
  return null
}

function CheckoutSummary({ lines, deliveryDate, needsSavedContact, children }: {
  lines: CartLine[]
  deliveryDate: string | null | undefined
  needsSavedContact: boolean
  children: ReactNode
}) {
  const total = lines.reduce((amount, { product, quantity }) => amount + product.price_kopecks * quantity, 0)
  return (
    <section className="cart-summary checkout-summary" aria-labelledby="checkout-summary-title">
      <h2 id="checkout-summary-title">Сумма заказа</h2>
      <ul className="checkout-items" role="list">
        {lines.map(({ product, quantity }) => (
          <li key={product.offer_id}>
            <img src={product.images.find(isMediaUrl) ?? "/assets/logo-mark.png"} alt="" width={52} height={52} loading="lazy" referrerPolicy="no-referrer" />
            <div><Link to={storefrontProductPath(product.offer_id)}>{product.title}</Link><span>{quantity} шт.</span></div>
            <b>{formatPrice(product.price_kopecks * quantity)}</b>
          </li>
        ))}
      </ul>
      <dl><div><dt>Товары</dt><dd>{formatPrice(total)}</dd></div></dl>
      <StoreDeliveryEstimate date={deliveryDate} />
      {needsSavedContact && <p className="store-delivery-estimate checkout-phone-status" role="status">Сохраните номер в профиле, чтобы узнать дату доставки.</p>}
      {children}
    </section>
  )
}

function CheckoutForm({ customer, lines }: { customer: Customer; lines: CartLine[] }) {
  const contactPhone = getCustomerContactPhone(customer)
  const [phone, setPhone] = useState(() => contactPhone ? displayCustomerPhone(contactPhone) : "")
  const [phoneError, setPhoneError] = useState("")
  const [deliveryMethod, setDeliveryMethod] = useState<CheckoutDeliveryMethod>("pickup")
  const [pickupPoint, setPickupPoint] = useState<PickupPoint | null>(() => customer.pickup_point ?? null)
  const [pickupMissing, setPickupMissing] = useState(false)
  const [paymentOpen, setPaymentOpen] = useState(false)
  const phoneField = useRef<HTMLInputElement>(null)
  const paymentHeading = useRef<HTMLHeadingElement>(null)
  const paymentButton = useRef<HTMLButtonElement>(null)
  const pickupSection = useRef<HTMLFieldSetElement>(null)
  const normalized = normalizeCustomerPhone(phone.trim())
  const estimateContact = normalized === contactPhone ? contactPhone : null
  const deliveryEstimate = usePickupDeliveryEstimate({
    mode: "order",
    lines: lines.map(({ product, quantity }) => ({ offer_id: product.offer_id, quantity })),
    contactPhone: estimateContact,
    pickupPointId: deliveryMethod === "pickup" ? pickupPoint?.id : null,
    overridePickupPoint: true,
  })
  const deliveryDate = deliveryEstimate?.delivery_date

  useEffect(() => {
    if (paymentOpen) paymentHeading.current?.focus()
  }, [paymentOpen])

  function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (paymentOpen) return
    if (deliveryMethod === "pickup" && !pickupPoint) {
      setPickupMissing(true)
      pickupSection.current?.focus()
      return
    }
    if (!normalized) {
      setPhoneError("Введите мобильный номер в формате +7 (900) 000-00-00.")
      phoneField.current?.focus()
      return
    }
    setPaymentOpen(true)
  }

  return (
    <>
      <div className="cart-layout" hidden={paymentOpen}>
        <form className="checkout-details" id="checkout-form" onSubmit={submitCheckout}>
          <section className="checkout-section" aria-labelledby="checkout-recipient-title">
            <h2 id="checkout-recipient-title">Получатель</h2>
            <div className="checkout-fields checkout-fields-three">
              <label className="checkout-field" htmlFor="checkout-name">Имя
                <input id="checkout-name" name="recipient" autoComplete="given-name" defaultValue={customer.name} pattern=".*\S.*" required />
              </label>
              <label className="checkout-field" htmlFor="checkout-phone">Телефон
                <input id="checkout-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" value={phone} placeholder="+7 (___) ___-__-__" maxLength={24} required ref={phoneField}
                  aria-invalid={Boolean(phoneError) || undefined} aria-describedby={phoneError ? "checkout-phone-error" : undefined}
                  onChange={event => {
                    setPhone(event.target.value)
                    setPhoneError("")
                  }} />
              </label>
              <label className="checkout-field" htmlFor="checkout-email">Электронная почта для чека
                <input id="checkout-email" name="email" type="email" autoComplete="email" defaultValue={customer.email ?? ""} required />
              </label>
            </div>
            {phoneError && <p className="checkout-error" id="checkout-phone-error" role="alert">{phoneError}</p>}
          </section>
          <CheckoutDelivery method={deliveryMethod} onMethodChange={setDeliveryMethod}
            pickupPoint={pickupPoint} pickupMissing={pickupMissing} pickupSection={pickupSection} onPickupChange={point => {
            setPickupPoint(point)
            setPickupMissing(false)
          }} />
        </form>
        <CheckoutSummary lines={lines} deliveryDate={paymentOpen ? null : deliveryDate}
          needsSavedContact={deliveryMethod === "pickup" && pickupPoint !== null && !estimateContact}>
          <p>Оформление заказа и онлайн-оплата пока недоступны.</p>
          <button className="button button-dark" type="submit" form="checkout-form" ref={paymentButton}>
            Перейти к оплате <svg className="icon" aria-hidden="true"><use href="#icon-arrow-right" /></svg>
          </button>
          <Link className="checkout-offer-link" to="/offer" target="_blank" rel="noopener noreferrer">Публичная оферта</Link>
        </CheckoutSummary>
      </div>
      {paymentOpen && (
        <section className="checkout-result cart-empty" aria-labelledby="checkout-payment-title">
          <h2 id="checkout-payment-title" tabIndex={-1} ref={paymentHeading}>Оплата заказа</h2>
          <StoreDeliveryEstimate date={deliveryDate} />
          <p>Онлайн-оплата пока недоступна.</p>
          <button type="button" className="button button-dark" onClick={() => {
            setPaymentOpen(false)
            window.requestAnimationFrame(() => paymentButton.current?.focus())
          }}>Вернуться к оформлению</button>
        </section>
      )}
    </>
  )
}

export function StoreCheckoutPage({ lines, catalogPending, catalogError }: { lines: CartLine[]; catalogPending: boolean; catalogError: boolean }) {
  const { customer, status, refreshSession } = useCustomerSession()
  const [selection] = useState(readCheckoutSelection)
  const heading = useRef<HTMLHeadingElement>(null)
  const selectedLines = selection ? lines.filter(({ product }) => selection.has(product.offer_id)) : lines

  useEffect(() => {
    document.title = "Оформление заказа | ELTON & DECOR"
    heading.current?.focus({ preventScroll: true })
  }, [])

  if (status === "ready" && !customer) return <Navigate to="/login?next=checkout" replace />

  return (
    <section className="checkout-page cart-page frame ym-hide-content" aria-labelledby="checkout-title"
      onPointerDownCapture={event => checkoutInput(event.target)?.setAttribute("data-pointer-focus", "")}
      onBlurCapture={event => checkoutInput(event.target)?.removeAttribute("data-pointer-focus")}>
      <Link to="/cart" className="cart-back"><svg className="icon" aria-hidden="true"><use href="#icon-arrow-left" /></svg>Назад в корзину</Link>
      <div className="cart-heading"><h1 id="checkout-title" tabIndex={-1} ref={heading}>Оформление заказа</h1></div>
      {(status === "loading" || catalogPending) && <p role="status">Загружаем оформление заказа…</p>}
      {status === "error" && <div className="checkout-result cart-empty"><p>Не удалось проверить вход.</p><button className="button button-dark" type="button" onClick={refreshSession}>Повторить</button></div>}
      {status === "ready" && customer && !catalogPending && (catalogError || !selectedLines.length ? (
        <div className="checkout-result cart-empty">
          <h2>{catalogError ? "Не удалось загрузить товары" : "Выберите товары для заказа"}</h2>
          {!catalogError && <p>Отметьте в корзине товары, которые хотите заказать.</p>}
          <Link className="button button-dark" to="/cart">Вернуться в корзину</Link>
        </div>
      ) : (
        <CheckoutForm customer={customer} lines={selectedLines} />
      ))}
    </section>
  )
}
