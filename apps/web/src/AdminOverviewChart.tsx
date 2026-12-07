import { useEffect, useId, useRef, useState } from "react"
import type { KeyboardEvent, MouseEvent } from "react"
import type { AdminOverview } from "./api"

type Point = NonNullable<AdminOverview["profit_trend"]>[number]

const labels = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" })
const tickNumber = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 })
const currency = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", minimumFractionDigits: 0 })
const series = [
  { field: "site_kopecks", color: "--admin-site", dash: [] },
  { field: "ozon_kopecks", color: "--admin-ozon", dash: [5, 4] },
] as const
const plotLeft = 54
const plotRight = 16

const shortDate = (date: string) => labels.format(new Date(`${date}T12:00Z`))
const pointLabel = ({ from, to }: Point) => from === to ? shortDate(from) : `${shortDate(from)} – ${shortDate(to)}`
const formatMoney = (value: number | null) => value === null ? "—" : currency.format(value / 100)

function renderChart(canvas: HTMLCanvasElement, points: readonly Point[]) {
  const { width, height } = canvas.getBoundingClientRect()
  if (width <= 70 || height <= 42) return
  const context = canvas.getContext("2d")
  if (!context) return

  const ratio = window.devicePixelRatio || 1
  canvas.width = width * ratio
  canvas.height = height * ratio
  context.scale(ratio, ratio)

  const styles = getComputedStyle(canvas)
  const color = (name: string) => styles.getPropertyValue(name).trim()
  const values = points.flatMap(point => [point.site_kopecks, point.ozon_kopecks]).filter(value => value !== null)
  const max = Math.max(100, ...values)
  const min = Math.min(0, ...values)
  const left = plotLeft
  const right = width - plotRight
  const top = 12
  const bottom = height - 30
  const x = (index: number) => points.length === 1 ? (right + left) / 2 : left + index / (points.length - 1) * (right - left)
  const y = (value: number) => bottom - (value - min) / (max - min) * (bottom - top)

  context.font = "12px Segoe UI"
  context.fillStyle = color("--admin-muted")
  context.strokeStyle = color("--admin-line")
  for (let row = 0; row <= 4; row += 1) {
    const value = min + (max - min) * row / 4
    const rowY = y(value)
    context.beginPath()
    context.moveTo(left, rowY)
    context.lineTo(right, rowY)
    context.stroke()
    context.fillText(`${tickNumber.format(value / 100_000)} тыс.`, 0, rowY + 4)
  }
  const interval = Math.max(1, Math.ceil(points.length / (width > 550 ? 6 : 3)))
  for (let index = 0; index < points.length; index += interval) {
    const label = shortDate(points[index].from)
    const labelWidth = context.measureText(label).width
    context.fillText(label, Math.min(x(index) - labelWidth / 2, width - labelWidth), height - 5)
  }

  for (const { field, color: lineColor, dash } of series) {
    context.fillStyle = context.strokeStyle = color(lineColor)
    context.lineWidth = field === "site_kopecks" ? 2 : 1.5
    context.setLineDash([...dash])
    const path = new Path2D()
    let previous: { x: number; y: number } | null = null
    points.forEach((point, index) => {
      const value = point[field]
      if (value === null) {
        previous = null
        return
      }
      const current = { x: x(index), y: y(value) }
      if (previous) {
        const middle = (previous.x + current.x) / 2
        path.bezierCurveTo(middle, previous.y, middle, current.y, current.x, current.y)
      } else {
        path.moveTo(current.x, current.y)
        if (points[index + 1]?.[field] == null) {
          context.save()
          context.translate(current.x, current.y)
          context.fillRect(-2, -2, 4, 4)
          context.restore()
        }
      }
      previous = current
    })
    if (field === "site_kopecks" && points.length > 1 && points.every(point => point.site_kopecks !== null)) {
      const area = new Path2D(path)
      area.lineTo(x(points.length - 1), y(0))
      area.lineTo(x(0), y(0))
      area.closePath()
      const gradient = context.createLinearGradient(0, top, 0, bottom)
      gradient.addColorStop(0, color("--admin-chart-fill"))
      gradient.addColorStop(1, color("--admin-chart-clear"))
      context.fillStyle = gradient
      context.fill(area)
    }
    context.stroke(path)
  }
}

export function AdminOverviewChart({ trend }: { trend: AdminOverview["profit_trend"] }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const tooltipId = useId()
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const hasSite = trend.some(point => point.site_kopecks !== null)
  const hasOzon = trend.some(point => point.ozon_kopecks !== null)
  const hasData = hasSite || hasOzon

  useEffect(() => {
    const element = canvas.current
    if (!element || !hasData) return
    const draw = () => renderChart(element, trend)
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(element)
    return () => observer.disconnect()
  }, [trend, hasData])

  if (!hasData) return <p className="admin-chart admin-overview-placeholder admin-muted">Нет данных о прибыли за выбранный период</p>

  function selectPoint(event: MouseEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const span = bounds.width - plotLeft - plotRight
    if (span <= 0) return
    const fraction = Math.min(1, Math.max(0, (event.clientX - bounds.left - plotLeft) / span))
    setActiveIndex(Math.round(fraction * (trend.length - 1)))
  }

  function moveSelection(event: KeyboardEvent<HTMLCanvasElement>) {
    const last = trend.length - 1
    switch (event.key) {
      case "Home": setActiveIndex(0); break
      case "End": setActiveIndex(last); break
      case "ArrowLeft": setActiveIndex(index => Math.max(0, (index ?? 1) - 1)); break
      case "ArrowRight": setActiveIndex(index => Math.min(last, (index ?? -1) + 1)); break
      case "Escape": setActiveIndex(null); break
      default: return
    }
    event.preventDefault()
  }

  const point = activeIndex === null ? null : trend[activeIndex]
  const fraction = trend.length === 1 ? 0.5 : (activeIndex ?? 0) / (trend.length - 1)
  const pointX = `calc(${fraction * 100}% + ${plotLeft - fraction * (plotLeft + plotRight)}px)`

  let coverage = ""
  if (!hasSite) coverage = "Данные только по Ozon"
  else if (!hasOzon) coverage = "Данные только по сайту"
  else if (trend.some(point => point.site_kopecks === null || point.ozon_kopecks === null)) coverage = "Данные неполные"

  return (
    <>
      {coverage && <p className="admin-muted">{coverage}</p>}
      <div className="admin-chart-interaction">
        <canvas
          className="admin-chart"
          ref={canvas}
          tabIndex={0}
          role="img"
          aria-label="Динамика прибыли по датам"
          aria-describedby={point ? tooltipId : undefined}
          onPointerMove={event => { if (event.pointerType !== "touch") selectPoint(event) }}
          onPointerLeave={event => { if (event.pointerType !== "touch") setActiveIndex(null) }}
          onClick={selectPoint}
          onFocus={() => setActiveIndex(index => index ?? 0)}
          onBlur={() => setActiveIndex(null)}
          onKeyDown={moveSelection}
        />
        {point && <span className="admin-chart-guide" style={{ left: pointX }} aria-hidden="true" />}
        <div aria-live="polite">
          {point && (
            <div className="admin-chart-tooltip" id={tooltipId} role="tooltip" style={{ left: `clamp(0px, calc(${pointX} - 80px), calc(100% - 160px))` }}>
              <strong>{pointLabel(point)}</strong>
              <dl><dt>Сайт</dt><dd>{formatMoney(point.site_kopecks)}</dd><dt>Ozon</dt><dd>{formatMoney(point.ozon_kopecks)}</dd></dl>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
