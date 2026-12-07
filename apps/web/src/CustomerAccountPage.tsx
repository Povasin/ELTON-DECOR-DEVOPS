import { lazy, Suspense, useEffect, useRef, useState } from "react"
import type { ChangeEvent, FormEvent } from "react"
import { Link, Navigate, useNavigate } from "react-router"
import { CustomerAvatar } from "./CustomerAvatar"
import { useCustomerSession } from "./CustomerSession"
import { CustomerAuthError, logoutCustomer, updateCustomerProfile, uploadCustomerPhoto } from "./customerAuthApi"
import type { PickupPoint } from "./customerAuthApi"
import { displayCustomerPhone, getCustomerContactPhone, normalizeCustomerPhone } from "./customerPhone"
import "./customer-account.css"

const PickupPointChooser = lazy(() => import("./PickupPointChooser"))
const photoTypes = ["image/jpeg", "image/png", "image/webp"]
const maximumPhotoSize = 5 * 1024 * 1024
const photoTypeError = "Выберите изображение в формате JPG, PNG или WebP."
const photoSizeError = "Размер фотографии должен быть не больше 5 МБ."

function photoUploadError(error: unknown) {
  if (error instanceof CustomerAuthError) {
    if (error.status === 401) return "Сессия истекла. Войдите снова, чтобы загрузить фото."
    if (error.status === 413) return photoSizeError
    if (error.status === 415) return photoTypeError
    if (error.status === 422) return "Не удалось прочитать изображение. Выберите другую фотографию без анимации."
  }
  return "Не удалось загрузить фотографию. Попробуйте ещё раз."
}

