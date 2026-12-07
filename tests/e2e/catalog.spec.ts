import { expect, test } from "@playwright/test"
import type { Locator, Page, Request } from "@playwright/test"
import type { CatalogProduct, ProductReviews } from "../../apps/web/src/api"

async function login(page: Page, suffix: string) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("WebAuthn.enable")
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
  } })
  await page.goto("/admin")
  await page.getByRole("button", { name: "Зарегистрировать ключ доступа" }).click()
  await page.getByLabel("Одноразовый код регистрации").fill("test-registration-token-0123456789-" + suffix)
  await page.getByRole("button", { name: "Зарегистрировать ключ", exact: true }).click()
  await expect(page.getByText("Ключ доступа зарегистрирован. Теперь можно войти.")).toBeVisible()
  await page.getByLabel("Email").fill("owner@example.test")
  await page.getByLabel("Пароль").fill("only-for-testing-password")
  await page.getByRole("button", { name: "Войти", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Сайт / Товары" })).toBeVisible()
}

const sku = "731234501"
const offer = "e2e-vase-101"
const title = "Керамическая ваза для витрины"
const description = "Эта ваза подходит для сухоцветов."
const blockTitle = "Ваза в интерьере"
const blockDescription = "Фотографии показывают форму вазы."
const instructionTitle = "Уход за вазой"
const instructionDescription = "Очищайте поверхность мягкой тканью."
const photo = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0BoAAAAASUVORK5CYII=",
  "base64",
)

async function addContentBlock(page: Page, type: string) {
  const content = page.getByRole("region", { name: "Дополнительные блоки", exact: true })
  await content.getByRole("button", { name: "Добавить блок", exact: true }).click()
  await content.getByRole("group", { name: "Тип блока", exact: true })
    .getByRole("button", { name: type, exact: true }).click()
}

async function expectSquare(tile: Locator) {
  await expect(tile).toBeVisible()
  await expect.poll(() => tile.evaluate(element => {
    const { width, height } = element.getBoundingClientRect()
    return Math.abs(width - height)
  })).toBeLessThanOrEqual(1)
}

async function expectCardFeedback(card: Locator, rating: string, count: string) {
  const score = card.locator(".product-feedback .product-rating")
  const reviews = card.locator(".product-feedback .product-review-count")
  await expect(score).toBeVisible()
  await expect(score).toHaveText(rating)
  await expect(reviews).toBeVisible()
  await expect(reviews).toHaveText(count)
}

async function expectPhotoAtColorBoundary(block: Locator, photoSelector: string, centered = false) {
  await expect(block.locator(photoSelector).first()).toBeVisible()
  await expect.poll(() => block.evaluate((section, { photoSelector, centered }) => {
    const sectionRect = section.getBoundingClientRect()
    const photoRect = section.querySelector(photoSelector)!.getBoundingClientRect()
    let splitFromEdge = sectionRect.width / 2
    if (!centered) {
      // Resolve the desktop gradient's CSS length against this section's width.
      const ruler = document.createElement("div")
      ruler.style.cssText = `position:absolute;visibility:hidden;width:${sectionRect.width}px;height:0;overflow:hidden`
      const stop = document.createElement("div")
      stop.style.width = "var(--detail-split)"
      ruler.append(stop)
      section.append(ruler)
      splitFromEdge = stop.getBoundingClientRect().width
      ruler.remove()
    }
    const boundary = section.getAttribute("data-accent-side") === "right"
      ? sectionRect.right - splitFromEdge : sectionRect.left + splitFromEdge
    return Math.abs(photoRect.left + photoRect.width / 2 - boundary)
  }, { photoSelector, centered })).toBeLessThanOrEqual(2)
}

