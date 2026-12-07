import { useLayoutEffect } from "react"
import { serializeSearchData } from "./storefrontSeo"
import type { SeoPage } from "./storefrontSeo"

function setMeta(attribute: "name" | "property", name: string, value: string | undefined) {
  const existing = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${name}"]`)
  if (!value) {
    existing?.remove()
    return
  }
  const element = existing ?? document.createElement("meta")
  element.setAttribute(attribute, name)
  element.content = value
  if (!existing) document.head.append(element)
}

export function useStorefrontSeo(page: SeoPage | null) {
  useLayoutEffect(() => {
    if (!page) return
    document.title = page.title
    setMeta("name", "description", page.description)
    setMeta("name", "robots", page.robots)
    setMeta("property", "og:type", page.canonical ? "website" : undefined)
    setMeta("property", "og:title", page.canonical ? page.title : undefined)
    setMeta("property", "og:description", page.description)
    setMeta("property", "og:url", page.canonical)
    setMeta("property", "og:image", page.image)

    const existing = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    if (page.canonical) {
      const link = existing ?? document.createElement("link")
      link.rel = "canonical"
      link.href = page.canonical
      if (!existing) document.head.append(link)
    } else {
      existing?.remove()
    }

    const existingSchema = document.head.querySelector<HTMLScriptElement>("#storefront-search-data")
    if (page.structuredData) {
      const schema = existingSchema ?? document.createElement("script")
      schema.id = "storefront-search-data"
      schema.type = "application/ld+json"
      schema.textContent = serializeSearchData(page.structuredData)
      if (!existingSchema) document.head.append(schema)
    } else {
      existingSchema?.remove()
    }
  }, [page])
}
