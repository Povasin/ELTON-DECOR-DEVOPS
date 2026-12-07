import { useEffect, useState } from "react"
import { useOutletContext } from "react-router"
import { AdminFunnelConversion, funnelRatio } from "./AdminFunnelConversion"
import type { AdminDateRange } from "./AdminLayout"
import { getSiteFunnel } from "./api"
import type { SiteFunnelReport, SiteFunnelStage } from "./api"

const stageLabels = [
  ["visits", "Посещения сайта", "визиты"],
  ["impressions", "Показы", "показы"],
  ["views", "Просмотры карточек", "просмотры"],
  ["cart", "Добавления в корзину", "добавления"],
  ["checkout", "Начало оформления", "оформления"],
  ["paid", "Успешная оплата", "заказы"],
  ["received", "Получение", "заказы"],
] as const satisfies readonly (readonly [SiteFunnelStage["key"], string, string])[]

const integer = new Intl.NumberFormat("ru-RU")

type FunnelResponse = AdminDateRange & { offerId: string; attempt: number }
  & ({ report: SiteFunnelReport; error?: never } | { error: string; report?: never })

function SiteKpis({ selectedProduct }: { selectedProduct: boolean }) {
  const labels = ["Выручка после возвратов", selectedProduct ? "Прибыль артикула" : "Прибыль канала", "Маржа", "ROI"]
  return (
    <div className="admin-kpis admin-site-funnel-kpis">
      {labels.map((label, index) => (
        <div className={index === 0 ? "admin-kpi admin-kpi-highlight" : "admin-kpi"} key={label}>
          <span>{label}</span>
          <strong>—</strong>
          <small>Нет данных для сравнения</small>
        </div>
      ))}
    </div>
  )
}

export function AdminSiteFunnelPage() {
  const { from, to } = useOutletContext<AdminDateRange>()
  const [offerId, setOfferId] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<FunnelResponse>()
  const [products, setProducts] = useState<SiteFunnelReport["products"]>([])
  const response = result?.from === from && result.to === to && result.offerId === offerId && result.attempt === attempt
    ? result
    : undefined

  useEffect(() => {
    const request = new AbortController()
    void getSiteFunnel(from, to, offerId, request.signal).then(report => {
      if (request.signal.aborted) return
      setProducts(report.products)
      setResult({ from, to, offerId, attempt, report })
    }, (cause: unknown) => {
      if (request.signal.aborted) return
      const error = cause instanceof Error ? cause.message : "Не удалось загрузить воронку сайта."
      setResult({ from, to, offerId, attempt, error })
    })
    return () => request.abort()
  }, [from, to, offerId, attempt])

  const stages = new Map(response?.report?.stages.map(stage => [stage.key, stage]))
  const countFor = (key: SiteFunnelStage["key"]) => stages.get(key)?.count ?? null
  const conversions = {
    visits: { label: "База посещений", value: 1 },
    impressions: { label: "База показов", value: 1 },
    views: { label: "CTR", value: funnelRatio(countFor("views"), countFor("impressions")), formula: "просмотры карточек ÷ показы" },
    cart: { label: "Конверсия в корзину", value: funnelRatio(countFor("cart"), countFor("views")), formula: "добавления в корзину ÷ просмотры карточек" },
    checkout: { label: "Конверсия в заказ", value: null, formula: "оформленные заказы ÷ просмотры карточек" },
    paid: { label: "Конверсия в успешную оплату", value: null, formula: "оплаченные заказы ÷ оформленные заказы" },
    received: { label: "Конверсия в получение", value: funnelRatio(countFor("received"), countFor("paid")), formula: "полученные заказы ÷ оплаченные заказы" },
  }
  return (
    <>
      <SiteKpis selectedProduct={Boolean(offerId)} />
      <section className="admin-panel" aria-labelledby="admin-site-funnel-title">
        <div className="admin-panel-head admin-panel-head-with-filter">
          <h2 id="admin-site-funnel-title">Воронка сайта</h2>
          <div className="admin-field admin-panel-filter">
            <label htmlFor="admin-site-funnel-offer">Артикул</label>
            <select id="admin-site-funnel-offer" value={offerId} onChange={event => setOfferId(event.target.value)}>
              <option value="">Все товары</option>
              {products.map(product => <option key={product.offer_id} value={product.offer_id}>{product.title} · {product.offer_id}</option>)}
            </select>
          </div>
        </div>
        {!response && <p className="admin-muted" role="status">Загрузка воронки сайта…</p>}
        {response?.error && (
          <div className="admin-overview-feedback" role="alert">
            <p>{response.error}</p>
            <button type="button" className="admin-button" onClick={() => setAttempt(value => value + 1)}>Повторить</button>
          </div>
        )}
        <ol className="admin-funnel has-conversion">
          {stageLabels.map(([key, title, unit]) => {
            const stage = stages.get(key)
            const width = stage?.visit_share ?? 0
            const count = stage?.count ?? null
            return (
              <li key={key}>
                <span className="admin-funnel-label">{title}</span>
                <div className="admin-funnel-bar" aria-hidden="true"><span style={width > 0 ? { width: `max(3px, ${width}%)` } : undefined} /></div>
                <span className="admin-funnel-count"><strong>{count === null ? "—" : integer.format(count)}</strong><small>{count === null ? "Нет данных" : unit}</small></span>
                <AdminFunnelConversion {...conversions[key]} />
              </li>
            )
          })}
        </ol>
      </section>
    </>
  )
}
