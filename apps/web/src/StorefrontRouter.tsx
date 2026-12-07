import { Navigate, useLocation } from "react-router"
import { CatalogPage } from "./CatalogPage"
import { CustomerLoginPage } from "./CustomerLoginPage"
import { CustomerSession } from "./CustomerSession"
import { useAnalyticsConsent } from "./storefrontAnalytics"
import { storefrontProductPath } from "./storefrontRoutes"
import { routeSeo } from "./storefrontSeo"
import { useStorefrontSeo } from "./useStorefrontSeo"
import { useYandexMetrika } from "./yandexMetrika"

const informationPages: ReadonlyMap<string, string> = new Map([
  ["about.html", "/about"],
  ["buyers.html", "/buyers"],
  ["privacy.html", "/privacy"],
  ["agreement.html", "/agreement"],
])
const categories = new Set(["vases", "flowers", "arrangements", "art"])
const buyerSections = new Set(["delivery", "payment", "returns", "faq", "contacts"])
const privacySections = new Set(["general", "definitions", "operator", "users", "principles", "grounds", "data", "processing", "security", "contacts"])
const agreementSections = new Map([
  ["consumer-terms", "individuals"],
  ["business-terms", "business"],
  ["consumer-returns", "returns"],
])

function legacyDestination(pathname: string, search: string, hash: string) {
  const filename = pathname.startsWith("/info/") ? pathname.slice(6) : pathname.slice(1)
  const page = informationPages.get(filename) ?? (pathname === "/index.html" ? "/" : pathname)
  if (!hash) return page === pathname ? null : { pathname: page, search }

  const fragment = hash.slice(1)
  if (page === "/" || page === "/catalog" || page === "/catalog/") {
    if (fragment === "top") return { pathname: "/", search }
    if (fragment === "catalog") return { pathname: "/catalog", search }
    if (fragment === "cart") return { pathname: "/cart", search }
    if (fragment === "checkout") return { pathname: "/checkout", search }
    if (fragment.startsWith("product/")) {
      try {
        const offer = decodeURIComponent(fragment.slice("product/".length))
        if (offer) {
          const [pathname, productQuery] = storefrontProductPath(offer).split("?")
          if (!productQuery) return { pathname, search }
          const query = new URLSearchParams(search)
          new URLSearchParams(productQuery).forEach((value, key) => query.set(key, value))
          return { pathname, search: `?${query}` }
        }
      } catch {
        return { pathname: "/catalog", search }
      }
    }
    if (fragment.startsWith("category-") && categories.has(fragment.slice(9))) {
      const query = new URLSearchParams(search)
      query.set("category", fragment.slice(9))
      return { pathname: "/catalog", search: `?${query}` }
    }
  }
  if (page === "/buyers" && buyerSections.has(fragment)) return { pathname: `/buyers/${fragment}`, search }
  if (page === "/privacy" && privacySections.has(fragment)) return { pathname: `/privacy/${fragment}`, search }
  const agreement = agreementSections.get(fragment)
  if (page === "/agreement" && agreement) return { pathname: `/agreement/${agreement}`, search }
  return { pathname: page, search }
}

export function StorefrontRouter() {
  const { pathname, search, hash } = useLocation()
  const destination = legacyDestination(pathname, search, hash)
  const analytics = useAnalyticsConsent()
  const trackEcommerce = useYandexMetrika(analytics, destination ? null : pathname + search)
  const page = pathname.replace(/\/+$/, "")
  const login = page === "/login" || page === "/register"
  useStorefrontSeo(login && !destination ? routeSeo(page, search) : null)
  if (destination) return <Navigate to={destination} replace />
  const params = new URLSearchParams(search)
  const mode = page === "/register" || params.get("mode") === "register" ? "register" : "login"
  const returnTo = params.get("next") === "checkout" ? "/checkout" : "/account"
  return (
    <CustomerSession>
      {login ? <CustomerLoginPage key={pathname + search} mode={mode} returnTo={returnTo} oauthError={params.get("oauth_error")} /> : <CatalogPage analytics={analytics} trackEcommerce={trackEcommerce} />}
    </CustomerSession>
  )
}
