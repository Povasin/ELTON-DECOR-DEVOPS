import { expect, test } from "@playwright/test"
import type { Page } from "@playwright/test"
import { openCheckoutFromCart, otherPickupPoint, pickupPoint, stubMapTiles } from "./customer-checkout-fixture"

const customer = {
  name: "Анна",
  email: "customer@example.test",
  phone: "+79000000101",
}
const establishedEmail = "existing-customer@example.test"
const establishedPhone = "+7 (900) 000-01-02"
const newPhone = "+79000000103"
const password = "local browser test password"
const prefix = "/api/customer/auth"
const checkoutPrefix = "/api/customer/checkout"
const { id: pickupId, address: pickupAddress } = pickupPoint
const { address: otherPickupAddress } = otherPickupPoint

function authPage(page: Page) {
  const email = page.locator('input[type="email"]')
  const code = page.locator('input[autocomplete="one-time-code"]')
  const phone = page.locator('input[type="tel"]')

  async function submit(field: typeof email) {
    await page.locator("form").filter({ has: field }).locator('button[type="submit"]').click()
  }

  async function readEmailCode(recipient: string) {
    const response = await page.request.get("/__test/customer-code/email", { params: { recipient } })
    await expect(response).toBeOK()
    const { code: deliveredCode } = await response.json() as { code: string }
    return deliveredCode
  }

  return { email, code, phone, submit, readEmailCode }
}

function checkoutPage(page: Page) {
  const heading = page.getByRole("heading", { name: "Оформление заказа", exact: true })
  const pay = page.getByRole("region", { name: "Сумма заказа", exact: true })
    .getByRole("button", { name: "Перейти к оплате", exact: true })
  const choosePickup = page.getByRole("button", { name: "Выбрать пункт выдачи", exact: true })
  const pickupSection = page.getByRole("group", { name: "Пункт выдачи", exact: true })
  const pickupMap = pickupSection.getByRole("region", { name: "Карта пунктов выдачи Ozon", exact: true })
  const pickupList = pickupSection.getByRole("list", { name: "Адреса пунктов выдачи", exact: true })
  const candidate = pickupList.getByRole("button", { name: pickupAddress, exact: true })
  const pin = pickupMap.getByRole("button", { name: pickupAddress, exact: true })
  const confirmPickup = pickupSection.getByRole("button", { name: "Подтвердить выбор", exact: true })
  const sms = page.getByLabel("Код из СМС", { exact: true })
  const separateSms = page.getByRole("button", { name: "Получить код по СМС", exact: true })

  async function expectPickupMap() {
    await expect(choosePickup).toHaveCount(0)
    await expect(pickupMap).toBeVisible()
    await expect(candidate).toBeVisible()
    await pin.scrollIntoViewIfNeeded()
    await expect(pin).toBeInViewport()
    await expect(confirmPickup).toBeDisabled()
  }

  async function expectSelectedPickup() {
    await expect(pickupMap).toBeHidden()
    const savedAddress = pickupSection.getByRole("textbox", { name: "Адрес пункта выдачи", exact: true })
    await expect(savedAddress).toHaveValue(pickupAddress)
    await expect(savedAddress).not.toBeEditable()
    await expect(pickupSection.locator('input[name="map_point_id"]')).toHaveValue(pickupId)
    await expect(pickupSection.getByRole("button", { name: "Изменить", exact: true })).toBeVisible()
  }

  async function selectPickup(control = candidate) {
    await control.click()
    await expect(candidate).toHaveAttribute("aria-pressed", "true")
    await confirmPickup.click()
    await expectSelectedPickup()
  }

  async function expectPayment() {
    await expect(page).toHaveURL("/checkout")
    await expect(page.getByRole("heading", { name: "Оплата заказа", exact: true })).toBeVisible()
    await expect(page.getByText("Онлайн-оплата пока недоступна.", { exact: true })).toBeVisible()
    await expect(sms).toHaveCount(0)
  }

  async function backToCheckout() {
    await page.getByText("Вернуться к оформлению", { exact: true }).click()
    await expect(page).toHaveURL("/checkout")
    await expect(heading).toBeVisible()
    await expect(pay).toBeVisible()
    await expect(pay).toBeFocused()
  }

  return {
    heading, pay, pickupSection, pickupMap, pickupList, pin, sms, separateSms,
    expectPickupMap, selectPickup, expectSelectedPickup, expectPayment, backToCheckout,
  }
}

