import { expect, test } from "@playwright/test"

const overviewPath = "/api/admin/overview"
const customStart = "2026-03-01"
const customEnd = "2026-03-04"
const twoChannelsStart = "2026-03-05"
const twoChannelsEnd = "2026-03-08"
const moscow = "Москва, МО и Дальние регионы"
const unmappedCluster = "Тестовый кластер"
const cardLabels = ["Выручка", "Прибыль", "Маржа", "ROI"]
const emptyMetrics = {
  revenue_kopecks: null,
  profit_kopecks: null,
  cost_kopecks: null,
  orders: null,
  cancelled_orders: null,
  delivered_units: null,
  returned_units: null,
  average_delivery_days: null,
  late_delivery_percent: null,
  unprofitable_products: null,
  pending_returns: null,
}

test("владелец открывает сводку и сравнивает выбранный период", async ({ page }) => {
  await test.step("Без сессии виден только вход, API сводки закрыт", async () => {
    const response = await page.request.get(`${overviewPath}?from=${customStart}&to=${customEnd}`)
    expect(response.status()).toBe(401)
    await page.goto("/admin/overview")
    await expect(page.getByRole("heading", { name: "Вход в админку" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Сводка продаж" })).toHaveCount(0)
  })

  await test.step("Владелец входит с виртуальным ключом доступа", async () => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("WebAuthn.enable")
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2", transport: "internal", hasResidentKey: true,
        hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
      },
    })
    await page.goto("/admin")
    await page.getByRole("button", { name: "Зарегистрировать ключ доступа" }).click()
    await page.getByLabel("Одноразовый код регистрации").fill("test-registration-token-0123456789-overview")
    await page.getByRole("button", { name: "Зарегистрировать ключ", exact: true }).click()
    await expect(page.getByText("Ключ доступа зарегистрирован. Теперь можно войти.")).toBeVisible()
    await page.getByLabel("Email").fill("owner@example.test")
    await page.getByLabel("Пароль").fill("only-for-testing-password")
    await page.getByRole("button", { name: "Войти", exact: true }).click()
    await expect(page.getByRole("heading", { name: "Сайт / Товары" })).toBeVisible()
    const response = await page.request.get(`${overviewPath}?from=${customStart}&to=${customEnd}`)
    await expect(response).toBeOK()
    expect(await response.json()).toMatchObject({
      from: customStart,
      to: customEnd,
      ozon: { status: "not_configured" },
    })
  })

  const leaderPhotoUrl = new URL("/assets/logo-mark.png", page.url()).href
  await page.route(url => url.pathname === overviewPath, async route => {
    const { searchParams } = new URL(route.request().url())
    const from = searchParams.get("from")
    const to = searchParams.get("to")
    const customPeriod = from === customStart && to === customEnd
    const twoChannels = from === twoChannelsStart && to === twoChannelsEnd
    await route.fulfill({ json: {
      from,
      to,
      site: {
        status: twoChannels ? "ready" : "unavailable",
        current: twoChannels ? { ...emptyMetrics, revenue_kopecks: 2_500_000 } : emptyMetrics,
        previous: emptyMetrics,
        fetched_at: null,
      },
      ozon: {
        status: "partial",
        financial_breakdown: {
          returns_kopecks: 0, goods_cost_kopecks: 4_000_000, commission_kopecks: 2_000_000,
          logistics_kopecks: 1_000_000, acquiring_kopecks: 500_000, promotion_kopecks: 400_000, other_kopecks: 100_000,
        },
        current: customPeriod || twoChannels ? {
          ...emptyMetrics, revenue_kopecks: 10_000_000, cost_kopecks: 8_000_000,
          profit_kopecks: 2_000_000, orders: 4, cancelled_orders: 2,
          delivered_units: 7, returned_units: 2, unprofitable_products: 1,
        } : { ...emptyMetrics, orders: 0, cancelled_orders: 0 },
        previous: {
          ...emptyMetrics, revenue_kopecks: 8_000_000, cost_kopecks: 7_200_000,
          profit_kopecks: 800_000, orders: 2, cancelled_orders: 1,
        },
        fetched_at: "2026-03-04T12:00:00Z",
      },
      leaders: customPeriod ? [
        {
          offer_id: "demo-101", sku: "731234501", title: "Тестовая ваза",
          units: 7, revenue_kopecks: 10_000_000, image_url: leaderPhotoUrl,
        },
        {
          offer_id: "demo-102", sku: null, title: "Товар без фотографии",
          units: 1, revenue_kopecks: 100_000, image_url: null,
        },
      ] : [],
      recent_orders: [],
      profit_trend: customPeriod ? [
        { from: customStart, to: "2026-03-02", site_kopecks: null, ozon_kopecks: 800_000 },
        { from: "2026-03-03", to: customEnd, site_kopecks: null, ozon_kopecks: 1_200_000 },
      ] : [],
      locality: customPeriod ? [
        { cluster: moscow, local: 1, total: 4 },
        { cluster: "Казань", local: 3, total: 5 },
        { cluster: "Омск", local: 3, total: 4 },
        { cluster: unmappedCluster, local: 2, total: 3 },
      ] : null,
    } })
  })

  const ordersRow = page.getByRole("row").filter({ hasText: "Оформленные заказы" })
  const cancellationsRow = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Отменённые заказы", exact: true }) })
  const cards = page.locator(".admin-overview-kpis")
  await test.step("Сводка содержит блоки демо и отличает неизвестное значение от нуля", async () => {
    await page.getByRole("link", { name: "Сводка", exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/overview$/)
    await expect(page.getByRole("heading", { name: "Сводка продаж" })).toBeVisible()
    for (const title of ["Динамика прибыли", "Выручка по каналам", "Лидеры продаж", "Последние заказы",
      "Требуют внимания", "Сайт и Ozon", "Локальные продажи Ozon"]) {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible()
    }
    await expect(ordersRow.getByRole("cell").nth(0)).toContainText("—")
    await expect(ordersRow.getByRole("cell").nth(1)).toHaveText(/^0\s*[-−]100\s*%/)
    await expect(cancellationsRow.getByRole("cell").nth(1)).toHaveText(/^0\s*[-−]100\s*%/)
    await expect(cards.locator("button > span")).toHaveText(cardLabels)
  })

  await test.step("Произвольный период обновляет данные и расчёты метрик Ozon", async () => {
    const form = page.getByRole("form", { name: "Период отчёта" })
    await form.getByRole("combobox", { name: "Период", exact: true }).selectOption({ label: "Произвольный" })
    await form.getByLabel("Начальная дата").fill(customStart)
    await form.getByLabel("Конечная дата").fill(customEnd)
    const report = page.waitForResponse(response => {
      const { pathname, searchParams } = new URL(response.url())
      return pathname === overviewPath && searchParams.get("from") === customStart && searchParams.get("to") === customEnd
    })
    await form.getByRole("button", { name: "Применить" }).click()
    expect((await report).ok()).toBe(true)
    await expect(ordersRow.getByRole("cell").nth(1)).toHaveText(/^4\s*\+100\s*%/)
    await expect(ordersRow.getByRole("cell").nth(0)).toContainText("—")
    await expect(page.getByText("Ozon: доступна часть показателей.", { exact: true })).toHaveCount(0)
    await expect(page.getByText(/^Данные Ozon получены|^Сайт: данные недоступны/)).toHaveCount(0)
    await expect(cards.locator("button > span")).toHaveText(cardLabels)
    for (const [label, value, delta] of [
      ["Выручка", /^100\s000\s₽$/, /^\+25\s%/],
      ["Прибыль", /^20\s000\s₽$/, /^\+150\s%/],
      ["Маржа", /^20\s%$/, /^\+100\s%/],
      ["ROI", /^25\s%$/, /^\+125\s%/],
    ] as const) {
      const card = cards.getByRole("button", { name: new RegExp(`^${label} `) })
      await expect(card.locator("strong")).toHaveText(value)
      await expect(card.locator("small")).toHaveText(delta)
      await card.click()
      const details = page.getByRole("dialog", { name: label, exact: true })
      await expect(details.locator("tr.is-selected td").first()).toHaveText(value)
      await expect(details.getByRole("rowheader", { name: "Комиссия за продажу", exact: true })).toBeVisible()
      await details.getByRole("button", { name: "Закрыть", exact: true }).click()
      await expect(details).toBeHidden()
    }
    const comparison = page.getByRole("region", { name: "Сайт и Ozon", exact: true })
    for (const [label, value] of [
      ["Выручка до возвратов", /^100\s000\s₽/],
      ["Доставленные единицы", /^7\D/],
      ["Возвращённые единицы", /^2\D/],
      ["Отменённые заказы", /^2\s*\+100\s*%/],
    ] as const) {
      const row = comparison.getByRole("row").filter({ has: page.getByRole("rowheader", { name: label, exact: true }) })
      await expect(row.getByRole("cell").nth(0)).toContainText("—")
      await expect(row.getByRole("cell").nth(1)).toHaveText(value)
    }
    const margin = comparison.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Маржа", exact: true }) })
    const roi = comparison.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "ROI", exact: true }) })
    await expect(margin.getByRole("cell").nth(0)).toContainText("—")
    await expect(margin.getByRole("cell").nth(1)).toHaveText(/^20\s%/)
    await expect(roi.getByRole("cell").nth(1)).toHaveText(/^25\s%/)

    const leaders = page.getByRole("region", { name: "Лидеры продаж", exact: true })
    await expect(leaders.getByRole("columnheader")).toHaveText(["Товар", "Шт.", "Выручка"])
    const leader = leaders.getByRole("row").filter({ hasText: "Тестовая ваза" })
    await expect(leader.getByText("731234501", { exact: true })).toBeVisible()
    await expect(leader.getByText("demo-101", { exact: true })).toHaveCount(0)
    const photo = leader.locator("img")
    await expect(photo).toHaveAttribute("src", leaderPhotoUrl)
    await expect.poll(() => photo.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await expect(leader.getByRole("cell").nth(0)).toHaveText("7")
    await expect(leader.getByRole("cell").nth(1)).toHaveText(/^100\s000\s₽$/)
    const noPhoto = leaders.getByRole("row").filter({ hasText: "Товар без фотографии" })
    await expect(noPhoto).toBeVisible()
    await expect(noPhoto.getByText("demo-102", { exact: true })).toBeVisible()
    await expect(noPhoto.locator("img")).toHaveCount(0)
    const unprofitable = page.locator(".admin-attention > div").filter({ hasText: "Убыточные артикулы Ozon" })
    await expect(unprofitable.locator("strong")).toHaveText("1")
    const cancellations = page.locator(".admin-attention > div").filter({ hasText: "Отменённые заказы Ozon" })
    await expect(cancellations.locator("strong")).toHaveText("2")
    await expect(page.getByText(/^Средний срок доставки$|^Опоздания (Ozon|сайта)$/)).toHaveCount(0)
  })

  await test.step("Подсказка графика показывает ближайшую дату и переключается клавишами", async () => {
    const profitPanel = page.locator("section.admin-panel").filter({ has: page.getByRole("heading", { name: "Динамика прибыли" }) })
    const canvas = profitPanel.locator("canvas")
    const tooltip = profitPanel.getByRole("tooltip")
    await expect(canvas).toHaveAccessibleName("Динамика прибыли по датам")
    await expect(profitPanel.getByText("Данные только по Ozon", { exact: true })).toBeVisible()
    await expect(profitPanel.getByText(/Значения графика|Ozon по начислениям/)).toHaveCount(0)
    const chart = (await canvas.boundingBox())!
    await canvas.hover({ position: { x: chart.width * 0.25, y: chart.height / 2 } })
    await expect(tooltip).toContainText(/1\sмар\..*2\sмар\./)
    await expect(tooltip).toContainText(/Сайт\s*—/)
    await expect(tooltip).toContainText(/Ozon\s*8\s000\s₽/)
    await canvas.hover({ position: { x: chart.width * 0.85, y: chart.height / 2 } })
    await expect(tooltip).toContainText(/3\sмар\..*4\sмар\./)
    await expect(tooltip).toContainText(/Ozon\s*12\s000\s₽/)
    await profitPanel.getByRole("heading", { name: "Динамика прибыли" }).hover()
    await expect(tooltip).toBeHidden()

    await canvas.focus()
    await expect(canvas).toBeFocused()
    await expect(tooltip).toBeVisible()
    await canvas.press("Home")
    await expect(tooltip).toContainText(/Ozon\s*8\s000\s₽/)
    await canvas.press("ArrowRight")
    await expect(tooltip).toContainText(/Ozon\s*12\s000\s₽/)
    await canvas.press("ArrowLeft")
    await expect(tooltip).toContainText(/Ozon\s*8\s000\s₽/)
    await canvas.press("End")
    await expect(tooltip).toContainText(/Ozon\s*12\s000\s₽/)
    await canvas.press("Home")
    await expect(tooltip).toContainText(/Ozon\s*8\s000\s₽/)
    await canvas.press("Escape")
    await expect(tooltip).toBeHidden()
  })

  await test.step("На мобильном график реагирует на касание, форма периода помещается", async () => {
    const desktop = page.viewportSize()!
    await page.setViewportSize({ width: 390, height: 844 })
    const form = page.getByRole("form", { name: "Период отчёта" })
    await expect(form.locator("select")).toHaveValue("custom")
    await expect(form.getByLabel("Начальная дата")).toHaveValue(customStart)
    await expect(form.getByLabel("Конечная дата")).toHaveValue(customEnd)
    await expect(form.getByRole("button", { name: "Применить" })).toBeVisible()
    await expect.poll(() => form.evaluate(node => {
      const { left, right } = node.getBoundingClientRect()
      return left >= 0 && right <= window.innerWidth && node.scrollWidth <= node.clientWidth
    })).toBe(true)

    const canvas = page.locator("canvas[aria-label='Динамика прибыли по датам']")
    await canvas.scrollIntoViewIfNeeded()
    const chart = (await canvas.boundingBox())!
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart", touchPoints: [{ x: chart.x + chart.width * 0.85, y: chart.y + chart.height / 2 }],
    })
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
    await expect(page.getByRole("tooltip")).toContainText(/Ozon\s*12\s000\s₽/)
    await cdp.detach()
    await page.setViewportSize(desktop)
  })

  await test.step("Кольцо показывает цвет Ozon и прочерки неизвестных долей без пояснений", async () => {
    const mix = page.locator("section.admin-panel").filter({ has: page.getByRole("heading", { name: "Выручка по каналам" }) })
    const donut = mix.locator(".admin-donut")
    await expect(donut).toHaveClass(/\bis-ozon-only\b/)
    const ozonSwatch = mix.getByRole("link", { name: /^Ozon/ }).locator(".admin-mix-dot")
    const ozonColor = await ozonSwatch.evaluate(swatch => getComputedStyle(swatch).backgroundColor)
    await expect(donut).toHaveCSS("background-color", ozonColor)
    await expect(mix.getByText(/До возвратов\.|По данным Ozon/)).toHaveCount(0)
    await expect(donut.locator("strong")).toHaveText(/^100\s000\s₽$/)
    await expect(mix.getByRole("link", { name: /^Сайт/ }).locator("strong")).toHaveText("—")
    await expect(mix.getByRole("link", { name: /^Ozon/ }).locator("strong")).toHaveText("—")
  })

  await test.step("Карта показывает границы кластеров и выбор для общих зон", async () => {
    const locality = page.getByRole("region", { name: "Локальные продажи Ozon" })
    await expect(locality.getByText(/Доставленные товары FBO|Схема по таблице кластеров/)).toHaveCount(0)
    const search = locality.getByRole("searchbox", { name: "Найти кластер" })
    const clusters = locality.getByRole("list", { name: "Кластеры доставки Ozon" })
    const map = locality.getByRole("group", { name: "Доля локальных продаж по кластерам доставки Ozon" })
    const omsk = map.getByRole("button", { name: /^Омск:/ })
    await expect(omsk).toHaveAccessibleName(/^Омск:\s*75\s%$/)
    await expect(omsk).toHaveAttribute("d", /^M/i)
    await expect(omsk).toHaveClass(/\bis-good\b/)
    await expect(map.locator("circle")).toHaveCount(0)
    await omsk.click()
    await expect(omsk).toHaveAttribute("aria-pressed", "true")
    await expect(clusters.getByRole("button", { name: /^Омск/ })).toHaveAttribute("aria-pressed", "true")
    await expect(map.locator(".admin-locality-selection").first())
      .toHaveAttribute("d", (await omsk.getAttribute("d"))!)

    const shared = map.getByRole("button", { name: "Общая зона: Казань, Уфа", exact: true })
    await expect(shared).toHaveAttribute("d", /^M/i)
    await expect(shared).toHaveAttribute("fill", /^url\(#/)
    await shared.press("Enter")
    const choices = locality.getByRole("group", { name: "Кластеры общей зоны" })
    const clusterChoice = choices.getByRole("button", { name: "Казань", exact: true })
    await expect(choices.getByRole("button", { name: "Уфа", exact: true })).toBeVisible()
    await clusterChoice.click()
    await expect(clusterChoice).toHaveAttribute("aria-pressed", "true")
    await expect(shared).toHaveAttribute("aria-pressed", "true")
    await expect(locality.getByRole("heading", { name: "Казань", exact: true })).toBeVisible()
    await expect(locality.getByText("Локально: 3 из 5 шт.")).toBeVisible()

    await search.fill("  москва  ")
    await expect(clusters.getByRole("button")).toHaveCount(1)
    await expect(omsk).toBeVisible()
    const moscowRow = clusters.getByRole("button", { name: new RegExp(`^${moscow}`) })
    await moscowRow.click()
    await expect(moscowRow).toContainText(/25\s%/)
    const moscowArea = map.getByRole("button", { name: /^Москва.*:/ }).first()
    await expect(moscowArea).toHaveClass(/\bis-low\b/)
    await expect(moscowArea).toHaveAttribute("aria-pressed", "true")
    await expect(locality.getByText("Локально: 1 из 4 шт.")).toBeVisible()

    await search.fill(unmappedCluster)
    const unmapped = clusters.getByRole("button", { name: new RegExp(`^${unmappedCluster}`) })
    await expect(unmapped).toBeVisible()
    await unmapped.click()
    await expect(unmapped).toHaveAttribute("aria-pressed", "true")
    await expect(locality.getByText("Локально: 2 из 3 шт.")).toBeVisible()
    await expect(locality.getByText("Для этого кластера на карте нет контура")).toBeVisible()
    await expect(map.getByRole("button", { name: new RegExp(`^${unmappedCluster}:`) })).toHaveCount(0)
    await expect(map.locator(".admin-locality-selection")).toHaveCount(0)

    await page.getByRole("form", { name: "Период отчёта" }).getByRole("combobox", { name: "Период", exact: true })
      .selectOption({ label: "Месяц" })
    await expect(ordersRow.getByRole("cell").nth(1)).toHaveText(/^0\s*[-−]100\s*%/)
    await expect(unmapped).toHaveCount(0)
    await search.clear()
    await expect(omsk).toHaveAccessibleName("Омск: Нет данных")
  })

  await test.step("Кольцо показывает пропорции, когда известна выручка обоих каналов", async () => {
    const form = page.getByRole("form", { name: "Период отчёта" })
    await form.getByRole("combobox", { name: "Период", exact: true }).selectOption({ label: "Произвольный" })
    await form.getByLabel("Начальная дата").fill(twoChannelsStart)
    await form.getByLabel("Конечная дата").fill(twoChannelsEnd)
    await form.getByRole("button", { name: "Применить" }).click()
    const mix = page.locator("section.admin-panel").filter({ has: page.getByRole("heading", { name: "Выручка по каналам" }) })
    const donut = mix.locator(".admin-donut")
    await expect(donut.locator("strong")).toHaveText(/^125\s000\s₽$/)
    await expect(cards.locator("button > span")).toHaveText(cardLabels)
    await expect(cards.getByRole("button", { name: /^Выручка / }).locator("strong"))
      .toHaveText(/^125\s000\s₽$/)
    await expect(donut).toHaveCSS("background-image", /^conic-gradient\(/)
    await expect(mix.getByRole("link", { name: /^Сайт/ }).locator("strong")).toHaveText(/^20\s%$/)
    await expect(mix.getByRole("link", { name: /^Ozon/ }).locator("strong")).toHaveText(/^80\s%$/)
  })

  await test.step("После сводки товары остаются доступны", async () => {
    await page.getByRole("navigation", { name: "Разделы админки" }).getByRole("link", { name: "Сайт", exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/site\/funnel$/)
    await page.getByRole("navigation", { name: "Подразделы" }).getByRole("link", { name: "Товары", exact: true }).click()
    await expect(page).toHaveURL(/\/admin$/)
    await expect(page.getByRole("heading", { name: "Сайт / Товары" })).toBeVisible()
    await expect(page.getByRole("link", { name: "Добавить товар" })).toBeVisible()
  })

  await test.step("Выход доступен только в боковой панели и завершает сессию", async () => {
    const rail = page.getByRole("complementary")
    const logout = rail.getByRole("button", { name: "Выйти", exact: true })
    await expect(page.getByRole("button", { name: "Выйти", exact: true, includeHidden: true })).toHaveCount(1)
    await expect(logout).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(logout).toBeInViewport()
    await logout.click()
    await expect(page.getByRole("heading", { name: "Вход в админку" })).toBeVisible()
    const response = await page.request.get(`${overviewPath}?from=${customStart}&to=${customEnd}`)
    expect(response.status()).toBe(401)
  })
})
