import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { getCustomerSession } from "./customerAuthApi"
import type { Customer, CustomerOAuthProvider } from "./customerAuthApi"

type SessionState =
  | { status: "loading" | "error"; customer: null }
  | { status: "ready"; customer: Customer | null }

type Session = SessionState & {
  oauthProviders: CustomerOAuthProvider[]
  refreshSession: () => void
  setCustomer: (customer: Customer | null) => void
}

const CustomerSessionContext = createContext<Session | null>(null)

export function CustomerSession({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionState>({ status: "loading", customer: null })
  const [oauthProviders, setOAuthProviders] = useState<CustomerOAuthProvider[]>([])
  const request = useRef<AbortController | null>(null)

  const refreshSession = useCallback(() => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setSession({ status: "loading", customer: null })
    void getCustomerSession(controller.signal)
      .then(({ customer, oauth_providers }) => {
        if (controller.signal.aborted) return
        setOAuthProviders(oauth_providers ?? [])
        setSession({ status: "ready", customer })
      })
      .catch(() => {
        if (!controller.signal.aborted) setSession({ status: "error", customer: null })
      })
  }, [])

  const setCustomer = useCallback((customer: Customer | null) => {
    request.current?.abort()
    setSession({ status: "ready", customer })
  }, [])

  useEffect(() => {
    refreshSession()
    return () => request.current?.abort()
  }, [refreshSession])

  return <CustomerSessionContext.Provider value={{ ...session, refreshSession, setCustomer, oauthProviders }}>{children}</CustomerSessionContext.Provider>
}

export function useCustomerSession(): Session {
  const session = useContext(CustomerSessionContext)
  if (!session) throw new Error("CustomerSession is missing")
  return session
}