test("регистрация открывает кабинет по почте, а тестовое оформление проходит без СМС", async ({ page }, testInfo) => {
  await stubMapTiles(page)
  const { email, code, phone, submit, readEmailCode } = authPage(page)
  const checkout = checkoutPage(page)
  const checkoutMutations: string[] = []
  page.on("request", request => {
    const path = new URL(request.url()).pathname
    if (path.startsWith(`${checkoutPrefix}/phone/`) && request.method() === "POST") checkoutMutations.push(path)
  })

  await page.goto("/catalog")
  await page.getByRole("button", { name: "Разрешить аналитику", exact: true }).click()
  await page.getByRole("link", { name: "Зарегистрироваться", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Регистрация", exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath("customer-registration.png"), fullPage: true })
  await page.getByLabel("Имя", { exact: true }).fill(customer.name)
  await email.fill(customer.email)
  const newPasswords = page.locator('input[autocomplete="new-password"]')
  await expect(newPasswords).toHaveCount(2)
  await newPasswords.nth(0).fill(password)
  await newPasswords.nth(1).fill(password)
  await page.getByRole("checkbox", { name: /Принимаю пользовательское соглашение/ }).check()
  await page.getByRole("checkbox", { name: /Согласен на обработку персональных данных/ }).check()
  await submit(email)
  await expect(page.getByLabel("Код из письма", { exact: true })).toBeVisible()
  await code.fill(await readEmailCode(customer.email))
  await submit(code)
  await expect(page).toHaveURL("/account")
  await expect(page.getByRole("heading", { name: "Личный кабинет", exact: true })).toBeVisible()
  await expect(page.getByText(customer.email, { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Отклонить", exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem("elton-decor:analytics-consent-v2"))).toBe("granted")
  await expect(phone).toHaveCount(0)
  expect(checkoutMutations).toEqual([])
  await page.screenshot({ path: testInfo.outputPath("customer-account.png"), fullPage: true })
  await page.reload()
  await expect(page.getByText(customer.email, { exact: true })).toBeVisible()

  await page.setViewportSize({ width: 1704, height: 912 })
  const lookup = page.waitForResponse(response => {
    return new URL(response.url()).pathname === `${checkoutPrefix}/pickup-points`
      && response.request().method() === "GET"
  })
  await openCheckoutFromCart(page)
  await expect(page).toHaveURL("/checkout")
  await expect(checkout.heading).toBeVisible()
  await phone.fill(customer.phone)
  await expect(page.getByRole("heading", { name: "Доставка Ozon", exact: true })).toBeVisible()
  await expect(page.getByRole("radio", { name: "В пункт выдачи Ozon", exact: true })).toBeChecked()
  await expect(checkout.pickupMap).toBeVisible()
  await expect(page.getByText(/Сроки и стоимость доставки по составу заказа/)).toHaveCount(0)
  await expect(checkout.separateSms).toHaveCount(0)
  await expect(checkout.sms).toHaveCount(0)
  await checkout.pay.click()
  await expect(page.getByText("Выберите пункт выдачи Ozon.", { exact: true })).toBeVisible()
  await expect(checkout.pickupSection).toBeFocused()
  await expect(checkout.heading).toBeVisible()
  await expect(checkout.sms).toHaveCount(0)
  expect(checkoutMutations).toEqual([])

  await checkout.expectPickupMap()
  const desktopLookup = await lookup
  expect(desktopLookup.status()).toBe(200)
  await expect(checkout.pickupSection.getByRole("combobox", { name: "Город", exact: true })).toHaveCount(0)
  await expect(checkout.pickupSection.getByRole("button", { name: "Моё местоположение", exact: true })).toHaveCount(0)
  await expect(checkout.pickupSection.getByText(/не удалось определить местоположение/i)).toHaveCount(0)
  const markerLogo = checkout.pin.locator("img")
  await expect(markerLogo).toHaveAttribute("src", "/assets/ozon-pickup-mark.svg")
  await expect.poll(() => markerLogo.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  const desktopRadius = Number(new URL(desktopLookup.url()).searchParams.get("radius_km"))
  await checkout.pickupMap.hover()
  const zoomInLookup = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === `${checkoutPrefix}/pickup-points` && Number(url.searchParams.get("radius_km")) < desktopRadius
  })
  await page.mouse.wheel(0, -60)
  expect((await zoomInLookup).status()).toBe(200)
  const zoomOutLookup = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === `${checkoutPrefix}/pickup-points` && Number(url.searchParams.get("radius_km")) === desktopRadius
  })
  await page.mouse.wheel(0, 60)
  expect((await zoomOutLookup).status()).toBe(200)
  await expect(checkout.pickupList.getByRole("button", { name: otherPickupAddress, exact: true })).toBeVisible()
  const addressFilter = checkout.pickupSection.getByRole("searchbox", { name: "Адрес в списке", exact: true })
  await addressFilter.fill("Кирова")
  await expect(checkout.pickupList.getByRole("button", { name: otherPickupAddress, exact: true })).toHaveCount(0)
  await addressFilter.clear()
  await expect(checkout.pickupList.getByRole("button", { name: otherPickupAddress, exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath("customer-pickup-desktop.png") })
  const resizedLookup = page.waitForResponse(response => {
    const url = new URL(response.url())
    return url.pathname === `${checkoutPrefix}/pickup-points` && Number(url.searchParams.get("radius_km")) !== desktopRadius
  })
  await page.setViewportSize({ width: 390, height: 844 })
  expect((await resizedLookup).status()).toBe(200)
  await expect(checkout.pickupList.getByRole("button", { name: otherPickupAddress, exact: true })).toBeVisible()
  await checkout.pin.scrollIntoViewIfNeeded()
  await expect(checkout.pin).toBeInViewport()
  expect(await checkout.pickupSection.evaluate(section => section.getBoundingClientRect().width)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: testInfo.outputPath("customer-pickup-mobile.png") })
  await checkout.selectPickup(checkout.pin)
  await page.setViewportSize({ width: 1704, height: 912 })
  expect(checkoutMutations).toEqual([])
  await page.screenshot({ path: testInfo.outputPath("customer-checkout-before-payment.png") })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: testInfo.outputPath("customer-checkout-mobile.png"), fullPage: true })
  await page.setViewportSize({ width: 1704, height: 912 })
  await phone.fill("123")
  await checkout.pay.click()
  await expect(phone).toHaveAccessibleDescription("Введите мобильный номер в формате +7 (900) 000-00-00.")
  await expect(phone).toBeFocused()
  await expect(checkout.heading).toBeVisible()
  await phone.fill(customer.phone)
  await checkout.pay.click()
  await checkout.expectPayment()
  await page.screenshot({ path: testInfo.outputPath("customer-checkout-payment.png") })
  expect(checkoutMutations).toEqual([])
  await checkout.backToCheckout()
  await checkout.expectSelectedPickup()
  await expect(phone).toHaveValue(customer.phone)
  await page.goto("/account")
  await page.getByRole("button", { name: "Выйти", exact: true }).click()
  await page.getByRole("dialog", { name: "Выйти из личного кабинета?", exact: true })
    .getByRole("button", { name: "Выйти", exact: true }).click()
  await expect(page).toHaveURL("/login")
  await page.goto("/account")
  await expect(page).toHaveURL("/login")
})

