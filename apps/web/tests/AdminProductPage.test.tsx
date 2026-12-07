import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter } from "react-router"
import { expect, test, vi } from "vitest"
import { AdminProductPage } from "../src/AdminProductPage"
import type { ImportedProduct } from "../src/api"

vi.mock("../src/AdminSession", () => ({ useAdminSession: () => ({ csrfToken: "qa-csrf-token" }) }))

const importedProduct: ImportedProduct = {
  offer_id: "test-vase",
  title: "Ваза из тестового каталога",
  description: "Керамическая ваза для цветов",
  images: [],
  videos: [],
  stock_fbo: 5,
}

function renderEditor() {
  const request = vi.fn<typeof fetch>()
  vi.stubGlobal("fetch", (path: RequestInfo | URL, init?: RequestInit) => {
    if (path === "/api/products") return Promise.resolve(Response.json([]))
    return request(path, init)
  })
  render(
    <MemoryRouter initialEntries={["/admin/products/new"]}>
      <AdminProductPage />
    </MemoryRouter>,
  )
  return request
}

function importBySku() {
  fireEvent.change(screen.getByLabelText("Поиск товара по"), { target: { value: "sku" } })
  const importForm = screen.getByRole("form", { name: "Импорт из Ozon" })
  fireEvent.change(within(importForm).getByLabelText("SKU Ozon"), { target: { value: "12345" } })
  fireEvent.click(screen.getByRole("button", { name: "Загрузить из Ozon" }))
}

test("заполняет форму по SKU и отправляет отредактированную карточку с ценой в копейках", async () => {
  const request = renderEditor()
  request.mockResolvedValueOnce(Response.json(importedProduct))
  const title = screen.getByLabelText("Название")
  const price = screen.getByLabelText("Цена сайта, ₽")
  expect(title).toBeDisabled()
  expect(price).toBeDisabled()

  importBySku()
  await waitFor(() => expect(title).toHaveValue(importedProduct.title))
  expect(title).toBeEnabled()
  expect(screen.getByLabelText("Описание")).toHaveValue(importedProduct.description)
  expect(screen.getByText("Артикул продавца test-vase · Остаток FBO 5")).toBeVisible()
  expect(request).toHaveBeenNthCalledWith(1, "/api/admin/ozon/product?sku=12345", expect.objectContaining({
    headers: { "X-CSRF-Token": "qa-csrf-token" },
  }))

  fireEvent.change(title, { target: { value: "Белая керамическая ваза" } })
  fireEvent.change(price, { target: { value: "1290,50" } })
  fireEvent.change(screen.getByLabelText("Объём, л"), { target: { value: "0,75" } })
  fireEvent.change(screen.getByLabelText("Страна-изготовитель"), { target: { value: "Россия" } })

  request.mockImplementationOnce(async (_path, init) => Response.json({
    ...importedProduct,
    ...JSON.parse(String(init?.body)),
    in_stock: true,
    stock_checked_at: "2026-01-01T10:00:00Z",
  }, { status: 201 }))
  fireEvent.click(screen.getByRole("button", { name: "Сохранить товар" }))

  expect(await screen.findByText("Товар сохранён.")).toBeVisible()
  expect(request).toHaveBeenNthCalledWith(2, "/api/admin/products", expect.objectContaining({ method: "POST" }))
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toMatchObject({
    offer_id: importedProduct.offer_id,
    title: "Белая керамическая ваза",
    price_kopecks: 129_050,
    volume_ml: 750,
    specifications: { country: "Россия" },
  })
})

test("оставляет сохранение недоступным при ошибке импорта", async () => {
  const request = renderEditor()
  request.mockResolvedValueOnce(Response.json({}, { status: 404 }))

  importBySku()

  expect(await screen.findByText("Товар с таким артикулом не найден.")).toBeVisible()
  expect(screen.getByRole("button", { name: "Сохранить товар" })).toBeDisabled()
  expect(request).toHaveBeenCalledTimes(1)
})
