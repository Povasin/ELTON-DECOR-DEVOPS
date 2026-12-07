export type ProductSpecifications = {
  country?: string | null
  weight?: number | null
  units?: number | null
  warranty?: string | null
  production?: string | null
  placement?: string | null
  flower?: string | null
  plantType?: string | null
}

export type ProductBundle = {
  offer_id: string
  images: string[]
}

export type ProductContentBlockKind = "materials" | "instructions" | "bundle" | "gallery"

export type ProductContentBlock = {
  kind?: ProductContentBlockKind
  title: string
  description: string
  images: string[]
}

export type ProductInput = {
  offer_id: string
  sku?: string | null
  title: string
  price_kopecks: number
  old_price_kopecks?: number | null
  volume_ml?: number | null
  specifications?: ProductSpecifications
  description: string
  category: string
  color: string
  size: string
  material: string
  cover_image?: string | null
  images: string[]
  videos: string[]
  bundle?: ProductBundle | null
  content_blocks?: ProductContentBlock[]
}

export type VariantUpdate =
  | { link_variant_offer_id: string; unlink_variant_offer_id?: never }
  | { unlink_variant_offer_id: string; link_variant_offer_id?: never }
  | { link_variant_offer_id?: never; unlink_variant_offer_id?: never }

export type ProductUpdate = ProductInput & VariantUpdate

export type ImportedProduct = Pick<ProductInput, "offer_id" | "sku" | "title" | "description" | "images" | "videos"> & {
  stock_fbo: number | null
}

export type CatalogProduct = ProductInput & {
  stock_fbo: number | null
  stock_checked_at: string | null
  in_stock: boolean
  rating?: number
  review_count?: number
  variant_root_offer_id?: string | null
}

export type ProductReview = {
  id: string
  author_name?: string | null
  rating: number | null
  published_at: string | null
  text: string
  photos: string[]
  videos?: { thumbnail_url: string; source_url: string }[]
}

export type WildberriesReview = {
  review: ProductReview
  product_url: string
  video?: { source_url: string; thumbnail_url?: string | null } | null
}

export type ProductReviews = {
  rating: number | null
  review_count: number
  distribution: [number, number, number, number, number] | null
  reviews: ProductReview[]
  wildberries_reviews?: WildberriesReview[]
}

type UploadedMedia = { url: string; kind: "image" | "video" }

const errors: Record<number, string> = {
  401: "Сессия истекла. Войдите снова.",
  404: "Товар с таким артикулом не найден.",
  409: "Товар с таким артикулом уже опубликован.",
  413: "Файл слишком большой.",
  415: "Этот формат файла не поддерживается.",
  422: "Проверьте заполнение полей карточки.",
  502: "Ozon временно не отвечает. Повторите попытку позже.",
  503: "Сервис временно недоступен. Проверьте настройки сервера.",
}

export class ApiResponseError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function request<T>(path: string, init?: RequestInit, errorMessages?: Readonly<Record<number, string>>): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, { ...init, cache: "no-store" })
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error
    throw new Error("Не удалось подключиться к серверу. Проверьте соединение и повторите попытку.", { cause: error })
  }
  if (!response.ok) {
    if (response.status === 401 && path.startsWith("/api/admin/")) window.dispatchEvent(new Event("elton-admin-session-expired"))
    throw new ApiResponseError(errorMessages?.[response.status] ?? errors[response.status] ?? "Сервер не смог обработать запрос. Повторите попытку позже.", response.status)
  }
  return response.json() as Promise<T>
}

function adminHeaders(token: string) {
  return { "X-CSRF-Token": token }
}

export function importProduct(identifier: string, field: "offer_id" | "sku", token: string) {
  const query = new URLSearchParams({ [field]: identifier })
  return request<ImportedProduct>(`/api/admin/ozon/product?${query}`, { headers: adminHeaders(token) })
}

