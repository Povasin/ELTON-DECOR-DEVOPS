import { isMediaUrl } from "./api"
import type { CatalogProduct } from "./api"
import { storefrontCategoryPath, storefrontProductPath } from "./storefrontRoutes"

export const storefrontOrigin = "https://elton-decor.ru"
export const storeName = "ELTON & DECOR"
export const storePhone = "+7 910 814-88-22"
export const storeTelephone = "+79108148822"
export const storeEmail = "eltondecor09@gmail.com"
export const storeCompanyName = "Общество с ограниченной ответственностью «ЭЛЬТОН»"
export const storeRegistrationCountry = "Россия"
export const storeLegalAddress = `150001, ${storeRegistrationCountry}, Ярославская область, г. Ярославль, ул. 2-я Тарная, д. 2`

type Breadcrumb = { name: string; path: string }
export type SeoPage = {
  title: string
  heading: string
  description: string
  canonical?: string
  image?: string
  structuredData?: unknown
  robots?: "noindex, follow" | "noindex, nofollow"
}

const home = { name: "Главная", path: "/" }
const catalog = { name: "Каталог", path: "/catalog" }
const buyers = { name: "Покупателям", path: "/buyers" }

const organization = {
  "@type": "Organization",
  "@id": `${storefrontOrigin}/#organization`,
  name: storeName,
  legalName: storeCompanyName,
  taxID: "7604397930",
  url: storefrontOrigin + "/",
  logo: storefrontOrigin + "/assets/logo-mark.png",
  telephone: storeTelephone,
  email: storeEmail,
  address: {
    "@type": "PostalAddress",
    postalCode: "150001",
    addressCountry: "RU",
    addressRegion: "Ярославская область",
    addressLocality: "Ярославль",
    streetAddress: "ул. 2-я Тарная, д. 2",
  },
}

const website = { "@type": "WebSite", url: storefrontOrigin + "/", name: storeName, publisher: { "@id": organization["@id"] } }

function breadCrumbs(crumbs: Breadcrumb[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map(({ name, path }, index) => ({
      "@type": "ListItem", position: index + 1, name, item: storefrontOrigin + path,
    })),
  }
}

function graph(...nodes: object[]) {
  return { "@context": "https://schema.org", "@graph": nodes }
}

export const staticSearchPages: Record<string, SeoPage> = {}

function page(path: string, heading: string, title: string, description: string, parents = [home], nodes: object[] = []) {
  staticSearchPages[path] = {
    title: `${title} | ${storeName}`,
    heading,
    description,
    canonical: storefrontOrigin + path,
    image: storefrontOrigin + "/assets/hero.webp",
    structuredData: graph(...(parents.length ? [breadCrumbs([...parents, { name: heading, path }])] : []), ...nodes),
  }
}

page("/", storeName, "Вазы, искусственные цветы и декор для дома", "Керамические вазы, искусственные букеты, готовые композиции и модульные картины. Выберите декор для дома по цвету, материалу и размеру.", [], [organization, website])
page("/catalog", "Каталог", "Каталог декора для интерьера", "Сравните керамические вазы, искусственные цветы, композиции и картины. В карточках есть фотографии, размеры, цены и наличие.")
page("/catalog?category=vases", "Вазы", "Керамические и декоративные вазы", "Интерьерные вазы для цветов и сухоцветов. Сравните форму горлышка, высоту, оттенок и фактуру, чтобы выбрать вазу для своего букета.", [home, catalog])
page("/catalog?category=flowers", "Искусственные цветы", "Искусственные цветы и букеты для интерьера", "Искусственные розы и другие букеты для вазы. Смотрите длину стеблей, оттенки и фотографии, чтобы подобрать цветы к интерьеру.", [home, catalog])
page("/catalog?category=arrangements", "Цветочные композиции", "Готовые композиции из искусственных цветов", "Готовые композиции из искусственных цветов для стола, полки или тумбы. Сравните размер, оттенок, ёмкость и фотографии в карточках.", [home, catalog])
page("/catalog?category=art", "Картины", "Декоративные и модульные картины для дома", "Картины для оформления стен. Смотрите размеры и изображения отдельных модулей, чтобы подобрать композицию для гостиной или спальни.", [home, catalog])
page("/about", "О магазине", "О магазине декора", "ELTON & DECOR — керамические вазы, искусственные цветы и картины. Советы по выбору декора, витрины на Ozon и Wildberries, контакты и реквизиты продавца.", [home], [organization])
page("/buyers", "Покупателям", "Доставка, оплата и возврат", "Условия заказа и онлайн-оплаты, способы получения и расчёт даты доставки, правила возврата, ответы на вопросы и контакты поддержки.")
page("/buyers/delivery", "Доставка", "Доставка курьером и в пункты выдачи Ozon", "Как выбрать пункт выдачи Ozon, когда отображается ориентировочная дата и что будет известно о доставке перед оплатой после запуска заказов.", [home, buyers])
page("/buyers/payment", "Оплата", "Условия оплаты заказа", "Онлайн-оплата на сайте ELTON & DECOR пока недоступна. Планируемая оплата картой и через СБП, правила защиты данных и информация о чеках.", [home, buyers])
page("/buyers/returns", "Возврат", "Отказ от заказа и возврат товара", "Как оформить возврат, куда написать и что делать, если товар пришёл с недостатком. Контакты поддержки и ссылка на публичную оферту.", [home, buyers])
page("/buyers/faq", "Частые вопросы", "Как выбрать вазу, букет, композицию и картину", "Подберите вазу по горлышку, букет и композицию по размерам, триптих по ширине стены. Расчёты и примеры из каталога ELTON & DECOR, информация о заказах.", [home, buyers])
page("/buyers/contacts", "Контакты и реквизиты", "Контакты и реквизиты магазина", "Телефон и почта поддержки ELTON & DECOR, ИНН, ОГРН и юридический адрес продавца ООО «ЭЛЬТОН» в Ярославле.", [home, buyers], [organization])
page("/offer", "Публичная оферта", "Публичная оферта интернет-магазина", "Условия розничной продажи товаров ELTON & DECOR, порядок оформления заказа, оплаты, доставки и возврата, реквизиты продавца.")
page("/privacy", "Политика обработки персональных данных", "Политика обработки персональных данных", "Как ООО «ЭЛЬТОН» обрабатывает и защищает данные пользователей магазина, какие данные получает и как направить обращение оператору.")
page("/agreement", "Пользовательское соглашение", "Пользовательское соглашение", "Правила использования сайта ELTON & DECOR. Условия для покупателей и организаций, сведения о продавце и контакты по вопросам заказов.")

