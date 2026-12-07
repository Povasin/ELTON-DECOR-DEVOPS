import { useEffect, useRef, useState } from "react"
import type { FormEvent, InputHTMLAttributes, ReactNode } from "react"
import { Link, Navigate, useNavigate } from "react-router"
import { useCustomerSession } from "./CustomerSession"
import { beginCustomerOAuth, CustomerAuthError, startCustomerEmail, verifyCustomerEmail } from "./customerAuthApi"
import type { CodeChallenge, CustomerMode, CustomerOAuthProvider, CustomerReturnPath, EmailCredentials } from "./customerAuthApi"
import "./customer-login.css"

type Action = "credentials" | "email-code" | "oauth"
type ConsentField = "register-agreement" | "register-personal-data"
type CredentialField = "registration-name" | "login-email" | "login-password" | "login-password-confirmation"
type FieldErrors = Partial<Record<CredentialField | ConsentField, string>>

const emailPattern = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i

function credentialErrors({ mode, name, email, password }: EmailCredentials, confirmation: string): FieldErrors {
  const errors: FieldErrors = {}
  const address = email.trim()
  if (mode === "register" && (!name?.trim() || /\p{C}/u.test(name.trim()))) {
    errors["registration-name"] = "Укажите имя."
  }
  if (!address) errors["login-email"] = "Введите электронную почту."
  else if (!emailPattern.test(address) || address.indexOf("@") > 64) errors["login-email"] = "Укажите корректный адрес, например name@example.com."
  if (!password) errors["login-password"] = "Введите пароль."
  else if (mode === "register" && [...password].length < 12) errors["login-password"] = "Пароль должен содержать не менее 12 символов."
  if (mode === "register") {
    if (!confirmation) errors["login-password-confirmation"] = "Повторите пароль."
    else if (confirmation !== password) errors["login-password-confirmation"] = "Пароли не совпадают."
  }
  return errors
}

function focusFirstError(errors: FieldErrors) {
  const first = Object.keys(errors)[0]
  if (first) document.getElementById(first)?.focus()
  return Boolean(first)
}

function errorMessage(error: unknown, action: Action) {
  if (!(error instanceof CustomerAuthError)) return "Не удалось связаться с магазином. Попробуйте ещё раз."

  switch (error.status) {
    case 429:
      return error.retryAfter ? `Слишком много попыток. Повторите через ${error.retryAfter} сек.` : "Слишком много попыток. Попробуйте позже."
    case 400:
    case 401:
    case 410:
      if (action === "credentials") return "Проверьте почту и пароль."
      if (action === "email-code") return "Код неверный или уже истёк. Проверьте код или запросите новый."
      return error.message
    case 409:
      return "Аккаунт с этой почтой уже есть. Войдите в него."
    case 422:
      return "Проверьте, как заполнены поля."
    case 503:
      return action === "oauth" ? "Этот способ входа сейчас недоступен. Войдите по почте." : "Сервис временно недоступен. Попробуйте позже."
    default:
      return error.message
  }
}

function LoginField({ label, id, error, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string; error?: string }) {
  return (
    <div className="login-field">
      <label className="login-label" htmlFor={id}>{label}</label>
      <input {...props} className="login-input" id={id} aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : props["aria-describedby"]}
        onPointerDown={event => event.currentTarget.setAttribute("data-pointer-focus", "")}
        onBlur={event => event.currentTarget.removeAttribute("data-pointer-focus")} />
      <p className="login-error login-field-error" id={`${id}-error`} aria-live="polite">{error}</p>
    </div>
  )
}

function ConsentCheckbox({ id, checked, onChange, disabled, required, error, children }: {
  id: string; checked: boolean; onChange: (choice: boolean) => void; disabled: boolean; required?: boolean; error?: string; children: ReactNode
}) {
  return (
    <div className="login-consent">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} required={required}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
        onChange={event => onChange(event.target.checked)} />
      <label htmlFor={id}>{children}</label>
      <p className="login-error login-field-error" id={`${id}-error`} aria-live="polite">{error}</p>
    </div>
  )
}

function ProviderLogo({ provider }: { provider: CustomerOAuthProvider }) {
  return provider === "vk" ? (
    <svg className="login-provider-logo" viewBox="0 0 24 24" aria-hidden="true">
      <rect width="24" height="24" rx="6" fill="#07f" />
      <path d="M12.9 17.2c-5.47 0-8.59-3.75-8.72-10h2.74c.09 4.59 2.1 6.53 3.7 6.93V7.2h2.58v3.95c1.58-.17 3.24-1.97 3.8-3.95h2.58a7.63 7.63 0 0 1-3.5 4.99 7.9 7.9 0 0 1 4.1 5.01h-2.84c-.61-1.9-2.13-3.37-4.14-3.57v3.57h-.3Z" fill="#fff" />
    </svg>
  ) : (
    <svg className="login-provider-logo" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#fc3f1d" />
      <path d="M14.114 7.23h-1.396c-2.4 0-3.647 1.215-3.647 2.995 0 2.04.873 2.987 2.66 4.202l1.366.92-4.12 6.153H6.06l3.688-5.46c-2.12-1.514-3.314-2.986-3.314-5.64 0-3.33 2.32-5.638 6.268-5.638h4.134V21.5h-2.722Z" fill="#fff" transform="translate(.55 -1.13)" />
    </svg>
  )
}

