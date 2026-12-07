import { expect, test } from "@playwright/test"

test("владелец регистрирует ключ и входит в админку", async ({ page }) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("WebAuthn.enable")
  const authenticator = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  const anonymous = await page.request.post("https://localhost:8443/api/admin/products", { data: {} })
  expect(anonymous.status()).toBe(401)
  const anonymousMedia = await page.request.post("https://localhost:8443/api/admin/media", { data: {} })
  expect(anonymousMedia.status()).toBe(401)
  await page.goto("https://localhost:8443/admin")
  await page.getByRole("button", { name: "Зарегистрировать ключ доступа" }).click()
  await page.getByLabel("Одноразовый код регистрации").fill("test-registration-token-0123456789-auth")
  await page.getByRole("button", { name: "Зарегистрировать ключ", exact: true }).click()
  await expect(page.getByText("Ключ доступа зарегистрирован. Теперь можно войти.")).toBeVisible()
  const expired = await page.request.post("https://localhost:8443/api/admin/auth/enrollment/options", {
    headers: { Origin: "https://localhost:8443" },
    data: { token: "test-registration-token-0123456789-expired" },
  })
  expect(expired.status()).toBe(401)
  const reused = await page.request.post("https://localhost:8443/api/admin/auth/enrollment/options", {
    headers: { Origin: "https://localhost:8443" },
    data: { token: "test-registration-token-0123456789-auth" },
  })
  expect(reused.status()).toBe(401)
  await cdp.send("WebAuthn.clearCredentials", { authenticatorId: authenticator.authenticatorId })
  await page.getByRole("button", { name: "Зарегистрировать ключ доступа" }).click()
  await page.getByLabel("Одноразовый код регистрации").fill("test-registration-token-0123456789-backup")
  await page.getByRole("button", { name: "Зарегистрировать ключ", exact: true }).click()
  await expect(page.getByText("Ключ доступа зарегистрирован. Теперь можно войти.")).toBeVisible()
  await page.getByLabel("Email").fill("owner@example.test")
  await page.getByLabel("Пароль").fill("only-for-testing-password")
  await page.getByRole("button", { name: "Войти", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Сайт / Товары" })).toBeVisible()
  const csrf = await page.evaluate(async () => {
    const response = await fetch("/api/admin/auth/session")
    return (await response.json()).csrf_token as string
  })
  const noCsrf = await page.request.post("https://localhost:8443/api/admin/products", {
    headers: { Origin: "https://localhost:8443" }, data: {},
  })
  expect(noCsrf.status()).toBe(403)
  const badOrigin = await page.request.post("https://localhost:8443/api/admin/products", {
    headers: { Origin: "https://evil.example", "X-CSRF-Token": csrf }, data: {},
  })
  expect(badOrigin.status()).toBe(403)
  const invalidFields = await page.request.post("https://localhost:8443/api/admin/products", {
    headers: { Origin: "https://localhost:8443", "X-CSRF-Token": csrf },
    data: { offer_id: "e2e-vase-101", title: "Test", price_kopecks: -1, stock_fbo: 999 },
  })
  expect(invalidFields.status()).toBe(422)
  await page.getByRole("button", { name: "Выйти", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Вход в админку" })).toBeVisible()
  const afterLogout = await page.request.post("https://localhost:8443/api/admin/products", {
    headers: { Origin: "https://localhost:8443", "X-CSRF-Token": csrf }, data: {},
  })
  expect(afterLogout.status()).toBe(401)
})
