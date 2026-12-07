import { useEffect, useRef, useState } from "react"
import { useOutletContext } from "react-router"
import { AdminFinanceDialog, financeMetricLabels } from "./AdminFinanceDialog"
import type { FinanceMetricKey } from "./AdminFinanceDialog"
import type { AdminDateRange } from "./AdminLayout"
import { AdminSitePromotionDialog, promotionMoney } from "./AdminSitePromotionDialog"
import { getSitePromotionReport, isMediaUrl } from "./api"
import type { SitePromotionReport } from "./api"

const metrics = ["revenue_kopecks", "profit_kopecks", "margin", "roi"] as const
const promotionColumn = "Расходы на продвижение"
const columns = [
  "Доставлено, шт.", "Выручка", "Себестоимость", "Эквайринг", "Логистика",
  "Из них расходы по возвратам", promotionColumn, "Прибыль", "На единицу", "Маржа", "ROI",
]

type PromotionResult = AdminDateRange & { attempt: number }
  & ({ report: SitePromotionReport; error?: never } | { error: string; report?: never })

export function AdminSiteEconomicsPage() {
  const period = useOutletContext<AdminDateRange>()
  const { from, to } = period
  const dialog = useRef<HTMLDialogElement>(null)
  const promotionDialog = useRef<HTMLDialogElement>(null)
  const [selectedMetric, setSelectedMetric] = useState<FinanceMetricKey>("revenue_kopecks")
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<PromotionResult>()
  const response = result?.from === from && result.to === to && result.attempt === attempt ? result : undefined
  const report = response?.report

  useEffect(() => {
    const request = new AbortController()
    void getSitePromotionReport(from, to, request.signal).then(report => {
      if (!request.signal.aborted) setResult({ from, to, attempt, report })
    }, (error: unknown) => {
      if (!request.signal.aborted) setResult({ from, to, attempt, error: error instanceof Error ? error.message : "Не удалось загрузить расходы сайта." })
    })
    return () => request.abort()
  }, [from, to, attempt])

  function refreshReport() {
    setAttempt(value => value + 1)
  }

  return (
    <>
      <div className="admin-kpis">
        {metrics.map((metric, index) => (
          <button key={metric} type="button" className={index === 0 ? "admin-kpi admin-kpi-highlight" : "admin-kpi"} aria-haspopup="dialog" onClick={() => {
            setSelectedMetric(metric)
            dialog.current?.showModal()
          }}>
            <span>{financeMetricLabels[metric]}</span>
            <strong>—</strong>
            <small>Нет данных для сравнения</small>
          </button>
        ))}
      </div>
      <section className="admin-panel" aria-labelledby="admin-site-economics">
        <div className="admin-panel-head">
          <h2 id="admin-site-economics">Экономика по артикулам</h2>
          <button type="button" className="admin-button" aria-haspopup="dialog" onClick={() => promotionDialog.current?.showModal()}>Добавить затраты на продвижение</button>
        </div>
        {!response && <p className="admin-muted" role="status">Загрузка экономики сайта…</p>}
        {response?.error && (
          <div className="admin-overview-feedback" role="alert">
            <p>{response.error}</p>
            <button type="button" className="admin-button" onClick={refreshReport}>Повторить</button>
          </div>
        )}
        {report && (
          <div className="admin-table-wrap" tabIndex={0} role="group" aria-labelledby="admin-site-economics">
            <table className="admin-table" aria-labelledby="admin-site-economics">
              <thead><tr>
                <th scope="col">Артикул</th>
                {columns.map(label => <th key={label} scope="col" className="is-number">{label}</th>)}
              </tr></thead>
              <tbody>
                {report.products.map(product => {
                  const cover = product.images.find(isMediaUrl)
                  return (
                    <tr key={product.offer_id}>
                      <th title={product.title} scope="row">
                        <span className="admin-product">
                          {cover && <img src={cover} alt="" width={40} height={40} loading="lazy" referrerPolicy="no-referrer" />}
                          <span>{product.offer_id}</span>
                        </span>
                      </th>
                      {columns.map(label => <td key={label} className="is-number">{label === promotionColumn ? promotionMoney(product.promotion_kopecks) : "—"}</td>)}
                    </tr>
                  )
                })}
                {!report.products.length && <tr><td colSpan={columns.length + 1}>Товаров пока нет</td></tr>}
              </tbody>
              <tfoot><tr>
                <th scope="row">Итого по сайту</th>
                {columns.map(label => <td key={label} className="is-number">{label === promotionColumn ? promotionMoney(report.total_kopecks) : "—"}</td>)}
              </tr></tfoot>
            </table>
          </div>
        )}
      </section>
      <AdminFinanceDialog dialogRef={dialog} period={period} channelLabel="Сайт" channels={[]} selected={selectedMetric} />
      <AdminSitePromotionDialog dialogRef={promotionDialog} period={period} report={report} reportError={response?.error} onRefresh={refreshReport} />
    </>
  )
}
