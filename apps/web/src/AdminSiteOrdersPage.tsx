import { useEffect, useRef, useState } from "react"
import { useOutletContext, useSearchParams } from "react-router"
import type { AdminDateRange } from "./AdminLayout"
import { demoOrders } from "./siteOrderDemo"
import type { SiteOrder, SiteOrderStatus } from "./siteOrderDemo"

const statuses = {
  awaiting_payment: { label: "Ожидает оплаты", color: "yellow" },
  packing: { label: "Собирается", color: "yellow" },
  shipping: { label: "В пути", color: "blue" },
  ready: { label: "Готов к выдаче", color: "blue" },
  delivered: { label: "Доставлен", color: "green" },
  cancelled: { label: "Отменён", color: "neutral" },
} satisfies Record<SiteOrderStatus, { label: string; color: string }>
const methods = { pickup: "ПВЗ", courier: "Курьер" }
const date = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeZone: "Europe/Moscow" })
const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2 })
const formatDate = (value?: string) => value ? date.format(new Date(value)) : "—"

function OrderStatus({ status }: { status: SiteOrderStatus }) {
  const { label, color } = statuses[status]
  return <span className={`admin-order-status is-${color}`}>{label}</span>
}

function OrderDialog({ order, onClose }: { order: SiteOrder; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog className="admin-dialog" ref={dialog} onClose={onClose} aria-labelledby="admin-site-order-title">
      <div className="admin-panel-head">
        <div>
          <h2 id="admin-site-order-title">Заказ {order.id}</h2>
          <p className="admin-muted">Демозаказ</p>
        </div>
        <form method="dialog"><button type="submit" className="admin-button">Закрыть</button></form>
      </div>
      <dl>
        <dt>Канал</dt><dd>Сайт</dd>
        <dt>Статус</dt><dd><OrderStatus status={order.status} /></dd>
        <dt>Способ</dt><dd>{methods[order.method]}</dd>
        <dt>Кластер</dt><dd>{order.cluster}</dd>
        <dt>Оплата</dt><dd>{formatDate(order.paidAt)}</dd>
        <dt>Обещанный срок</dt><dd>{formatDate(order.promisedAt)}</dd>
        <dt>Готовность ПВЗ</dt><dd>{formatDate(order.readyAt)}</dd>
        <dt>Получение</dt><dd>{formatDate(order.receivedAt)}</dd>
      </dl>
      <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Состав заказа">
        <table className="admin-table" aria-label="Состав заказа">
          <thead><tr><th scope="col">Товар</th><th scope="col" className="is-number">Цена при продаже</th><th scope="col" className="is-number">Количество</th></tr></thead>
          <tbody>{order.items.map(item => (
            <tr key={item.sku}>
              <th scope="row">{item.name}</th>
              <td className="is-number">{currency.format(item.priceRubles)}</td>
              <td className="is-number">{item.quantity}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </dialog>
  )
}

export function AdminSiteOrdersPage() {
  const { from, to } = useOutletContext<AdminDateRange>()
  const [query] = useSearchParams()
  const demo = query.get("demo") === "1"
  const [status, setStatus] = useState("")
  const [selected, setSelected] = useState<SiteOrder | null>(null)
  const orders = demo ? demoOrders.filter(order => order.date >= from && order.date <= to) : []
  const statusOptions = [...new Set(orders.map(order => order.status))]
  const activeStatus = statusOptions.find(option => option === status) ?? ""
  const rows = activeStatus ? orders.filter(order => order.status === activeStatus) : orders

  return (
    <section className="admin-panel" aria-labelledby="admin-site-orders">
      <div className="admin-panel-head admin-panel-head-with-filter">
        <div>
          <h2 id="admin-site-orders">Заказы</h2>
          {demo && <p className="admin-muted">Демоданные</p>}
        </div>
        <label className="admin-field admin-panel-filter">
          <span>Статус</span>
          <select value={activeStatus} disabled={!orders.length} onChange={event => setStatus(event.target.value)}>
            <option value="">Все статусы</option>
            {statusOptions.map(option => <option key={option} value={option}>{statuses[option].label}</option>)}
          </select>
        </label>
      </div>
      <div className="admin-table-wrap" tabIndex={0} role="group" aria-labelledby="admin-site-orders">
        <table className="admin-table" aria-labelledby="admin-site-orders">
          <thead><tr>
            <th scope="col">Заказ</th><th scope="col">Артикулы</th><th scope="col">Оформлен</th>
            <th scope="col">Статус</th><th scope="col">Способ</th><th scope="col">Кластер</th><th scope="col" className="is-number">Сумма</th>
          </tr></thead>
          <tbody>
            {rows.map(order => (
              <tr key={order.id}>
                <th scope="row"><button type="button" className="admin-button" aria-haspopup="dialog" onClick={() => setSelected(order)}>{order.id}</button></th>
                <td>{order.items.map(item => item.sku).join(", ")}</td>
                <td>{formatDate(order.date)}</td>
                <td><OrderStatus status={order.status} /></td>
                <td>{methods[order.method]}</td>
                <td>{order.cluster}</td>
                <td className="is-number">{currency.format(order.items.reduce((sum, item) => sum + item.priceRubles * item.quantity, 0))}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7}>{demo ? "За выбранный период демозаказов нет" : "Оформление заказов на сайте пока не подключено"}</td></tr>}
          </tbody>
        </table>
      </div>
      {demo && selected && <OrderDialog order={selected} onClose={() => setSelected(null)} />}
    </section>
  )
}