export function publishProduct(product: ProductInput, token: string) {
  return request<CatalogProduct>("/api/admin/products", {
    method: "POST",
    headers: { ...adminHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(product),
  })
}

export function updateProduct(product: ProductUpdate, token: string) {
  const query = new URLSearchParams({ offer_id: product.offer_id })
  return request<CatalogProduct>(`/api/admin/products?${query}`, {
    method: "PATCH",
    headers: { ...adminHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(product),
  })
}

export function uploadMedia(file: File, token: string) {
  const body = new FormData()
  body.set("file", file)
  return request<UploadedMedia>("/api/admin/media", { method: "POST", headers: adminHeaders(token), body })
}

export function getCatalog(signal?: AbortSignal) {
  return request<CatalogProduct[]>("/api/products", { signal })
}

export function getProductReviews(offerId: string, signal?: AbortSignal) {
  return request<ProductReviews>(`/api/products/${encodeURIComponent(offerId)}/reviews`, { signal })
}
export type AdminOverviewMetrics = {
  revenue_kopecks: number | null
  profit_kopecks: number | null
  cost_kopecks: number | null
  orders: number | null
  cancelled_orders: number | null
  delivered_units: number | null
  returned_units: number | null
  average_delivery_days: number | null
  late_delivery_percent: number | null
  unprofitable_products: number | null
  pending_returns: number | null
}

export type OverviewFinancialBreakdown = {
  returns_kopecks: number
  goods_cost_kopecks: number | null
  commission_kopecks: number
  logistics_kopecks: number
  acquiring_kopecks: number | null
  promotion_kopecks: number | null
  other_kopecks: number | null
}

type OzonFinancialBreakdown = OverviewFinancialBreakdown & {
  cpc_kopecks: number | null
  cpo_kopecks: number | null
  fbo_kopecks: number | null
}

export type AdminOverviewChannel = {
  status: "ready" | "partial" | "not_configured" | "unavailable"
  current: AdminOverviewMetrics
  previous: AdminOverviewMetrics
  fetched_at: string | null
  financial_breakdown: OverviewFinancialBreakdown | OzonFinancialBreakdown | null
}

export type AdminOverview = {
  from: string
  to: string
  site: AdminOverviewChannel
  ozon: AdminOverviewChannel
  leaders: Array<{ offer_id: string; sku: string | null; title: string; units: number | null; revenue_kopecks: number | null; image_url: string | null }>
  recent_orders: Array<{ id: string; channel: "site" | "ozon"; date: string; status: string; amount_kopecks: number | null }>
  profit_trend: Array<{ from: string; to: string; site_kopecks: number | null; ozon_kopecks: number | null }>
  locality: Array<{ cluster: string; local: number; total: number }> | null
}

export function getAdminOverview(from: string, to: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ from, to })
  return request<AdminOverview>(`/api/admin/overview?${query}`, { signal })
}

export type OzonAnalyticsTotals = {
  revenue_kopecks: number | null
  profit_kopecks: number | null
  cost_kopecks: number | null
}

export type OzonFunnelMetrics = {
  impressions: number | null
  views: number | null
  cart: number | null
  ordered: number | null
  delivered: number | null
}

export type OzonProductEconomics = {
  units: number | null
  goods_cost_kopecks: number | null
  commission_kopecks: number | null
  logistics_kopecks: number | null
  return_cost_kopecks: number | null
  cpc_kopecks: number | null
  cpo_kopecks: number | null
  fbo_kopecks: number | null
}

export type OzonAnalyticsProduct = {
  sku: string
  offer_id: string | null
  title: string
  image_url: string | null
  current: OzonAnalyticsTotals
  previous: OzonAnalyticsTotals
  funnel: OzonFunnelMetrics
  economics: OzonProductEconomics
}

export type OzonAnalyticsReport = {
  from: string
  to: string
  status: AdminOverviewChannel["status"]
  current: OzonAnalyticsTotals
  previous: OzonAnalyticsTotals
  financial_breakdown: OzonFinancialBreakdown | null
  funnel: OzonFunnelMetrics
  products: OzonAnalyticsProduct[]
}

