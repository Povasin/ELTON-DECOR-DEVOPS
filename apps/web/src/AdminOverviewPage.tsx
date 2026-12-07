import { useEffect, useRef, useState } from "react"
import type { CSSProperties, ReactNode } from "react"
import { useOutletContext } from "react-router"
import { AdminFinanceDialog, financeMetricLabels } from "./AdminFinanceDialog"
import type { FinanceMetricKey } from "./AdminFinanceDialog"
import type { AdminDateRange } from "./AdminLayout"
import { AdminOverviewChart } from "./AdminOverviewChart"
import { AdminOverviewLocality } from "./AdminOverviewLocality"
import { getAdminOverview, isMediaUrl } from "./api"
import type { AdminOverview, AdminOverviewChannel, AdminOverviewMetrics } from "./api"

const integers = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 })
const decimals = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 })
const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2 })
const dateFormat = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "short" })
const channelNames = { site: "Сайт", ozon: "Ozon" }

const number = (value: number | null) => value === null ? "—" : integers.format(value)
const money = (value: number | null) => value === null ? "—" : currency.format(value / 100)
const percent = (value: number | null) => value === null ? "—" : `${decimals.format(value)} %`
const ratio = (value: number | null, total: number | null) => value === null || total === null || total <= 0 ? null : (value / total) * 100

type Format = typeof money
type Report = AdminOverviewMetrics & { margin: number | null; roi: number | null }
type Result = AdminDateRange & { attempt: number } & ({ data: AdminOverview; error?: never } | { error: string; data?: never })
type RecentOrder = AdminOverview["recent_orders"][number]
type Coverage = "site" | "ozon" | "both"
type CoveredValue = { value: number | null; coverage: Coverage | null }

const metrics: Array<[string, keyof Report, Format]> = [
  ["Выручка до возвратов", "revenue_kopecks", money],
  ["Прибыль канала", "profit_kopecks", money],
  ["Маржа", "margin", percent],
  ["ROI", "roi", percent],
  ["Оформленные заказы", "orders", number],
  ["Отменённые заказы", "cancelled_orders", number],
  ["Доставленные единицы", "delivered_units", number],
  ["Возвращённые единицы", "returned_units", number],
]

const headlineMetrics: Array<[FinanceMetricKey, Format]> = [
  ["revenue_kopecks", money],
  ["profit_kopecks", money],
  ["margin", percent],
  ["roi", percent],
]

const orderStates: Record<string, [string, string]> = {
  awaiting_payment: ["Ожидает оплаты", "yellow"],
  awaiting_packaging: ["Собирается", "yellow"],
  packing: ["Собирается", "yellow"],
  awaiting_deliver: ["Готовится к отправке", "yellow"],
  delivering: ["В пути", "blue"],
  shipping: ["В пути", "blue"],
  ready: ["Готов к выдаче", "blue"],
  delivered: ["Доставлен", "green"],
  cancelled: ["Отменён", "neutral"],
}

function withRatios(metrics: AdminOverviewMetrics): Report {
  return {
    ...metrics,
    margin: ratio(metrics.profit_kopecks, metrics.revenue_kopecks),
    roi: ratio(metrics.profit_kopecks, metrics.cost_kopecks),
  }
}

function sumAvailable(site: number | null, ozon: number | null): CoveredValue {
  if (site === null) return { value: ozon, coverage: ozon === null ? null : "ozon" }
  if (ozon === null) return { value: site, coverage: "site" }
  return { value: site + ozon, coverage: "both" }
}

type ProfitBasis = "revenue_kopecks" | "cost_kopecks"

function profitPair(metrics: AdminOverviewMetrics | undefined, basis: ProfitBasis) {
  if (!metrics || metrics.profit_kopecks === null || metrics[basis] === null) return null
  return { profit: metrics.profit_kopecks, total: metrics[basis] }
}

