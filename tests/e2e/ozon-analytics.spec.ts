import { expect, test } from "@playwright/test"

const analyticsPath = "/api/admin/ozon/analytics"
const from = "2026-03-05"
const to = "2026-03-08"
const totals = (revenue_kopecks: number | null, profit_kopecks: number | null, cost_kopecks: number | null) => ({
  revenue_kopecks, profit_kopecks, cost_kopecks,
})
const funnel = (ordered: number, delivered: number) => ({
  impressions: null, views: null, cart: null, ordered, delivered,
})
const expenses = {
  units: null, goods_cost_kopecks: null, commission_kopecks: null, logistics_kopecks: null,
  return_cost_kopecks: null, cpc_kopecks: null, cpo_kopecks: null, fbo_kopecks: null,
}

test("владелец открывает воронку и экономику Ozon с фильтрами и неполными данными", async ({ page }) => {
  await test.step("Без сессии закрыты маршрут и API", async () => {
    const response = await page.request.get(analyticsPath, { params: { from, to } })
    expect(response.status()).toBe(401)
    await page.goto("/admin/ozon")
    await expect(page.getByRole("heading", { name: "Вход в админку" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Воронка Ozon", exact: true })).toHaveCount(0)
  })

  await test.step("Владелец входит с тестовым ключом", async () => {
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
    await page.getByLabel("Одноразовый код регистрации").fill("test-registration-token-0123456789-ozon-analytics")
    await page.getByRole("button", { name: "Зарегистрировать ключ", exact: true }).click()
    await expect(page.getByText("Ключ доступа зарегистрирован. Теперь можно войти.")).toBeVisible()
    await page.getByLabel("Email").fill("owner@example.test")
    await page.getByLabel("Пароль").fill("only-for-testing-password")
    await page.getByRole("button", { name: "Войти", exact: true }).click()
    await expect(page.getByRole("heading", { name: "Сайт / Товары" })).toBeVisible()
    const response = await page.request.get(analyticsPath, { params: { from, to } })
    await expect(response).toBeOK()
    expect(await response.json()).toMatchObject({ from, to, status: "not_configured" })
  })

  await page.route(url => url.pathname === analyticsPath, async route => {
    expect(route.request().method()).toBe("GET")
    const dates = new URL(route.request().url()).searchParams
    const custom = dates.get("from") === from && dates.get("to") === to
    await route.fulfill({ json: {
      from: dates.get("from"),
      to: dates.get("to"),
      status: "partial",
      current: totals(1_660_000, 166_000, 1_328_000),
      previous: totals(1_400_000, 30_000, 1_370_000),
      financial_breakdown: custom ? {
        returns_kopecks: -166_000, goods_cost_kopecks: 950_000, commission_kopecks: 150_000,
        logistics_kopecks: 100_000, acquiring_kopecks: 28_000, promotion_kopecks: 70_000, other_kopecks: 20_000,
        cpc_kopecks: 30_000, cpo_kopecks: 8_000, fbo_kopecks: 10_000,
      } : null,
      funnel: custom ? { ...funnel(14, 5), impressions: 100, views: 40, cart: 20 } : funnel(11, 5),
      products: [
        {
          sku: "731234501", offer_id: "loss-101", title: "Убыточная ваза", image_url: null,
          current: totals(550_000, -150_000, 700_000), previous: totals(600_000, -100_000, 700_000),
          funnel: funnel(7, 2),
          economics: {
            ...expenses, units: 2, goods_cost_kopecks: 420_000, commission_kopecks: 100_000,
            logistics_kopecks: 180_000, return_cost_kopecks: 80_000, cpo_kopecks: 0,
          },
        },
        {
          sku: "731234502", offer_id: "gain-102", title: "Прибыльная картина", image_url: null,
          current: totals(910_000, 136_500, 700_000), previous: totals(800_000, 150_000, 650_000),
          funnel: funnel(7, 3),
          economics: {
            ...expenses, units: 3, goods_cost_kopecks: 480_000, commission_kopecks: 130_000,
            logistics_kopecks: 90_000, return_cost_kopecks: 0, cpc_kopecks: 3_000, cpo_kopecks: 2_000,
          },
        },
        {
          sku: "731234503", offer_id: null, title: "Рама без данных о затратах", image_url: null,
          current: totals(100_000, null, null), previous: totals(null, null, null),
          funnel: funnel(0, 0), economics: expenses,
        },
        {
          sku: "731234504", offer_id: "middle-104", title: "Товар с промежуточными показателями", image_url: null,
          current: totals(100_000, 10_000, 80_000), previous: totals(null, null, null),
          funnel: funnel(0, 0), economics: expenses,
        },
      ],
    } })
  })

  const form = page.getByRole("form", { name: "Период отчёта" })
  const periodLabel = form.locator("output")
  const expectedPeriod = new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC", dateStyle: "medium" })
    .formatRange(new Date(from), new Date(to))
  await test.step("Воронка показывает выбранный период и отдельный SKU", async () => {
    await page.getByRole("navigation", { name: "Разделы админки" }).getByRole("link", { name: "Ozon", exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/ozon\/funnel$/)
    await expect(page.getByRole("heading", { name: "Ozon / Воронка", exact: true })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Воронка Ozon", exact: true })).toBeVisible()
    const stages = page.locator(".admin-funnel")
    const ordered = stages.getByRole("listitem").filter({ hasText: /Заказ/ })
    await expect(ordered.locator("strong")).toHaveText("11")
    const impressions = stages.getByRole("listitem").filter({ hasText: /Показы/ })
    await expect(impressions.locator("strong")).toHaveText("—")
    await expect(stages.getByTitle("База показов", { exact: true })).toHaveText(/100\s*%/)
    await expect(stages.getByTitle(/^CTR/)).toHaveText("—")
    await expect(stages.getByTitle(/^Конверсия в доставку/)).toHaveText(/45,5\s*%/)
    await expect(page.getByText(/могут быть недоступны на текущем тарифе Ozon/)).toHaveCount(0)

    await form.getByRole("combobox", { name: "Период", exact: true }).selectOption({ label: "Произвольный" })
    await form.getByLabel("Начальная дата").fill(from)
    await form.getByLabel("Конечная дата").fill(to)
    const selectedPeriod = page.waitForResponse(response => {
      const { pathname, searchParams } = new URL(response.url())
      return pathname === analyticsPath && searchParams.get("from") === from && searchParams.get("to") === to
    })
    await form.getByRole("button", { name: "Применить" }).click()
    expect((await selectedPeriod).ok()).toBe(true)
    await expect(ordered.locator("strong")).toHaveText("14")
    await expect(stages.getByTitle(/^CTR/)).toHaveText(/40\s*%/)
    await expect(stages.getByTitle(/^Конверсия в корзину/)).toHaveText(/50\s*%/)
    await expect(stages.getByTitle(/^Конверсия в заказ/)).toHaveText(/35\s*%/)
    await expect(form).toHaveClass(/\badmin-overview-period\b/)
    await expect(form.locator(".admin-period-icon")).toBeVisible()
    await expect(periodLabel).toHaveText(expectedPeriod)

    const sku = page.getByRole("combobox", { name: "Артикул", exact: true })
    await sku.selectOption("731234501")
    await expect(ordered.locator("strong")).toHaveText("7")
    await sku.selectOption("731234503")
    await expect(ordered.locator("strong")).toHaveText("0")
    await expect(impressions.locator("strong")).toHaveText("—")
    await expect(stages.getByTitle(/^Конверсия в доставку/)).toHaveText("—")
  })

  await test.step("Экономика показывает суммы и цвет маржи и ROI по SKU", async () => {
    await page.getByRole("navigation", { name: "Подразделы" }).getByRole("link", { name: "Экономика", exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/ozon\/economics$/)
    await expect(page.getByRole("heading", { name: "Экономика по артикулам", exact: true })).toBeVisible()
    await expect(page.getByLabel("Начальная дата")).toHaveValue(from)
    await expect(page.getByLabel("Конечная дата")).toHaveValue(to)
    await expect(form).toHaveClass(/\badmin-overview-period\b/)
    await expect(periodLabel).toHaveText(expectedPeriod)
    await expect(page.getByText(/^Расходы CPC, CPO и FBO могут быть недоступны/)).toHaveCount(0)
    await expect(page.getByRole("checkbox", { name: "Только убыточные", exact: true })).toHaveCount(0)
    const table = page.locator("section.admin-panel").filter({
      has: page.getByRole("heading", { name: "Экономика по артикулам", exact: true }),
    }).getByRole("table")
    await expect(table.getByRole("columnheader")).toHaveText([
      "SKU", "Продано до возвратов, шт.", "Выручка до возвратов", "Себестоимость", "Комиссии и услуги",
      "Логистика", "Из них расходы по возвратам", "Оплата за клик (CPC)", "Оплата за заказ (CPO)",
      "Расходы FBO", "Прибыль", "На единицу", "Маржа", "ROI",
    ])
    const rowFor = (sku: string) => table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: sku, exact: true }) })
    const loss = rowFor("731234501")
    const gain = rowFor("731234502")
    const unknown = rowFor("731234503")
    const middle = rowFor("731234504")
    const sum = table.getByRole("row").filter({ hasText: "Итого по каналу" })
    await expect(table.getByRole("rowheader")).toHaveText([
      "731234501", "731234502", "731234503", "731234504", "Итого по каналу",
    ])
    await expect(loss.getByRole("cell", { name: /^[-−]1\s500\s₽$/ })).toBeVisible()
    await expect(loss.getByRole("cell", { name: /^800\s₽$/ })).toBeVisible()
    await expect(loss.getByRole("cell", { name: /^0\s₽$/ })).toBeVisible()
    await expect(gain.getByRole("cell", { name: /^1\s365\s₽$/ })).toBeVisible()
    await expect(gain.getByRole("cell", { name: /^455\s₽$/ })).toBeVisible()
    await expect(sum.getByRole("cell", { name: /^16\s600\s₽$/ })).toBeVisible()
    for (const [row, color, margin, roi] of [
      [loss, "red", /^[-−]27,3\s%$/, /^[-−]21,4\s%$/],
      [gain, "green", /^15\s%$/, /^19,5\s%$/],
      [middle, "yellow", /^10\s%$/, /^12,5\s%$/],
      [sum, "yellow", /^10\s%$/, /^12,5\s%$/],
    ] as const) {
      await expect(row.getByRole("cell").nth(-2).locator(`.admin-order-status.is-${color}`)).toHaveText(margin)
      await expect(row.getByRole("cell").nth(-1).locator(`.admin-order-status.is-${color}`)).toHaveText(roi)
    }
    for (const column of [-2, -1]) {
      const ratio = unknown.getByRole("cell").nth(column)
      await expect(ratio).toHaveText("—")
      await expect(ratio.locator(".admin-order-status")).toHaveCount(0)
    }
  })

  await test.step("Все карточки экономики открывают финансовую разбивку Ozon", async () => {
    const kpis = page.locator(".admin-kpis")
    for (const [label, value] of [
      ["Выручка", /^16\s600\s₽$/],
      ["Прибыль", /^1\s660\s₽$/],
      ["Маржа", /^10\s%$/],
      ["ROI", /^12,5\s%$/],
    ] as const) {
      await kpis.getByRole("button", { name: new RegExp(`^${label} `) }).click()
      const dialog = page.getByRole("dialog", { name: label, exact: true })
      await expect(dialog.getByRole("columnheader", { name: "Ozon", exact: true })).toBeVisible()
      await expect(dialog.getByText(expectedPeriod, { exact: true })).toBeVisible()
      await expect(dialog.locator("tr.is-selected td").first()).toHaveText(value)
      const returns = dialog.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Возвраты покупателям", exact: true }) })
      await expect(returns.getByRole("cell").first()).toHaveText(/^[-−]1\s660\s₽$/)
      const fbo = dialog.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Расходы FBO", exact: true }) })
      await expect(fbo.getByRole("cell").first()).toHaveText(/^100\s₽$/)
      await dialog.getByRole("button", { name: "Закрыть", exact: true }).click()
      await expect(dialog).toBeHidden()
    }
  })

  await test.step("Сводка использует тот же период, алиас открывает воронку", async () => {
    await page.getByRole("navigation", { name: "Разделы админки" }).getByRole("link", { name: "Сводка", exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/overview$/)
    await expect(page.getByRole("heading", { name: "Сводка продаж", exact: true })).toBeVisible()
    await expect(form).toHaveClass(/\badmin-overview-period\b/)
    await expect(periodLabel).toHaveText(expectedPeriod)
    await page.goto("/admin/ozon")
    await expect(page).toHaveURL(/\/admin\/ozon\/funnel$/)
    await expect(page.getByRole("heading", { name: "Воронка Ozon", exact: true })).toBeVisible()
  })
})
