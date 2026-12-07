import { lazy, Suspense, useRef, useState } from "react"
import type { RefObject } from "react"
import type { PickupPoint } from "./customerAuthApi"
import { CheckoutCourierAddress } from "./CheckoutCourierAddress"
import "./checkout-delivery.css"

const nonBlank = String.raw`.*\S.*`
const PickupPointChooser = lazy(() => import("./PickupPointChooser"))

export type CheckoutDeliveryMethod = "pickup" | "courier"

export function CheckoutDelivery({ method, onMethodChange, pickupPoint, pickupMissing, pickupSection, onPickupChange }: {
  method: CheckoutDeliveryMethod
  onMethodChange: (method: CheckoutDeliveryMethod) => void
  pickupPoint: PickupPoint | null
  pickupMissing: boolean
  pickupSection: RefObject<HTMLFieldSetElement | null>
  onPickupChange: (point: PickupPoint) => void
}) {
  const [houseType, setHouseType] = useState("apartment")
  const [choosingPickup, setChoosingPickup] = useState(false)
  const restoreEditFocus = useRef(false)
  const courier = method === "courier"
  const showPickupMap = !pickupPoint || choosingPickup

  function closePickupMap() {
    restoreEditFocus.current = true
    setChoosingPickup(false)
  }

  return (
    <section className="checkout-section" aria-labelledby="checkout-delivery-title">
      <div className="checkout-delivery-heading">
        <h2 id="checkout-delivery-title">Доставка Ozon</h2>
        <fieldset className="checkout-choices" aria-label="Способ получения">
          <label className="checkout-choice">
            <input type="radio" name="delivery" value="pickup" checked={!courier} required onChange={() => onMethodChange("pickup")} />
            <span>В пункт выдачи Ozon</span>
          </label>
          <label className="checkout-choice">
            <input type="radio" name="delivery" value="courier" checked={courier} onChange={() => onMethodChange("courier")} />
            <span>Курьером</span>
          </label>
        </fieldset>
      </div>
      <fieldset className="checkout-fields" id="checkout-pickup" aria-label="Пункт выдачи" hidden={courier} disabled={courier}
        ref={pickupSection} tabIndex={-1} aria-describedby={pickupMissing ? "checkout-pickup-error" : undefined}>
        {pickupPoint && <input type="hidden" name="map_point_id" value={pickupPoint.id} />}
        {pickupMissing && <p className="checkout-error" id="checkout-pickup-error" role="alert">Выберите пункт выдачи Ozon.</p>}
        {!courier && (showPickupMap ? (
          <>
            {pickupPoint && <input type="hidden" name="pickupAddress" value={pickupPoint.address} />}
            <Suspense fallback={<p className="checkout-phone-status" role="status">Загружаем карту пунктов выдачи…</p>}>
              <PickupPointChooser selected={pickupPoint} disabled={false} onCancel={pickupPoint ? closePickupMap : undefined}
                onSelect={point => {
                  onPickupChange(point)
                  closePickupMap()
                }} />
            </Suspense>
          </>
        ) : (
          <div className="checkout-pickup-summary">
            <label className="checkout-field" htmlFor="checkout-pickup-address">Адрес пункта выдачи
              <input id="checkout-pickup-address" name="pickupAddress" value={pickupPoint.address} readOnly />
            </label>
            <button type="button" className="button button-outline" ref={button => {
              if (button && restoreEditFocus.current) {
                restoreEditFocus.current = false
                button.focus()
              }
            }} onClick={() => {
              pickupSection.current?.focus({ preventScroll: true })
              setChoosingPickup(true)
            }}>Изменить</button>
          </div>
        ))}
      </fieldset>
      <fieldset className="checkout-fields" id="checkout-courier" aria-label="Курьерская доставка" hidden={!courier} disabled={!courier}>
        <CheckoutCourierAddress disabled={!courier} />
        <label className="checkout-field checkout-house-type" htmlFor="checkout-house-type">Тип дома
          <select id="checkout-house-type" name="houseType" value={houseType} onChange={event => setHouseType(event.target.value)}>
            <option value="apartment">Многоквартирный дом</option>
            <option value="house">Частный дом</option>
          </select>
        </label>
        <div className="checkout-fields checkout-fields-three">
          <label className="checkout-field" htmlFor="checkout-apartment">Квартира
            <input id="checkout-apartment" name="apartment" pattern={nonBlank} required={houseType === "apartment"} />
          </label>
          <label className="checkout-field" htmlFor="checkout-entrance">Подъезд
            <input id="checkout-entrance" name="entrance" />
          </label>
          <label className="checkout-field" htmlFor="checkout-floor">Этаж
            <input id="checkout-floor" name="floor" />
          </label>
        </div>
        <label className="checkout-field" htmlFor="checkout-comment">Комментарий для курьера
          <textarea id="checkout-comment" name="comment" rows={2} />
        </label>
      </fieldset>
    </section>
  )
}
