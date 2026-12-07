import { useEffect, useRef, useState } from "react"
import { Link, Outlet, useOutletContext } from "react-router"
import { AdminFunnelConversion, funnelRatio } from "./AdminFunnelConversion"
import { AdminFinanceDialog, financeMetricLabels } from "./AdminFinanceDialog"
import type { FinanceMetricKey } from "./AdminFinanceDialog"
import type { AdminDateRange } from "./AdminLayout"
import { getOzonAnalytics, isMediaUrl } from "./api"
import type { OzonAnalyticsReport, OzonAnalyticsTotals, OzonFunnelMetrics, OzonProductEconomics } from "./api"

const integers = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 })
const decimals = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 })
const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2 })
const number = (value: number | null) => value === null ? "—" : integers.format(value)
const money = (value: number | null) => value === null ? "—" : currency.format(value / 100)
const percent = (value: number | null) => value === null ? "—" : `${decimals.format(value)} %`
const quotient = (value: number | null, base: number | null) => value === null || base === null || base <= 0 ? null : value / base
const percentRatio = (value: number | null, base: number | null) => {
  const ratio = quotient(value, base)
  return ratio === null ? null : ratio * 100
}

type ReportResult = AdminDateRange & { attempt: number } & ({ report: OzonAnalyticsReport; error?: never } | { error: string; report?: never })
type ReportContext = {
  report: OzonAnalyticsReport
  selectedSku: string
  setSelectedSku: (sku: string) => void
}

export function AdminOzonAnalyticsPage() {
  const { from, to } = useOutletContext<AdminDateRange>()
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<ReportResult>()
  const [selectedSku, setSelectedSku] = useState("")
  const response = result?.from === from && result.to === to && result.attempt === attempt ? result : undefined

  useEffect(() => {
    const request = new AbortController()
    void getOzonAnalytics(from, to, request.signal).then(report => {
      if (!request.signal.aborted) setResult({ from, to, attempt, report })
    }, (error: unknown) => {
      if (!request.signal.aborted) setResult({ from, to, attempt, error: error instanceof Error ? error.message : "Не удалось загрузить отчёт Ozon." })
    })
    return () => request.abort()
  }, [from, to, attempt])

  if (!response) return <p className="admin-muted" role="status">Загрузка отчёта Ozon…</p>
  if (!response.report) return (
    <div className="admin-overview-feedback" role="alert">
      <p>{response.error}</p>
      <button className="admin-button" type="button" onClick={() => setAttempt(value => value + 1)}>Повторить</button>
    </div>
  )

  const { report } = response
  return (
    <>
      {report.status === "not_configured" && <p className="admin-muted" role="status">Источник данных Ozon не подключён.</p>}
      {report.status === "unavailable" && <p className="admin-muted" role="status">Данные Ozon недоступны.</p>}
      <Outlet context={{ report, selectedSku, setSelectedSku } satisfies ReportContext} />
    </>
  )
}

function Change({ current, previous }: { current: number | null; previous: number | null }) {
  if (current === null || previous === null || previous === 0) return <small>Нет данных для сравнения</small>
  const delta = 100 * (current - previous) / Math.abs(previous)
  return <small className={delta > 0 ? "is-up" : delta < 0 ? "is-down" : undefined}>{delta > 0 ? "+" : ""}{decimals.format(delta)} % к пред. периоду</small>
}