function combinedRatio(site: AdminOverviewMetrics | undefined, ozon: AdminOverviewMetrics | undefined, basis: ProfitBasis): CoveredValue {
  const sitePair = profitPair(site, basis)
  const ozonPair = profitPair(ozon, basis)
  const profit = sumAvailable(sitePair?.profit ?? null, ozonPair?.profit ?? null)
  const total = sumAvailable(sitePair?.total ?? null, ozonPair?.total ?? null)
  return { value: ratio(profit.value, total.value), coverage: profit.coverage }
}

function combinedMetrics(site?: AdminOverviewMetrics, ozon?: AdminOverviewMetrics) {
  return {
    revenue_kopecks: sumAvailable(site?.revenue_kopecks ?? null, ozon?.revenue_kopecks ?? null),
    profit_kopecks: sumAvailable(site?.profit_kopecks ?? null, ozon?.profit_kopecks ?? null),
    margin: combinedRatio(site, ozon, "revenue_kopecks"),
    roi: combinedRatio(site, ozon, "cost_kopecks"),
  }
}

function Change({ current, previous }: { current: number | null; previous: number | null }) {
  if (current === null || !previous) return <small>Нет данных для сравнения</small>
  const delta = (current - previous) / Math.abs(previous) * 100
  return <small className={delta > 0 ? "is-up" : delta < 0 ? "is-down" : undefined}>{delta > 0 ? "+" : ""}{decimals.format(delta)} % к пред. периоду</small>
}

