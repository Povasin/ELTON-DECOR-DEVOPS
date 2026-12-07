import { createContext, useCallback, useContext, useEffect, useState } from "react"
import type { FormEvent, ReactNode } from "react"
import "./admin-session.css"

type Session = { csrf_token: string }
type SessionControls = {
  csrfToken: string
  signOut: () => Promise<void>
  signingOut: boolean
  logoutError: string
}
type RequestOptions = Omit<PublicKeyCredentialRequestOptions, "challenge" | "allowCredentials"> & {
  challenge: string
  allowCredentials?: Array<Omit<PublicKeyCredentialDescriptor, "id"> & { id: string }>
}
type CreationOptions = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & {
  challenge: string
  user: Omit<PublicKeyCredentialUserEntity, "id"> & { id: string }
  excludeCredentials?: Array<Omit<PublicKeyCredentialDescriptor, "id"> & { id: string }>
}
const SessionContext = createContext<SessionControls | null>(null)

export function useAdminSession() {
  const session = useContext(SessionContext)
  if (!session) throw new Error("Admin session is unavailable")
  return session
}

function request(path: string, init?: RequestInit) {
  return fetch(path, { ...init, credentials: "same-origin", cache: "no-store" })
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await request(path, init)
  if (!response.ok) throw new Error("Не удалось войти. Проверьте данные и повторите попытку.")
  return response.status === 204 ? undefined as T : response.json() as Promise<T>
}

function decode(value: string) {
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "="))
  return Uint8Array.from(raw, char => char.charCodeAt(0))
}

function encode(value: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function AdminSession({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [enrolling, setEnrolling] = useState(false)
  const [enrollmentToken, setEnrollmentToken] = useState("")
  const [message, setMessage] = useState("")
  const refresh = useCallback(async () => {
    try { setSession(await call<Session>("/api/admin/auth/session")) }
    catch { setSession(null) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    void refresh()
    const expire = () => setSession(null)
    window.addEventListener("elton-admin-session-expired", expire)
    return () => window.removeEventListener("elton-admin-session-expired", expire)
  }, [refresh])

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!window.PublicKeyCredential || !navigator.credentials) {
      setError("В этом браузере недоступны ключи доступа.")
      return
    }
    setError("")
    setBusy(true)
    try {
      const { publicKey } = await call<{ publicKey: RequestOptions }>("/api/admin/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      })
      setPassword("")
      const options: PublicKeyCredentialRequestOptions = {
        ...publicKey,
        challenge: decode(publicKey.challenge),
        allowCredentials: publicKey.allowCredentials?.map(item => ({ ...item, id: decode(item.id) })),
      }
      const credential = await navigator.credentials.get({ publicKey: options }) as PublicKeyCredential | null
      if (!credential) throw new Error("Подтверждение входа отменено.")
      const assertion = credential.response as AuthenticatorAssertionResponse
      const result = await call<Session>("/api/admin/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: credential.id,
          rawId: encode(credential.rawId),
          type: credential.type,
          response: {
            authenticatorData: encode(assertion.authenticatorData),
            clientDataJSON: encode(assertion.clientDataJSON),
            signature: encode(assertion.signature),
            userHandle: assertion.userHandle ? encode(assertion.userHandle) : null,
          },
          clientExtensionResults: credential.getClientExtensionResults(),
        }),
      })
      setSession(result)
    } catch (failure) {
      setPassword("")
      setError(failure instanceof DOMException && failure.name === "NotAllowedError"
        ? "Подтверждение входа отменено или истекло. Попробуйте снова."
        : "Не удалось войти. Проверьте данные и повторите попытку.")
    } finally { setBusy(false) }
  }

  async function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!window.PublicKeyCredential || !navigator.credentials) {
      setError("В этом браузере недоступны ключи доступа.")
      return
    }
    setError("")
    setMessage("")
    setBusy(true)
    try {
      const { publicKey } = await call<{ publicKey: CreationOptions }>("/api/admin/auth/enrollment/options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: enrollmentToken }),
      })
      setEnrollmentToken("")
      const options: PublicKeyCredentialCreationOptions = {
        ...publicKey,
        challenge: decode(publicKey.challenge),
        user: { ...publicKey.user, id: decode(publicKey.user.id) },
        excludeCredentials: publicKey.excludeCredentials?.map(item => ({ ...item, id: decode(item.id) })),
      }
      const credential = await navigator.credentials.create({ publicKey: options }) as PublicKeyCredential | null
      if (!credential) throw new Error("Регистрация отменена.")
      const attestation = credential.response as AuthenticatorAttestationResponse
      await call("/api/admin/auth/enrollment/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: credential.id,
          rawId: encode(credential.rawId),
          type: credential.type,
          response: {
            attestationObject: encode(attestation.attestationObject),
            clientDataJSON: encode(attestation.clientDataJSON),
            transports: attestation.getTransports?.(),
          },
          clientExtensionResults: credential.getClientExtensionResults(),
        }),
      })
      setEnrolling(false)
      setMessage("Ключ доступа зарегистрирован. Теперь можно войти.")
    } catch {
      setEnrollmentToken("")
      setError("Не удалось зарегистрировать ключ. Получите новый код и повторите попытку.")
    } finally { setBusy(false) }
  }

  async function signOut() {
    if (!session) return
    setError("")
    setBusy(true)
    try {
      const response = await request("/api/admin/auth/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": session.csrf_token },
      })
      if (response.ok || response.status === 401) setSession(null)
      else setError("Не удалось выйти. Повторите попытку.")
    } catch { setError("Не удалось выйти. Повторите попытку.") }
    finally { setBusy(false) }
  }

  if (loading) return <main className="admin-login"><p role="status">Загрузка…</p></main>
  if (session) return <SessionContext.Provider value={{ csrfToken: session.csrf_token, signOut, signingOut: busy, logoutError: error }}>
    {children}
  </SessionContext.Provider>
  return <main className="admin-login">
    <div className="admin-login-panel">
      <a className="admin-login-brand" href="/"><img src="/assets/logo-mark.png" width="54" height="60" alt="" /> ELTON &amp; DECOR</a>
      {enrolling ? (
        <form className="admin-login-form" onSubmit={(event) => void enroll(event)}>
          <h1>Регистрация ключа</h1>
          <label>Одноразовый код регистрации<input type="password" autoComplete="off" required value={enrollmentToken} onChange={event => setEnrollmentToken(event.target.value)} /></label>
          {error && <p role="alert">{error}</p>}
          <button type="submit" disabled={busy}>{busy ? "Подтверждение…" : "Зарегистрировать ключ"}</button>
          <button className="admin-login-secondary" type="button" disabled={busy} onClick={() => { setEnrolling(false); setEnrollmentToken(""); setError("") }}>Вернуться ко входу</button>
        </form>
      ) : (
        <form className="admin-login-form" onSubmit={(event) => void signIn(event)}>
          <h1>Вход в админку</h1>
          <label>Email<input type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} /></label>
          <label>Пароль<input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} /></label>
          {error && <p role="alert">{error}</p>}
          {message && <p role="status">{message}</p>}
          <button type="submit" disabled={busy}>{busy ? "Подтверждение…" : "Войти"}</button>
          <button className="admin-login-secondary" type="button" disabled={busy} onClick={() => { setEnrolling(true); setError(""); setMessage("") }}>Зарегистрировать ключ доступа</button>
        </form>
      )}
    </div>
  </main>
}
