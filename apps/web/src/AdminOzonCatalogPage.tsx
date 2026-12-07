import { useEffect, useState } from "react"
import { useOutletContext } from "react-router"
import type { AdminDateRange } from "./AdminLayout"
import { getOzonCatalog, isMediaUrl } from "./api"
import type { OzonCatalogReport } from "./api"

const integer = new Intl.NumberFormat("ru-RU")
const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2 })
const percentage = new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 })
const number = (value: number | null) => value === null ? "—" : integer.format(value)
const money = (value: number | null) => value === null ? "—" : currency.format(value / 100)
const ratio = (count: number | null, base: number | null) =>
  count === null || base === null || base <= 0 ? "—" : percentage.format(count / base)

type CatalogResult = AdminDateRange & { attempt: number } & ({ report: OzonCatalogReport; error?: never } | { error: string; report?: never })

function CatalogTable({ report }: { report: OzonCatalogReport }) {
  if (!report.rows.length) return <p className="admin-muted">За выбранный период данных нет</p>

  return (
    <div className="admin-table-wrap" role="region" aria-labelledby="admin-ozon-catalog" tabIndex={0}>
      <table className="admin-table">
        <thead><tr>
          <th scope="col">Товар</th>
          <th scope="col">Артикул продавца</th>
          <th scope="col">SKU Ozon</th>
          <th scope="col">Цена Ozon</th>
          <th scope="col">Остаток FBO</th>
          <th scope="col">Просмотры</th>
          <th scope="col">Добавления</th>
          <th scope="col" title="Количество заказов с товаром за выбранный период">Заказы</th>
          <th scope="col" className="is-number" title="Просмотры карточки ÷ показы × 100 %">CTR</th>
          <th scope="col" className="is-number" title="Добавления в корзину ÷ просмотры карточки × 100 %">Конверсия в корзину</th>
        </tr></thead>
        <tbody>
          {report.rows.map(row => (
            <tr key={row.sku}>
              <th scope="row" aria-label={row.title} title={row.title}>
                <span className="admin-product admin-catalog-photo" aria-hidden="true">
                  <span className="admin-leader-image">
                    {row.image_url && isMediaUrl(row.image_url) && (
                      <img src={row.image_url} alt="" width={40} height={40} loading="lazy" onError={event => { event.currentTarget.hidden = true }} />
                    )}
                  </span>
                </span>
              </th>
              <td>{row.offer_id}</td>
              <td>{row.sku}</td>
              <td>{money(row.price_kopecks)}</td>
              <td>{number(row.stock_fbo)}</td>
              <td>{number(row.views)}</td>
              <td>{number(row.cart)}</td>
              <td>{number(row.ordered)}</td>
              <td className="is-number">{ratio(row.views, row.impressions)}</td>
              <td className="is-number">{ratio(row.cart, row.views)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function AdminOzonCatalogPage() {
  const { from, to } = useOutletContext<AdminDateRange>()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<CatalogResult>()
  const response = result?.from === from && result.to === to && result.attempt === attempt ? result : undefined

  useEffect(() => {
    const request = new AbortController()
    void getOzonCatalog(from, to, request.signal).then(report => {
      if (!request.signal.aborted) setResult({ from, to, attempt, report })
    }, (error: unknown) => {
      if (!request.signal.aborted) setResult({ from, to, attempt, error: error instanceof Error ? error.message : "Не удалось загрузить товары Ozon." })
    })
    return () => request.abort()
  }, [from, to, attempt])

  const report = response?.report
  const error = response?.error ?? (report?.status === "unavailable" ? "Данные о товарах Ozon недоступны." : undefined)

  return (
    <section className="admin-panel">
      <div className="admin-panel-head">
        <h2 id="admin-ozon-catalog">Товары на Ozon</h2>
      </div>
      {!response && <p role="status" className="admin-muted">Загрузка товаров Ozon…</p>}
      {error && (
        <div className="admin-overview-feedback" role="alert">
          <p>{error}</p>
          <button type="button" className="admin-button" onClick={() => setAttempt(value => value + 1)}>Повторить</button>
        </div>
      )}
      {report?.status === "not_configured" && <p role="status" className="admin-muted">Источник данных Ozon не подключён.</p>}
      {(report?.status === "ready" || report?.status === "partial") && <CatalogTable report={report} />}
    </section>
  )
}
