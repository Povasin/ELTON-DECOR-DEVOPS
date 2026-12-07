import { useEffect, useRef, useState } from "react"
import type { FormEvent, Ref } from "react"
import type { AdminDateRange } from "./AdminLayout"
import { useAdminSession } from "./AdminSession"
import { ApiResponseError, createSitePromotionExpense, getSitePromotionReport } from "./api"
import type { SitePromotionExpense, SitePromotionReport } from "./api"

const date = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "short" })
const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2 })

export function promotionMoney(kopecks: number) {
  return currency.format(kopecks / 100)
}

function expenseKopecks(input: string) {
  const parts = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(input.trim())
  if (!parts) return null
  const amount = Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"))
  return Number.isSafeInteger(amount) && amount >= 1 && amount <= 9_999_999_999 ? amount : null
}

type HistoryPage = {
  report: SitePromotionReport
  rows: SitePromotionExpense[]
  nextBeforeId: number | null
  loading: boolean
  error?: string
}

type Feedback = { message: string; error: boolean }

export function AdminSitePromotionDialog({ dialogRef, period, report, reportError, onRefresh }: {
  dialogRef: Ref<HTMLDialogElement>
  period: AdminDateRange
  report?: SitePromotionReport
  reportError?: string
  onRefresh: () => void
}) {
  const { csrfToken } = useAdminSession()
  const [description, setDescription] = useState("")
  const [amount, setAmount] = useState("")
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState<Feedback>()
  const [more, setMore] = useState<HistoryPage>()
  const savingRequest = useRef(false)
  const uncertainKeys = useRef(new Map<string, string>())
  const historyRequest = useRef<{ controller: AbortController; report: SitePromotionReport } | null>(null)
  const older = more?.report === report ? more : undefined
  const entries = [...(report?.history ?? []), ...(older?.rows ?? [])]
  const nextBeforeId = older ? older.nextBeforeId : report?.next_before_id ?? null
  const { from, to } = period

  useEffect(() => () => {
    const request = historyRequest.current
    if (request && request.report === report) {
      request.controller.abort()
      historyRequest.current = null
    }
  }, [report])

  async function loadMore() {
    if (!report || nextBeforeId === null || historyRequest.current?.report === report) return
    historyRequest.current?.controller.abort()
    const request = new AbortController()
    historyRequest.current = { controller: request, report }
    const page = { report, rows: older?.rows ?? [], nextBeforeId, loading: true }
    setMore(page)
    try {
      const response = await getSitePromotionReport(from, to, request.signal, nextBeforeId)
      if (!request.signal.aborted) {
        setMore({ report, rows: [...page.rows, ...response.history], nextBeforeId: response.next_before_id, loading: false })
      }
    } catch (error) {
      if (!request.signal.aborted) {
        setMore({ ...page, loading: false, error: error instanceof Error ? error.message : "Не удалось загрузить историю расходов." })
      }
    } finally {
      if (historyRequest.current?.controller === request) historyRequest.current = null
    }
  }

  async function saveExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (savingRequest.current) return
    const text = description.trim()
    const kopecks = expenseKopecks(amount)
    if (!text || text.length > 250) {
      setFeedback({ error: true, message: "Добавьте описание расхода длиной до 250 символов." })
      return
    }
    if (kopecks === null) {
      setFeedback({ error: true, message: "Укажите сумму от 0,01 до 99 999 999,99 ₽ с точностью до копеек." })
      return
    }

    const fingerprint = JSON.stringify([text, kopecks])
    const idempotencyKey = uncertainKeys.current.get(fingerprint) ?? window.crypto?.randomUUID?.()
    if (!idempotencyKey) {
      setFeedback({ error: true, message: "Не удалось подготовить запись расхода." })
      return
    }
    uncertainKeys.current.set(fingerprint, idempotencyKey)
    savingRequest.current = true
    setSaving(true)
    setFeedback(undefined)
    try {
      await createSitePromotionExpense({ description: text, amount_kopecks: kopecks, idempotency_key: idempotencyKey }, csrfToken)
      uncertainKeys.current.delete(fingerprint)
      setDescription("")
      setAmount("")
      setFeedback({ error: false, message: "Расход сохранён." })
      onRefresh()
    } catch (error) {
      const confirmedFailure = error instanceof ApiResponseError && [401, 403, 409, 422].includes(error.status)
      if (confirmedFailure) uncertainKeys.current.delete(fingerprint)
      setFeedback({
        error: true,
        message: confirmedFailure ? error.message : "Не удалось подтвердить сохранение. Повторите попытку с теми же данными.",
      })
    } finally {
      savingRequest.current = false
      setSaving(false)
    }
  }

  return (
    <dialog className="admin-dialog" ref={dialogRef} aria-labelledby="admin-promotion-title" onCancel={event => {
      if (savingRequest.current) event.preventDefault()
    }}>
      <div className="admin-panel-head">
        <h2 id="admin-promotion-title">Расходы на продвижение</h2>
        <form method="dialog" onSubmit={event => {
          if (savingRequest.current) event.preventDefault()
        }}>
          <button type="submit" className="admin-button" disabled={saving}>Закрыть</button>
        </form>
      </div>
      <form className="admin-form" aria-busy={saving} onSubmit={event => void saveExpense(event)}>
        <label className="admin-field">На что потрачено
          <input required maxLength={250} value={description} onChange={event => setDescription(event.target.value)} disabled={saving} />
        </label>
        <label className="admin-field">Сумма, ₽
          <input required inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} disabled={saving} />
        </label>
        <button type="submit" className="admin-button admin-button-primary" disabled={saving}>{saving ? "Сохраняем…" : "Сохранить"}</button>
      </form>
      {feedback && <p className={feedback.error ? "admin-error" : "admin-muted"} role={feedback.error ? "alert" : "status"}>{feedback.message}</p>}
      <section className="admin-stack admin-promotion-history" aria-labelledby="admin-promotion-history">
        <h3 id="admin-promotion-history">История расходов</h3>
        {reportError && (
          <div className="admin-overview-feedback" role="alert">
            <p>{reportError}</p><button type="button" className="admin-button" onClick={onRefresh}>Повторить</button>
          </div>
        )}
        {!reportError && !report && <p className="admin-muted" role="status">Загрузка истории расходов…</p>}
        {report && (entries.length ? (
          <div className="admin-table-wrap" tabIndex={0} role="group" aria-labelledby="admin-promotion-history">
            <table className="admin-table" aria-labelledby="admin-promotion-history">
              <thead><tr><th scope="col">Дата</th><th scope="col">Описание</th><th scope="col" className="is-number">Сумма</th></tr></thead>
              <tbody>
                {entries.map(entry => (
                  <tr key={entry.id}>
                    <td><time dateTime={entry.created_at}>{date.format(new Date(entry.created_at))}</time></td>
                    <td>{entry.description}</td>
                    <td className="is-number">{promotionMoney(entry.amount_kopecks)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="admin-muted">Расходов пока нет</p>)}
        {older?.error && <p className="admin-error" role="alert">{older.error}</p>}
        {nextBeforeId !== null && <div>
          <button type="button" className="admin-button" disabled={older?.loading} onClick={() => void loadMore()}>{older?.loading ? "Загрузка…" : "Показать ещё"}</button>
        </div>}
      </section>
    </dialog>
  )
}