test("подсказки появляются рядом с ошибочными полями, а клик не обводит поле", async ({ page }) => {
  await page.goto("/login")
  const email = page.getByLabel("Электронная почта", { exact: true })
  await email.click()
  await expect(email).toHaveCSS("outline-style", "none")
  await email.press("Tab")
  await expect(page.getByLabel("Пароль", { exact: true })).toHaveCSS("outline-style", "solid")

  await page.goto("/register")
  for (const viewport of [{ width: 1704, height: 912 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport)
    await expect(page.getByRole("link", { name: "В каталог", exact: true })).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height)
  }
  const name = page.getByLabel("Имя", { exact: true })
  await expect(name).toHaveCSS("height", "44px")
  await name.click()
  await expect(name).toHaveCSS("outline-style", "none")
  await expect(page.getByText(/не менее 12 символов/)).toHaveCount(0)

  const submit = page.getByRole("button", { name: "Получить код", exact: true })
  await name.fill("Анна")
  await email.fill("broken@address")
  const passwordInput = page.getByLabel("Пароль", { exact: true })
  await passwordInput.fill("short")
  const confirmation = page.getByLabel("Повторите пароль", { exact: true })
  await confirmation.fill("different")
  await submit.click()
  await expect(email).toHaveAccessibleDescription(/Укажите корректный адрес/)
  await expect(passwordInput).toHaveAccessibleDescription(/не менее 12 символов/)
  await expect(confirmation).toHaveAccessibleDescription("Пароли не совпадают.")
  await expect(page.getByRole("checkbox", { name: /Принимаю пользовательское соглашение/ })).toHaveAccessibleDescription("Примите пользовательское соглашение.")
  await expect(page.getByRole("checkbox", { name: /Согласен на обработку персональных данных/ })).toHaveAccessibleDescription("Подтвердите согласие на обработку персональных данных.")
  await expect(page.getByRole("checkbox")).toHaveCount(2)
  await expect(page.getByRole("link", { name: "пользовательское соглашение" })).toHaveAttribute("href", "/agreement")
  await expect(page.getByRole("link", { name: "обработку персональных данных" })).toHaveAttribute("href", "/privacy")
  await passwordInput.fill(password)
  await expect(page.getByText(/не менее 12 символов/)).toHaveCount(0)
})