function Panel({ title, children, action, id }: { title: string; children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <section className="admin-panel" id={id}>
      <div className="admin-panel-head">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function RevenueMix({ site, ozon }: { site: number | null; ozon: number | null }) {
  const total = sumAvailable(site, ozon)
  const siteShare = site !== null && ozon !== null && site >= 0 && ozon >= 0
    ? ratio(site, total.value)
    : null
  const singleChannel = total.coverage === "site" || total.coverage === "ozon" ? total.coverage : null
  const fillClass = singleChannel && total.value !== null && total.value > 0
    ? ` is-${singleChannel}-only`
    : siteShare === null ? " is-empty" : ""

  return (
    <div className="admin-mix">
      <div className={`admin-donut${fillClass}`} style={siteShare === null ? undefined : { "--site-share": `${siteShare}%` } as CSSProperties}>
        <div><strong>{money(total.value)}</strong></div>
      </div>
      <div className="admin-mix-legend">
        <a href="#admin-comparison">
          <span className="admin-mix-dot is-site" aria-hidden="true" /><span>Сайт<small>{money(site)}</small></span><strong>{percent(siteShare)}</strong>
        </a>
        <a href="#admin-comparison">
          <span className="admin-mix-dot is-ozon" aria-hidden="true" /><span>Ozon<small>{money(ozon)}</small></span><strong>{percent(siteShare === null ? null : 100 - siteShare)}</strong>
        </a>
      </div>
    </div>
  )
}

function SalesLeaders({ leaders, hasRevenue }: { leaders: AdminOverview["leaders"]; hasRevenue: boolean }) {
  if (!leaders.length) return <p className="admin-muted">{hasRevenue ? "За выбранный период данных нет" : "Нет данных о продажах"}</p>

  return (
    <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Лидеры продаж">
      <table className="admin-table admin-leaders-table">
        <thead><tr><th scope="col">Товар</th><th scope="col" className="is-number">Шт.</th><th scope="col" className="is-number">Выручка</th></tr></thead>
        <tbody>{leaders.map(leader => (
          <tr key={leader.sku ?? leader.offer_id}>
            <th scope="row">
              <span className="admin-product">
                <span className="admin-leader-image" aria-hidden="true">
                  {leader.image_url && isMediaUrl(leader.image_url) && <img src={leader.image_url} alt="" width={40} height={40} loading="lazy" onError={event => { event.currentTarget.hidden = true }} />}
                </span>
                <span>{leader.title}<small>{leader.sku ?? leader.offer_id}</small></span>
              </span>
            </th>
            <td className="is-number">{number(leader.units)}</td><td className="is-number">{money(leader.revenue_kopecks)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

function OrderStatus({ status }: { status: string }) {
  const [label, color] = orderStates[status] ?? [status || "—", "neutral"]
  return <span className={`admin-order-status is-${color}`}>{label}</span>
}

function RecentOrders({ orders, hasOrders }: { orders: AdminOverview["recent_orders"]; hasOrders: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selected, setSelected] = useState<RecentOrder | null>(null)

  if (!orders.length) return <p className="admin-muted">{hasOrders ? "За выбранный период данных нет" : "Нет данных о заказах"}</p>

  return (
    <>
      <ul className="admin-recent-orders">
        {orders.map(order => (
          <li key={`${order.channel}/${order.id}`}>
            <button type="button" className="admin-recent-link" onClick={() => {
              setSelected(order)
              dialog.current?.showModal()
            }}><strong>{order.id}</strong><small>{channelNames[order.channel]} · {dateFormat.format(new Date(order.date))}</small></button>
            <span><strong>{money(order.amount_kopecks)}</strong><small><OrderStatus status={order.status} /></small></span>
          </li>
        ))}
      </ul>
      <dialog className="admin-dialog" ref={dialog} aria-labelledby="overview-order-title">
        <div className="admin-panel-head">
          <h2 id="overview-order-title">Заказ {selected?.id}</h2>
          <form method="dialog"><button className="admin-button" aria-label="Закрыть окно">Закрыть</button></form>
        </div>
        {selected && <dl>
          <dt>Канал</dt><dd>{channelNames[selected.channel]}</dd>
          <dt>Дата</dt><dd>{dateFormat.format(new Date(selected.date))}</dd>
          <dt>Статус</dt><dd><OrderStatus status={selected.status} /></dd>
          <dt>Сумма</dt><dd>{money(selected.amount_kopecks)}</dd>
        </dl>}
      </dialog>
    </>
  )
}

function CompareChannels({ data }: { data: AdminOverview | undefined }) {
  const channelReports = [data?.site, data?.ozon].map((channel) => channel && ({ current: withRatios(channel.current), previous: withRatios(channel.previous) }))

  return (
    <div className="admin-table-wrap" tabIndex={0} role="region" aria-label="Сайт и Ozon">
      <table className="admin-table admin-comparison">
        <thead><tr><th scope="col">Показатель</th><th scope="col" className="is-site">Сайт</th><th scope="col" className="is-ozon">Ozon</th></tr></thead>
        <tbody>{metrics.map(([label, key, format]) => (
          <tr key={key}>
            <th scope="row">{label}</th>
            {channelReports.map((report, index) => {
              const current = report?.current[key] ?? null
              return <td key={index}><span className="admin-kpi-link">{format(current)}</span><Change current={current} previous={report?.previous[key] ?? null} /></td>
            })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

const sourceStatus: Record<AdminOverviewChannel["status"], string> = {
  ready: "",
  partial: "доступна часть показателей",
  not_configured: "источник данных не подключён",
  unavailable: "данные недоступны",
}

export default function AdminOverviewPage() {
  const { from, to } = useOutletContext<AdminDateRange>()
  const financeDialog = useRef<HTMLDialogElement>(null)
  const [selectedMetric, setSelectedMetric] = useState<FinanceMetricKey>("revenue_kopecks")
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<Result>()
  const response = result?.from === from && result.to === to && result.attempt === attempt ? result : undefined
  const data = response?.data

  useEffect(() => {
    const request = new AbortController()
    void getAdminOverview(from, to, request.signal).then(data => {
      if (!request.signal.aborted) setResult({ from, to, attempt, data })
    }, (error: unknown) => {
      if (!request.signal.aborted) setResult({ from, to, attempt, error: error instanceof Error ? error.message : "Не удалось загрузить сводку." })
    })
    return () => request.abort()
  }, [from, to, attempt])

  const site = data?.site.current
  const ozon = data?.ozon.current
  const ozonStatus = data && data.ozon.status !== "partial" ? sourceStatus[data.ozon.status] : ""
  const current = combinedMetrics(site, ozon)
  const financeCoverage = current[selectedMetric].coverage ?? current.revenue_kopecks.coverage
  const financeChannels = data && financeCoverage ? financeCoverage === "both" ? [data.site, data.ozon] : [data[financeCoverage]] : []
  const financeChannelLabel = financeCoverage === "both" ? "Сайт и Ozon" : financeCoverage ? channelNames[financeCoverage] : ""
  const previous = {
    both: combinedMetrics(data?.site.previous, data?.ozon.previous),
    site: combinedMetrics(data?.site.previous),
    ozon: combinedMetrics(undefined, data?.ozon.previous),
  }
  const attention = [
    ["Убыточные артикулы сайта", number(site?.unprofitable_products ?? null)],
    ["Убыточные артикулы Ozon", number(ozon?.unprofitable_products ?? null)],
    ["Заявки сайта на рассмотрение", number(site?.pending_returns ?? null)],
    ["Отменённые заказы Ozon", number(ozon?.cancelled_orders ?? null)],
  ]

  return (
    <>
      {!response && <p role="status" className="admin-muted">Загрузка сводки…</p>}
      {response?.error && (
        <div className="admin-overview-feedback" role="alert">
          <p>{response.error}</p><button className="admin-button" type="button" onClick={() => setAttempt(value => value + 1)}>Повторить</button>
        </div>
      )}
      {ozonStatus && <p className="admin-muted admin-overview-feedback" role="status">Ozon: {ozonStatus}.</p>}
      <div className="admin-kpis admin-overview-kpis">
        {headlineMetrics.map(([key, format], index) => {
          const { value, coverage } = current[key]
          const comparison = coverage && previous[coverage][key]
          const previousValue = comparison && comparison.coverage === coverage ? comparison.value : null
          return (
            <button type="button" className={`admin-kpi${index === 0 ? " admin-kpi-highlight" : ""}`} aria-haspopup="dialog" key={key} onClick={() => {
              setSelectedMetric(key)
              financeDialog.current?.showModal()
            }}>
              <span>{financeMetricLabels[key]}</span><strong>{format(value)}</strong><Change current={value} previous={previousValue} />
            </button>
          )
        })}
      </div>
      <div className="admin-overview-grid">
        <Panel title="Динамика прибыли" action={<div className="admin-legend"><span>Сайт</span><span className="is-ozon">Ozon</span></div>}>
          <AdminOverviewChart key={`${from}/${to}/${attempt}`} trend={data?.profit_trend ?? []} />
        </Panel>
        <Panel title="Выручка по каналам">
          <RevenueMix site={site?.revenue_kopecks ?? null} ozon={ozon?.revenue_kopecks ?? null} />
        </Panel>
      </div>
      <div className="admin-overview-lower">
        <Panel title="Лидеры продаж">
          <SalesLeaders leaders={data?.leaders ?? []} hasRevenue={site?.revenue_kopecks != null || ozon?.revenue_kopecks != null} />
        </Panel>
        <Panel title="Последние заказы">
          <RecentOrders orders={data?.recent_orders ?? []} hasOrders={site?.orders != null || ozon?.orders != null} />
        </Panel>
        <Panel title="Требуют внимания">
          <div className="admin-attention">{attention.map(([label, value]) => <div key={label}>{label}<strong>{value}</strong></div>)}</div>
        </Panel>
      </div>
      <Panel title="Сайт и Ozon" id="admin-comparison"><CompareChannels data={data} /></Panel>
      <AdminOverviewLocality locality={data?.locality ?? null} />
      <AdminFinanceDialog dialogRef={financeDialog} period={{ from, to }} channelLabel={financeChannelLabel}
        channels={financeChannels} selected={selectedMetric} loading={!response} />
    </>
  )
}
