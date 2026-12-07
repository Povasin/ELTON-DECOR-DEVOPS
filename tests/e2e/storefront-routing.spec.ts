import { expect, test } from "@playwright/test"
import type { CatalogProduct } from "../../apps/web/src/api"

const offer = "ваза / 01%2F"
const productPath = `/product/${encodeURIComponent(offer)}`
const title = "Ваза для проверки ссылок"
const product: CatalogProduct = {
  offer_id: offer,
  title,
  price_kopecks: 159_000,
  description: "Демонстрационная ваза",
  category: "Вазы",
  color: "Белый",
  size: "20",
  material: "Керамика",
  images: [],
  videos: [],
  stock_fbo: 2,
  stock_checked_at: null,
  in_stock: true,
}
const categories = [
  { slug: "vases", name: "Вазы", title },
  { slug: "flowers", name: "Цветы", title: "Пион для проверки ссылок" },
  { slug: "arrangements", name: "Композиции", title: "Букет для проверки ссылок" },
  { slug: "art", name: "Картины", title: "Картина для проверки ссылок" },
]
const buyerSections = [
  ["delivery", "Доставка"],
  ["payment", "Оплата"],
  ["returns", "Отказ и возврат"],
  ["faq", "Частые вопросы"],
  ["contacts", "Контакты и реквизиты"],
]