test("оформление открывается после входа и использует введённый телефон для текущего заказа", async ({ page }, testInfo) => {
  await stubMapTiles(page)
  const { email, code, phone, submit, readEmailCode } = authPage(page)
  const checkout = checkoutPage(page)
  const verificationPaths: string[] = []
  page.on("request", request => {
    const path = new URL(request.url()).pathname
    if ((path.startsWith(prefix) || path.startsWith(`${checkoutPrefix}/phone/`)) && request.method() === "POST") verificationPaths.push(path)
  })

  await openCheckoutFromCart(page)
  await expect(page).toHaveURL("/login?next=checkout")
  await expect(page.getByRole("link", { name: "Зарегистрируйтесь", exact: true })).toHaveAttribute("href", "/register?next=checkout")
  await page.screenshot({ path: testInfo.outputPath("customer-login.png"), fullPage: true })
  await email.fill(establishedEmail)
  await page.locator('input[autocomplete="current-password"]').fill(password)
  await submit(email)
  await expect(page.getByLabel("Код из письма", { exact: true })).toBeVisible()
  await code.fill(await readEmailCode(establishedEmail))
  await submit(code)
  await expect(page).toHaveURL("/checkout")
  await expect(phone).toHaveValue(establishedPhone)
  await phone.fill("8 (900) 000-01-02")
  await expect(checkout.separateSms).toHaveCount(0)
  await checkout.expectPickupMap()
  const pickupFilter = checkout.pickupSection.getByRole("searchbox", { name: "Адрес в списке", exact: true })
  await pickupFilter.click()
  await expect(pickupFilter).toHaveCSS("outline-style", "none")
  await checkout.selectPickup()
  await page.getByRole("radio", { name: "Курьером", exact: true }).check()
  const courierAddress = page.getByRole("combobox", { name: "Адрес доставки", exact: true })
  const courierSuggestions = page.getByRole("listbox", { name: "Подсказки адреса доставки", exact: true })
  const firstAddress = courierSuggestions.getByRole("option", { name: "Ярославль, улица Ушинского, 6", exact: true })
  const secondAddress = courierSuggestions.getByRole("option", { name: "Ярославль, улица Ушинского, 8", exact: true })
  await expect(courierAddress).toBeVisible()
  await expect(courierAddress).toHaveJSProperty("required", true)
  for (const field of [
    page.getByLabel("Имя", { exact: true }),
    phone,
    page.getByLabel("Электронная почта для чека", { exact: true }),
    page.getByLabel("Комментарий для курьера", { exact: true }),
    courierAddress,
  ]) {
    await field.click()
    await expect(field).toBeFocused()
    await expect(field).toHaveCSS("outline-style", "none")
  }
  await courierAddress.press("Shift+Tab")
  await page.keyboard.press("Tab")
  await expect(courierAddress).toBeFocused()
  await expect(courierAddress).toHaveCSS("outline-style", "solid")
  await courierAddress.fill("Ярославль, Ушинского")
  await expect(firstAddress).toBeVisible()
  await expect(secondAddress).toBeVisible()
  await expect(courierAddress).toHaveAttribute("aria-expanded", "true")
  await courierAddress.press("ArrowDown")
  await expect(firstAddress).toHaveAttribute("aria-selected", "true")
  await expect(courierAddress).toHaveAttribute("aria-activedescendant", /\S/)
  await page.screenshot({ path: testInfo.outputPath("courier-address-suggestions.png") })
  await courierAddress.press("ArrowDown")
  await expect(secondAddress).toHaveAttribute("aria-selected", "true")
  await courierAddress.press("Enter")
  await expect(courierAddress).toHaveValue("Ярославль, улица Ушинского, 8")
  await expect(courierAddress).toBeFocused()
  await expect(courierSuggestions).toBeHidden()
  await expect(checkout.heading).toBeVisible()

  await courierAddress.fill("Ярославль, Ушинского")
  await expect(firstAddress).toBeVisible()
  await courierAddress.press("Escape")
  await expect(courierSuggestions).toBeHidden()
  await expect(courierAddress).toHaveValue("Ярославль, Ушинского")
  await courierAddress.fill("Ярославль, Ушинског")
  await courierAddress.fill("Ярославль, Ушинского")
  await firstAddress.click()
  await expect(courierAddress).toHaveValue("Ярославль, улица Ушинского, 6")
  await expect(courierAddress).toBeFocused()
  await expect(courierSuggestions).toBeHidden()

  const manualAddress = "Ярославль, Тестовый переулок, 12"
  await courierAddress.fill(manualAddress)
  await expect(page.getByText("Не удалось загрузить подсказки. Введите адрес вручную.", { exact: true })).toBeVisible()
  await expect(courierAddress).toHaveValue(manualAddress)
  await page.screenshot({ path: testInfo.outputPath("courier-address-manual.png") })
  const apartment = page.getByLabel("Квартира", { exact: true })
  const houseType = page.getByRole("combobox", { name: "Тип дома", exact: true })
  await expect(apartment).toHaveJSProperty("required", true)
  await courierAddress.press("Tab")
  await expect(houseType).toBeFocused()
  await expect(houseType).toHaveCSS("outline-style", "solid")
  await houseType.selectOption({ label: "Частный дом" })
  await expect(apartment).toHaveJSProperty("required", false)
  await expect(checkout.pickupMap).toBeHidden()
  await expect(page.getByText(/Сроки и стоимость доставки по составу заказа/)).toHaveCount(0)
  await checkout.pay.click()
  await checkout.expectPayment()
  await checkout.backToCheckout()
  await expect(courierAddress).toHaveValue(manualAddress)
  await page.getByRole("radio", { name: "В пункт выдачи Ozon", exact: true }).check()
  await checkout.expectSelectedPickup()
  await checkout.pay.click()
  await checkout.expectPayment()
  expect(verificationPaths).toEqual([`${prefix}/email/start`, `${prefix}/email/verify`])

  await checkout.backToCheckout()
  await checkout.expectSelectedPickup()
  await phone.fill(newPhone)
  await expect(phone).toHaveValue(newPhone)
  await expect(checkout.sms).toHaveCount(0)
  await expect(checkout.separateSms).toHaveCount(0)
  expect(verificationPaths).toEqual([`${prefix}/email/start`, `${prefix}/email/verify`])
  await checkout.pay.click()
  await checkout.expectPayment()
  expect(verificationPaths).toEqual([`${prefix}/email/start`, `${prefix}/email/verify`])
  await page.goto("/account")
  await expect(page.getByText(establishedEmail, { exact: true })).toBeVisible()
  await expect(page.getByText(establishedPhone, { exact: true })).toBeVisible()
})