test("администратор импортирует товар, а покупатель открывает его из каталога", async ({ page }) => {
  let coverUrl: string
  let galleryPhotoUrl: string
  await test.step("Импорт по SKU подставляет исходные данные и остаток FBO", async () => {
    await login(page, "catalog1")
    await expect(page.getByText("Товаров пока нет")).toBeVisible()
    await page.getByRole("link", { name: "Добавить товар" }).click()
    await page.getByLabel("Поиск товара по").selectOption("sku")
    const importForm = page.getByRole("form", { name: "Импорт из Ozon" })
    await importForm.getByLabel("SKU Ozon", { exact: true }).fill(sku)
    await page.getByRole("button", { name: "Загрузить из Ozon" }).click()
    await expect(page.getByLabel("Название", { exact: true })).toHaveValue("Ваза из Ozon")
    await expect(page.getByRole("textbox", { name: "Описание", exact: true })).toHaveValue("Описание из Ozon")
    const productForm = page.getByRole("form", { name: "Ваза из Ozon" })
    await expect(productForm.getByLabel("SKU Ozon", { exact: true })).toHaveValue(sku)
    await expect(page.getByText(`Артикул продавца ${offer} · Остаток FBO 5`)).toBeVisible()
  })

  await test.step("Карточка сохраняет данные магазина и загруженное фото", async () => {
    const productForm = page.locator(".admin-catalog-form")
    const titleField = productForm.getByLabel("Название", { exact: true })
    await titleField.click()
    await expect(titleField).toBeFocused()
    await expect(titleField).toHaveCSS("outline-style", "none")
    await titleField.press("Tab")
    const skuField = productForm.getByLabel("SKU Ozon", { exact: true })
    await expect(skuField).toBeFocused()
    await expect(skuField).toHaveCSS("outline-style", "solid")
    await titleField.fill(title)
    await page.getByRole("textbox", { name: "Описание", exact: true }).fill(description)
    await page.getByLabel("Цена сайта, ₽").fill("1590")
    await page.getByRole("combobox", { name: "Категория", exact: true }).selectOption("Вазы")
    await page.getByRole("combobox", { name: "Материал", exact: true }).selectOption("Керамика")
    await page.getByRole("combobox", { name: "Цвет", exact: true }).selectOption("Терракотовый")

    await page.getByLabel("Добавить фотографии").setInputFiles({ name: "vase.png", mimeType: "image/png", buffer: photo })
    await expect(page.getByText("1 из 20", { exact: true })).toBeVisible()
    const mainPhotos = page.getByRole("list", { name: "Фотографии товара", exact: true })
    const firstPhoto = mainPhotos.getByRole("button", { name: "Фото 1", exact: true })
    await expectSquare(firstPhoto)
    galleryPhotoUrl = (await firstPhoto.locator("img").getAttribute("src"))!
    await expectSquare(mainPhotos.getByRole("button", { name: "Добавить фото, ячейка 2", exact: true }))

    const cover = page.getByRole("region", { name: "Обложка в каталоге", exact: true })
    await cover.getByLabel("Загрузить обложку", { exact: true }).setInputFiles({
      name: "vase-cover.png", mimeType: "image/png", buffer: photo,
    })
    const coverImage = cover.locator("img")
    await expect(cover.getByRole("button", { name: "Убрать отдельную обложку", exact: true })).toBeVisible()
    await expect(coverImage).toHaveAttribute("src", /^\/media\/.*\.png$/)
    coverUrl = (await coverImage.getAttribute("src"))!
    expect(coverUrl).not.toBe(galleryPhotoUrl)
    await expect(firstPhoto.locator("img")).toHaveAttribute("src", galleryPhotoUrl)
    await expect(page.getByText("1 из 20", { exact: true })).toBeVisible()

    await addContentBlock(page, "Материалы и размеры")
    const blockEditor = page.getByRole("region", { name: "Блок 2 · Материалы и размеры", exact: true })
    await blockEditor.getByLabel("Заголовок блока").fill(blockTitle)
    await blockEditor.getByLabel("Описание блока").fill(blockDescription)
    await blockEditor.getByLabel("Добавить фотографии блока").setInputFiles([
      { name: "scale-first.png", mimeType: "image/png", buffer: photo },
      { name: "scale-second.png", mimeType: "image/png", buffer: photo },
    ])
    await expect(blockEditor.getByText("2 из 8", { exact: true })).toBeVisible()
    await expectSquare(blockEditor.getByRole("button", { name: "Фото 1", exact: true }))

    await page.getByRole("button", { name: "Сохранить товар" }).click()
    await expect(page.getByText("Товар сохранён.")).toBeVisible()
    await page.getByRole("link", { name: "К списку товаров" }).click()
    const row = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: title }) })
    await expect(row.getByRole("cell", { name: offer, exact: true })).toBeVisible()
    await expect(row.getByRole("cell", { name: "5", exact: true })).toBeVisible()
  })

  await test.step("Покупатель видит товар на витрине и открывает карточку", async () => {
    await page.goto("/catalog")
    const catalog = page.getByRole("region", { name: "Каталог", exact: true })
    const productLink = catalog.getByRole("link", { name: title, exact: true })
    await expect(productLink).toBeVisible()
    const card = catalog.locator(`article[data-impression-offer="${offer}"]`)
    await expect(card.locator(".product-image")).toHaveAttribute("src", coverUrl)
    await expectCardFeedback(card, "0", "0 отзывов")
    await productLink.click()
    await expect(page).toHaveURL(`/product/${offer}`)
    const details = page.getByRole("region", { name: title, exact: true })
    const heading = details.getByRole("heading", { name: title, exact: true })
    await expect(heading).toBeVisible()
    const ozonLink = heading.getByRole("link", { name: title })
    await expect(ozonLink).toHaveAttribute("href", `https://www.ozon.ru/product/${sku}/`)
    await expect(ozonLink).toHaveAttribute("target", "_blank")
    await expect(details.getByText(description, { exact: true })).toBeVisible()
    await expect(details.locator(".detail-color-value").first()).toHaveText("Терракотовый")
    await expect(details.getByText(/1\s590\s₽/)).toBeVisible()
    await expect(page.getByRole("button", { name: `Скопировать SKU Ozon ${sku}` })).toHaveText(sku)
    const uploadedPhoto = details.getByRole("img", { name: title, exact: true })
    await expect(uploadedPhoto).toHaveAttribute("src", galleryPhotoUrl)
    await expect(uploadedPhoto).toHaveJSProperty("naturalWidth", 1)
    const block = details.getByRole("region", { name: blockTitle, exact: true })
    await expect(block).toHaveAttribute("data-content-kind", "materials")
    await expect(block.locator(".detail-scale-kicker")).toHaveText("Материал и размеры")
    await expect(block.getByText(blockDescription, { exact: true })).toBeVisible()
    await expectPhotoAtColorBoundary(block, ".detail-content-image")
    const firstBlockPhoto = block.getByRole("img", { name: `${blockTitle} — фото 1` })
    const firstBlockPhotoUrl = await firstBlockPhoto.getAttribute("src")
    await expect(firstBlockPhoto).toHaveJSProperty("naturalWidth", 1)
    await expect(block.locator(".detail-gallery-controls")).toHaveCount(0)
    const blockPhotos = block.getByRole("group", { name: `Фотографии блока «${blockTitle}»` })
    await blockPhotos.press("ArrowRight")
    await expect.poll(() => blockPhotos.evaluate(gallery => gallery.scrollLeft)).toBeGreaterThan(0)
    const secondBlockPhoto = block.getByRole("img", { name: `${blockTitle} — фото 2` })
    await expect(secondBlockPhoto).toHaveAttribute("src", /^\/media\/.*\.png$/)
    await expect(secondBlockPhoto).not.toHaveAttribute("src", firstBlockPhotoUrl!)
    await expect(details.getByText("Для этого варианта пока нет отзывов.")).toBeVisible()
  })

  await test.step("Воронка считает действия витрины после разрешения аналитики", async () => {
    await page.getByRole("button", { name: "Отклонить", exact: true }).click()
    await page.getByRole("button", { name: `Добавить в корзину: ${title}`, exact: true }).click()
    await page.goto("/admin/site/funnel")
    const funnel = page.getByRole("region", { name: "Воронка сайта", exact: true })
    const stage = (label: string) => funnel.getByRole("listitem").filter({ hasText: label }).locator("strong")
    await expect(stage("Посещения сайта")).toHaveText("0")
    await expect(stage("Показы")).toHaveText("0")
    await expect(stage("Добавления в корзину")).toHaveText("0")
    await expect(funnel.getByTitle("База посещений", { exact: true })).toHaveText(/100\s*%/)
    await expect(funnel.getByTitle("База показов", { exact: true })).toHaveText(/100\s*%/)
    await expect(funnel.getByTitle(/^CTR/)).toHaveText("—")

    await page.goto("/privacy/processing")
    await page.getByRole("button", { name: "Настройки аналитики", exact: true }).click()
    const eventResponse = (kind: string) => page.waitForResponse(response =>
      response.url().endsWith("/api/analytics/events") && response.request().postDataJSON()?.kind === kind,
    )
    const visit = eventResponse("visit_started")
    await page.getByRole("button", { name: "Разрешить аналитику", exact: true }).click()
    const visitResponse = await visit
    expect(visitResponse.status()).toBe(204)
    const visitHeaders = await visitResponse.request().allHeaders()
    expect(visitHeaders.origin).toBe(new URL(page.url()).origin)
    expect(visitHeaders.referer).toBeUndefined()

    const currentDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())
    const getTodayStages = async () => {
      const report = await page.request.get(`/api/admin/site/funnel?from=${currentDay}&to=${currentDay}`)
      expect(report.status()).toBe(200)
      const { stages } = await report.json()
      return Object.fromEntries(stages.map(({ key, count }: { key: string; count: number | null }) => [key, count]))
    }
    const offscreen = await getTodayStages()
    expect(offscreen).toMatchObject({ visits: 1, impressions: 0, views: 0 })

    const viewport = page.viewportSize()!
    await page.setViewportSize({ ...viewport, height: 400 })
    await page.goto("/")
    const catalogProduct = page.getByRole("region", { name: "Каталог", exact: true }).getByRole("link", { name: title, exact: true })
    await expect(catalogProduct).toBeVisible()
    await expect(catalogProduct).not.toBeInViewport()
    const shown = eventResponse("product_impression")
    await catalogProduct.scrollIntoViewIfNeeded()
    expect((await shown).status()).toBe(204)
    const inViewport = await getTodayStages()
    expect(inViewport).toMatchObject({ visits: 1, impressions: 1, views: 0 })

    await page.setViewportSize(viewport)
    await page.getByRole("contentinfo").getByRole("link", { name: "Пользовательское соглашение" }).scrollIntoViewIfNeeded()
    await expect(catalogProduct).not.toBeInViewport()
    await catalogProduct.scrollIntoViewIfNeeded()
    const viewed = eventResponse("product_viewed")
    await catalogProduct.click()
    expect((await viewed).status()).toBe(204)

    let viewsAfterReload = 0
    const countViews = (request: Request) => {
      if (request.url().endsWith("/api/analytics/events") && request.postDataJSON()?.kind === "product_viewed") viewsAfterReload++
    }
    page.on("request", countViews)
    await page.reload()
    const added = eventResponse("cart_added")
    await page.getByRole("button", { name: `Увеличить количество: ${title}`, exact: true }).click()
    expect((await added).status()).toBe(204)
    page.off("request", countViews)
    expect(viewsAfterReload).toBe(0)

    await page.goto("/privacy/processing")
    await page.getByRole("button", { name: "Настройки аналитики", exact: true }).click()
    await page.getByRole("button", { name: "Отклонить", exact: true }).click()
    await page.goto(`/product/${offer}`)
    await page.getByRole("button", { name: `Увеличить количество: ${title}`, exact: true }).click()
    await page.goto("/admin/site/funnel")
    await expect(stage("Посещения сайта")).toHaveText("1")
    await expect(stage("Показы")).toHaveText("1")
    await expect(stage("Просмотры карточек")).toHaveText("1")
    await expect(stage("Добавления в корзину")).toHaveText("1")
    await expect(stage("Успешная оплата")).toHaveText("—")
    await expect(funnel.getByTitle(/^CTR/)).toHaveText(/100\s*%/)
    await expect(funnel.getByTitle(/^Конверсия в корзину/)).toHaveText(/100\s*%/)
    await expect(funnel.getByTitle(/^Конверсия в заказ/)).toHaveText("—")
    await expect(funnel.getByTitle(/^Конверсия в успешную оплату/)).toHaveText("—")
    await expect(funnel.getByTitle(/^Конверсия в получение/)).toHaveText("—")
    const selectedReport = page.waitForResponse(response => {
      const url = new URL(response.url())
      return url.pathname === "/api/admin/site/funnel" && url.searchParams.get("offer_id") === offer
    })
    await page.getByLabel("Артикул", { exact: true }).selectOption(offer)
    expect((await selectedReport).status()).toBe(200)
    await expect(funnel.getByRole("listitem").filter({ hasText: "Добавления в корзину" })).toContainText(/100\s*%/)
    await expect(stage("Просмотры карточек")).toHaveText("1")
  })

  await test.step("В каталоге видна статистика по товару за выбранный период", async () => {
    await page.getByRole("link", { name: "Товары", exact: true }).click()
    const catalog = page.getByRole("region", { name: "Товары на сайте" })
    const row = catalog.getByRole("row").filter({ has: page.getByRole("rowheader", { name: title }) })
    const metric = async (label: string) => {
      await expect(catalog.getByRole("columnheader", { name: label, exact: true })).toBeVisible()
      const headers = await catalog.getByRole("columnheader").allTextContents()
      return row.locator(":scope > *").nth(headers.indexOf(label))
    }
    await expect(await metric("Показы")).toHaveText("1")
    await expect(await metric("Просмотры")).toHaveText("1")
    await expect(await metric("Добавления")).toHaveText("1")
    await expect(await metric("CTR")).toHaveText(/100\s*%/)
    await expect(await metric("Конверсия в корзину")).toHaveText(/100\s*%/)
    await expect(await metric("Заказы")).toHaveText("—")
    await expect(await metric("Конверсия в заказ")).toHaveText("—")

    await page.getByRole("combobox", { name: "Период", exact: true }).selectOption("custom")
    await page.getByLabel("Начальная дата").fill("2026-01-01")
    await page.getByLabel("Конечная дата").fill("2026-01-01")
    await page.getByRole("button", { name: "Применить" }).click()
    await expect(await metric("Показы")).toHaveText("0")
    await expect(await metric("CTR")).toHaveText("—")

    const edit = row.getByRole("link", { name: `Редактировать ${title}` })
    await expect(edit).toBeInViewport()
    await edit.click()
    await expect(page.getByRole("heading", { name: "Редактирование товара", level: 1 })).toBeVisible()
  })

  await test.step("Заказы сайта: отдельное демо, фильтр статуса и карточка заказа", async () => {
    await page.getByRole("link", { name: "Заказы", exact: true }).click()
    await expect(page.getByRole("heading", { name: "Сайт / Заказы" })).toBeVisible()
    const orders = page.getByRole("table", { name: "Заказы" })
    await expect(orders.getByText("Оформление заказов на сайте пока не подключено")).toBeVisible()
    await expect(page.getByRole("button", { name: "Показать демоданные" })).toHaveCount(0)
    await expect(page.locator(".admin-panel-head").getByRole("combobox", { name: "Статус", exact: true })).toBeDisabled()
    await page.goto("/admin/site/orders?demo=1")
    await page.getByRole("combobox", { name: "Период", exact: true }).selectOption("custom")
    await page.getByLabel("Начальная дата").fill("2026-11-30")
    await page.getByLabel("Конечная дата").fill("2026-12-01")
    await page.getByRole("button", { name: "Применить" }).click()
    await expect(orders.getByRole("button", { name: "ED-14697" })).toBeVisible()
    await expect(orders.getByRole("button", { name: "ED-14579" })).toHaveCount(0)
    await page.getByRole("combobox", { name: "Статус", exact: true }).selectOption("delivered")
    await expect(orders.getByRole("button", { name: "ED-14697" })).toHaveCount(0)
    await orders.getByRole("button", { name: "ED-14640" }).click()
    const order = page.getByRole("dialog", { name: "Заказ ED-14640" })
    await expect(order.getByRole("rowheader", { name: "Белые розы" })).toBeVisible()
    await expect(order.getByText("Курьер", { exact: true })).toBeVisible()
    await order.getByRole("button", { name: "Закрыть" }).click()
    await page.goto("/admin/site/orders")
    await expect(orders.getByRole("button", { name: "ED-14640" })).toHaveCount(0)
  })

  await test.step("Экономика сайта записывает и показывает расходы на продвижение", async () => {
    await page.getByRole("link", { name: "Воронка", exact: true }).click()
    const economics = page.getByRole("link", { name: "Экономика", exact: true })
    await economics.click()
    await expect(economics).toHaveAttribute("aria-current", "page")
    await expect(page.getByRole("heading", { name: "Сайт / Экономика" })).toBeVisible()
    await page.getByRole("combobox", { name: "Период", exact: true }).selectOption("month")

    const table = page.getByRole("table", { name: "Экономика по артикулам" })
    await expect(table.getByRole("columnheader", { name: "Эквайринг" })).toBeVisible()
    await expect(table.getByRole("columnheader", { name: /CPC|CPO|FBO|Комиссии/ })).toHaveCount(0)
    await expect(table.getByRole("columnheader", { name: "Расходы на продвижение", exact: true })).toBeVisible()
    const productRow = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: offer, exact: true }) })
    await expect(productRow.getByRole("cell", { name: "—", exact: true })).toHaveCount(10)
    await expect(page.getByRole("heading", { name: "Затраты канала", exact: true })).toHaveCount(0)
    await page.getByRole("button", { name: /^Прибыль/ }).click()
    const modal = page.getByRole("dialog", { name: "Прибыль" })
    await expect(modal.getByText("Нет финансовых данных за выбранный период")).toBeVisible()
    await modal.getByRole("button", { name: "Закрыть" }).click()

    const expenseLabel = "Фотосъёмка каталога для продвижения"
    const expenseAmount = /^125,03\s₽$/
    const addExpense = page.getByRole("button", { name: "Добавить затраты на продвижение", exact: true })
    const expenses = page.getByRole("dialog", { name: "Расходы на продвижение", exact: true })
    const history = expenses.getByRole("table", { name: "История расходов", exact: true })
    const savedExpense = history.getByRole("row").filter({ hasText: expenseLabel })
    await addExpense.click()
    await expenses.getByLabel("На что потрачено", { exact: true }).fill(expenseLabel)
    await expenses.getByLabel("Сумма, ₽", { exact: true }).fill("125.03")
    const saved = page.waitForResponse(response =>
      new URL(response.url()).pathname === "/api/admin/site/promotion-expenses" && response.request().method() === "POST",
    )
    await expenses.getByRole("button", { name: "Сохранить", exact: true }).click()
    expect((await saved).status()).toBe(201)
    await expect(expenses.getByText("Расход сохранён.", { exact: true })).toBeVisible()
    await expect(savedExpense.getByRole("cell", { name: expenseAmount })).toBeVisible()
    await expenses.getByRole("button", { name: "Закрыть", exact: true }).click()
    await expect(productRow.getByRole("cell", { name: expenseAmount })).toBeVisible()
    const total = table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Итого по сайту", exact: true }) })
    await expect(total.getByRole("cell", { name: expenseAmount })).toBeVisible()

    await page.reload()
    await expect(productRow.getByRole("cell", { name: expenseAmount })).toBeVisible()
    await addExpense.click()
    await expect(savedExpense.getByRole("cell", { name: expenseAmount })).toBeVisible()
  })
})

