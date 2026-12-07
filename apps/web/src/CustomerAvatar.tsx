import { useState } from "react"

const photoPath = /^\/api\/customer\/profile\/photo\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

export function CustomerAvatar({ photo, className }: { photo: string | null | undefined; className?: string }) {
  const [unavailablePhoto, setUnavailablePhoto] = useState<string | null>(null)
  const showPhoto = photo && photoPath.test(photo) && photo !== unavailablePhoto

  return (
    <span className={className ? `customer-avatar ${className}` : "customer-avatar"} data-customer-avatar="" aria-hidden="true">
      {showPhoto ? <img key={photo} src={photo} alt="" decoding="async" onError={() => setUnavailablePhoto(photo)} /> : (
        <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20v-1a7 7 0 0 1 14 0v1Z" />
        </svg>
      )}
    </span>
  )
}
