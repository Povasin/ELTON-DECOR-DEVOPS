import { render, screen, within } from "@testing-library/react"
import { MemoryRouter, Outlet, Route, Routes } from "react-router"
import { expect, test, vi } from "vitest"
import { AdminCatalogPage } from "../src/AdminCatalogPage"
import type { CatalogProduct } from "../src/api"

const products = [
  { offer_id: "100", title: "Керамическая ваза", stock_fbo: 5 },
  { offer_id: "200", title: "Искусственные цветы", stock_fbo: 0 },
  { offer_id: "300", title: "Декоративная композиция", stock_fbo: null },
].map((product): CatalogProduct => ({
  ...product,
  description: "",
  price_kopecks: 150_000,
  category: "",
  color: "",
  size: "",
  material: "",
  images: [],
  videos: [],
  stock_checked_at: null,
  in_stock: product.stock_fbo !== null && product.stock_fbo > 0,
}))

function renderCatalog(catalog: CatalogProduct[]) {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(async path => Response.json(
    path === "/api/products" ? catalog : { rows: [] },
  )))
  render(
    <MemoryRouter>
      <Routes>
        <Route element={<Outlet context={{ from: "2026-03-01", to: "2026-03-05" }} />}>
          <Route index element={<AdminCatalogPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

test("показывает остаток каждого товара и отличает ноль от неизвестного остатка", async () => {
  renderCatalog(products)

  const headers = screen.getAllByRole("columnheader")
  const stockColumn = headers.indexOf(screen.getByRole("columnheader", { name: "Остаток FBO" }))
  const expectedStock = ["5", "0", "—"]

  for (const [index, product] of products.entries()) {
    const row = await screen.findByRole("row", { name: new RegExp(product.title) })
    expect(row.children[stockColumn]).toHaveTextContent(expectedStock[index])
  }
})

test("показывает все товары и ссылки на редактирование без поля поиска", async () => {
  renderCatalog(products)
  await screen.findByRole("rowheader", { name: "Керамическая ваза" })

  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument()
  expect(screen.getAllByRole("rowheader")).toHaveLength(products.length)
  const row = screen.getByRole("row", { name: /Искусственные цветы/ })
  expect(within(row).getByRole("link", { name: "Редактировать Искусственные цветы" }))
    .toHaveAttribute("href", "/admin/products/edit?offer_id=200")
})

test("в пустом каталоге предлагает открыть форму добавления товара", async () => {
  renderCatalog([])

  expect(await screen.findByText("Товаров пока нет")).toBeVisible()
  expect(screen.getByRole("link", { name: "Добавить товар" }))
    .toHaveAttribute("href", "/admin/products/new")
})
