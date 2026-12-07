export type Customer = {
  name: string
  email: string | null
  phone: string | null
  contact_phone: string | null
  avatar_url: string | null
  delivery_address: string | null
  pickup_point: PickupPoint | null
}
export type CustomerMode = "login" | "register"
export type CustomerOAuthProvider = "yandex" | "vk"
export type CustomerReturnPath = "/account" | "/checkout"
export type EmailCredentials = { mode: CustomerMode; email: string; password: string; name?: string }
export type CodeChallenge = { challenge_id: string; retry_after: number }
export type PickupPoint = { id: string; address: string; latitude: number; longitude: number }
export type PickupEstimateLine = { offer_id: string; quantity: number }
export type PickupEstimateRequest = {
  mode: "individual" | "order"
  lines: PickupEstimateLine[]
  pickup_point_id?: string
}
type PickupEstimate = {
  status: "ok" | "phone_required" | "pickup_required" | "unavailable"
  delivery_date: string | null
  items: { offer_id: string; delivery_date: string | null }[]
}

export class CustomerAuthError extends Error {
  constructor(readonly status: number, readonly retryAfter: number, readonly detail: string | null) {
    super("Не удалось выполнить запрос. Попробуйте ещё раз.")
  }
}

async function customerResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const retryAfter = Number(response.headers.get("Retry-After"))
    const data: unknown = await response.json().catch(() => null)
    const detail = data && typeof data === "object" && "detail" in data && typeof data.detail === "string" ? data.detail : null
    throw new CustomerAuthError(response.status, Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : 0, detail)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

async function customerRequest<T>(path: string, method: "GET" | "POST" | "PUT", body?: unknown, signal?: AbortSignal): Promise<T> {
  return customerResponse<T>(await fetch(`/api/customer${path}`, {
    method,
    cache: "no-store",
    signal,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  }))
}

export function getCustomerSession(signal?: AbortSignal) {
  return customerRequest<{ customer: Customer | null; oauth_providers: CustomerOAuthProvider[] }>("/auth/session", "GET", undefined, signal)
}

export function startCustomerEmail(data: EmailCredentials, signal: AbortSignal) {
  return customerRequest<CodeChallenge>("/auth/email/start", "POST", data, signal)
}

export function verifyCustomerEmail(challenge_id: string, code: string, signal: AbortSignal) {
  return customerRequest<{ phone_required: false }>("/auth/email/verify", "POST", { challenge_id, code }, signal)
}

export async function beginCustomerOAuth(provider: CustomerOAuthProvider, return_to: CustomerReturnPath, signal: AbortSignal) {
  const { authorization_url } = await customerRequest<{ authorization_url: string }>(`/auth/oauth/${provider}/start`, "POST", { return_to }, signal)
  const authorization = new URL(authorization_url)
  const expectedOrigin = provider === "yandex" ? "https://oauth.yandex.ru" : "https://id.vk.ru"
  if (authorization.origin !== expectedOrigin || authorization.username || authorization.password) throw new Error("Недоступна страница входа")
  return authorization.href
}

export function getCheckoutPickupPoints(lat: number, lon: number, radius: number, signal: AbortSignal) {
  const query = new URLSearchParams({ lat: String(lat), lon: String(lon), radius_km: String(radius) })
  return customerRequest<{ points: PickupPoint[] }>(`/checkout/pickup-points?${query}`, "GET", undefined, signal)
}

export function getPickupEstimate(data: PickupEstimateRequest, signal: AbortSignal) {
  return customerRequest<PickupEstimate>("/checkout/pickup-estimates", "POST", data, signal)
}

export function getCheckoutAddressSuggestions(address: string, signal: AbortSignal) {
  const query = new URLSearchParams({ q: address })
  return customerRequest<{ suggestions: string[] }>(`/checkout/address-suggestions?${query}`, "GET", undefined, signal)
}

export function logoutCustomer(signal: AbortSignal) {
  return customerRequest<void>("/auth/logout", "POST", undefined, signal)
}

export function updateCustomerProfile(details: { name: string; contact_phone?: string | null; pickup_point_id?: string }, signal: AbortSignal) {
  return customerRequest<Customer>("/profile/details", "PUT", details, signal)
}

export async function uploadCustomerPhoto(photo: File, signal: AbortSignal) {
  return customerResponse<Customer>(await fetch("/api/customer/profile/photo", {
    method: "PUT",
    headers: { "Content-Type": photo.type },
    body: photo,
    cache: "no-store",
    signal,
  }))
}