test("кнопки Яндекс ID и VK ID сохраняют возврат из оформления заказа", async ({ page }) => {
  await page.route("**/api/customer/auth/session", route => route.fulfill({
    json: { customer: null, oauth_providers: ["yandex", "vk"] },
  }))
  const providers = [
    { key: "yandex", label: "Яндекс ID", origin: "https://oauth.yandex.ru" },
    { key: "vk", label: "VK ID", origin: "https://id.vk.ru" },
  ]
  for (const { key, label, origin } of providers) {
    const authorizationUrl = `${origin}/authorize?client_id=local-test-fixture`
    await page.route(authorizationUrl, route => route.fulfill({
      body: "Тестовая страница провайдера", contentType: "text/plain; charset=utf-8",
    }))
    await page.route(`**/api/customer/auth/oauth/${key}/start`, route => {
      expect(route.request().method()).toBe("POST")
      expect(route.request().postDataJSON()).toEqual({ return_to: "/checkout" })
      return route.fulfill({ json: { authorization_url: authorizationUrl } })
    })
    await page.goto("/login?next=checkout")
    await page.getByRole("button", { name: `Войти через ${label}`, exact: true }).click()
    await expect(page).toHaveURL(authorizationUrl)
    await expect(page.getByText("Тестовая страница провайдера", { exact: true })).toBeVisible()
  }
})
