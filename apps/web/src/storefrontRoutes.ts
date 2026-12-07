export function storefrontProductPath(offerId: string) {
  const segment = encodeURIComponent(offerId)
  // Browsers normalize dot-only path segments, even when the dots are escaped.
  return offerId === "." || offerId === ".." ? `/product?offer_id=${segment}` : `/product/${segment}`
}

export function storefrontProductOfferId(pathname: string, search = "") {
  if (pathname === "/product") {
    const offerId = new URLSearchParams(search).get("offer_id")
    return offerId === "." || offerId === ".." ? offerId : null
  }
  const encoded = /^\/product\/([^/]+)$/.exec(pathname)?.[1]
  if (!encoded) return null
  try {
    return decodeURIComponent(encoded)
  } catch {
    return null
  }
}

export function storefrontCategoryPath(category: string) {
  return category === "all" ? "/catalog" : `/catalog?category=${encodeURIComponent(category)}`
}
