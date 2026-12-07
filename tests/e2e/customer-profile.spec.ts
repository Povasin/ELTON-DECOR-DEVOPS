import { expect, test } from "@playwright/test"
import type { Page } from "@playwright/test"
import { loginCustomer, openCheckoutFromCart, otherPickupPoint, pickupPoint, stubMapTiles } from "./customer-checkout-fixture"

const emailAddress = "photo-customer@example.test"
const photoPath = /^\/api\/customer\/profile\/photo\/[0-9a-f-]{36}$/
const profilePath = "/api/customer/profile/details"
const pickupPath = "/api/customer/checkout/pickup-points"

async function upload(page: Page, color: string) {
  const data = await page.evaluate(pixelColor => {
    const canvas = document.createElement("canvas")
    canvas.width = canvas.height = 32
    const drawing = canvas.getContext("2d")
    if (!drawing) throw new Error("Cannot draw the synthetic profile image")
    drawing.fillStyle = pixelColor
    drawing.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL("image/png").split(",")[1]
  }, color)

  const response = page.waitForResponse(item =>
    item.request().method() === "PUT" && new URL(item.url()).pathname === "/api/customer/profile/photo",
  )
  const fileChooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Изменить фотографию профиля", exact: true }).click()
  await (await fileChooser).setFiles({ name: "test-profile.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") })
  const uploaded = await response
  expect(uploaded.ok()).toBe(true)
  await expect(page.getByText("Фотография профиля обновлена.", { exact: true })).toBeVisible()
  const { avatar_url: path } = await uploaded.json() as { avatar_url: string }
  expect(path).toMatch(photoPath)
  return path
}