export function CustomerAccountPage() {
  const { customer, refreshSession, setCustomer, status } = useCustomerSession()
  const navigate = useNavigate()
  const [dialogKind, setDialogKind] = useState<"edit" | "logout" | null>(null)
  const [dialogError, setDialogError] = useState("")
  const [phoneError, setPhoneError] = useState("")
  const [draftPickupPoint, setDraftPickupPoint] = useState<PickupPoint | null>(null)
  const [photoError, setPhotoError] = useState("")
  const [photoFeedback, setPhotoFeedback] = useState("")
  const [operation, setOperation] = useState<"photo" | "details" | "logout" | null>(null)
  const activeRequest = useRef<AbortController | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const contactInput = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const logoutCancel = useRef<HTMLButtonElement>(null)
  const dialogPending = operation === "details" || operation === "logout"
  const savedContact = getCustomerContactPhone(customer)

  useEffect(() => {
    document.title = "Личный кабинет | ELTON & DECOR"
    heading.current?.focus({ preventScroll: true })
    return () => activeRequest.current?.abort()
  }, [])

  useEffect(() => {
    if (dialogKind && dialog.current && !dialog.current.open) {
      dialog.current.showModal()
      if (dialogKind === "logout") logoutCancel.current?.focus()
    }
  }, [dialogKind])

  function closeDialog() {
    if (!activeRequest.current) dialog.current?.close()
  }

  async function saveDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (activeRequest.current) return
    const form = new FormData(event.currentTarget)
    const name = String(form.get("name") ?? "").trim()
    const rawPhone = String(form.get("contact_phone") ?? "").trim()
    const contactPhone = normalizeCustomerPhone(rawPhone) || null
    if (rawPhone && !contactPhone) {
      setPhoneError("Введите российский мобильный номер, например +7 (900) 000-00-00.")
      contactInput.current?.focus()
      return
    }
    const pickupId = draftPickupPoint?.id
    const details = {
      name,
      ...(contactPhone !== savedContact ? { contact_phone: contactPhone } : {}),
      ...(pickupId && pickupId !== customer?.pickup_point?.id ? { pickup_point_id: pickupId } : {}),
    }
    const controller = new AbortController()
    activeRequest.current = controller
    setDialogError("")
    setOperation("details")
    try {
      const updated = await updateCustomerProfile(details, controller.signal)
      if (controller.signal.aborted) return
      setCustomer(updated)
      dialog.current?.close()
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof CustomerAuthError && error.status === 401) {
        setDialogError("Сессия истекла. Войдите снова, чтобы сохранить профиль.")
      } else if (error instanceof CustomerAuthError && error.status === 404) {
        setDialogError("Этот пункт выдачи больше недоступен. Выберите другой пункт.")
      } else if (error instanceof CustomerAuthError && error.status === 429) {
        setDialogError("Слишком много изменений номера. Попробуйте позже.")
      } else {
        setDialogError("Не удалось сохранить профиль. Попробуйте ещё раз.")
      }
    } finally {
      activeRequest.current = null
      if (!controller.signal.aborted) setOperation(null)
    }
  }

  async function logout() {
    if (activeRequest.current) return
    const controller = new AbortController()
    activeRequest.current = controller
    setDialogError("")
    setOperation("logout")
    try {
      await logoutCustomer(controller.signal)
      if (controller.signal.aborted) return
      setCustomer(null)
      void navigate("/login", { replace: true })
    } catch {
      if (!controller.signal.aborted) setDialogError("Не удалось выйти из кабинета. Попробуйте ещё раз.")
    } finally {
      activeRequest.current = null
      if (!controller.signal.aborted) setOperation(null)
    }
  }

  async function changePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (!file || activeRequest.current) return

    setPhotoError("")
    setPhotoFeedback("")
    if (!photoTypes.includes(file.type)) {
      setPhotoError(photoTypeError)
      return
    }
    if (!file.size || file.size > maximumPhotoSize) {
      setPhotoError(file.size ? photoSizeError : "Выберите непустое изображение.")
      return
    }

    const controller = new AbortController()
    activeRequest.current = controller
    setOperation("photo")
    try {
      const updated = await uploadCustomerPhoto(file, controller.signal)
      if (controller.signal.aborted) return
      setCustomer(updated)
      setPhotoFeedback("Фотография профиля обновлена.")
    } catch (error) {
      if (!controller.signal.aborted) setPhotoError(photoUploadError(error))
    } finally {
      activeRequest.current = null
      if (!controller.signal.aborted) setOperation(null)
    }
  }

  if (status === "ready" && !customer) return <Navigate to="/login" replace />

  return (
    <div className="account-main frame ym-hide-content" id="account-content" tabIndex={-1}>
      <Link className="cart-back account-catalog-back" to="/catalog" state={{ catalogAtTop: true }}>
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m6-6-6 6 6 6" /></svg>
        Назад в каталог
      </Link>
      <h1 tabIndex={-1} ref={heading}>Личный кабинет</h1>
      {status === "loading" && <p className="account-guest account-meta" role="status">Загружаем личный кабинет…</p>}
      {status === "error" && (
        <section className="account-guest account-panel" aria-labelledby="account-error-title">
          <h2 id="account-error-title">Не удалось загрузить личный кабинет</h2>
          <button type="button" className="button button-dark" onClick={refreshSession}>Повторить</button>
        </section>
      )}
      {customer && (
        <div className="account-layout">
          <section className="account-panel" aria-labelledby="account-view-title">
            <h2 id="account-view-title">Мои заказы</h2>
            <div className="account-orders-empty">
              <span className="account-orders-empty-icon" aria-hidden="true"><svg className="icon"><use href="#icon-bag" /></svg></span>
              <p>У вас пока нет заказов.</p>
              <Link className="button button-outline" to="/catalog" state={{ catalogAtTop: true }}>Перейти в каталог</Link>
            </div>
          </section>
          <section className="account-profile" aria-labelledby="account-profile-title">
            <h2 id="account-profile-title">Профиль</h2>
            <div className="account-profile-details">
              <div>
                <button className="account-profile-photo-control" type="button" aria-label="Изменить фотографию профиля" title="Изменить фотографию профиля"
                  aria-describedby="profile-photo-feedback profile-photo-error" aria-disabled={operation !== null}
                  onClick={() => { if (!operation) photoInput.current?.click() }}>
                  <CustomerAvatar photo={customer.avatar_url} className="account-profile-photo" />
                  <svg className="icon account-profile-photo-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h3l1.5-2h7L17 7h3v12H4V7Z"/><circle cx="12" cy="13" r="3.5"/></svg>
                </button>
                <input hidden ref={photoInput} id="profile-photo" name="photo" type="file" accept={photoTypes.join(",")} aria-label="Выбрать новую фотографию" onChange={event => { void changePhoto(event) }} />
              </div>
              <dl className="account-profile-data">
                <div><dt>Имя</dt><dd>{customer.name}</dd></div>
                <div><dt>Электронная почта</dt><dd>{customer.email ?? "Не указана"}</dd></div>
                <div><dt>Телефон</dt><dd>{savedContact ? displayCustomerPhone(savedContact) : "Не указан"}</dd></div>
                <div><dt>Адрес доставки</dt><dd className="account-profile-address">{customer.pickup_point?.address ?? customer.delivery_address ?? "Не указан"}</dd></div>
              </dl>
              <div className="account-photo-messages">
                <p id="profile-photo-feedback" className="account-photo-feedback" role="status">{operation === "photo" ? "Загружаем фотографию…" : photoFeedback}</p>
                <p id="profile-photo-error" className="account-error" role="alert">{photoError}</p>
              </div>
            </div>
            <div className="account-profile-actions">
              <button type="button" className="button button-outline" disabled={operation === "photo"} onClick={() => {
                setDraftPickupPoint(customer.pickup_point ?? null)
                setDialogKind("edit")
              }}>Редактировать</button>
              <button type="button" className="button button-dark" disabled={operation === "photo"} onClick={() => setDialogKind("logout")}>Выйти</button>
            </div>
            {dialogKind && (
              <dialog
                ref={dialog}
                className={dialogKind === "edit" ? "account-dialog account-edit-dialog" : "account-dialog"}
                aria-labelledby="account-dialog-title"
                onCancel={event => { if (activeRequest.current) event.preventDefault() }}
                onClose={() => {
                  setDialogKind(null)
                  setDialogError("")
                  setPhoneError("")
                }}
              >
                {dialogKind === "edit" ? (
                  <>
                    <h2 id="account-dialog-title">Редактирование профиля</h2>
                    <form className="account-form" onSubmit={event => { void saveDetails(event) }}>
                      <fieldset disabled={dialogPending}>
                        <label className="account-field" htmlFor="account-edit-name">Имя
                          <input id="account-edit-name" name="name" autoComplete="name" maxLength={100} pattern={String.raw`.*\S.*`} defaultValue={customer.name} required />
                        </label>
                        <label className="account-field" htmlFor="account-edit-phone">Телефон
                          <input id="account-edit-phone" name="contact_phone" ref={contactInput} type="tel" autoComplete="tel"
                            placeholder="+7 (___) ___-__-__" maxLength={32} defaultValue={savedContact ? displayCustomerPhone(savedContact) : ""}
                            aria-invalid={Boolean(phoneError) || undefined}
                            aria-describedby={phoneError ? "account-phone-hint account-phone-error" : "account-phone-hint"}
                            onChange={() => setPhoneError("")} />
                        </label>
                        <p id="account-phone-hint" className="account-meta">Передаём номер Ozon для расчёта доставки.</p>
                        {phoneError && <p id="account-phone-error" className="account-error" role="alert">{phoneError}</p>}
                      </fieldset>
                      <section className="account-pickup" aria-labelledby="account-pickup-title">
                        <h3 id="account-pickup-title">Адрес доставки</h3>
                        <Suspense fallback={<p className="account-meta" role="status">Загружаем карту пунктов выдачи…</p>}>
                          <PickupPointChooser selected={draftPickupPoint} onSelect={setDraftPickupPoint} disabled={dialogPending} confirmSelection={false} />
                        </Suspense>
                      </section>
                      {dialogError && <p className="account-error" role="alert">{dialogError}</p>}
                      <div className="account-form-actions">
                        <button type="button" className="button button-outline" disabled={dialogPending} onClick={closeDialog}>Отмена</button>
                        <button type="submit" className="button button-dark" disabled={dialogPending}>{dialogPending ? "Сохраняем…" : "Сохранить"}</button>
                      </div>
                    </form>
                  </>
                ) : (
                  <>
                    <h2 id="account-dialog-title">Выйти из личного кабинета?</h2>
                    {dialogError && <p className="account-error" role="alert">{dialogError}</p>}
                    <div className="account-form-actions">
                      <button type="button" ref={logoutCancel} className="button button-outline" disabled={dialogPending} onClick={closeDialog}>Отмена</button>
                      <button type="button" className="button button-dark" disabled={dialogPending} onClick={() => { void logout() }}>{dialogPending ? "Выходим…" : "Выйти"}</button>
                    </div>
                  </>
                )}
              </dialog>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
