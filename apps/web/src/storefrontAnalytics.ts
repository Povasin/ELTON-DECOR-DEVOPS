import { useCallback, useEffect, useRef, useState } from "react"

export type AnalyticsConsent = "granted" | "denied"
type Visit = { id: string; lastActivity: number; impressions: Set<string>; viewedProducts: Set<string> }
type AnalyticsEvent =
  | { kind: "visit_started" }
  | { kind: "product_impression" | "product_viewed" | "cart_added"; offer_id: string }

const consentKey = "elton-decor:analytics-consent-v2"
const previousConsentKey = "elton-decor:analytics-consent"
const visitKey = "elton-decor:analytics-visit"
const maxIdleMs = 30 * 60 * 1000
const visitIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function readConsent(): AnalyticsConsent | null {
  let previouslyDenied = false
  for (const storage of ["localStorage", "sessionStorage"] as const) {
    try {
      const saved = window[storage].getItem(consentKey)
      if (saved === "granted" || saved === "denied") return saved
      previouslyDenied ||= window[storage].getItem(previousConsentKey) === "denied"
    } catch {
      // Some browser settings restrict access to storage.
    }
  }
  return previouslyDenied ? "denied" : null
}

function readOfferIds(value: unknown): Set<string> {
  return new Set(Array.isArray(value) ? value.filter((offerId): offerId is string => typeof offerId === "string") : [])
}

function readVisit(): Visit | null {
  try {
    const data: unknown = JSON.parse(window.sessionStorage.getItem(visitKey) ?? "null")
    if (data && typeof data === "object" && "id" in data && "lastActivity" in data &&
      typeof data.id === "string" && visitIdPattern.test(data.id) &&
      typeof data.lastActivity === "number" && Number.isFinite(data.lastActivity)) {
      return {
        id: data.id,
        lastActivity: data.lastActivity,
        impressions: readOfferIds("impressions" in data ? data.impressions : undefined),
        viewedProducts: readOfferIds("viewedProducts" in data ? data.viewedProducts : undefined),
      }
    }
  } catch {
    // A visit can stay in memory if session storage is disabled.
  }
  return null
}

function forgetVisit() {
  try {
    window.sessionStorage.removeItem(visitKey)
  } catch {
    // The in-memory visit is cleared by the caller.
  }
}

function saveVisit(visit: Visit) {
  try {
    window.sessionStorage.setItem(visitKey, JSON.stringify({
      ...visit,
      impressions: [...visit.impressions],
      viewedProducts: [...visit.viewedProducts],
    }))
  } catch {
    // The in-memory visit remains valid while the storefront is open.
  }
}

function sendEvent(visitId: string, event: AnalyticsEvent) {
  const eventId = window.crypto?.randomUUID?.()
  if (!eventId) return
  void fetch("/api/analytics/events", {
    method: "POST",
    mode: "same-origin",
    credentials: "omit",
    referrer: "",
    // Keep Origin available for the API's same-origin check.
    referrerPolicy: "strict-origin",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event_id: eventId, visit_id: visitId, ...event }),
  }).catch(() => undefined)
}

export function useAnalyticsConsent() {
  const [consent, setConsent] = useState(readConsent)
  const currentConsent = useRef(consent)

  const applyConsent = useCallback((choice: AnalyticsConsent | null) => {
    currentConsent.current = choice
    if (choice !== "granted") forgetVisit()
    setConsent(choice)
  }, [])

  useEffect(() => {
    if (currentConsent.current !== "granted") forgetVisit()
    function syncConsent(event: StorageEvent) {
      if (event.key === consentKey || event.key === null) applyConsent(readConsent())
    }
    window.addEventListener("storage", syncConsent)
    return () => window.removeEventListener("storage", syncConsent)
  }, [applyConsent])

  function chooseConsent(choice: AnalyticsConsent) {
    applyConsent(choice)
    try {
      window.localStorage.setItem(consentKey, choice)
    } catch {
      try {
        window.sessionStorage.setItem(consentKey, choice)
      } catch {
        // The current page still respects the choice without browser storage.
      }
    }
  }

  return { consent, currentConsent, chooseConsent }
}

export function useStorefrontAnalytics({ consent, currentConsent }: ReturnType<typeof useAnalyticsConsent>, navigationKey: string, offerId?: string) {
  const visit = useRef<Visit | null | undefined>(undefined)

  const activeVisit = useCallback(() => {
    if (currentConsent.current !== "granted") return undefined
    const now = Date.now()
    const previous = visit.current === undefined ? readVisit() : visit.current
    const reusable = previous !== null && now >= previous.lastActivity && now - previous.lastActivity < maxIdleMs
    const id = reusable ? previous.id : window.crypto?.randomUUID?.()
    if (!id) return undefined
    const current: Visit = reusable ? { ...previous, lastActivity: now } : {
      id,
      lastActivity: now,
      impressions: new Set(),
      viewedProducts: new Set(),
    }
    visit.current = current
    saveVisit(current)
    if (!reusable) sendEvent(id, { kind: "visit_started" })
    return current
  }, [currentConsent])

  const trackProductImpression = useCallback((offerId: string) => {
    const current = visit.current
    if (currentConsent.current !== "granted" || !current || current.impressions.has(offerId)) return
    current.impressions.add(offerId)
    saveVisit(current)
    sendEvent(current.id, { kind: "product_impression", offer_id: offerId })
  }, [currentConsent])

  useEffect(() => {
    if (consent !== "granted") {
      visit.current = null
      return
    }
    const current = activeVisit()
    if (!current || !offerId || current.viewedProducts.has(offerId)) return
    current.viewedProducts.add(offerId)
    saveVisit(current)
    sendEvent(current.id, { kind: "product_viewed", offer_id: offerId })
  }, [activeVisit, consent, navigationKey, offerId])

  function trackCartAdd(offerIds: readonly string[]) {
    const current = activeVisit()
    if (current) {
      for (const offerId of offerIds) sendEvent(current.id, { kind: "cart_added", offer_id: offerId })
    }
  }

  return { trackCartAdd, trackProductImpression }
}