test("кабинет сохраняет фотографию и ПВЗ, а изменения при оформлении действуют только для заказа", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1704, height: 912 })
  await stubMapTiles(page)
  await loginCustomer(page, emailAddress)
  const orders = page.getByRole("region", { name: "Мои заказы", exact: true })
  const profileData = page.locator(".account-profile-data")
  const profileAvatar = page.locator(".account-profile-photo")
  const headerAvatar = page.locator("[data-account-avatar]")
  await expect(orders.getByText("У вас пока нет заказов.", { exact: true })).toBeVisible()
  await expect(orders.getByRole("link", { name: "Перейти в каталог", exact: true })).toHaveAttribute("href", "/catalog")
  await expect(profileAvatar.locator("svg")).toBeVisible()
  await expect(profileAvatar.locator("img")).toHaveCount(0)
  await expect(headerAvatar.locator("svg")).toBeVisible()
  await expect(headerAvatar.locator("img")).toHaveCount(0)
  await expect(profileData.getByText("Адрес доставки", { exact: true })).toBeVisible()
  await expect(profileData.getByText("Не указан", { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath("customer-account-empty-1704.png") })

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(orders.getByText("У вас пока нет заказов.", { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.screenshot({ path: testInfo.outputPath("customer-account-empty-mobile.png"), fullPage: true })
  await page.setViewportSize({ width: 1704, height: 912 })

  const first = await upload(page, "#e73743")
  await expect(profileAvatar.locator("img")).toHaveAttribute("src", first)
  await expect(headerAvatar.locator("img")).toHaveAttribute("src", first)
  await page.reload()
  await expect(profileAvatar.locator("img")).toHaveAttribute("src", first)
  await expect(headerAvatar.locator("img")).toHaveAttribute("src", first)

  const replacement = await upload(page, "#3344ee")
  expect(replacement).not.toBe(first)
  await expect(profileAvatar.locator("img")).toHaveAttribute("src", replacement)
  await expect(headerAvatar.locator("img")).toHaveAttribute("src", replacement)
  expect((await page.request.get(first)).status()).toBe(404)
  await page.reload()
  await expect(profileAvatar.locator("img")).toHaveAttribute("src", replacement)
  await expect(headerAvatar.locator("img")).toHaveAttribute("src", replacement)
  await page.screenshot({ path: testInfo.outputPath("customer-account-uploaded-1704.png") })

  const edit = page.getByRole("button", { name: "Редактировать", exact: true })
  const editDialog = page.getByRole("dialog", { name: "Редактирование профиля", exact: true })
  await edit.click()
  await expect(editDialog).toBeVisible()
  const name = editDialog.getByLabel("Имя", { exact: true })
  const profileMap = editDialog.getByRole("region", { name: "Карта пунктов выдачи Ozon", exact: true })
  const profileList = editDialog.getByRole("list", { name: "Адреса пунктов выдачи", exact: true })
  const profileOption = profileList.getByRole("button", { name: otherPickupPoint.address, exact: true })
  await expect(editDialog.getByRole("textbox")).toHaveCount(2)
  await expect(editDialog.getByRole("textbox", { name: "Телефон", exact: true })).toHaveValue("+7 (900) 000-01-05")
  await expect(name).toHaveValue("Анна")
  await expect(profileMap).toBeVisible()
  await name.fill("Мария")
  await profileOption.click()
  await expect(profileOption).toHaveAttribute("aria-pressed", "true")
  await expect(editDialog.getByRole("button", { name: "Подтвердить выбор", exact: true })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath("customer-profile-edit.png") })
  const response = page.waitForResponse(item =>
    item.request().method() === "PUT" && new URL(item.url()).pathname === profilePath,
  )
  await editDialog.getByRole("button", { name: "Сохранить", exact: true }).click()
  const saved = await response
  expect(saved.status()).toBe(200)
  expect(saved.request().postDataJSON()).toEqual({ name: "Мария", pickup_point_id: otherPickupPoint.id })
  expect(await saved.json()).toMatchObject({ delivery_address: otherPickupPoint.address, pickup_point: otherPickupPoint })
  await expect(editDialog).toBeHidden()
  await expect(profileData.getByText("Мария", { exact: true })).toBeVisible()
  await expect(profileData.getByText(otherPickupPoint.address, { exact: true })).toBeVisible()
  await orders.getByRole("link", { name: "Перейти в каталог", exact: true }).click()
  await expect(page).toHaveURL("/catalog")
  await page.goto("/account")
  await page.reload()
  await expect(profileData.getByText("Мария", { exact: true })).toBeVisible()
  await expect(profileData.getByText(otherPickupPoint.address, { exact: true })).toBeVisible()
  await expect(profileAvatar.locator("img")).toHaveAttribute("src", replacement)

  const restoredCenter = page.waitForRequest(request => {
    const url = new URL(request.url())
    return url.pathname === pickupPath
      && Number(url.searchParams.get("lat")) === Number(otherPickupPoint.latitude.toFixed(3))
      && Number(url.searchParams.get("lon")) === Number(otherPickupPoint.longitude.toFixed(3))
  })
  await edit.click()
  await restoredCenter
  await expect(profileOption).toHaveAttribute("aria-pressed", "true")
  const selectedMarker = profileMap.getByRole("button", { name: otherPickupPoint.address, exact: true })
  await expect(selectedMarker).toHaveAttribute("aria-pressed", "true")
  await editDialog.getByRole("button", { name: "Отмена", exact: true }).click()

  const pointRequests: string[] = []
  const profileWrites: string[] = []
  page.on("request", request => {
    const path = new URL(request.url()).pathname
    if (path === pickupPath) pointRequests.push(path)
    if (path === profilePath && request.method() === "PUT") profileWrites.push(path)
  })
  await openCheckoutFromCart(page)
  await expect(page).toHaveURL("/checkout")
  const checkoutPickup = page.getByRole("group", { name: "Пункт выдачи", exact: true })
  const checkoutAddress = checkoutPickup.getByRole("textbox", { name: "Адрес пункта выдачи", exact: true })
  const checkoutMap = checkoutPickup.getByRole("region", { name: "Карта пунктов выдачи Ozon", exact: true })
  const changePickup = checkoutPickup.getByRole("button", { name: "Изменить", exact: true })
  await expect(checkoutAddress).toHaveValue(otherPickupPoint.address)
  await expect(checkoutAddress).not.toBeEditable()
  await expect(checkoutAddress).toHaveCSS("background-color", "rgb(255, 255, 255)")
  await expect(checkoutMap).toBeHidden()
  expect(pointRequests).toEqual([])
  await page.screenshot({ path: testInfo.outputPath("checkout-profile-pickup.png") })

  const checkoutList = checkoutPickup.getByRole("list", { name: "Адреса пунктов выдачи", exact: true })
  const replacementOption = checkoutList.getByRole("button", { name: pickupPoint.address, exact: true })
  await changePickup.click()
  await expect(checkoutMap).toBeVisible()
  await replacementOption.click()
  await checkoutPickup.getByRole("button", { name: "Отмена", exact: true }).click()
  await expect(checkoutAddress).toHaveValue(otherPickupPoint.address)
  await expect(checkoutMap).toBeHidden()
  await changePickup.click()
  await replacementOption.click()
  await checkoutPickup.getByRole("button", { name: "Подтвердить выбор", exact: true }).click()
  await expect(checkoutAddress).toHaveValue(pickupPoint.address)
  await expect(checkoutPickup.locator('input[name="map_point_id"]')).toHaveValue(pickupPoint.id)
  await expect(checkoutMap).toBeHidden()
  await expect(changePickup).toBeFocused()
  expect(profileWrites).toEqual([])
  await page.screenshot({ path: testInfo.outputPath("checkout-order-only-pickup.png") })

  await page.goto("/account")
  await expect(profileData.getByText(otherPickupPoint.address, { exact: true })).toBeVisible()
  await expect(profileData.getByText(pickupPoint.address, { exact: true })).toHaveCount(0)
  const logOut = page.getByRole("button", { name: "Выйти", exact: true })
  const logoutDialog = page.getByRole("dialog", { name: "Выйти из личного кабинета?", exact: true })
  await logOut.click()
  const cancelLogout = logoutDialog.getByRole("button", { name: "Отмена", exact: true })
  await expect(cancelLogout).toBeFocused()
  await page.screenshot({ path: testInfo.outputPath("customer-profile-logout-confirm.png") })
  await cancelLogout.click()
  await expect(logoutDialog).toBeHidden()
  await expect(page).toHaveURL("/account")
  await expect(profileData.getByText(otherPickupPoint.address, { exact: true })).toBeVisible()
  await logOut.click()
  await logoutDialog.getByRole("button", { name: "Выйти", exact: true }).click()
  await expect(page).toHaveURL("/login")
  await page.goto("/account")
  await expect(page).toHaveURL("/login")
})