test("витрина открывает постоянные ссылки и восстанавливает состояние при переходах и перезагрузке", async ({ page }) => {
  test.setTimeout(60_000)
  await page.route("**/api/products", route => route.fulfill({ json: [product, ...categories.slice(1).map(({ slug, name, title }) => ({
    ...product, offer_id: slug, category: name, title,
  }))] }))

  const favicon = "/assets/favicon.svg?v=2"
  const catalog = page.getByRole("region", { name: "Каталог", exact: true })
  const details = page.getByRole("region", { name: title, exact: true })
  const mainNavigation = page.getByRole("navigation", { name: "Основная навигация" })
  const heading = (name: string) => page.getByRole("heading", { name, exact: true })
  const catalogHeading = catalog.getByRole("heading", { name: "Каталог", exact: true })
  const cartWithOneProduct = page.getByRole("link", { name: "Количество товаров в корзине: 1", exact: true })

  async function checkRoute(path: string) {
    await expect(page).toHaveURL(path)
    await expect(mainNavigation).toBeVisible()
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", favicon)
    await expect(page.locator('a[href*="#"], a[href^="/info/"]')).toHaveCount(0)
  }

  await test.step("Главная, каталог, категории и корзина имеют свои URL", async () => {
    await page.goto("/")
    await checkRoute("/")
    await expect(heading("Декор")).toBeInViewport()
    await expect(page.getByRole("region", { name: "Согласие на аналитику" })).toBeVisible()
    const iconResponse = await page.request.get(favicon)
    await expect(iconResponse).toBeOK()
    expect(iconResponse.headers()["content-type"]).toContain("image/svg+xml")

    await page.getByRole("link", { name: "Корзина, пуста", exact: true }).click()
    await checkRoute("/cart")
    await expect(heading("Корзина пуста")).toBeVisible()
    await page.getByRole("link", { name: "Перейти в каталог", exact: true }).click()
    await checkRoute("/catalog")
    await expect(catalogHeading).toBeInViewport()

    for (const { slug, name, title: item } of categories) {
      await catalog.getByRole("button", { name, exact: true }).click()
      await checkRoute(`/catalog?category=${slug}`)
      await expect(catalog.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true")
      await expect(catalog.getByRole("link", { name: item, exact: true })).toBeVisible()
      const otherTitle = slug === "vases" ? categories[1].title : title
      await expect(catalog.getByRole("link", { name: otherTitle, exact: true })).toHaveCount(0)
    }
    await page.reload()
    await checkRoute("/catalog?category=art")
    await expect(catalog.getByRole("button", { name: "Картины", exact: true })).toHaveAttribute("aria-pressed", "true")

    await page.goBack()
    await checkRoute("/catalog?category=arrangements")
    await expect(catalog.getByRole("button", { name: "Композиции", exact: true })).toHaveAttribute("aria-pressed", "true")
  })

  await test.step("Поиск, карточка товара, корзина и согласие работают через общую шапку", async () => {
    await mainNavigation.getByRole("link", { name: "О магазине", exact: true }).click()
    await checkRoute("/about")
    await expect(heading("ELTON")).toBeVisible()
    await page.getByRole("button", { name: "Отклонить", exact: true }).click()

    await page.getByRole("button", { name: "Открыть поиск", exact: true }).click()
    await page.getByRole("searchbox", { name: "Поиск по каталогу", exact: true }).fill(title)
    await page.getByRole("link", { name: `Открыть товар: ${title}`, exact: true }).click()
    await checkRoute(productPath)
    await expect(details.getByRole("heading", { name: title, exact: true })).toBeVisible()
    await page.reload()
    await checkRoute(productPath)
    await expect(details.getByRole("heading", { name: title, exact: true })).toBeVisible()
    await expect(page.getByRole("region", { name: "Согласие на аналитику" })).toHaveCount(0)
    await details.getByRole("button", { name: `Добавить в корзину: ${title}`, exact: true }).click()

    await mainNavigation.getByRole("link", { name: "Покупателям", exact: true }).click()
    await checkRoute("/buyers")
    await expect(page.getByRole("heading", { name: "Покупателям", level: 1, exact: true })).toBeVisible()
    await cartWithOneProduct.click()
    await checkRoute("/cart")
    const cartItem = page.getByRole("region", { name: "Товары в корзине" }).getByRole("link", { name: title, exact: true })
    await expect(cartItem).toHaveAttribute("href", productPath)
    await page.reload()
    await expect(cartItem).toBeVisible()
    await page.getByRole("link", { name: "Назад в каталог", exact: true }).click()
    await checkRoute("/catalog")
    await expect(catalogHeading).toBeInViewport()
    await cartWithOneProduct.click()
    const brand = page.getByRole("link", { name: "ELTON & DECOR, каталог", exact: true })
    await expect(brand).toHaveAttribute("href", "/catalog")
    await brand.click()
    await checkRoute("/catalog")
    const scrollPosition = () => page.evaluate(() => window.scrollY)
    await expect.poll(scrollPosition).toBe(0)
    await expect(heading("Декор")).toBeInViewport()

    const catalogLink = mainNavigation.getByRole("link", { name: "Каталог", exact: true })
    for (const link of [catalogLink, brand]) {
      await page.getByRole("contentinfo").scrollIntoViewIfNeeded()
      await expect.poll(scrollPosition).toBeGreaterThan(0)
      await link.click()
      await checkRoute("/catalog")
      await expect.poll(scrollPosition).toBe(0)
    }
  })

  await test.step("Подразделы справки и соглашения прокручиваются при переходе и перезагрузке", async () => {
    await page.goto("/buyers")
    const buyerNavigation = page.getByRole("navigation", { name: "Разделы страницы" })
    for (const [slug, name] of buyerSections) {
      await buyerNavigation.getByRole("link", { name: slug === "returns" ? "Возврат" : name, exact: true }).click()
      await checkRoute(`/buyers/${slug}`)
      await expect(heading(name)).toBeInViewport()
    }
    await page.reload()
    await expect(heading("Контакты и реквизиты")).toBeInViewport()
    await page.goBack()
    await checkRoute("/buyers/faq")
    await expect(heading("Частые вопросы")).toBeInViewport()

    await page.goto("/privacy")
    await checkRoute("/privacy")
    await expect(heading("Политика обработки персональных данных")).toBeVisible()
    await page.goto("/agreement")
    await checkRoute("/agreement")
    await expect(heading("Пользовательское соглашение")).toBeVisible()
    await page.getByRole("link", { name: "для физических лиц", exact: true }).click()
    await checkRoute("/agreement/individuals")
    await expect(heading("Условия для физических лиц")).toBeInViewport()
    await page.goto("/agreement/business")
    await checkRoute("/agreement/business")
    await expect(heading("Условия для юридических лиц и ИП")).toBeInViewport()

    await page.getByRole("contentinfo").getByRole("link", { name: "Публичная оферта", exact: true }).click()
    await checkRoute("/offer")
    await expect(heading("Публичная оферта")).toBeInViewport()
    const offerDocument = page.getByRole("article", { name: "Условия розничной купли-продажи" })
    await expect(offerDocument).toContainText("ОГРН 1247600007126")
    await expect(offerDocument).toContainText("Страна регистрации — Россия")
    await expect(offerDocument).toContainText("Оформление заказов и онлайн-оплата на elton-decor.ru пока недоступны.")
    await page.reload()
    await checkRoute("/offer")
    await expect(offerDocument.getByRole("heading", { name: "Отмена и возврат" })).toBeVisible()
    await offerDocument.getByRole("link", { name: "политике обработки персональных данных" }).click()
    await checkRoute("/privacy")
  })

  await test.step("Старые сохранённые ссылки приводят на постоянные адреса", async () => {
    const legacyRoutes = [
      ["/#top", "/"],
      ["/#catalog", "/catalog"],
      ["/#cart", "/cart"],
      ["/#category-vases", "/catalog?category=vases"],
      [`/#product/${encodeURIComponent(offer)}`, productPath],
      ["/info/about.html", "/about"],
      ["/info/buyers.html", "/buyers"],
      ...buyerSections.map(([slug]) => [`/info/buyers.html#${slug}`, `/buyers/${slug}`]),
      ["/info/privacy.html", "/privacy"],
      ["/info/privacy.html#contacts", "/privacy/contacts"],
      ["/info/agreement.html", "/agreement"],
      ["/info/agreement.html#consumer-terms", "/agreement/individuals"],
      ["/info/agreement.html#business-terms", "/agreement/business"],
      ["/info/agreement.html#consumer-returns", "/agreement/returns"],
    ]
    for (const [legacy, canonical] of legacyRoutes) {
      await page.goto(legacy)
      await checkRoute(canonical)
    }
  })
})

test("выбор аналитики сохраняется после согласия, перезагрузки и открытия новой вкладки", async ({ page, context }) => {
  await context.route("**/api/analytics/events", route => route.fulfill({ status: 204 }))
  await page.goto("/catalog")
  const prompt = page.getByRole("region", { name: "Согласие на аналитику" })
  await expect(prompt).toBeInViewport()
  await expect(page.getByRole("contentinfo").getByRole("button", { name: "Настройки аналитики" })).toHaveCount(0)
  await page.goto("/agreement")
  await expect(prompt).toBeInViewport()
  await prompt.getByRole("button", { name: "Разрешить аналитику" }).click()
  await expect(prompt).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole("heading", { name: "Пользовательское соглашение", exact: true })).toBeVisible()
  await expect(prompt).toHaveCount(0)

  const returningPage = await context.newPage()
  await returningPage.goto("/catalog")
  await expect(returningPage.getByRole("region", { name: "Каталог", exact: true })).toBeVisible()
  await expect(returningPage.getByRole("region", { name: "Согласие на аналитику" })).toHaveCount(0)
  const footer = returningPage.getByRole("contentinfo")
  await expect(footer.getByRole("button", { name: "Настройки аналитики" })).toHaveCount(0)
  await footer.getByRole("link", { name: "Политика обработки персональных данных" }).click()
  const settings = returningPage.getByRole("button", { name: "Настройки аналитики", exact: true })
  await settings.click()
  const settingsPanel = returningPage.getByRole("region", { name: "Настройки аналитики" })
  await expect(settingsPanel).toBeVisible()
  await settingsPanel.getByRole("button", { name: "Отклонить" }).click()
  await expect(settings).toBeFocused()
  await returningPage.reload()
  await expect(returningPage.getByRole("region", { name: "Согласие на аналитику" })).toHaveCount(0)
  await expect(settingsPanel).toHaveCount(0)
  await expect(settings).toBeVisible()
})

