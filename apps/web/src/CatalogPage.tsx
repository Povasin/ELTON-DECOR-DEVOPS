import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { Link, Navigate, useLocation, useNavigate } from "react-router"
import { getCatalog } from "./api"
import type { CatalogProduct } from "./api"
import { CustomerAccountPage } from "./CustomerAccountPage"
import { StoreCatalog } from "./StoreCatalog"
import { StoreCheckoutPage } from "./StoreCheckoutPage"
import { StorefrontShell } from "./StorefrontShell"
import { StoreCart, StoreProductView } from "./StoreShopping"
import { useStorefrontAnalytics } from "./storefrontAnalytics"
import type { useAnalyticsConsent } from "./storefrontAnalytics"
import { storefrontCategoryPath, storefrontProductOfferId } from "./storefrontRoutes"
import { productSeo, routeSeo, unavailableSeo } from "./storefrontSeo"
import { useStorefrontSeo } from "./useStorefrontSeo"
import type { TrackEcommerce } from "./yandexMetrika"

const cartStorageKey = "elton-decor:cart"
const emptyProducts: CatalogProduct[] = []

const infoPath = /^\/(?:about|buyers(?:\/(?:delivery|payment|returns|faq|contacts))?|privacy(?:\/(?:general|definitions|operator|users|principles|grounds|data|processing|security|contacts))?|agreement(?:\/(?:individuals|business|returns))?|offer)$/

function readCart() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(cartStorageKey) ?? "[]")
    if (!Array.isArray(saved)) return new Map<string, number>()
    return new Map<string, number>(saved.filter((line): line is [string, number] =>
      Array.isArray(line) && typeof line[0] === "string" &&
      typeof line[1] === "number" && Number.isSafeInteger(line[1]) && line[1] > 0
    ))
  } catch {
    return new Map<string, number>()
  }
}

function stockLimit(product: CatalogProduct) {
  return product.in_stock ? Math.max(0, product.stock_fbo ?? 0) : 0
}