const providerLabels = { vk: "VK ID", yandex: "Яндекс ID" } satisfies Record<CustomerOAuthProvider, string>
const providers: CustomerOAuthProvider[] = ["vk", "yandex"]

export function CustomerLoginPage({ mode, returnTo, oauthError }: { mode: CustomerMode; returnTo: CustomerReturnPath; oauthError: string | null }) {
  const navigate = useNavigate()
  const { customer, refreshSession, oauthProviders } = useCustomerSession()
  const registration = mode === "register"
  const next = returnTo === "/checkout" ? "?next=checkout" : ""
  const [credentials, setCredentials] = useState<EmailCredentials>({ mode, email: "", password: "" })
  const [confirmation, setConfirmation] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [checkedConsents, setCheckedConsents] = useState(false)
  const [agreement, setAgreement] = useState(false)
  const [personalData, setPersonalData] = useState(false)
  const [code, setCode] = useState("")
  const [challenge, setChallenge] = useState<CodeChallenge | null>(null)
  const [waitUntil, setWaitUntil] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [message, setMessage] = useState(() => {
    if (oauthError === "unavailable") return "Этот способ входа сейчас недоступен. Войдите по почте."
    return oauthError === "failed" ? "Не удалось войти через внешний аккаунт. Попробуйте ещё раз или войдите по почте." : ""
  })
  const [existingAccount, setExistingAccount] = useState(false)
  const [busy, setBusy] = useState(false)
  const activeRequest = useRef<AbortController | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const enteringCode = challenge !== null
  const errors = credentialErrors(credentials, confirmation)
  const consentErrors: FieldErrors = {}
  if (registration && !agreement) consentErrors["register-agreement"] = "Примите пользовательское соглашение."
  if (registration && !personalData) consentErrors["register-personal-data"] = "Подтвердите согласие на обработку персональных данных."

  useEffect(() => {
    document.title = `${registration ? "Регистрация" : "Вход"} | ELTON & DECOR`
    window.scrollTo(0, 0)
    return () => activeRequest.current?.abort()
  }, [registration])

  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [enteringCode])

  const retrySeconds = Math.max(0, Math.ceil((waitUntil - now) / 1000))
  const waiting = retrySeconds > 0

  useEffect(() => {
    if (!waiting) return
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [waiting])

  function startTimer(seconds: number) {
    const timestamp = Date.now()
    setNow(timestamp)
    setWaitUntil(timestamp + seconds * 1000)
  }

  async function run(action: Action, operation: (signal: AbortSignal) => Promise<void>) {
    if (activeRequest.current) return
    const controller = new AbortController()
    activeRequest.current = controller
    setMessage("")
    setExistingAccount(false)
    setBusy(true)
    try {
      await operation(controller.signal)
    } catch (error) {
      if (controller.signal.aborted) return
      setMessage(errorMessage(error, action))
      setExistingAccount(error instanceof CustomerAuthError && error.status === 409)
      if (error instanceof CustomerAuthError && error.status === 429 && error.retryAfter) startTimer(error.retryAfter)
    } finally {
      activeRequest.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  function submitCredentials(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    setCheckedConsents(true)
    setMessage("")
    if (!focusFirstError({ ...errors, ...consentErrors })) void requestEmail()
  }

  async function requestEmail() {
    const data = { ...credentials, email: credentials.email.trim(), ...(registration && { name: credentials.name?.trim() }) }
    await run("credentials", async (signal) => {
      const emailChallenge = await startCustomerEmail(data, signal)
      if (signal.aborted) return
      setCredentials(data)
      setChallenge(emailChallenge)
      setCode("")
      startTimer(emailChallenge.retry_after)
    })
  }

  function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!challenge || !/^\d{6}$/.test(code)) return
    void run("email-code", async (signal) => {
      await verifyCustomerEmail(challenge.challenge_id, code, signal)
      if (signal.aborted) return
      refreshSession()
      void navigate(returnTo, { replace: true })
    })
  }

  function editEmail() {
    setMessage("")
    setExistingAccount(false)
    setChallenge(null)
    setCode("")
  }

  if (customer) return <Navigate to={returnTo} replace />

  return (
    <div className="storefront">
      <main className={registration ? "login-page login-page--registration ym-hide-content" : "login-page ym-hide-content"}>
        <div className="login-panel">
          <Link className="login-brand" to="/catalog" state={{ catalogAtTop: true }}>
            <img src="/assets/logo-mark.png" alt="" width="36" height="40" />
            <span>ELTON &amp; DECOR</span>
          </Link>
          <section className="login-form" aria-labelledby="login-title">
            <h1 className="login-title" id="login-title" tabIndex={-1} ref={heading}>{registration ? "Регистрация" : "Вход"}</h1>
            {enteringCode ? (
              <>
                <p className="login-description" id="login-description">Отправили код на {credentials.email}</p>
                <form className="login-step" onSubmit={submitCode} aria-busy={busy}>
                  <LoginField id="login-code" label="Код из письма" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} pattern="[0-9]{6}" maxLength={6} required disabled={busy}
                    aria-describedby="login-description login-error" onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))} />
                  <p className="login-error" id="login-error" role="alert">{message}</p>
                  <button className="login-submit" type="submit" disabled={busy || code.length !== 6}>{busy ? "Подождите…" : registration ? "Подтвердить почту" : "Войти"}</button>
                  <div className="login-actions">
                    <button className="login-text-button" type="button" disabled={busy} onClick={editEmail}>Изменить почту</button>
                    <button className="login-text-button" type="button" disabled={busy || waiting} onClick={() => { void requestEmail() }}>
                      {waiting ? `Запросить снова через ${retrySeconds} сек.` : "Запросить код снова"}
                    </button>
                  </div>
                  {registration && existingAccount && <Link className="login-account-link" to={`/login${next}`}>Войти</Link>}
                </form>
              </>
            ) : (
              <>
                <form className="login-step" onSubmit={submitCredentials} noValidate aria-busy={busy}>
                  {registration && <LoginField id="registration-name" name="name" label="Имя" placeholder="Иван Иванович Иванов" autoComplete="name" value={credentials.name ?? ""} maxLength={80} required disabled={busy} error={submitted ? errors["registration-name"] : undefined} onChange={event => { const name = event.target.value; setCredentials(previous => ({ ...previous, name })) }} />}
                  <LoginField id="login-email" name="email" label="Электронная почта" type="email" autoComplete="username" value={credentials.email} maxLength={254} required disabled={busy} error={submitted ? errors["login-email"] : undefined} onChange={event => { const email = event.target.value; setCredentials(previous => ({ ...previous, email })) }} />
                  <LoginField id="login-password" name="password" label="Пароль" type="password" autoComplete={registration ? "new-password" : "current-password"} value={credentials.password} minLength={registration ? 12 : undefined} maxLength={128} required disabled={busy}
                    error={submitted ? errors["login-password"] : undefined} onChange={event => { const password = event.target.value; setCredentials(previous => ({ ...previous, password })) }} />
                  {registration && <>
                    <LoginField id="login-password-confirmation" name="password-confirmation" label="Повторите пароль" type="password" autoComplete="new-password" value={confirmation} maxLength={128} required disabled={busy} error={submitted ? errors["login-password-confirmation"] : undefined} onChange={event => setConfirmation(event.target.value)} />
                    <div className="login-consents">
                      <ConsentCheckbox id="register-agreement" checked={agreement} onChange={setAgreement} disabled={busy} required error={checkedConsents ? consentErrors["register-agreement"] : undefined}>
                        Принимаю <Link to="/agreement" target="_blank" rel="noreferrer">пользовательское соглашение</Link>
                      </ConsentCheckbox>
                      <ConsentCheckbox id="register-personal-data" checked={personalData} onChange={setPersonalData} disabled={busy} required error={checkedConsents ? consentErrors["register-personal-data"] : undefined}>
                        Согласен на <Link to="/privacy" target="_blank" rel="noreferrer">обработку персональных данных</Link>
                      </ConsentCheckbox>
                    </div>
                  </>}
                  <p className="login-error" id="login-error" role="alert">{message}</p>
                  <button className="login-submit" type="submit" disabled={busy}>{busy ? "Подождите…" : "Получить код"}</button>
                </form>
                <div className="login-alternatives">
                  <p className="login-divider" id="login-alternatives-title">{registration ? "или зарегистрируйтесь через" : "или войдите через"}</p>
                  <div className="login-providers" role="group" aria-labelledby="login-alternatives-title">
                    {providers.map(provider => {
                      const enabled = oauthProviders.includes(provider)
                      return <button className="login-provider" type="button" key={provider} disabled={!enabled || busy} title={enabled ? providerLabels[provider] : `${providerLabels[provider]} пока недоступен`}
                        aria-label={"Войти через " + providerLabels[provider]} onClick={() => {
                          if (registration) {
                            setCheckedConsents(true)
                            if (focusFirstError(consentErrors)) return
                          }
                          void run("oauth", async (signal) => {
                            const url = await beginCustomerOAuth(provider, returnTo, signal)
                            if (signal.aborted) return
                            window.location.assign(url)
                          })
                        }}><ProviderLogo provider={provider} /></button>
                    })}
                  </div>
                </div>
                <p className="login-account-prompt">
                  <span>{registration ? "Уже есть аккаунт?" : "Нет аккаунта?"}</span>
                  <Link className="login-account-link" to={`${registration ? "/login" : "/register"}${next}`}>{registration ? "Войдите" : "Зарегистрируйтесь"}</Link>
                </p>
              </>
            )}
          </section>
          <Link className="login-back" to={next ? "/cart" : "/catalog"} state={{ catalogAtTop: true }}>
            <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H5m6-6-6 6 6 6" /></svg>
            {next ? "В корзину" : "В каталог"}
          </Link>
        </div>
        <div className="login-art" aria-hidden="true" />
      </main>
    </div>
  )
}
