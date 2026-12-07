import { useId } from "react"
import type { Ref } from "react"
import type { AdminDateRange } from "./AdminLayout"
import type { OverviewFinancialBreakdown } from "./api"

export const financeMetricLabels = {
  revenue_kopecks: "Выручка",
  profit_kopecks: "Прибыль",
  margin: "Маржа",
  roi: "ROI",
} as const

export type FinanceMetricKey = keyof typeof financeMetricLabels

type FinanceChannel = {
  current: {
    revenue_kopecks: number | null
    profit_kopecks: number | null
    cost_kopecks: number | null
  }
  financial_breakdown: (OverviewFinancialBreakdown & { fbo_kopecks?: number | null }) | null
}

const periodFormat = new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC", dateStyle: "medium" })
const decimals = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 })
const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2 })
const money = (value: number | null) => value === null ? "—" : currency.format(value / 100)
const percent = (value: number | null) => value === null ? "—" : `${decimals.format(value)} %`
const ratio = (value: number | null, base: number | null) => value === null || base === null || base <= 0 ? null : value / base * 100

function FinanceDetails({ channels, channelLabel, selected }: {
  channels: readonly FinanceChannel[]
  channelLabel: string
  selected: FinanceMetricKey
}) {
  const sum = (pick: (channel: FinanceChannel) => number | null | undefined) => {
    const values = channels.map(pick)
    return values.every(value => value != null) ? values.reduce((total, value) => total + value, 0) : null
  }
  const category = (key: keyof OverviewFinancialBreakdown) => sum(channel => channel.financial_breakdown?.[key])
  const revenue = sum(channel => channel.current.revenue_kopecks)
  const returns = category("returns_kopecks")
  const income = revenue === null || returns === null ? null : revenue + returns
  const costs = sum(channel => channel.current.cost_kopecks)
  const profit = sum(channel => channel.current.profit_kopecks)
  const fbo = channels.some(channel => channel.financial_breakdown?.fbo_kopecks !== undefined)
    ? [{ key: "fbo", label: "Расходы FBO", value: sum(channel => channel.financial_breakdown?.fbo_kopecks) }]
    : []
  const groups = [
    { title: "Доходы", basis: { total: revenue, label: "от выручки до возвратов" }, rows: [
      { key: "revenue_kopecks", label: "Выручка до возвратов", value: revenue },
      { key: "returns", label: "Возвраты покупателям", value: returns },
      { key: "income", label: "Выручка после возвратов", value: income },
    ] },
    { title: "Расходы", basis: { total: costs, label: "от учтённых расходов" }, rows: [
      { key: "goods", label: "Себестоимость товаров", value: category("goods_cost_kopecks") },
      { key: "commission", label: "Комиссия за продажу", value: category("commission_kopecks") },
      { key: "logistics", label: "Логистика", value: category("logistics_kopecks") },
      { key: "acquiring", label: "Эквайринг", value: category("acquiring_kopecks") },
      { key: "promotion", label: "Продвижение", value: category("promotion_kopecks") },
      ...fbo,
      { key: "other", label: "Прочие услуги и корректировки", value: category("other_kopecks") },
      { key: "costs", label: "Всего учтено расходов", value: costs },
    ] },
    { title: "Итоги", rows: [
      { key: "profit_kopecks", label: "Прибыль", value: profit, formula: "Выручка после возвратов − расходы" },
      { key: "margin", label: "Маржа", value: ratio(profit, revenue), formula: "Прибыль ÷ выручка до возвратов × 100 %" },
      { key: "roi", label: "ROI", value: ratio(profit, costs), formula: "Прибыль ÷ расходы × 100 %" },
    ] },
  ]

  return (
    <table className="admin-table admin-finance-table">
      <thead><tr><th scope="col">Статья</th><th scope="col" className="is-number">{channelLabel}</th><th scope="col" className="is-number admin-finance-share">Доля</th></tr></thead>
      {groups.map(group => (
        <tbody key={group.title}>
          <tr className="admin-finance-section"><th scope="rowgroup" colSpan={3}>{group.title}{group.basis && <small>Доля {group.basis.label}</small>}</th></tr>
          {group.rows.map(row => (
            <tr key={row.key} className={row.key === selected ? "is-selected" : undefined}>
              <th scope="row">{row.label}{"formula" in row && <small>{row.formula}</small>}</th>
              <td className="is-number">{row.key === "margin" || row.key === "roi" ? percent(row.value) : money(row.value)}</td>
              <td className="is-number admin-finance-share">{group.basis ? percent(ratio(row.value, group.basis.total)) : ""}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  )
}

export function AdminFinanceDialog({ dialogRef, period, channelLabel, channels, selected, loading = false }: {
  dialogRef: Ref<HTMLDialogElement>
  period: AdminDateRange
  channelLabel: string
  channels: readonly FinanceChannel[]
  selected: FinanceMetricKey
  loading?: boolean
}) {
  const titleId = useId()
  return (
    <dialog className="admin-dialog admin-finance-dialog" ref={dialogRef} aria-labelledby={titleId}>
      <div className="admin-panel-head">
        <div>
          <h2 id={titleId}>{financeMetricLabels[selected]}</h2>
          <p className="admin-muted">{periodFormat.formatRange(new Date(period.from), new Date(period.to))}</p>
        </div>
        <form method="dialog"><button type="submit" className="admin-button">Закрыть</button></form>
      </div>
      {channels.length ? (
        <FinanceDetails channels={channels} channelLabel={channelLabel} selected={selected} />
      ) : <p className="admin-muted">{loading ? "Загрузка сводки…" : "Нет финансовых данных за выбранный период"}</p>}
    </dialog>
  )
}