export function CatalogPage({ analytics, trackEcommerce }: { analytics: ReturnType<typeof useAnalyticsConsent>; trackEcommerce: TrackEcommerce }) {
  const { pathname: address, search: searchParams, key: locationKey, state } = useLocation()
  const navigate = useNavigate()
  const pathname = address.replace(/\/+$/, "") || "/"
  const isProduct = /^\/product(?:\/[^/]+)?$/.test(pathname)
  const view = pathname === "/checkout" ? "checkout" : pathname === "/account" ? "account" : pathname === "/cart" ? "cart" : isProduct ? "product" : infoPath.test(pathname) ? "info" : "catalog"
  const isCatalogRoute = pathname === "/catalog"
  const isKnown = isCatalogRoute || pathname === "/" || view !== "catalog"
  const category = isCatalogRoute ? new URLSearchParams(searchParams).get("category") ?? "all" : "all"
  const focusCatalog = state?.focusCatalog === true
  const scrollToCatalog = isCatalogRoute && state?.catalogAtTop !== true
  const [products, setProducts] = useState<CatalogProduct[] | null>(null)
  const [error, setError] = useState("")
  const [attempt, setAttempt] = useState(0)
  const [query, setQuery] = useState("")
  const [cart, setCart] = useState(readCart)
  const cartRef = useRef(cart)
  const previousProductGroup = useRef<string | null>(null)
  const [announcement, setAnnouncement] = useState("")

  useEffect(() => {
    const controller = new AbortController()
    void getCatalog(controller.signal)
      .then(setProducts)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Не удалось загрузить каталог.")
        }
      })
    return () => controller.abort()
  }, [attempt])

  useEffect(() => {
    try {
      localStorage.setItem(cartStorageKey, JSON.stringify([...cart]))
    } catch {
      // The current tab still has a working cart when storage is disabled.
    }
  }, [cart])

  const productsList = products ?? emptyProducts
  const requestedOffer = storefrontProductOfferId(pathname, searchParams)
  const selectedProduct = productsList.find((product) => product.offer_id === requestedOffer)
  const productPending = products === null && !error
  const seo = useMemo(() => {
    if (!isProduct) return routeSeo(pathname, searchParams)
    if (selectedProduct) return productSeo(selectedProduct, productsList)
    if (!requestedOffer || products !== null) return unavailableSeo("Товар не найден")
    if (error) return unavailableSeo("Не удалось загрузить товар")
    return null
  }, [isProduct, pathname, searchParams, selectedProduct, productsList, requestedOffer, products, error])
  useStorefrontSeo(seo)
  const { consent, chooseConsent } = analytics
  const { trackCartAdd, trackProductImpression } = useStorefrontAnalytics(analytics, address + searchParams, selectedProduct?.offer_id)
  const recordCatalogImpression = useCallback((offerId: string, position: number) => {
    trackProductImpression(offerId)
    const product = products?.find(item => item.offer_id === offerId)
    if (product) trackEcommerce("impressions", [{ product, list: "Каталог", position }])
  }, [products, trackEcommerce, trackProductImpression])

  useEffect(() => {
    if (consent === "granted" && selectedProduct) trackEcommerce("detail", [{ product: selectedProduct }])
  }, [consent, selectedProduct, trackEcommerce])
  const variantRoot = selectedProduct?.variant_root_offer_id ?? selectedProduct?.offer_id
  const variants = variantRoot === undefined ? [] : productsList.filter(
    (product) => (product.variant_root_offer_id ?? product.offer_id) === variantRoot,
  )
  const bundlePartner = productsList.find((product) => product.offer_id === selectedProduct?.bundle?.offer_id)
  const productGroup = view === "product" ? variantRoot ?? requestedOffer ?? pathname : null
  const lines = productsList.flatMap((product) => {
    const quantity = Math.min(cart.get(product.offer_id) ?? 0, stockLimit(product))
    return quantity > 0 ? [{ product, quantity }] : []
  })
  const cartQuantities = new Map(lines.map(({ product, quantity }) => [product.offer_id, quantity]))
  const cartCount = lines.reduce((total, line) => total + line.quantity, 0)

  useLayoutEffect(() => {
    if (scrollToCatalog) {
      const catalog = document.getElementById("catalog")
      if (focusCatalog) catalog?.focus({ preventScroll: true })
      catalog?.scrollIntoView()
    } else if (view !== "info" && (view !== "product" || previousProductGroup.current !== productGroup)) {
      window.scrollTo(0, 0)
    }
    previousProductGroup.current = productGroup
  }, [scrollToCatalog, focusCatalog, locationKey, view, productGroup])

  function search(next: string) {
    setQuery(next)
    if (isCatalogRoute) {
      document.getElementById("catalog")?.scrollIntoView()
    } else {
      void navigate("/catalog")
    }
  }

  function changeCategory(value: string) {
    const target = storefrontCategoryPath(value)
    if (pathname + searchParams !== target) void navigate(target)
  }

  function commitCart(updated: Map<string, number>) {
    cartRef.current = updated
    setCart(updated)
  }

  function changeQuantity(product: CatalogProduct, quantity: number) {
    const current = cartRef.current
    const stored = current.get(product.offer_id) ?? 0
    const limit = stockLimit(product)
    const previous = Math.min(stored, limit)
    // The controls express a step relative to the quantity shown in their render.
    const displayed = Math.min(cart.get(product.offer_id) ?? 0, limit)
    const next = quantity <= 0 ? 0 : Math.max(0, Math.min(previous + quantity - displayed, limit))
    if (next === stored) return

    const updated = new Map(current)
    if (next === 0) updated.delete(product.offer_id)
    else updated.set(product.offer_id, next)
    commitCart(updated)
    if (next > previous) {
      trackCartAdd([product.offer_id])
      trackEcommerce("add", [{ product, quantity: next - previous }])
    } else if (next < previous) {
      trackEcommerce("remove", [{ product, quantity: previous - next }])
    }
  }

  function addProduct(product: CatalogProduct) {
    const limit = stockLimit(product)
    const current = cartRef.current
    const previous = current.get(product.offer_id) ?? 0
    if (!limit || previous >= limit) {
      setAnnouncement("Доступное количество товара уже в корзине.")
      return
    }
    commitCart(new Map(current).set(product.offer_id, previous + 1))
    trackCartAdd([product.offer_id])
    trackEcommerce("add", [{ product, quantity: 1 }])
    setAnnouncement(`Товар «${product.title}» добавлен в корзину.`)
  }

  function addBundle(product: CatalogProduct, partner: CatalogProduct) {
    const items = [product, partner]
    const current = cartRef.current
    if (product.offer_id === partner.offer_id || items.some((item) => (current.get(item.offer_id) ?? 0) >= stockLimit(item))) {
      setAnnouncement("Комплект недоступен в этом количестве.")
      return
    }
    const updated = new Map(current)
    for (const item of items) updated.set(item.offer_id, (current.get(item.offer_id) ?? 0) + 1)
    commitCart(updated)
    trackCartAdd(items.map(item => item.offer_id))
    trackEcommerce("add", items.map(item => ({ product: item, quantity: 1 })))
    setAnnouncement("Оба товара добавлены в корзину.")
  }

  if (!isKnown) return <Navigate to="/" replace />

  return (
    <StorefrontShell view={view} productColor={selectedProduct?.color} cartCount={cartCount} products={productsList} onSearch={search} announcement={announcement}
      analyticsConsent={consent} onAnalyticsConsent={chooseConsent}>
      <StoreCatalog
        hidden={view !== "catalog"}
        products={products}
        error={error}
        onRetry={() => {
          setError("")
          setAttempt((value) => value + 1)
        }}
        query={query}
        onQueryChange={setQuery}
        category={category}
        onCategoryChange={changeCategory}
        onAdd={addProduct}
        onQuantity={changeQuantity}
        onProductImpression={consent === "granted" ? recordCatalogImpression : undefined}
        onProductClick={(product, position) => trackEcommerce("click", [{ product, list: "Каталог", position }])}
        cartQuantities={cartQuantities}
      />
      {view === "product" && (selectedProduct ? (
        <StoreProductView product={selectedProduct} variants={variants} bundlePartner={bundlePartner} catalog={productsList}
          cartQuantities={cartQuantities} onAdd={addProduct} onQuantity={changeQuantity} onAddBundle={addBundle} />
      ) : (
        <section className={productPending ? "catalog-empty frame product-pending" : "catalog-empty frame"} aria-live="polite">
          <h1>{error || (productPending ? "Загружаем товар…" : "Товар не найден")}</h1>
          <Link className="button button-outline" to="/catalog">Вернуться в каталог</Link>
        </section>
      ))}
      {view === "cart" && <StoreCart lines={lines} onQuantity={changeQuantity} />}
      {view === "checkout" && <StoreCheckoutPage lines={lines} catalogPending={products === null && !error} catalogError={Boolean(error)} />}
      {view === "account" && <CustomerAccountPage />}
    </StorefrontShell>
  )
}
