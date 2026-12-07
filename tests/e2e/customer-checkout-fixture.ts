import { expect } from "@playwright/test"
import type { Page } from "@playwright/test"
import type { CatalogProduct } from "../../apps/web/src/api"

export const pickupPoint = { id: "817001", address: "Ярославль, улица Кирова, дом 10", latitude: 57.6261, longitude: 39.8845 }
export const otherPickupPoint = { id: "817002", address: "Ярославль, улица Свободы, дом 15", latitude: 57.6250, longitude: 39.8759 }
const tileFixture = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=",
  "base64",
)
const product: CatalogProduct = {
  offer_id: "customer-auth-qa",
  title: "Ваза «Рельеф»",
  price_kopecks: 169_000,
  old_price_kopecks: 199_000,
  volume_ml: 600,
  description: "Демонстрационная ваза",
  category: "Вазы",
  color: "Молочный",
  size: "15",
  material: "Керамика",
  images: ["/assets/product-1.webp"],
  videos: [],
  stock_fbo: 2,
  stock_checked_at: null,
  in_stock: true,
}

export async function stubMapTiles(page: Page) {
  await page.route("https://tile.openstreetmap.org/**", route => route.fulfill({
    contentType: "image/png", body: tileFixture,
  }))
}

export async function loginCustomer(page: Page, emailAddress: string) {
  await page.goto("/login")
  await page.getByLabel("Электронная почта", { exact: true }).fill(emailAddress)
  await page.getByLabel("Пароль", { exact: true }).fill("local browser test password")
  await page.getByRole("button", { name: "Получить код", exact: true }).click()
  await expect(page.getByLabel("Код из письма", { exact: true })).toBeVisible()
  const sent = await page.request.get("/__test/customer-code/email", { params: { recipient: emailAddress } })
  await expect(sent).toBeOK()
  const { code } = await sent.json() as { code: string }
  await page.getByLabel("Код из письма", { exact: true }).fill(code)
  await page.getByRole("button", { name: "Войти", exact: true }).click()
  await expect(page).toHaveURL("/account")
  await expect(page.getByRole("heading", { name: "Личный кабинет", exact: true })).toBeVisible()
  const consent = page.getByRole("button", { name: "Отклонить", exact: true })
  if (await consent.isVisible()) await consent.click()
}

export async function openCheckoutFromCart(page: Page) {
  await page.route("**/api/products", route => route.fulfill({
    json: [{ ...product, images: product.images.map(image => new URL(image, route.request().url()).href) }],
  }))
  await page.goto("/catalog")
  await page.getByRole("button", { name: `Добавить в корзину: ${product.title}`, exact: true }).click()
  const consent = page.getByRole("button", { name: "Отклонить", exact: true })
  if (await consent.isVisible()) await consent.click()
  await page.getByRole("link", { name: "Количество товаров в корзине: 1", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Корзина", exact: true })).toBeVisible()
  await page.getByText("Перейти к оформлению", { exact: true }).click()
}
