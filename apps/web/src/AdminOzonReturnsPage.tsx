import { useEffect, useRef, useState } from "react"
import { useOutletContext } from "react-router"
import type { AdminDateRange } from "./AdminLayout"
import { getOzonReturns } from "./api"
import type { OzonReturn, OzonReturnsReport } from "./api"

const date = new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC", dateStyle: "short" })
const integer = new Intl.NumberFormat("ru-RU")
const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2 })
const number = (value: number | null) => value === null ? "—" : integer.format(value)
const money = (value: number | null) => value === null ? "—" : currency.format(value / 100)
const operationLabels: Record<OzonReturn["kind"], string> = { return: "Возврат", cancellation: "Отмена" }

type ReturnsResult = AdminDateRange & { attempt: number } & ({ report: OzonReturnsReport; error?: never } | { error: string; report?: never })

function ReturnDialog({ item, onClose }: { item: OzonReturn; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  return (
    <dialog className="admin-dialog" ref={dialog} onClose={onClose} aria-labelledby="admin-return-title">
      <div className="admin-panel-head">
        <h2 id="admin-return-title">{operationLabels[item.kind]} {item.id}</h2>
        <form method="dialog"><button className="admin-button" type="submit">Закрыть</button></form>
      </div>
      <dl>
        <dt>Канал</dt><dd>Ozon</dd>
        <dt>{item.kind === "cancellation" ? "Дата отмены" : "Дата возврата"}</dt><dd>{date.format(new Date(item.date))}</dd>
        <dt>Заказ</dt><dd>{item.order_number ?? "—"}</dd>
        <dt>Отправление</dt><dd>{item.posting_number ?? "—"}</dd>
        <dt>Товар</dt><dd>{item.product_name ?? "—"}</dd>
        <dt>SKU</dt><dd>{item.sku ?? "—"}</dd>
        <dt>Причина обращения</dt><dd>{item.reason ?? "—"}</dd>
        <dt>Количество</dt><dd>{item.quantity === null ? "—" : `${number(item.quantity)} шт.`}</dd>
        <dt>Стоимость товаров по данным Ozon</dt><dd>{money(item.amount_kopecks)}</dd>
        <dt>Статус</dt><dd>{item.status ?? "—"}</dd>
      </dl>
    </dialog>
  )
}

export function AdminOzonReturnsPage() {
  const { from, to } = useOutletContext<AdminDateRange>()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<ReturnsResult>()
  const [status, setStatus] = useState("")
  const [selected, setSelected] = useState<OzonReturn | null>(null)
  const response = result?.from === from && result.to === to && result.attempt === attempt ? result : undefined

  useEffect(() => {
    const request = new AbortController()
    void getOzonReturns(from, to, request.signal).then(report => {
      if (!request.signal.aborted) setResult({ from, to, attempt, report })
    }, (error: unknown) => {
      if (!request.signal.aborted) setResult({ from, to, attempt, error: error instanceof Error ? error.message : "Не удалось загрузить возвраты и отмены Ozon." })
    })
    return () => request.abort()
  }, [from, to, attempt])

  const report = response?.report
  const error = response?.error ?? (report?.status === "unavailable" ? "Данные о возвратах и отменах Ozon недоступны." : undefined)
  const rows = report?.rows ?? []
  const statuses = [...new Set(rows.flatMap(row => row.status === null ? [] : [row.status]))]
    .sort((first, second) => first.localeCompare(second, "ru"))
  const activeStatus = statuses.includes(status) ? status : ""
  const visibleRows = activeStatus ? rows.filter(row => row.status === activeStatus) : rows

  return (
    <section className="admin-panel">
      <div className="admin-panel-head admin-panel-head-with-filter">
        <h2 id="admin-ozon-returns">Возвраты и отмены</h2>
        {report?.status === "ok" && (
          <label className="admin-field admin-panel-filter">
            <span>Статус</span>
            <select value={activeStatus} onChange={event => setStatus(event.target.value)}>
              <option value="">Все статусы</option>
              {statuses.map(label => <option key={label} value={label}>{label}</option>)}
            </select>
          </label>
        )}
      </div>
      {!response && <p role="status" className="admin-muted">Загрузка возвратов и отмен Ozon…</p>}
      {error && (
        <div className="admin-overview-feedback" role="alert">
          <p>{error}</p>
          <button type="button" className="admin-button" onClick={() => setAttempt(value => value + 1)}>Повторить</button>
        </div>
      )}
      {report?.status === "not_configured" && <p role="status" className="admin-muted">Источник данных Ozon не подключён.</p>}
      {report?.status === "ok" && (visibleRows.length ? (
        <div className="admin-table-wrap" role="region" aria-labelledby="admin-ozon-returns" tabIndex={0}>
          <table className="admin-table">
            <thead><tr>
              <th scope="col">Заявка</th>
              <th scope="col">Тип</th>
              <th scope="col">Товар</th>
              <th scope="col">Причина</th>
              <th scope="col">Шт.</th>
              <th scope="col" title="Стоимость товаров по данным Ozon">Сумма</th>
              <th scope="col">Статус</th>
            </tr></thead>
            <tbody>
              {visibleRows.map(item => (
                <tr key={item.id}>
                  <th scope="row"><button className="admin-button" type="button" aria-haspopup="dialog" onClick={() => setSelected(item)}>{item.id}</button></th>
                  <td>{operationLabels[item.kind]}</td>
                  <td>{item.product_name ?? "—"}</td>
                  <td>{item.reason ?? "—"}</td>
                  <td>{number(item.quantity)}</td>
                  <td>{money(item.amount_kopecks)}</td>
                  <td>{item.status ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="admin-muted">За выбранный период данных нет</p>)}
      {selected && <ReturnDialog item={selected} onClose={() => setSelected(null)} />}
    </section>
  )
}
