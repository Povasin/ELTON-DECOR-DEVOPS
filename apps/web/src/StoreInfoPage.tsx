import { useEffect, useRef } from "react"
import type { ReactNode } from "react"
import { StoreAboutContent } from "./StoreAboutContent"
import { StoreAgreementContent } from "./StoreAgreementContent"
import { StoreBuyersContent } from "./StoreBuyersContent"
import { StoreOfferContent } from "./StoreOfferContent"
import { StorePrivacyContent } from "./StorePrivacyContent"
import "./store-info.css"

const infoPages = {
  about: StoreAboutContent,
  buyers: StoreBuyersContent,
  privacy: StorePrivacyContent,
  agreement: StoreAgreementContent,
  offer: StoreOfferContent,
} as const

const agreementSections: Readonly<Record<string, string>> = {
  individuals: "consumer-terms",
  business: "business-terms",
  returns: "consumer-returns",
}

export function StoreInfoPage({ path, analyticsSettings }: { path: string; analyticsSettings: ReactNode }) {
  const [, page, section] = path.split("/")
  const Content = infoPages[page as keyof typeof infoPages]
  const sectionId = section && (page === "agreement" ? agreementSections[section] : section)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const sectionTarget = sectionId && document.getElementById(sectionId)
      if (sectionTarget && root.current?.contains(sectionTarget)) {
        sectionTarget.scrollIntoView({ block: "start" })
        sectionTarget.focus({ preventScroll: true })
      } else {
        window.scrollTo(0, 0)
        root.current?.focus({ preventScroll: true })
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [path, sectionId])

  if (!Content) return null
  return <div id="store-info-content" tabIndex={-1} ref={root}><Content analyticsSettings={analyticsSettings} /></div>
}