function AnalyticsKpis({ current, previous, forProduct = false, onSelectMetric }: {
  current: OzonAnalyticsTotals
  previous: OzonAnalyticsTotals
  forProduct?: boolean
  onSelectMetric?: (key: FinanceMetricKey) => void
}) {
  const metrics = [
    { key: "revenue_kopecks", title: "Выручка до возвратов", value: current.revenue_kopecks, previous: previous.revenue_kopecks, format: money },
    { key: "profit_kopecks", title: forProduct ? "Прибыль артикула" : "Прибыль канала", value: current.profit_kopecks, previous: previous.profit_kopecks, format: money },
    { key: "margin", title: "Маржа", value: percentRatio(current.profit_kopecks, current.revenue_kopecks), previous: percentRatio(previous.profit_kopecks, previous.revenue_kopecks), format: percent },
    { key: "roi", title: "ROI", value: percentRatio(current.profit_kopecks, current.cost_kopecks), previous: percentRatio(previous.profit_kopecks, previous.cost_kopecks), format: percent },
  ] as const
  return (
    <div className="admin-kpis">
      {metrics.map(metric => {
        const className = metric.key === "revenue_kopecks" ? "admin-kpi admin-kpi-highlight" : "admin-kpi"
        const contents = (
          <>
            <span>{onSelectMetric ? financeMetricLabels[metric.key] : metric.title}</span>
            <strong>{metric.format(metric.value)}</strong>
            <Change current={metric.value} previous={metric.previous} />
          </>
        )
        return onSelectMetric ? (
          <button key={metric.key} type="button" className={className} aria-haspopup="dialog" onClick={() => onSelectMetric(metric.key)}>{contents}</button>
        ) : <Link key={metric.key} className={className} to="/admin/ozon/economics">{contents}</Link>
      })}
    </div>
  )
}

const stages = [
  ["impressions", "Показы", "показы"],
  ["views", "Просмотры карточек", "просмотры"],
  ["cart", "Добавления в корзину", "добавления"],
  ["ordered", "Заказано", "единицы"],
  ["delivered", "Доставлено", "единицы"],
] as const satisfies readonly (readonly [keyof OzonFunnelMetrics, string, string])[]

export function OzonFunnelPage() {
  const { report, selectedSku, setSelectedSku } = useOutletContext<ReportContext>()
  const product = report.products.find(item => item.sku === selectedSku)
  const figures = product ?? report
  const funnel = figures.funnel
  const largest = Math.max(1, ...stages.map(([key]) => funnel[key] ?? 0))
  const conversions = {
    impressions: { label: "База показов", value: 1 },
    views: { label: "CTR", value: funnelRatio(funnel.views, funnel.impressions), formula: "просмотры карточек ÷ показы" },
    cart: { label: "Конверсия в корзину", value: funnelRatio(funnel.cart, funnel.views), formula: "добавления в корзину ÷ просмотры карточек" },
    ordered: { label: "Конверсия в заказ", value: funnelRatio(funnel.ordered, funnel.views), formula: "заказанные единицы ÷ просмотры карточек" },
    delivered: { label: "Конверсия в доставку", value: funnelRatio(funnel.delivered, funnel.ordered), formula: "доставленные единицы ÷ заказанные единицы" },
  }

  return (
    <>
      <AnalyticsKpis current={figures.current} previous={figures.previous} forProduct={Boolean(product)} />
      <section className="admin-panel">
        <div className="admin-panel-head admin-panel-head-with-filter">
          <h2>Воронка Ozon</h2>
          <label className="admin-field admin-panel-filter">
            <span>Артикул</span>
            <select value={product?.sku ?? ""} onChange={event => setSelectedSku(event.target.value)}>
              <option value="">Все товары</option>
              {report.products.map(item => <option key={item.sku} value={item.sku}>{item.title} · {item.sku}</option>)}
            </select>
          </label>
        </div>
        <ol className="admin-funnel has-conversion">
          {stages.map(([key, label, unit]) => {
            const count = funnel[key]
            const width = (count ?? 0) / largest * 100
            return (
              <li key={key}>
                <span className="admin-funnel-label">{label}</span>
                <div className="admin-funnel-bar" aria-hidden="true"><span style={width > 0 ? { width: `max(3px, ${width}%)` } : undefined} /></div>
                <span className="admin-funnel-count"><strong>{number(count)}</strong><small>{count === null ? "Нет данных" : unit}</small></span>
                <AdminFunnelConversion {...conversions[key]} />
              </li>
            )
          })}
        </ol>
      </section>
    </>
  )
}

type EconomicsFigures = OzonAnalyticsTotals & OzonProductEconomics
type EconomicsValues = EconomicsFigures & { unitProfit: number | null; margin: number | null; roi: number | null }

