import { useState } from "react"
import type { FormEvent } from "react"
import { Link, Outlet, useMatch } from "react-router"
import { useAdminSession } from "./AdminSession"
import "./admin-demo.css"

const ozonSections = [
  ["Воронка", "funnel"], ["Экономика", "economics"], ["Возвраты и отмены", "returns"], ["Товары", "catalog"],
] as const
const rangeLengths = { day: 1, week: 7, month: 30 }
type Preset = keyof typeof rangeLengths | "custom"
export type AdminDateRange = { from: string; to: string }
type Period = AdminDateRange & { preset: Preset }

const shortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" })
const fullDate = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" })
const reportDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric" })
const moscowDate = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit" })
const maximumReportDays = 92
const earliestReportDate = "2022-01-01"
const localGrafanaDashboard = "http://127.0.0.1:13000/d/elton-api"

function grafanaDashboardHref(hostname: string) {
  const isLocal = hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "127.0.0.1" || hostname === "[::1]"
  return isLocal ? localGrafanaDashboard : "/admin/grafana"
}

function localDateValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

function currentDate(isReport: boolean) {
  if (!isReport) return localDateValue(new Date())
  const parts = Object.fromEntries(moscowDate.formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

function currentRange(days: number, to: string) {
  const start = new Date(`${to}T00:00:00Z`)
  start.setUTCDate(start.getUTCDate() - days + 1)
  return { from: start.toISOString().slice(0, 10), to }
}

function reportPeriod(from: string, to: string, isReport: boolean) {
  const start = new Date(`${from}T00:00:00`)
  const end = new Date(`${to}T00:00:00`)
  if (isReport) return reportDate.formatRange(start, end)
  return from === to ? fullDate.format(end) : `${shortDate.format(start)} — ${fullDate.format(end)}`
}

function initialPeriod(isReport: boolean): Period {
  return { ...currentRange(rangeLengths.month, currentDate(isReport)), preset: "month" }
}

function AdminPeriod({ period, onChange, isReport }: {
  period: Period
  onChange: (period: Period) => void
  isReport: boolean
}) {
  const { preset, from, to } = period
  const today = currentDate(isReport)

  function changePeriod(next: Preset) {
    onChange({ ...(next === "custom" ? period : currentRange(rangeLengths[next], today)), preset: next })
  }

  function applyPeriod(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const from = String(values.get("from") ?? "")
    const to = String(values.get("to") ?? "")
    const end = form.elements.namedItem("to")
    if (!(end instanceof HTMLInputElement)) return
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1
    if (days < 1) end.setCustomValidity("Конец периода должен быть позже начала или совпадать с ним")
    else if (isReport && days > maximumReportDays) end.setCustomValidity(`Выберите период не длиннее ${maximumReportDays} дней`)
    if (form.reportValidity()) onChange({ from, to, preset: "custom" })
  }

  return (
    <form className={isReport ? "admin-period admin-overview-period" : "admin-period"} id="admin-period" aria-label="Период отчёта" onSubmit={applyPeriod}>
      <label className="admin-field">
        {isReport && (
          <span className="admin-period-icon" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="5" width="18" height="16" rx="3" />
              <path d="M8 3v4m8-4v4M3 10h18m-13 5h2m4 0h2" />
            </svg>
          </span>
        )}
        <span>Период</span>
        <select name="preset" value={preset} onChange={(event) => changePeriod(event.target.value as Preset)}>
          <option value="day">День</option>
          <option value="week">Неделя</option>
          <option value="month">Месяц</option>
          <option value="custom">Произвольный</option>
        </select>
      </label>
      {preset === "custom" && (
        <div className="admin-dates" onInput={(event) => {
          const field = event.currentTarget.querySelector<HTMLInputElement>('[name="to"]')
          field?.setCustomValidity("")
        }}>
          <label className="admin-field">С<input type="date" name="from" aria-label="Начальная дата" defaultValue={from} min={isReport ? earliestReportDate : undefined} max={isReport ? today : undefined} required /></label>
          <label className="admin-field">По<input type="date" name="to" aria-label="Конечная дата" defaultValue={to} min={isReport ? earliestReportDate : undefined} max={isReport ? today : undefined} required /></label>
          <button type="submit" className="admin-button">Применить</button>
        </div>
      )}
      <output id="admin-range" aria-live="polite">{reportPeriod(from, to, isReport)}</output>
    </form>
  )
}

export function AdminLayout() {
  const { signOut, signingOut, logoutError } = useAdminSession()
  const [reportRange, setReportRange] = useState(() => initialPeriod(true))
  const [productsPeriod, setProductsPeriod] = useState(() => initialPeriod(false))
  const isOverview = Boolean(useMatch("/admin/overview"))
  const isSiteFunnel = Boolean(useMatch("/admin/site/funnel"))
  const isSiteEconomics = Boolean(useMatch("/admin/site/economics"))
  const isSiteOrders = Boolean(useMatch("/admin/site/orders"))
  const ozonMatch = useMatch("/admin/ozon/*")
  const isOzon = Boolean(ozonMatch)
  const isSiteCatalog = Boolean(useMatch("/admin"))
  const isReport = isOverview || isOzon || isSiteFunnel || isSiteEconomics || isSiteOrders || isSiteCatalog
  const isEditing = useMatch("/admin/products/edit")
  const isCreating = useMatch("/admin/products/new")
  const ozonPath = ozonMatch?.params["*"]?.replace(/\/+$/, "").toLowerCase()
  const ozonSection = ozonSections.find(([, section]) => section === ozonPath) ?? ozonSections[0]
  const title = isOverview ? "Сводка продаж" : isOzon ? `Ozon / ${ozonSection[0]}` : isSiteFunnel ? "Сайт / Воронка" : isSiteEconomics ? "Сайт / Экономика" : isSiteOrders ? "Сайт / Заказы" : isEditing ? "Редактирование товара" : isCreating ? "Создание товара" : "Сайт / Товары"

  return (
    <div className="admin-shell">
      <a className="admin-skip" href="#admin-main">К содержанию</a>
      <aside className="admin-rail">
        <Link className="admin-brand" to="/admin/overview" aria-label="ELTON & DECOR, сводка">
          <img src="/assets/logo-mark.png" width="36" height="36" alt="" />
          <span>ELTON &amp; DECOR<small>Панель магазина</small></span>
        </Link>
        <nav className="admin-nav" aria-label="Разделы админки">
          <Link to="/admin/overview" data-nav="overview" aria-current={isOverview ? "page" : undefined}><span className="admin-nav-icon" aria-hidden="true">▦</span>Сводка</Link>
          <Link to="/admin/site/funnel" data-nav="site" aria-current={isOverview || isOzon ? undefined : "page"}><span className="admin-nav-icon" aria-hidden="true">◉</span>Сайт</Link>
          <Link to="/admin/ozon" data-nav="ozon" aria-current={isOzon ? "page" : undefined}><span className="admin-nav-icon" aria-hidden="true">◇</span>Ozon</Link>
          <a data-nav="social" role="link" aria-disabled="true"><span className="admin-nav-icon" aria-hidden="true">↗</span>Продвижение</a>
          <a href={grafanaDashboardHref(window.location.hostname)} target="_blank" rel="noopener noreferrer"><span className="admin-nav-icon" aria-hidden="true">↗</span>Grafana</a>
        </nav>
        <div className="admin-rail-footer">
          <a href="/">Открыть витрину <span aria-hidden="true">↗</span></a>
          <button type="button" onClick={() => void signOut()} disabled={signingOut} aria-busy={signingOut}>Выйти</button>
          {logoutError && <p className="admin-rail-error" role="alert">{logoutError}</p>}
        </div>
      </aside>

      <div className="admin-workspace">
        <main className={isOzon ? "admin-main is-ozon" : "admin-main"} id="admin-main" tabIndex={-1}>
          <header className="admin-header">
            <div>
              <h1 id="admin-title" tabIndex={-1}>{title}</h1>
              {isOverview && <p className="admin-context">Показатели сайта и Ozon за выбранный период</p>}
              {isOzon && <p className="admin-context">Данные Ozon за выбранный период</p>}
            </div>
            {!isEditing && !isCreating && <AdminPeriod key={isReport ? "report" : "products"} period={isReport ? reportRange : productsPeriod} onChange={isReport ? setReportRange : setProductsPeriod} isReport={isReport} />}
          </header>
          {!isOverview && (
            <nav id="admin-sections" className="admin-sections" aria-label="Подразделы">
              {isOzon ? ozonSections.map(([label, section]) => (
                <Link to={`/admin/ozon/${section}`} key={label} aria-current={section === ozonSection[1] ? "page" : undefined}>{label}</Link>
              )) : (
                <>
                  <Link to="/admin/site/funnel" aria-current={isSiteFunnel ? "page" : undefined}>Воронка</Link>
                  <Link to="/admin/site/economics" aria-current={isSiteEconomics ? "page" : undefined}>Экономика</Link>
                  <Link to="/admin/site/orders" aria-current={isSiteOrders ? "page" : undefined}>Заказы</Link>
                  <a role="link" aria-disabled="true">Возвраты</a>
                  <Link to="/admin" aria-current={isSiteCatalog || isEditing || isCreating ? "page" : undefined}>Товары</Link>
                </>
              )}
            </nav>
          )}
          <div id="admin-content"><Outlet context={reportRange} /></div>
        </main>
      </div>
    </div>
  )
}