test("администратор настраивает варианты и комплект, покупатель выбирает их на витрине", async ({ page }) => {
  const firstOffer = "e2e-variant-short"
  const secondOffer = "e2e-variant-tall"
  const partnerOffer = "e2e-bundle-flower"
  const unavailableOffer = "e2e-bundle-empty"
  await login(page, "catalog2")
  const adminToken = (await (await page.request.get("/api/admin/auth/session")).json()).csrf_token as string
  const firstTitle = "Розовая ваза низкая"
  const secondTitle = "Розовая ваза высокая"
  const headers = { Origin: "https://localhost:8443", "X-CSRF-Token": adminToken }

  async function uploadCover(name: string) {
    const response = await page.request.post("/api/admin/media", {
      headers,
      multipart: { file: { name, mimeType: "image/png", buffer: photo } },
    })
    expect(response.status(), await response.text()).toBe(201)
    return (await response.json()).url as string
  }

  const firstCover = await uploadCover("variant-short.png")
  const secondCover = await uploadCover("variant-tall.png")
  expect(firstCover).not.toBe(secondCover)
  const fixtures = [
    { offer_id: firstOffer, title: firstTitle, description: "Низкая форма", size: "20", color: "Розовый", category: "Вазы", price_kopecks: 159_000, images: [firstCover] },
    { offer_id: secondOffer, title: secondTitle, description: "Высокая форма", size: "30", color: "Розовый", category: "Вазы", price_kopecks: 175_000, images: [secondCover] },
    { offer_id: partnerOffer, title: "Цветок для комплекта", category: "Цветы", price_kopecks: 89_000 },
    { offer_id: unavailableOffer, title: "Товар без остатка", category: "Цветы", price_kopecks: 65_000 },
  ]
  for (const product of fixtures) {
    const response = await page.request.post("/api/admin/products", { headers, data: product })
    expect(response.status(), await response.text()).toBe(201)
  }

  await test.step("Связи сохраняются через редактор товара", async () => {
    await page.goto(`/admin/products/edit?offer_id=${firstOffer}`)
    await expect(page.getByLabel("Название", { exact: true })).toHaveValue(firstTitle)
    await page.getByLabel("Артикул товара для объединения").fill(secondOffer)
    await page.getByRole("button", { name: "Объединить по артикулу" }).click()
    await expect(page.getByText("Товары объединены в группу")).toBeVisible()
    await addContentBlock(page, "Комплект")
    await page.getByLabel("Какой товар предложить в комплекте").selectOption(partnerOffer)
    await page.getByLabel("Добавить фото комплекта").setInputFiles([
      { name: "bundle-first.png", mimeType: "image/png", buffer: photo },
      { name: "bundle-second.png", mimeType: "image/png", buffer: photo },
    ])
    await expect(page.getByText("2 из 6", { exact: true })).toBeVisible()
    await addContentBlock(page, "Инструкция")
    const instructions = page.getByRole("region", { name: "Блок 3 · Инструкция", exact: true })
    await instructions.getByLabel("Заголовок блока").fill(instructionTitle)
    await instructions.getByLabel("Описание блока").fill(instructionDescription)
    await instructions.getByLabel("Добавить фотографии блока").setInputFiles({
      name: "instruction.png", mimeType: "image/png", buffer: photo,
    })
    await expect(instructions.getByText("1 из 8", { exact: true })).toBeVisible()
    await addContentBlock(page, "Галерея")
    const gallery = page.getByRole("region", { name: "Блок 4 · Галерея", exact: true })
    await expect(gallery.getByLabel("Заголовок блока")).toHaveCount(0)
    await expect(gallery.getByLabel("Описание блока")).toHaveCount(0)
    await gallery.getByLabel("Добавить фотографии блока").setInputFiles([
      { name: "gallery-first.png", mimeType: "image/png", buffer: photo },
      { name: "gallery-second.png", mimeType: "image/png", buffer: photo },
      { name: "gallery-third.png", mimeType: "image/png", buffer: photo },
      { name: "gallery-fourth.png", mimeType: "image/png", buffer: photo },
    ])
    await expect(gallery.getByText("4 из 8", { exact: true })).toBeVisible()
    const firstGalleryTile = gallery.getByRole("button", { name: "Фото 1", exact: true })
    const secondGalleryTile = gallery.getByRole("button", { name: "Фото 2", exact: true })
    const thirdGalleryTile = gallery.getByRole("button", { name: "Фото 3", exact: true })
    await expect(firstGalleryTile.locator("img")).toHaveJSProperty("naturalWidth", 1)
    const firstGallerySrc = await firstGalleryTile.locator("img").getAttribute("src")
    const secondGallerySrc = await secondGalleryTile.locator("img").getAttribute("src")
    const thirdGallerySrc = await thirdGalleryTile.locator("img").getAttribute("src")
    await expect(gallery.getByRole("button", { name: /^Удалить фото \d$/ })).toHaveCount(0)
    await firstGalleryTile.click()
    await expect(gallery.getByRole("button", { name: "Удалить фото 1", exact: true })).toBeVisible()
    await secondGalleryTile.click()
    await expect(gallery.getByRole("button", { name: "Удалить фото 1", exact: true })).toHaveCount(0)
    await expect(firstGalleryTile.locator("img")).toHaveAttribute("src", firstGallerySrc!)
    await expect(secondGalleryTile.locator("img")).toHaveAttribute("src", secondGallerySrc!)
    await firstGalleryTile.dragTo(secondGalleryTile)
    await expect(firstGalleryTile.locator("img")).toHaveAttribute("src", secondGallerySrc!)
    await expect(secondGalleryTile.locator("img")).toHaveAttribute("src", firstGallerySrc!)
    await gallery.getByRole("button", { name: "Фото 4", exact: true }).click()
    await gallery.getByRole("button", { name: "Удалить фото 4", exact: true }).click()
    await expect(gallery.getByText("3 из 8", { exact: true })).toBeVisible()
    await gallery.getByRole("button", { name: "Переместить блок 4 выше", exact: true }).click()
    await page.getByRole("region", { name: "Блок 3 · Галерея", exact: true })
      .getByRole("button", { name: "Переместить блок 3 выше", exact: true }).click()
    const content = page.getByRole("region", { name: "Дополнительные блоки", exact: true })
    const blockLabels = content.getByText(/^Блок [2-4] · /)
    const blockOrder = ["Блок 2 · Галерея", "Блок 3 · Комплект", "Блок 4 · Инструкция"]
    await expect(blockLabels).toHaveText(blockOrder)
    await page.getByRole("button", { name: "Сохранить товар" }).click()
    await expect(page.getByText("Товар сохранён.")).toBeVisible()
    await page.reload()
    await expect(blockLabels).toHaveText(blockOrder)
    await expect(page.getByLabel("Какой товар предложить в комплекте")).toHaveValue(partnerOffer)
    await expect(page.getByText("2 из 6", { exact: true })).toBeVisible()

    const response = await page.request.get("/api/products")
    await expect(response).toBeOK()
    const products = await response.json()
    expect(products).toEqual(expect.arrayContaining([
      expect.objectContaining({
        offer_id: firstOffer,
        bundle: { offer_id: partnerOffer, images: [expect.stringMatching(/^\/media\//), expect.stringMatching(/^\/media\//)] },
        content_blocks: [
          expect.objectContaining({ kind: "gallery", images: [secondGallerySrc, firstGallerySrc, thirdGallerySrc] }),
          expect.objectContaining({ kind: "bundle" }),
          expect.objectContaining({ kind: "instructions", title: instructionTitle, description: instructionDescription }),
        ],
      }),
      expect.objectContaining({ offer_id: secondOffer, variant_root_offer_id: firstOffer, title: secondTitle }),
    ]))

    await page.goto("/admin")
    for (const [offerId, productTitle] of [[firstOffer, firstTitle], [secondOffer, secondTitle]]) {
      const row = page.getByRole("row").filter({ has: page.getByRole("cell", { name: offerId, exact: true }) })
      await expect(row).toBeVisible()
      await expect(row.getByRole("link", { name: `Редактировать ${productTitle}`, exact: true })).toHaveAttribute("href", `/admin/products/edit?offer_id=${offerId}`)
    }
  })

  await test.step("Обе карточки остаются в каталоге и находятся через поиск", async () => {
    await page.goto("/catalog")
    const catalog = page.getByRole("region", { name: "Каталог", exact: true })
    await expect(catalog.getByRole("link", { name: firstTitle, exact: true })).toBeVisible()
    await expect(catalog.getByRole("link", { name: secondTitle, exact: true })).toBeVisible()
    await expect(catalog.locator(`article[data-impression-offer="${firstOffer}"] .product-image`))
      .toHaveAttribute("src", firstCover)

    await page.getByRole("button", { name: "Открыть поиск" }).click()
    const search = page.getByRole("searchbox", { name: "Поиск по каталогу" })
    await search.fill("Розовая ваза")
    const suggestions = page.getByRole("region", { name: "Результаты поиска" })
    for (const title of [firstTitle, secondTitle]) {
      await expect(suggestions.getByRole("link", { name: `Открыть товар: ${title}` })).toBeVisible()
    }
    await search.press("Enter")
    await expect(catalog.getByRole("link", { name: firstTitle, exact: true })).toBeVisible()
    await expect(catalog.getByRole("link", { name: secondTitle, exact: true })).toBeVisible()
    await catalog.getByRole("link", { name: firstTitle, exact: true }).click()
    await expect(page).toHaveURL(`/product/${firstOffer}`)
  })

  await test.step("Карточка переключается по обложке, комплект добавляет оба товара в корзину", async () => {
    const variants = page.getByRole("group", { name: "Варианты товара" })
    const firstOption = variants.getByRole("link", { name: new RegExp(`Розовый.*20.*Артикул ${firstOffer}`) })
    const secondOption = variants.getByRole("link", { name: new RegExp(`Розовый.*30.*Артикул ${secondOffer}`) })
    const firstDetails = page.getByRole("region", { name: firstTitle, exact: true })
    await expect(firstDetails.locator(".detail-price").getByText(/1\s590\s₽/)).toBeVisible()
    await expect(firstDetails.getByRole("img", { name: firstTitle, exact: true })).toHaveAttribute("src", firstCover)
    await expect(variants.getByRole("link")).toHaveCount(2)
    await expect(firstOption).toHaveAttribute("aria-current", "true")
    await expect(firstOption.locator("img")).toHaveAttribute("src", firstCover)
    await expect(secondOption.locator("img")).toHaveAttribute("src", secondCover)

    await secondOption.click()
    await expect(page).toHaveURL(`/product/${secondOffer}`)
    const details = page.getByRole("region", { name: secondTitle, exact: true })
    await expect(secondOption).toHaveAttribute("aria-current", "true")
    await expect(details.locator(".detail-price").getByText(/1\s750\s₽/)).toBeVisible()
    await expect(details.getByText("Высокая форма")).toBeVisible()
    const cover = details.getByRole("img", { name: secondTitle, exact: true })
    await expect(cover).toHaveAttribute("src", secondCover)
    await expect(cover).toHaveJSProperty("naturalWidth", 1)
    await expect(details.locator(".detail-watermark")).toHaveText("ELTON")
    await expect(details.locator(".detail-watermark")).toBeVisible()
    await expect(details.locator(".detail-price .product-price")).toHaveCSS("color", "rgb(94, 61, 66)")
    await expect(details.locator(".detail-color-value").first()).toHaveCSS("color", "rgb(94, 61, 66)")
    await firstOption.click()
    await expect(page).toHaveURL(`/product/${firstOffer}`)

    const blocks = firstDetails.locator("section[data-content-kind]")
    await expect(blocks).toHaveCount(3)
    const layout = await blocks.evaluateAll(sections => sections.map(section => ({
      kind: section.getAttribute("data-content-kind"),
      side: section.getAttribute("data-accent-side"),
      background: getComputedStyle(section).backgroundImage,
    })))
    expect(layout.map(({ kind }) => kind)).toEqual(["gallery", "bundle", "instructions"])
    expect(layout.map(({ side }) => side)).toEqual(["right", "left", "right"])
    expect(layout[0].background).toMatch(/^linear-gradient\(to left,.* 50%,.* 50%\)$/)
    expect(layout[2].background).toMatch(/^linear-gradient\(to left,/)
    expect(layout[2].background).not.toBe(layout[0].background)
    expect(layout[1].background).toBe(layout[2].background.replace("to left", "to right"))
    const photoGallery = firstDetails.getByRole("region", { name: "Галерея", exact: true })
    const galleryHeading = photoGallery.getByRole("heading", { name: "Галерея", exact: true })
    await expect(galleryHeading).toBeVisible()
    await expect(galleryHeading).toHaveCSS("text-align", "start")
    await expect(photoGallery.locator("p")).toHaveCount(0)
    const galleryPhotos = photoGallery.getByRole("img")
    await expect(galleryPhotos).toHaveCount(3)
    const galleryPhoto = galleryPhotos.first()
    await galleryPhoto.scrollIntoViewIfNeeded()
    await expect(galleryPhoto).toHaveJSProperty("naturalWidth", 1)
    await expectPhotoAtColorBoundary(photoGallery, ".detail-gallery-photo", true)
    const galleryNav = photoGallery.getByRole("group", { name: "Листание фотографий галереи" })
    const previousPhoto = galleryNav.getByRole("button", { name: "Предыдущая фотография галереи" })
    const nextPhoto = galleryNav.getByRole("button", { name: "Следующая фотография галереи" })
    const headingBox = (await photoGallery.locator(".detail-gallery-heading-row").boundingBox())!
    const photoBox = (await photoGallery.locator(".detail-gallery-photo").boundingBox())!
    const previousBox = (await previousPhoto.boundingBox())!
    const nextBox = (await nextPhoto.boundingBox())!
    expect(headingBox.y + headingBox.height).toBeLessThan(photoBox.y)
    expect(previousBox.x).toBeGreaterThanOrEqual(headingBox.x + headingBox.width / 2)
    expect(nextBox.x).toBeGreaterThanOrEqual(previousBox.x + previousBox.width)
    await expect(photoGallery.locator(".detail-content-photos")).toHaveCount(0)
    const firstGalleryPhoto = await galleryPhoto.getAttribute("src")
    await nextPhoto.click()
    await expect(galleryPhoto).toHaveAttribute("alt", "Фото галереи 2 из 3")
    await expect(galleryPhoto).not.toHaveAttribute("src", firstGalleryPhoto!)
    await previousPhoto.click()
    await expect(galleryPhoto).toHaveAttribute("src", firstGalleryPhoto!)
    const instructionBlock = firstDetails.getByRole("region", { name: instructionTitle, exact: true })
    await expect(instructionBlock.locator(".detail-scale-kicker")).toHaveText("Инструкция")
    await expect(instructionBlock.getByText(instructionDescription, { exact: true })).toBeVisible()
    await expectPhotoAtColorBoundary(instructionBlock, ".detail-content-image")
    await expect(firstDetails.locator(".detail-photo-stage > .detail-watermark")).toHaveText("ELTON")
    await expect(firstDetails.locator("section[data-content-kind] > .detail-scale-watermark")).toHaveCount(1)
    await expect(photoGallery.locator(":scope > .detail-scale-watermark")).toHaveText("DECOR")

    const bundle = page.getByRole("region", { name: "Дополните покупку" })
    await expect(bundle.getByRole("link", { name: "Цветок для комплекта" })).toBeVisible()
    const bundlePhoto = bundle.getByRole("img", { name: `${firstTitle} и Цветок для комплекта` })
    await expectPhotoAtColorBoundary(bundle, ".detail-bundle-image")
    const original = await bundlePhoto.getAttribute("src")
    await bundle.getByRole("button", { name: "Фото комплекта 2" }).click()
    await expect(bundlePhoto).not.toHaveAttribute("src", original ?? "")
    await expect(bundlePhoto).toHaveJSProperty("naturalWidth", 1)
    await bundle.getByRole("button", { name: "Собрать комплект" }).click()
    await page.getByRole("link", { name: "Количество товаров в корзине: 2" }).click()
    const items = page.getByRole("region", { name: "Товары в корзине" })
    await expect(items.getByRole("link", { name: firstTitle, exact: true })).toBeVisible()
    await expect(items.getByRole("link", { name: "Цветок для комплекта", exact: true })).toBeVisible()
    for (const item of [firstTitle, "Цветок для комплекта"]) {
      await expect(items.getByRole("group", { name: `Количество товара ${item}`, exact: true })).toHaveText("1")
    }
  })

  await test.step("Рекомендации исключают варианты текущего товара и листаются на узком экране", async () => {
    const desktop = page.viewportSize()!
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/product/${firstOffer}`)
    const gallery = page.getByRole("region", { name: "Галерея", exact: true })
    await expect(gallery).toHaveCSS("background-image", / 50%,.* 50%\)/)
    await expect(gallery.getByRole("heading", { name: "Галерея", exact: true })).toHaveCSS("text-align", "start")
    await expect(gallery.getByRole("img")).toHaveCount(1)
    await expectPhotoAtColorBoundary(gallery, ".detail-gallery-photo", true)
    const recommendations = page.getByRole("region", { name: "Рекомендуем также" })
    const partner = recommendations.getByRole("link", { name: "Цветок для комплекта", exact: true })
    await expect(partner).toHaveAttribute("href", `/product/${partnerOffer}`)
    await expect(recommendations.getByRole("link", { name: firstTitle, exact: true })).toHaveCount(0)
    await expect(recommendations.getByRole("link", { name: secondTitle, exact: true })).toHaveCount(0)
    const next = recommendations.getByRole("button", { name: "Следующие товары" })
    const previous = recommendations.getByRole("button", { name: "Предыдущие товары" })
    await expect(previous).toBeDisabled()
    await next.click()
    await expect(previous).toBeEnabled()
    await previous.click()
    await expect(previous).toBeDisabled()
    await partner.click()
    await expect(page).toHaveURL(`/product/${partnerOffer}`)
    await page.setViewportSize(desktop)
  })

  await test.step("Рекомендации сохраняются в маленьком каталоге и показывают рейтинг карточки", async () => {
    const response = await page.request.get("/api/products")
    await expect(response).toBeOK()
    const products = await response.json() as CatalogProduct[]
    const first = products.find(product => product.offer_id === firstOffer)!
    const second = products.find(product => product.offer_id === secondOffer)!
    let visibleProducts = [first, { ...second, rating: 4.8, review_count: 23 }]
    await page.route("**/api/products", route => route.fulfill({ json: visibleProducts }))

    await page.goto("/catalog")
    const catalog = page.getByRole("region", { name: "Каталог", exact: true })
    await expectCardFeedback(catalog.locator(`article[data-impression-offer="${secondOffer}"]`), "4,8", "23 отзыва")
    await catalog.getByRole("link", { name: firstTitle, exact: true }).click()

    const recommendations = page.getByRole("region", { name: "Рекомендуем также", exact: true })
    await expect(recommendations.getByRole("link", { name: secondTitle, exact: true })).toHaveAttribute("href", `/product/${secondOffer}`)
    await expect(recommendations.getByRole("link", { name: firstTitle, exact: true })).toHaveCount(0)
    await expectCardFeedback(recommendations.locator(`article[data-impression-offer="${secondOffer}"]`), "4,8", "23 отзыва")

    visibleProducts = [first]
    await page.reload()
    await expect(recommendations.getByRole("heading", { name: "Рекомендуем также", exact: true })).toBeVisible()
    await expect(recommendations.getByText("Других товаров пока нет.", { exact: true })).toBeVisible()
    await expect(recommendations.getByRole("article")).toHaveCount(0)
    await page.unroute("**/api/products")
  })

  await test.step("Недоступный товар в комплекте отключает кнопку", async () => {
    await page.goto(`/admin/products/edit?offer_id=${firstOffer}`)
    await page.getByLabel("Какой товар предложить в комплекте").selectOption(unavailableOffer)
    await page.getByRole("button", { name: "Сохранить товар" }).click()
    await expect(page.getByText("Товар сохранён.")).toBeVisible()

    await page.goto(`/product/${firstOffer}`)
    const bundle = page.getByRole("region", { name: "Дополните покупку" })
    await expect(bundle.getByRole("link", { name: "Товар без остатка" })).toBeVisible()
    await expect(bundle.getByRole("button", { name: "Собрать комплект" })).toBeDisabled()
  })

  await test.step("Источники отзывов переключаются и общий рейтинг не меняется", async () => {
    const reviewsUrl = `**/api/products/${firstOffer}/reviews`
    let publicReviewData: ProductReviews = {
      rating: 3.5,
      review_count: 3,
      distribution: [1, 0, 0, 1, 0],
      reviews: [
        { id: "hidden", rating: null, published_at: "2026-01-03T10:00:00Z", text: "Отзыв со скрытой оценкой", photos: [] },
        { id: "low", rating: 2, published_at: "2026-01-02T10:00:00Z", text: "Отзыв с двумя звёздами", photos: [] },
        { id: "high", rating: 5, published_at: "2026-01-01T10:00:00Z", text: "Отзыв с пятью звёздами", photos: [] },
      ],
    }
    await page.route(reviewsUrl, route => route.fulfill({ json: publicReviewData }))

    await page.reload()
    const reviews = page.getByRole("region", { name: "Отзывы о товаре", exact: true })
    const cards = reviews.getByRole("article")
    await expect(cards).toHaveCount(3)
    const hiddenRating = cards.filter({ hasText: "Отзыв со скрытой оценкой" })
    await expect(cards.first()).toHaveText(/Отзыв со скрытой оценкой/)
    await expect(hiddenRating.getByText("Оценка скрыта на Ozon", { exact: true })).toBeVisible()
    await expect(hiddenRating.locator(".detail-review-stars")).toHaveCount(0)
    await expect(reviews.locator(".detail-reviews-summary strong")).toHaveText("3,5")
    await expect(reviews.locator(".detail-reviews-count")).toHaveText("3 отзыва")

    await reviews.getByRole("button", { name: "С высокой оценкой" }).click()
    await expect(cards.first()).toHaveText(/Отзыв с пятью звёздами/)
    await expect(cards.nth(1)).toHaveText(/Отзыв с двумя звёздами/)
    await expect(cards.last()).toHaveText(/Отзыв со скрытой оценкой/)

    const wildberriesPhoto = "https://feedback-01.wbbasket.ru/test/fs.webp"
    const wildberriesProduct = "https://www.wildberries.ru/catalog/362456551/detail.aspx"
    publicReviewData = {
      ...publicReviewData,
      rating: 3.33,
      review_count: 4,
      distribution: [1, 0, 1, 1, 0],
      wildberries_reviews: [{
        review: {
          id: "high", rating: 3, published_at: "2026-01-04T10:00:00Z",
          text: "Отзыв с Wildberries", author_name: "Покупатель В.", photos: [wildberriesPhoto],
        },
        product_url: wildberriesProduct,
      }],
    }
    await page.reload()
    const sources = reviews.getByRole("group", { name: "Источник отзывов" })
    const ozonButton = sources.getByRole("button", { name: "Ozon", exact: true })
    const wildberriesButton = sources.getByRole("button", { name: "Wildberries", exact: true })
    const ozon = reviews.getByRole("region", { name: "Ozon", exact: true })
    const wildberries = reviews.getByRole("region", { name: "Wildberries", exact: true })
    await expect(sources.getByRole("button")).toHaveText(["Ozon", "Wildberries"])
    await expect(ozonButton).toHaveAttribute("aria-pressed", "true")
    await expect(ozon.getByRole("article")).toHaveCount(3)
    await expect(wildberries).toHaveCount(0)
    await expect(reviews.locator(".detail-reviews-summary strong")).toHaveText("3,3")
    await expect(reviews.locator(".detail-reviews-count")).toHaveText("4 отзыва")
    await expect(reviews.getByText("В рейтинг входят доступные оценки", { exact: false })).toHaveCount(0)

    await wildberriesButton.click()
    await expect(wildberriesButton).toHaveAttribute("aria-pressed", "true")
    await expect(ozon).toHaveCount(0)
    const wildberriesCard = wildberries.getByRole("article")
    await expect(wildberriesCard.getByRole("heading", { name: "Покупатель В." })).toBeVisible()
    await expect(wildberriesCard.getByText("3 из 5", { exact: true })).toBeAttached()
    await expect(wildberriesCard.getByRole("link", { name: "Открыть фото 1 к отзыву" })).toHaveAttribute("href", wildberriesPhoto)
    await expect(wildberriesCard.getByRole("link", { name: "Карточка товара на Wildberries" })).toHaveAttribute("href", wildberriesProduct)
    await expect(reviews.locator(".detail-reviews-summary strong")).toHaveText("3,3")
    await expect(reviews.locator(".detail-reviews-count")).toHaveText("4 отзыва")
    await ozonButton.press("Enter")
    await expect(ozon.getByRole("article")).toHaveCount(3)
    await expect(wildberries).toHaveCount(0)

    publicReviewData = { rating: null, review_count: 1, distribution: null, reviews: [publicReviewData.reviews[0]] }
    await page.reload()
    const reviewsLink = page.getByRole("link", { name: "1 отзыв. Перейти к отзывам", exact: true })
    await expect(reviewsLink).toBeVisible()
    await expect(reviewsLink.locator(".product-rating")).toHaveCount(0)
    await expect(reviews.getByText("Оценки недоступны", { exact: true })).toBeVisible()
    await expect(reviews.locator(".detail-reviews-summary strong")).toHaveCount(0)
    await wildberriesButton.click()
    await expect(wildberries.getByText("На Wildberries пока нет отзывов.")).toBeVisible()
    await page.unroute(reviewsUrl)
  })
})
