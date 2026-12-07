import { useEffect, useState } from "react"
import { getPickupEstimate } from "./customerAuthApi"
import type { PickupEstimateRequest } from "./customerAuthApi"

export const MAX_INDIVIDUAL_ESTIMATE_LINES = 12

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" })

export function formatPickupDeliveryDate(date: string | null | undefined) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const parsed = new Date(`${date}T00:00:00Z`)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? dateFormat.format(parsed) : null
}

type EstimateResult = Awaited<ReturnType<typeof getPickupEstimate>>

export function usePickupDeliveryEstimate({ mode, lines, contactPhone, pickupPointId, overridePickupPoint = false }: {
  mode: PickupEstimateRequest["mode"]
  lines: PickupEstimateRequest["lines"]
  contactPhone: string | null
  pickupPointId: string | null | undefined
  overridePickupPoint?: boolean
}) {
  const [last, setLast] = useState<{ key: string; result: EstimateResult | null } | null>(null)
  const limit = mode === "individual" ? MAX_INDIVIDUAL_ESTIMATE_LINES : 100
  const validLines = lines.length > 0 && lines.length <= limit && lines.every(({ quantity }) => Number.isInteger(quantity) && quantity > 0 && quantity <= 1000)
  const request = contactPhone && pickupPointId && validLines
    ? JSON.stringify({ mode, lines, ...(overridePickupPoint ? { pickup_point_id: pickupPointId } : {}) })
    : null
  const key = request && JSON.stringify([contactPhone, pickupPointId, request])

  useEffect(() => {
    if (!request || !key) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void getPickupEstimate(JSON.parse(request) as PickupEstimateRequest, controller.signal)
        .then(result => { if (!controller.signal.aborted) setLast({ key, result }) })
        .catch(() => { if (!controller.signal.aborted) setLast({ key, result: null }) })
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [key, request])

  return last?.key === key && last.result?.status === "ok" ? last.result : null
}