const columns: ReadonlyArray<readonly [keyof EconomicsValues, string, typeof money]> = [
  ["units", "Продано до возвратов, шт.", number],
  ["revenue_kopecks", "Выручка до возвратов", money],
  ["goods_cost_kopecks", "Себестоимость", money],
  ["commission_kopecks", "Комиссии и услуги", money],
  ["logistics_kopecks", "Логистика", money],
  ["return_cost_kopecks", "Из них расходы по возвратам", money],
  ["cpc_kopecks", "Оплата за клик (CPC)", money],
  ["cpo_kopecks", "Оплата за заказ (CPO)", money],
  ["fbo_kopecks", "Расходы FBO", money],
  ["profit_kopecks", "Прибыль", money],
  ["unitProfit", "На единицу", money],
  ["margin", "Маржа", percent],
  ["roi", "ROI", percent],
]

function economicsValues(figures: EconomicsFigures): EconomicsValues {
  return {
    ...figures,
    unitProfit: quotient(figures.profit_kopecks, figures.units),
    margin: percentRatio(figures.profit_kopecks, figures.revenue_kopecks),
    roi: percentRatio(figures.profit_kopecks, figures.cost_kopecks),
  }
}

function channelEconomics(rows: EconomicsFigures[], report: OzonAnalyticsReport) {
  const total = (key: keyof OzonProductEconomics) => {
    let sum = 0
    for (const row of rows) {
      const value = row[key]
      if (value === null) return null
      sum += value
    }
    return sum
  }
  return economicsValues({
    ...report.current,
    units: total("units"),
    goods_cost_kopecks: total("goods_cost_kopecks"),
    commission_kopecks: total("commission_kopecks"),
    logistics_kopecks: total("logistics_kopecks"),
    return_cost_kopecks: total("return_cost_kopecks"),
    cpc_kopecks: report.financial_breakdown?.cpc_kopecks ?? null,
    cpo_kopecks: report.financial_breakdown?.cpo_kopecks ?? null,
    fbo_kopecks: report.financial_breakdown?.fbo_kopecks ?? null,
  })
}

function economicsCells(values: EconomicsValues) {
  return columns.map(([key, , format]) => {
    const value = values[key]
    const text = format(value)
    if ((key === "margin" || key === "roi") && value !== null) {
      const color = value >= 15 ? "green" : value >= 10 ? "yellow" : "red"
      return <td key={key} className="is-number"><span className={`admin-order-status is-${color}`}>{text}</span></td>
    }
    return <td key={key} className="is-number">{text}</td>
  })
}

function ProductEconomics({ report }: { report: OzonAnalyticsReport }) {
  const { products } = report
  const rows = products.map(item => ({ ...item.current, ...item.economics }))
  const footer = channelEconomics(rows, report)
  return (
    <div className="admin-table-wrap" tabIndex={0} role="region" aria-labelledby="admin-ozon-economics">
      <table className="admin-table" aria-labelledby="admin-ozon-economics">
        <thead><tr>
          <th scope="col">SKU</th>
          {columns.map(([key, label]) => <th scope="col" key={key} className="is-number">{label}</th>)}
        </tr></thead>
        <tbody>
          {products.map((item, index) => {
            const values = economicsValues(rows[index])
            return (
              <tr key={item.sku}>
                <th scope="row">
                  <span className="admin-product">
                    {item.image_url && isMediaUrl(item.image_url) && <img src={item.image_url} alt="" width={40} height={40} loading="lazy" />}
                    <span>{item.sku}</span>
                  </span>
                </th>
                {economicsCells(values)}
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Итого по каналу</th>
            {economicsCells(footer)}
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export function OzonEconomicsPage() {
  const { report } = useOutletContext<ReportContext>()
  const financeDialog = useRef<HTMLDialogElement>(null)
  const [selectedMetric, setSelectedMetric] = useState<FinanceMetricKey>("revenue_kopecks")

  return (
    <>
      <AnalyticsKpis current={report.current} previous={report.previous} onSelectMetric={key => {
        setSelectedMetric(key)
        financeDialog.current?.showModal()
      }} />
      <section className="admin-panel">
        <div className="admin-panel-head">
          <h2 id="admin-ozon-economics">Экономика по артикулам</h2>
        </div>
        {report.products.length ? <ProductEconomics report={report} /> : (
          <p className="admin-muted">За выбранный период данных нет</p>
        )}
      </section>
      <AdminFinanceDialog dialogRef={financeDialog} period={report} channelLabel="Ozon" channels={[report]} selected={selectedMetric} />
    </>
  )
}
