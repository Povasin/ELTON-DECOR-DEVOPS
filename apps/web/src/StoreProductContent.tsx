import { useId, useState } from "react"
import { isMediaUrl } from "./api"
import type { ProductContentBlock } from "./api"
import { CatalogIcon } from "./storeCatalogControls"

export type ProductAccentSide = "left" | "right"

export function ProductContinuationMark() {
  return <span className="detail-watermark detail-scale-watermark" aria-hidden="true">DECOR</span>
}

function ContentBlockPhotos({ photos, title }: { photos: string[]; title: string }) {
  const hasGallery = photos.length > 1

  return (
    <div className="detail-scale-visual detail-content-media">
      <div className="detail-content-photos" role={hasGallery ? "group" : undefined}
        aria-label={hasGallery ? `Фотографии блока «${title}»` : undefined} tabIndex={hasGallery ? 0 : undefined}>
        {photos.map((photo, index) => (
          <img className="detail-content-image" key={`${photo}-${index}`} src={photo}
            alt={hasGallery ? `${title} — фото ${index + 1}` : title}
            loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} />
        ))}
      </div>
    </div>
  )
}

function GalleryPhotos({ photos, headingId }: { photos: string[]; headingId: string }) {
  const [activePhoto, setActivePhoto] = useState(0)
  const visibleCount = Math.min(3, photos.length)
  const hasControls = photos.length > 1

  function stepPhoto(step: number) {
    setActivePhoto(current => (current + step + photos.length) % photos.length)
  }

  return (
    <>
      <div className="detail-gallery-heading-row">
        <h2 className="detail-section-title detail-gallery-heading" id={headingId}>Галерея</h2>
        {hasControls && <div className="detail-gallery-navigation" role="group" aria-label="Листание фотографий галереи">
          <button className="detail-gallery-arrow" type="button" data-detail-gallery-step="-1"
            aria-label="Предыдущая фотография галереи" onClick={() => stepPhoto(-1)}><CatalogIcon name="down" /></button>
          <button className="detail-gallery-arrow" type="button" data-detail-gallery-step="1"
            aria-label="Следующая фотография галереи" onClick={() => stepPhoto(1)}><CatalogIcon name="down" /></button>
        </div>}
      </div>
      <div className="detail-gallery-photo" data-visible-photos={visibleCount} aria-live={hasControls ? "polite" : undefined}>
        {Array.from({ length: visibleCount }, (_, offset) => {
          const index = (activePhoto + offset) % photos.length
          return <img key={index} className="detail-content-image" src={photos[index]} alt={`Фото галереи ${index + 1} из ${photos.length}`}
            loading="lazy" decoding="async" referrerPolicy="no-referrer" draggable={false} />
        })}
      </div>
    </>
  )
}

export function StoreProductContent({ block, accentSide, showContinuation }: {
  block: ProductContentBlock
  accentSide: ProductAccentSide
  showContinuation: boolean
}) {
  const headingId = useId()
  const photos = block.images.filter(isMediaUrl)

  if (block.kind === "gallery") {
    if (!photos.length) return null
    return (
      <section className="detail-scale detail-content-block" data-content-kind="gallery" data-accent-side={accentSide} aria-labelledby={headingId}>
        {showContinuation && <ProductContinuationMark />}
        <div className="detail-scale-layout frame">
          <GalleryPhotos photos={photos} headingId={headingId} />
        </div>
      </section>
    )
  }

  const title = block.title.trim()
  const description = block.description.trim()
  return (
    <section className="detail-scale detail-content-block" data-content-kind={block.kind ?? "materials"} data-accent-side={accentSide} aria-labelledby={headingId}>
      {showContinuation && <ProductContinuationMark />}
      <div className="detail-scale-layout frame">
        <div className="detail-scale-copy">
          <p className="detail-scale-kicker">{block.kind === "instructions" ? "Инструкция" : "Материал и размеры"}</p>
          <h2 className="detail-section-title" id={headingId}>{title}</h2>
          {description && <p className="detail-scale-description">{description}</p>}
        </div>
        {photos.length > 0 && <ContentBlockPhotos photos={photos} title={title} />}
      </div>
    </section>
  )
}
