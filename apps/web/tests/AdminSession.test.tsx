import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, expect, test, vi } from "vitest"
import { AdminLayout } from "../src/AdminLayout"
import { AdminSession } from "../src/AdminSession"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function renderAdminLayout() {
  render(
    <MemoryRouter initialEntries={["/admin"]}>
      <Routes>
        <Route path="/admin" element={<AdminSession><AdminLayout /></AdminSession>}>
          <Route index element={<div>Содержимое админки</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

test("без сессии показывает вход и не отображает содержимое админки", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })))
  render(<AdminSession><div>Секретные данные</div></AdminSession>)
  expect(await screen.findByRole("heading", { name: "Вход в админку" })).toBeVisible()
  expect(screen.queryByText("Секретные данные")).not.toBeInTheDocument()
})

test.each([204, 401])("возвращает ко входу после ответа %i при выходе", async status => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ csrf_token: "csrf-value" }))
    .mockResolvedValueOnce(new Response(null, { status }))
  vi.stubGlobal("fetch", request)
  renderAdminLayout()
  expect(await screen.findByText("Содержимое админки")).toBeVisible()
  const rail = screen.getByRole("complementary")
  fireEvent.click(within(rail).getByRole("button", { name: "Выйти" }))
  await waitFor(() => expect(screen.queryByText("Содержимое админки")).not.toBeInTheDocument())
  expect(screen.getByRole("heading", { name: "Вход в админку" })).toBeVisible()
  expect(request).toHaveBeenLastCalledWith("/api/admin/auth/logout", expect.objectContaining({
    method: "POST",
    headers: { "X-CSRF-Token": "csrf-value" },
    credentials: "same-origin",
  }))
})

test("сайдбар позволяет повторить выход после ошибки сети", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ csrf_token: "csrf-value" }))
    .mockRejectedValueOnce(new TypeError("Network error"))
    .mockResolvedValueOnce(new Response(null, { status: 204 })))
  renderAdminLayout()

  const rail = within(await screen.findByRole("complementary"))
  fireEvent.click(rail.getByRole("button", { name: "Выйти" }))
  expect(await rail.findByRole("alert")).toBeVisible()
  expect(screen.getByText("Содержимое админки")).toBeVisible()
  fireEvent.click(rail.getByRole("button", { name: "Выйти" }))
  expect(await screen.findByRole("heading", { name: "Вход в админку" })).toBeVisible()
})

test("одноразовый код используется для регистрации ключа доступа", async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ publicKey: {
      challenge: "AQID",
      rp: { id: "localhost", name: "ELTON & DECOR" },
      user: { id: "BAUG", name: "owner@example.test", displayName: "Owner" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      excludeCredentials: [{ type: "public-key", id: "BwgJ" }],
    } }))
    .mockResolvedValueOnce(Response.json({ registered: true }))
  const create = vi.fn().mockResolvedValue({
    id: "credential",
    rawId: new Uint8Array([1, 2, 3]).buffer,
    type: "public-key",
    response: {
      attestationObject: new Uint8Array([4, 5]).buffer,
      clientDataJSON: new Uint8Array([6, 7]).buffer,
      getTransports: () => ["internal"],
    },
    getClientExtensionResults: () => ({}),
  })
  vi.stubGlobal("fetch", request)
  vi.stubGlobal("PublicKeyCredential", class {})
  vi.stubGlobal("navigator", { credentials: { create } })
  render(<AdminSession><div>Содержимое админки</div></AdminSession>)
  fireEvent.click(await screen.findByRole("button", { name: "Зарегистрировать ключ доступа" }))
  fireEvent.change(screen.getByLabelText("Одноразовый код регистрации"), { target: { value: "temporary-code" } })
  fireEvent.click(screen.getByRole("button", { name: "Зарегистрировать ключ" }))
  expect(await screen.findByText("Ключ доступа зарегистрирован. Теперь можно войти.")).toBeVisible()
  expect(create).toHaveBeenCalledOnce()
  expect(request).toHaveBeenLastCalledWith("/api/admin/auth/enrollment/verify", expect.objectContaining({ method: "POST" }))
})

test("после пароля проверяет ключ и создаёт сессию", async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ publicKey: {
      challenge: "AQID",
      rpId: "localhost",
      allowCredentials: [{ type: "public-key", id: "BAUG" }],
      userVerification: "required",
    } }))
    .mockResolvedValueOnce(Response.json({ csrf_token: "csrf-value" }))
  const get = vi.fn().mockResolvedValue({
    id: "credential",
    rawId: new Uint8Array([1, 2, 3]).buffer,
    type: "public-key",
    response: {
      authenticatorData: new Uint8Array([4]).buffer,
      clientDataJSON: new Uint8Array([5]).buffer,
      signature: new Uint8Array([6]).buffer,
      userHandle: null,
    },
    getClientExtensionResults: () => ({}),
  })
  vi.stubGlobal("fetch", request)
  vi.stubGlobal("PublicKeyCredential", class {})
  vi.stubGlobal("navigator", { credentials: { get } })
  render(<AdminSession><div>Содержимое админки</div></AdminSession>)
  fireEvent.change(await screen.findByLabelText("Email"), { target: { value: "owner@example.test" } })
  fireEvent.change(screen.getByLabelText("Пароль"), { target: { value: "password" } })
  fireEvent.click(screen.getByRole("button", { name: "Войти" }))
  expect(await screen.findByText("Содержимое админки")).toBeVisible()
  expect(get).toHaveBeenCalledOnce()
  expect(request).toHaveBeenLastCalledWith("/api/admin/auth/verify", expect.objectContaining({ method: "POST" }))
})