export function getOzonAnalytics(from: string, to: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ from, to })
  return request<OzonAnalyticsReport>(`/api/admin/ozon/analytics?${query}`, { signal })
}

export type OzonReturn = {
  id: string
  kind: "return" | "cancellation"
  date: string
  order_number: string | null
  posting_number: string | null
  product_name: string | null
  sku: string | null
  reason: string | null
  quantity: number | null
  amount_kopecks: number | null
  status: string | null
}

export type OzonReturnsReport = {
  status: "ok" | "not_configured" | "unavailable"
  rows: OzonReturn[]
}

export function getOzonReturns(from: string, to: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ from, to })
  return request<OzonReturnsReport>(`/api/admin/ozon/returns?${query}`, { signal })
}

export type OzonCatalogRow = {
  sku: string
  offer_id: string
  title: string
  image_url: string | null
  price_kopecks: number | null
  stock_fbo: number | null
  impressions: number | null
  views: number | null
  cart: number | null
  ordered: number | null
}

export type OzonCatalogReport = {
  status: AdminOverviewChannel["status"]
  snapshot_at: string | null
  rows: OzonCatalogRow[]
}

export function getOzonCatalog(from: string, to: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ from, to })
  return request<OzonCatalogReport>(`/api/admin/ozon/catalog?${query}`, { signal })
}

export type SiteFunnelStage = {
  key: "visits" | "impressions" | "views" | "cart" | "checkout" | "paid" | "received"
  count: number | null
  visit_share: number | null
  conversion: number | null
}

export type SiteFunnelReport = {
  products: { offer_id: string; title: string }[]
  stages: SiteFunnelStage[]
}

export function getSiteFunnel(from: string, to: string, offerId: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ from, to })
  if (offerId) query.set("offer_id", offerId)
  return request<SiteFunnelReport>(`/api/admin/site/funnel?${query}`, { signal })
}

export type SitePromotionExpenseInput = {
  description: string
  amount_kopecks: number
  idempotency_key: string
}

export type SitePromotionExpense = {
  id: number
  description: string
  amount_kopecks: number
  created_at: string
}

export type SitePromotionReport = {
  total_kopecks: number
  products: { offer_id: string; title: string; images: string[]; promotion_kopecks: number }[]
  history: SitePromotionExpense[]
  next_before_id: number | null
}

const promotionExpensesPath = "/api/admin/site/promotion-expenses"

export function getSitePromotionReport(from: string, to: string, signal?: AbortSignal, beforeId?: number) {
  const query = new URLSearchParams({ from, to })
  if (beforeId !== undefined) query.set("before_id", String(beforeId))
  return request<SitePromotionReport>(`${promotionExpensesPath}?${query}`, { signal }, { 422: "Некорректный диапазон дат или страница истории." })
}

export function createSitePromotionExpense(expense: SitePromotionExpenseInput, token: string) {
  return request<SitePromotionExpense>(promotionExpensesPath, {
    method: "POST",
    headers: { ...adminHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify(expense),
  }, {
    403: "Нет доступа к сохранению расхода.",
    409: "Этот ключ записи уже использован для другого расхода. Повторите попытку.",
    422: "Проверьте описание и сумму расхода.",
  })
}

type SiteProductStats = {
  offer_id: string
  impressions: number
  views: number
  cart: number
  orders: number | null
}

export function getSiteProductStats(from: string, to: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ from, to })
  return request<{ rows: SiteProductStats[] }>(`/api/admin/site/product-stats?${query}`, { signal })
}

export function isMediaUrl(value: string) {
  if (/^\/media\/[\w-]+\.[a-z0-9]+$/i.test(value)) return true
  try {
    const url = new URL(value)
    return url.protocol === "https:" && !url.username && !url.password
  } catch {
    return false
  }
}
