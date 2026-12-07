import { useCallback, useEffect, useRef } from "react"
import type { CatalogProduct } from "./api"
import type { useAnalyticsConsent } from "./storefrontAnalytics"

const counterId = 114907477
const tagUrl = `https://mc.yandex.ru/metrika/tag.js?id=${counterId}`
type CounterCommand = [id: number, action: string, ...args: unknown[]]
type Metrika = (...args: CounterCommand) => void
const metrikaWindow = window as Window & { ym?: Metrika; dataLayer?: unknown[] }
let tagLoaded: Promise<void> | undefined

type EcommerceAction = "impressions" | "click" | "detail" | "add" | "remove"
type EcommerceItem = { product: CatalogProduct; quantity?: number; list?: string; position?: number }
export type TrackEcommerce = (action: EcommerceAction, items: readonly EcommerceItem[]) => void

function ecommerceEvent(action: EcommerceAction, items: readonly EcommerceItem[]) {
  const products = items.map(({ product, quantity, list, position }) => ({
    id: product.offer_id,
    name: product.title,
    price: product.price_kopecks / 100,
    category: product.category || undefined,
    variant: product.color || undefined,
    quantity,
    list,
    position,
  }))
  return { ecommerce: { currencyCode: "RUB", [action]: action === "impressions" ? products : { products } } }
}

function loadTag() {
  if (!tagLoaded) {
    tagLoaded = new Promise<void>((resolve, reject) => {
      const calls: CounterCommand[] = []
      metrikaWindow.ym ??= Object.assign((...args: CounterCommand) => calls.push(args), { a: calls, l: Date.now() })
      const script = document.createElement("script")
      script.async = true
      script.src = tagUrl
      script.onload = () => resolve()
      script.onerror = () => {
        script.remove()
        reject(new Error("Yandex Metrika tag unavailable"))
      }
      document.head.append(script)
    }).catch((error: unknown) => {
      tagLoaded = undefined
      throw error
    })
  }
  return tagLoaded
}

function pageUrl(route: string) {
  const url = new URL(route, window.location.origin)
  for (const name of new Set(url.searchParams.keys())) {
    if (!/^utm_(source|medium|campaign|id|content|term)$/.test(name) &&
      !["yclid", "category", "offer_id", "mode"].includes(name)) url.searchParams.delete(name)
  }
  return url.href
}

export function useYandexMetrika({ consent, currentConsent }: ReturnType<typeof useAnalyticsConsent>, route: string | null) {
  const lastPage = useRef<string | null>(null)
  const pending = useRef<ReturnType<typeof ecommerceEvent>[]>([])
  const onStorefront = window.location.hostname === "elton-decor.ru"
  const active = consent === "granted" && onStorefront

  const trackEcommerce: TrackEcommerce = useCallback((action, items) => {
    if (!onStorefront || currentConsent.current !== "granted" || items.length === 0) return
    const event = ecommerceEvent(action, items)
    const currentPage = pageUrl(window.location.pathname + window.location.search)
    if (lastPage.current === currentPage && metrikaWindow.dataLayer) {
      metrikaWindow.dataLayer.push(event)
    } else if (pending.current.length < 100) {
      pending.current.push(event)
    }
  }, [currentConsent, onStorefront])

  useEffect(() => {
    if (!active) return
    return () => {
      if (lastPage.current) metrikaWindow.ym?.(counterId, "destruct")
      lastPage.current = null
      pending.current = []
    }
  }, [active])

  useEffect(() => {
    if (!active || route === null) return
    let cancelled = false
    void loadTag().then(() => {
      if (cancelled || currentConsent.current !== "granted") return
      const url = pageUrl(route)
      const previous = lastPage.current
      if (url === previous) return
      if (previous === null) {
        metrikaWindow.dataLayer ??= []
        metrikaWindow.ym?.(counterId, "init", {
          defer: true,
          ssr: true,
          webvisor: true,
          clickmap: true,
          ecommerce: "dataLayer",
          accurateTrackBounce: true,
          trackLinks: true,
        })
      }
      metrikaWindow.ym?.(counterId, "hit", url, { referer: previous ?? document.referrer, title: document.title })
      lastPage.current = url
      for (const event of pending.current.splice(0)) metrikaWindow.dataLayer?.push(event)
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [active, currentConsent, route])

  return trackEcommerce
}
