import { expect, test } from "@playwright/test"
import type { Page, Response } from "@playwright/test"
import { loginCustomer, otherPickupPoint, stubMapTiles } from "./customer-checkout-fixture"

const endpoint = "/api/customer/checkout/pickup-estimates"
const detailsEndpoint = "/api/customer/profile/details"
const catalogFixture = "/__test/pickup-estimate-catalog"
const savedContact = "+79000000107"
const displayedContact = "+7 (900) 000-01-07"
const vase = { offer_id: "eta-vase", title: "Ваза для проверки доставки" }
const flowers = { offer_id: "eta-flowers", title: "Цветы для проверки доставки" }
const oneOfEach = [{ offer_id: vase.offer_id, quantity: 1 }, { offer_id: flowers.offer_id, quantity: 1 }]
const twoVases = [{ offer_id: vase.offer_id, quantity: 2 }]
const formatter = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" })
const dayMs = 24 * 60 * 60 * 1000

type EstimateResult = {
  status: string
  delivery_date: string | null
  items: { offer_id: string; delivery_date: string | null }[]
}

function waitForEstimate(page: Page, mode: "individual" | "order", lines: { offer_id: string; quantity: number }[], pointId?: string) {
  return page.waitForResponse(response => {
    const request = response.request()
    if (new URL(response.url()).pathname !== endpoint || request.method() !== "POST") return false
    const body = request.postDataJSON() as { mode: string; lines: typeof lines; pickup_point_id?: string }
    return body.mode === mode && (pointId === undefined || body.pickup_point_id === pointId)
      && (mode === "individual" || body.lines.length === lines.length)
      && lines.every(line => body.lines.some(item => item.offer_id === line.offer_id && item.quantity === line.quantity))
  })
}

async function quote(response: Response) {
  expect(response.status()).toBe(200)
  const result = await response.json() as EstimateResult
  expect(result.status).toBe("ok")
  return result
}

function lineDate(estimate: EstimateResult, offerId: string) {
  const date = estimate.items.find(item => item.offer_id === offerId)?.delivery_date
  expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  return date as string
}

function displayDate(date: string) {
  return formatter.format(new Date(date))
}

test.beforeEach(async ({ request }) => {
  await expect(await request.post(catalogFixture)).toBeOK()
})

test.afterEach(async ({ request }) => {
  await expect(await request.delete(catalogFixture)).toBeOK()
})

