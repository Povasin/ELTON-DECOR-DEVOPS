import type { Plugin } from "vite"
import { buyerSelectionQuestions } from "./buyerSelectionQuestions"
import type { BuyerAnswerPart } from "./buyerSelectionQuestions"
import { storeDecorGuide, storeEditorialNotes } from "./storeAboutEditorial"
import {
  serializeSearchData, staticSearchPages, storeCompanyName, storeEmail, storeLegalAddress, storeName, storefrontOrigin, storePhone, storeRegistrationCountry,
  storeTelephone, unavailableSeo,
} from "./storefrontSeo"
import type { SeoPage } from "./storefrontSeo"

const htmlEntities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }

function html(value: string) {
  return value.replace(/[&<>"']/gu, (character) => htmlEntities[character])
}

function pageLink(path: string) {
  return `<a href="${html(path)}">${html(staticSearchPages[path].heading)}</a>`
}

const primaryLinks = ["/", "/catalog", "/about", "/buyers", "/buyers/contacts"]
const categoryLinks = ["vases", "flowers", "arrangements", "art"].map((slug) => `/catalog?category=${slug}`)
const buyerLinks = ["delivery", "payment", "returns", "faq"].map((slug) => `/buyers/${slug}`)
const legalLinks = ["/offer", "/privacy", "/agreement"]

function navigation(label: string, paths: string[]) {
  const links = paths.map((path) => `<li>${pageLink(path)}</li>`).join("")
  return `<nav aria-label="${html(label)}"><ul>${links}</ul></nav>`
}

const navigationHeader = `<header>${navigation("Основная навигация", primaryLinks)}</header>`
const navigationFooter = `<footer>${navigation("Информация для покупателей", [...buyerLinks, ...legalLinks])}</footer>`
const previewStyle = "<style>@media (scripting: enabled) { #root > [data-search-preview] { display: none; } }</style>"

function inlineCopy(parts: readonly BuyerAnswerPart[]) {
  return parts.map((part) => typeof part === "string" ? html(part) : `<a href="${html(part.href)}">${html(part.label)}</a>`).join("")
}

function selectionQuestions() {
  return buyerSelectionQuestions.map(({ question, answer }) => `<details><summary>${html(question)}</summary><p>${inlineCopy(answer)}</p></details>`).join("")
}

function aboutEditorial() {
  return [storeDecorGuide, ...storeEditorialNotes].map(({ heading, body }) => `<section><h2>${html(heading)}</h2><p>${inlineCopy(body)}</p></section>`).join("")
}

function staticFallback(path: string, page: SeoPage) {
  const contactMarkup = path === "/buyers/contacts" ? `<address>Поддержка ELTON &amp; DECOR<br><a href="tel:${storeTelephone}">${storePhone}</a><br><a href="mailto:${storeEmail}">${storeEmail}</a></address><p>${html(storeCompanyName)}, ИНН 7604397930, КПП 760401001, ОГРН 1247600007126. Страна регистрации — ${html(storeRegistrationCountry)}. Юридический адрес — ${html(storeLegalAddress)}.</p>` : ""
  const categories = path === "/" || path.startsWith("/catalog") ? navigation("Категории товаров", categoryLinks) : ""
  const description = page.description ? `<p>${html(page.description)}</p>` : ""
  const questions = path === "/buyers/faq" ? selectionQuestions() : ""
  const editorial = path === "/about" ? aboutEditorial() : ""
  return `<div data-search-preview>${navigationHeader}<main><h1>${html(page.heading)}</h1>${description}${contactMarkup}${categories}${questions}${editorial}</main>${navigationFooter}</div>`
}

function staticHead(page: SeoPage) {
  const metadata = [
    page.description && `<meta name="description" content="${html(page.description)}">`,
    page.robots && `<meta name="robots" content="${page.robots}">`,
    page.canonical && `<link rel="canonical" href="${html(page.canonical)}">`,
    page.canonical && '<meta property="og:type" content="website">',
    page.canonical && `<meta property="og:title" content="${html(page.title)}">`,
    page.description && `<meta property="og:description" content="${html(page.description)}">`,
    page.canonical && `<meta property="og:url" content="${html(page.canonical)}">`,
    page.image && `<meta property="og:image" content="${html(page.image)}">`,
    page.structuredData && `<script type="application/ld+json" id="storefront-search-data">${serializeSearchData(page.structuredData)}</script>`,
    previewStyle,
  ].filter(Boolean).join("\n    ")
  return `<title>${html(page.title)}</title>\n    ${metadata}`
}

const productStart = `{{- $request := .OriginalReq -}}
{{- $encoded := $request.URL.EscapedPath -}}
{{- $id := "" -}}
{{- if regexMatch "^/product/[^/]+/?$" $encoded -}}
  {{- $path := $request.URL.Path -}}
  {{- if hasSuffix "/" $encoded -}}{{- $path = trimSuffix "/" $path -}}{{- end -}}
  {{- $id = trimPrefix "/product/" $path -}}
{{- else if eq (trimSuffix "/" $encoded) "/product" -}}
  {{- $queryID := $request.URL.Query.Get "offer_id" -}}
  {{- if or (eq $queryID ".") (eq $queryID "..") -}}{{- $id = $queryID -}}{{- end -}}
{{- end -}}
{{- if not (regexMatch "(?s)^.{1,255}$" $id) -}}{{- httpError 404 -}}{{- end -}}
{{- $product := fromJson (b64dec (httpInclude (printf "/api/search-product?offer_id=%s" (urlquery $id)))) -}}
{{- if eq (int $product.status) 404 -}}{{- httpError 404 -}}{{- end -}}
{{- if ne (int $product.status) 200 -}}{{- httpError 503 -}}{{- end -}}
{{- $origin := "${storefrontOrigin}" -}}
{{- $brand := "${storeName}" -}}
{{- $url := print $origin $product.product_path -}}
{{- $title := printf "%s | %s" $product.title $brand -}}
{{- $description := $product.description -}}
{{- if not $description -}}{{- $description = $product.title -}}{{- end -}}
{{- $short := printf "Артикул %s. %s" $product.offer_id $description -}}
{{- if $product.distinguish -}}
  {{- $title = printf "%s — арт. %s | %s" $product.title $product.offer_id $brand -}}
{{- end -}}
{{- if not (regexMatch "^.{0,165}$" $short) -}}
  {{- $prefix := regexFind "^.{130,162} " $short -}}
  {{- if not $prefix -}}{{- $prefix = regexFind "^.{162}" $short -}}{{- end -}}
  {{- $short = print (trim $prefix) "…" -}}
{{- end -}}
{{- $price := printf "%.2f" (divf $product.price_kopecks 100) -}}
{{- $availability := ternary "https://schema.org/InStock" "https://schema.org/OutOfStock" $product.in_stock -}}
{{- $crumbs := list (dict "@type" "ListItem" "position" 1 "name" "Главная" "item" (print $origin "/")) (dict "@type" "ListItem" "position" 2 "name" "Каталог" "item" (print $origin "/catalog")) -}}
{{- $categories := dict ${categoryLinks.map((path) => `${JSON.stringify(path.split("=")[1])} ${JSON.stringify(staticSearchPages[path].heading)}`).join(" ")} -}}
{{- with get $categories $product.category -}}
  {{- $crumbs = append $crumbs (dict "@type" "ListItem" "position" 3 "name" . "item" (print $origin "/catalog?category=" $product.category)) -}}
{{- end -}}
{{- $crumbs = append $crumbs (dict "@type" "ListItem" "position" (add1 (len $crumbs)) "name" $product.title "item" $url) -}}
{{- $graph := list (dict "@type" "BreadcrumbList" "itemListElement" $crumbs) -}}
{{- if and $product.image_url (gt (int $product.price_kopecks) 0) -}}
  {{- $offer := dict "@type" "Offer" "url" $url "price" $price "priceCurrency" "RUB" "availability" $availability -}}
  {{- $graph = append $graph (dict "@type" "Product" "name" $product.title "sku" $product.offer_id "url" $url "description" $description "image" $product.image_url "brand" $brand "offers" $offer) -}}
{{- end -}}
`

const productHead = `<title>{{html $title}}</title>
    <meta name="description" content="{{html $short}}">
    <link rel="canonical" href="{{html $url}}">
    <meta property="og:type" content="website">
    <meta property="og:title" content="{{html $title}}">
    <meta property="og:description" content="{{html $short}}">
    <meta property="og:url" content="{{html $url}}">
    {{if $product.image_url}}<meta property="og:image" content="{{html $product.image_url}}">{{end}}
    <script type="application/ld+json" id="storefront-search-data">{{toJson (dict "@context" "https://schema.org" "@graph" $graph)}}</script>
    ${previewStyle}`

const productFallback = `<div data-search-preview>${navigationHeader}<main><h1>{{html $product.title}}</h1>
      {{if $product.image_url}}<img width="320" src="{{html $product.image_url}}" alt="{{html $product.title}}">{{end}}
      <p>{{html $description}}</p>
      {{if gt (int $product.price_kopecks) 0}}<p>{{$price}} ₽ · {{if $product.in_stock}}В наличии{{else}}Нет в наличии{{end}}</p>{{end}}
      <p>${pageLink("/catalog")}</p>
    </main>${navigationFooter}</div>`

function fillShell(shell: string, head: string, body: string) {
  return shell.replace(/<title>[^<]*<\/title>/u, () => head).replace('<div id="root"></div>', () => `<div id="root">${body}</div>`)
}

export function publishStorefrontSearchPages(): Plugin {
  return {
    name: "elton-storefront-search-pages",
    apply: "build",
    generateBundle: {
      order: "post",
      handler(_, bundle) {
        const index = bundle["index.html"]
        if (index?.type !== "asset" || typeof index.source !== "string") this.error("The storefront HTML shell is missing")
        const shell = index.source
        for (const [path, metadata] of Object.entries(staticSearchPages)) {
          const target = path.replace("?category=", "/").replace(/\/$/u, "")
          this.emitFile({ type: "asset", fileName: `search-pages${target}/index.html`, source: fillShell(shell, staticHead(metadata), staticFallback(path, metadata)) })
        }
        const notFound = unavailableSeo("Товар не найден")
        this.emitFile({ type: "asset", fileName: "search-pages/product-not-found/index.html", source: fillShell(shell, staticHead(notFound), staticFallback("", notFound)) })
        const unavailable = unavailableSeo("Не удалось загрузить товар")
        this.emitFile({ type: "asset", fileName: "search-pages/product-unavailable/index.html", source: fillShell(shell, staticHead(unavailable), staticFallback("", unavailable)) })
        this.emitFile({ type: "asset", fileName: "search-pages/product/index.html", source: productStart + fillShell(shell, productHead, productFallback) })
      },
    },
  }
}