test("Метрика ждёт согласия и получает события каталога, карточки и корзины", async ({ page, baseURL }) => {
  const origin = "https://elton-decor.ru"
  const commands: unknown[][] = []
  let downloads = 0
  await page.exposeFunction("recordMetrikaCommand", (...args: unknown[]) => { commands.push(args) })
  await page.route("https://mc.yandex.ru/**", async route => {
    downloads += 1
    expect(new URL(route.request().url()).searchParams.get("id")).toBe("114907477")
    await route.fulfill({ contentType: "application/javascript", body: "window.ym = window.recordMetrikaCommand" })
  })
  await page.route(`${origin}/**`, async route => {
    const url = new URL(route.request().url())
    if (url.pathname === "/api/analytics/events") return route.fulfill({ status: 204 })
    if (url.pathname === "/api/products") return route.fulfill({ json: [product] })
    if (url.pathname.endsWith("/reviews")) return route.fulfill({ json: { rating: null, review_count: 0, distribution: null, reviews: [] } })
    if (url.pathname === "/api/customer/auth/session") return route.fulfill({ json: { customer: null, oauth_providers: [] } })
    await route.fulfill({ response: await route.fetch({ url: new URL(url.pathname + url.search, baseURL).href }) })
  })
  await page.addInitScript(() => localStorage.setItem("elton-decor:analytics-consent", "granted"))
  await page.goto(`${origin}/catalog?utm_source=campaign&private=test`)
  const prompt = page.getByRole("region", { name: "Согласие на аналитику" })
  await expect(prompt).toBeVisible()
  expect(downloads).toBe(0)
  const ecommerce = () => page.evaluate(() => (window as Window & { dataLayer?: unknown[] }).dataLayer ?? [])
  expect(await ecommerce()).toEqual([])
  await prompt.getByRole("button", { name: "Разрешить аналитику" }).click()
  await expect.poll(() => commands.map(command => command[1])).toEqual(["init", "hit"])
  expect(commands.every(command => command[0] === 114907477)).toBe(true)
  expect(commands[0][2]).toMatchObject({ defer: true, webvisor: true, ecommerce: "dataLayer" })
  expect(commands[1][2]).toBe(`${origin}/catalog?utm_source=campaign`)

  const item = { id: offer, name: title, price: 1590, category: "Вазы", variant: "Белый" }
  const catalogCard = page.locator("#catalog-results").getByRole("article")
  await catalogCard.scrollIntoViewIfNeeded()
  await expect.poll(ecommerce).toContainEqual({ ecommerce: { currencyCode: "RUB", impressions: [{ ...item, list: "Каталог", position: 1 }] } })
  await catalogCard.getByRole("link", { name: title, exact: true }).click()
  await expect.poll(ecommerce).toEqual(expect.arrayContaining([
    { ecommerce: { currencyCode: "RUB", click: { products: [{ ...item, list: "Каталог", position: 1 }] } } },
    { ecommerce: { currencyCode: "RUB", detail: { products: [item] } } },
  ]))
  const details = page.getByRole("region", { name: title, exact: true })
  await details.getByRole("button", { name: "Добавить в корзину: " + title }).click()
  await details.getByRole("button", { name: /Увеличить количество/ }).click()
  await page.getByRole("link", { name: "Количество товаров в корзине: 2" }).click()
  await page.getByRole("button", { name: "Убрать из корзины: " + title }).click()
  const events = await ecommerce()
  expect(events.filter(event => Object.hasOwn((event as { ecommerce: object }).ecommerce, "add"))).toEqual([
    { ecommerce: { currencyCode: "RUB", add: { products: [{ ...item, quantity: 1 }] } } },
    { ecommerce: { currencyCode: "RUB", add: { products: [{ ...item, quantity: 1 }] } } },
  ])
  expect(events).toContainEqual({ ecommerce: { currencyCode: "RUB", remove: { products: [{ ...item, quantity: 2 }] } } })

  await page.getByRole("link", { name: "Войти", exact: true }).click()
  await expect.poll(() => commands.map(command => command[2]).at(-1)).toBe(`${origin}/login`)
  await expect(page.locator("main.ym-hide-content")).toBeVisible()
  await page.getByRole("link", { name: "ELTON & DECOR", exact: true }).click()
  await page.getByRole("contentinfo").getByRole("link", { name: "Политика обработки персональных данных" }).click()
  await expect.poll(() => commands.map(command => command[2]).at(-1)).toBe(`${origin}/privacy`)
  expect(downloads).toBe(1)

  await page.getByRole("button", { name: "Настройки аналитики", exact: true }).click()
  await page.getByRole("button", { name: "Отклонить" }).click()
  await expect.poll(() => commands.at(-1)?.[1]).toBe("destruct")
  const acceptedEvents = await ecommerce()
  await page.getByRole("contentinfo").getByRole("link", { name: "Публичная оферта", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Публичная оферта" })).toBeVisible()
  expect(commands.at(-1)?.[1]).toBe("destruct")
  expect(downloads).toBe(1)
  expect(await ecommerce()).toEqual(acceptedEvents)
})