test("дата выдачи Ozon меняется по выбранным товарам и пункту выдачи", async ({ page }, testInfo) => {
  await stubMapTiles(page)
  const phoneRequests: string[] = []
  page.on("request", request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith("/api/customer/checkout/phone/")) phoneRequests.push(path)
  })
  const addVase = page.getByRole("button", { name: `Добавить в корзину: ${vase.title}`, exact: true })
  const addFlowers = page.getByRole("button", { name: `Добавить в корзину: ${flowers.title}`, exact: true })

  await page.goto("/catalog")
  await expect(addVase).toContainText("В корзину")
  await expect(addVase).not.toHaveAccessibleDescription(/Доставим/)
  await loginCustomer(page, "eta-customer@example.test")
  const edit = page.getByRole("button", { name: "Редактировать", exact: true })
  const editDialog = page.getByRole("dialog", { name: "Редактирование профиля", exact: true })
  const contactField = editDialog.getByRole("textbox", { name: "Телефон", exact: true })
  const save = editDialog.getByRole("button", { name: "Сохранить", exact: true })
  const savedDetails = () => page.waitForResponse(response =>
    response.request().method() === "PUT" && new URL(response.url()).pathname === detailsEndpoint,
  )

  await edit.click()
  await expect(contactField).toHaveValue("+7 (900) 000-01-06")
  await expect(contactField).toHaveAccessibleDescription("Передаём номер Ozon для расчёта доставки.")
  await contactField.fill("8 (900) 000-01-06")
  const sameContactSaved = savedDetails()
  await save.click()
  const sameContact = await sameContactSaved
  expect(sameContact.status()).toBe(200)
  expect(sameContact.request().postDataJSON()).not.toHaveProperty("contact_phone")
  expect(await sameContact.json()).toMatchObject({ phone: "+79000000106", contact_phone: "+79000000106" })
  await expect(editDialog).toBeHidden()

  await edit.click()
  await contactField.fill("8 (900) 000-01-07")
  const changedContactSaved = savedDetails()
  await save.click()
  const changedContact = await changedContactSaved
  expect(changedContact.status()).toBe(200)
  expect(changedContact.request().postDataJSON()).toMatchObject({ contact_phone: savedContact })
  expect(await changedContact.json()).toMatchObject({ phone: null, contact_phone: savedContact })
  await expect(editDialog).toBeHidden()
  await page.reload()
  await expect(page.locator(".account-profile-data").getByText(displayedContact, { exact: true })).toBeVisible()
  expect(phoneRequests).toEqual([])

  const catalogQuote = waitForEstimate(page, "individual", oneOfEach)
  await page.goto("/catalog")
  const catalogDates = await quote(await catalogQuote)
  const vaseDate = lineDate(catalogDates, vase.offer_id)
  const flowersDate = lineDate(catalogDates, flowers.offer_id)
  expect(Date.parse(flowersDate) - Date.parse(vaseDate)).toBe(2 * dayMs)
  await expect(addVase).toContainText(displayDate(vaseDate))
  await expect(addVase).toHaveAccessibleDescription(`Доставим ${displayDate(vaseDate)}`)
  await expect(addFlowers).toContainText(displayDate(flowersDate))
  await addVase.scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath("pickup-estimate-catalog.png") })
  await addVase.click()
  await expect(page.getByRole("link", { name: "Количество товаров в корзине: 1", exact: true })).toBeVisible()

  await page.getByRole("link", { name: flowers.title, exact: true }).click()
  await expect(page.getByRole("heading", { name: flowers.title, exact: true })).toBeVisible()
  const detailAddFlowers = page.getByRole("region", { name: flowers.title, exact: true })
    .getByRole("button", { name: `Добавить в корзину: ${flowers.title}`, exact: true })
  await expect(detailAddFlowers).toContainText(displayDate(flowersDate))
  await expect(detailAddFlowers).toHaveAccessibleDescription(`Доставим ${displayDate(flowersDate)}`)
  await detailAddFlowers.click({ timeout: 5000 })
  const cartWithBoth = page.getByRole("link", { name: "Количество товаров в корзине: 2", exact: true })
  await expect(cartWithBoth).toBeVisible()
  const cartEstimate = waitForEstimate(page, "order", oneOfEach)
  await cartWithBoth.click()
  const summary = page.getByRole("region", { name: "Сумма заказа", exact: true })
  expect((await quote(await cartEstimate)).delivery_date).toBe(flowersDate)
  await expect(summary.getByText(`Доставим ${displayDate(flowersDate)}`, { exact: true })).toBeVisible()

  await page.getByRole("button", { name: `Увеличить количество: ${vase.title}`, exact: true }).click()
  const selectedEstimate = waitForEstimate(page, "order", twoVases)
  await page.getByRole("checkbox", { name: `Выбрать ${flowers.title} для заказа`, exact: true }).uncheck()
  const selectedDate = (await quote(await selectedEstimate)).delivery_date as string
  expect(Date.parse(selectedDate) - Date.parse(vaseDate)).toBe(4 * dayMs)
  await expect(summary.getByText(`Доставим ${displayDate(selectedDate)}`, { exact: true })).toBeVisible()
  await summary.getByRole("link", { name: "Перейти к оформлению", exact: true }).click()
  await expect(page).toHaveURL("/checkout")
  const checkoutPhone = page.getByLabel("Телефон", { exact: true })
  await expect(checkoutPhone).toHaveValue(displayedContact)
  await expect(summary.getByText(`Доставим ${displayDate(selectedDate)}`, { exact: true })).toBeVisible()

  const pickup = page.getByRole("group", { name: "Пункт выдачи", exact: true })
  await pickup.getByRole("button", { name: "Изменить", exact: true }).click()
  const addresses = pickup.getByRole("list", { name: "Адреса пунктов выдачи", exact: true })
  await addresses.getByRole("button", { name: otherPickupPoint.address, exact: true }).click()
  const changedEstimate = waitForEstimate(page, "order", twoVases, otherPickupPoint.id)
  await pickup.getByRole("button", { name: "Подтвердить выбор", exact: true }).click()
  const changedDate = (await quote(await changedEstimate)).delivery_date as string
  expect(Date.parse(changedDate) - Date.parse(selectedDate)).toBe(2 * dayMs)
  const newLabel = `Доставим ${displayDate(changedDate)}`
  await expect(summary.getByText(newLabel, { exact: true })).toBeVisible()

  await checkoutPhone.fill("+79000000101")
  await expect(summary.getByText(newLabel, { exact: true })).toHaveCount(0)
  await expect(summary.getByText("Сохраните номер в профиле, чтобы узнать дату доставки.", { exact: true })).toBeVisible()
  await checkoutPhone.fill(savedContact)
  await expect(summary.getByText(newLabel, { exact: true })).toBeVisible()

  await page.getByRole("radio", { name: "Курьером", exact: true }).check()
  await expect(summary.getByText(/Доставим/)).toHaveCount(0)
  await page.getByRole("radio", { name: "В пункт выдачи Ozon", exact: true }).check()
  await expect(summary.getByText(newLabel, { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath("pickup-estimate-checkout.png") })
  await summary.getByRole("button", { name: "Перейти к оплате", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Оплата заказа", exact: true })).toBeVisible()
  await expect(page.getByText(newLabel, { exact: true })).toBeVisible()
  await expect(page.getByLabel("Код из СМС", { exact: true })).toHaveCount(0)
  expect(phoneRequests).toEqual([])
})