const privateHeadings: Record<string, string> = {
  "/cart": "Корзина", "/checkout": "Оформление заказа", "/account": "Личный кабинет",
  "/login": "Вход", "/register": "Регистрация",
}

export function unavailableSeo(heading: string, robots: SeoPage["robots"] = "noindex, follow"): SeoPage {
  return { title: `${heading} | ${storeName}`, heading, description: "", robots }
}

export function routeSeo(path: string, search: string) {
  if (path === "/catalog") return staticSearchPages[storefrontCategoryPath(new URLSearchParams(search).get("category") ?? "all")] ?? staticSearchPages[path]
  if (path === "/login" && new URLSearchParams(search).get("mode") === "register") return unavailableSeo("Регистрация", "noindex, nofollow")
  if (privateHeadings[path]) return unavailableSeo(privateHeadings[path], "noindex, nofollow")
  if (path.startsWith("/privacy/")) return staticSearchPages["/privacy"]
  if (path.startsWith("/agreement/")) return staticSearchPages["/agreement"]
  return staticSearchPages[path] ?? unavailableSeo("Страница не найдена")
}

const productCategories = [
  ["vases", "вазы"], ["flowers", "цветы"], ["arrangements", "композиции"], ["art", "картины"],
] as const

export function storefrontCategory(product: Pick<CatalogProduct, "category" | "title" | "description">) {
  const rawCategory = product.category.trim().toLocaleLowerCase("ru")
  const selected = productCategories.find(([id, name]) => id === rawCategory || name === rawCategory)
  if (selected) return selected[0]
  if (rawCategory) return ""
  const title = productSeoText(product.title).toLocaleLowerCase("ru")
  if (title.startsWith("ваза ")) return "vases"
  if (title.startsWith("картина ") || title.startsWith("модульная картина ")) return "art"
  if (title.startsWith("композиция ")) return "arrangements"
  if (title.startsWith("искусственные цветы")) {
    const introduction = productSeoText(product.description).slice(0, 240).toLocaleLowerCase("ru")
    return title.includes("горшке") || title.includes("композиция") || (introduction.includes("композици") && introduction.includes("горшк"))
      ? "arrangements" : "flowers"
  }
  if (title.startsWith("искусственные розы")) return "flowers"
  return ""
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

export function productSeoText(value: string) {
  return value.replace(/<[^>]*>/gu, " ")
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/gu, (_, entity: string) => entities[entity])
    .replace(/\s+/gu, " ").trim()
}

function shortDescription(description: string) {
  if (description.length <= 165) return description
  const breakAt = description.lastIndexOf(" ", 162)
  return description.slice(0, breakAt > 130 ? breakAt : 162).trimEnd() + "…"
}

export function productSeo(product: CatalogProduct, allProducts: readonly CatalogProduct[]): SeoPage {
  const name = productSeoText(product.title)
  const hasDuplicate = allProducts.some((other) => other.offer_id !== product.offer_id && productSeoText(other.title) === name)
  const heading = hasDuplicate ? `${name} — арт. ${product.offer_id}` : name
  const path = storefrontProductPath(product.offer_id)
  const url = storefrontOrigin + path
  const category = storefrontCategory(product)
  const categoryPage = category && staticSearchPages[storefrontCategoryPath(category)]
  const parents = categoryPage ? [home, catalog, { name: categoryPage.heading, path: storefrontCategoryPath(category) }] : [home, catalog]
  const actualDescription = productSeoText(product.description)
  const description = actualDescription || name
  const photo = [product.cover_image, ...product.images].find((item): item is string => !!item && isMediaUrl(item))
  const image = photo ? new URL(photo, storefrontOrigin).href : undefined
  const breadcrumbs = breadCrumbs([...parents, { name, path }])
  const structuredProduct = {
    "@type": "Product",
    name,
    sku: product.offer_id,
    url,
    description,
    image,
    brand: storeName,
    offers: { "@type": "Offer", url, price: (product.price_kopecks / 100).toFixed(2), priceCurrency: "RUB", availability: `https://schema.org/${product.in_stock ? "InStock" : "OutOfStock"}` },
  }
  return {
    title: `${heading} | ${storeName}`,
    heading,
    canonical: url,
    description: shortDescription(`Артикул ${product.offer_id}. ${description}`),
    image,
    structuredData: image && product.price_kopecks > 0 ? graph(breadcrumbs, structuredProduct) : graph(breadcrumbs),
  }
}

export function serializeSearchData(value: unknown) {
  return JSON.stringify(value).replaceAll("<", "\\u003c")
}
