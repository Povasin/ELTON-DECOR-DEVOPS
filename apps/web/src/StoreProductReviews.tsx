import { useEffect, useId, useRef, useState } from "react"
import type { CSSProperties, MouseEvent } from "react"
import { getProductReviews, isMediaUrl } from "./api"
import type { WildberriesReview } from "./api"

type ReviewData = Awaited<ReturnType<typeof getProductReviews>>
type Review = ReviewData["reviews"][number]
type ReviewsState = { status: "loading" | "unavailable"; data?: never } | { status: "ready"; data: ReviewData }
type ReviewPhoto = { id: string; url: string }
type PhotoPreviewHandler = (event: MouseEvent<HTMLAnchorElement>, photo: ReviewPhoto) => void

const reviewPlural = new Intl.PluralRules("ru-RU")
const countFormat = new Intl.NumberFormat("ru-RU")
const ratingFormat = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
const reviewLabels = { one: "отзыв", few: "отзыва", many: "отзывов", other: "отзыва", zero: "отзывов", two: "отзыва" }
const scores = [5, 4, 3, 2, 1]

export function useStoreProductReviews(offerId: string): ReviewsState {
  const [result, setResult] = useState<{ offerId: string; state: ReviewsState }>()
  useEffect(() => {
    const request = new AbortController()
    void getProductReviews(offerId, request.signal).then(data => {
      if (!request.signal.aborted) setResult({ offerId, state: { status: "ready", data } })
    }).catch(() => {
      if (!request.signal.aborted) setResult({ offerId, state: { status: "unavailable" } })
    })
    return () => request.abort()
  }, [offerId])
  return result?.offerId === offerId ? result.state : { status: "loading" }
}

function reviewCount(count: number) {
  return `${countFormat.format(count)} ${reviewLabels[reviewPlural.select(count)]}`
}

function Star() {
  return <svg className="icon product-rating-star" viewBox="0 0 24 24" aria-hidden="true">
    <path d="m12 3 2.75 5.57 6.15.89-4.45 4.34 1.05 6.13L12 17.04l-5.5 2.89 1.05-6.13L3.1 9.46l6.15-.89L12 3Z" />
  </svg>
}

function ReviewStars({ rating }: { rating: number }) {
  const stars = scores.map(score => <Star key={score} />)
  return <span className="detail-review-stars" aria-hidden="true">
    <span>{stars}</span>
    <span className="detail-review-stars-fill" style={{ "--stars-unfilled": `${(5 - rating) * 20}%` } as CSSProperties}>{stars}</span>
  </span>
}

export function StoreProductRating({ data }: { data: ReviewData | undefined }) {
  if (!data || !data.review_count) return null
  const count = reviewCount(data.review_count)
  const label = data.rating === null
    ? `${count}. Перейти к отзывам`
    : `Рейтинг ${ratingFormat.format(data.rating)} из 5, ${count}. Перейти к отзывам`
  return (
    <a className="product-feedback detail-rating" href="#product-reviews" aria-label={label}>
      <ProductRatingDetails rating={data.rating} count={data.review_count} />
    </a>
  )
}

export function ProductRatingDetails({ rating, count }: { rating: number | null; count: number }) {
  const ratingLabel = rating ? ratingFormat.format(rating) : count === 0 ? "0" : null
  return (
    <>
      {ratingLabel !== null && <span className="product-rating"><Star /><span>{ratingLabel}</span></span>}
      <span className="product-review-count">
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z" />
        </svg>
        <span>{reviewCount(count)}</span>
      </span>
    </>
  )
}

function ReviewSummary({ data }: { data: ReviewData }) {
  const distribution = data.distribution
  const total = distribution?.reduce((sum, count) => sum + count, 0) ?? 0
  return (
    <aside className="detail-reviews-summary" aria-labelledby="detail-reviews-summary-title">
      <h3 id="detail-reviews-summary-title">Рейтинг товара</h3>
      {data.rating !== null ? <div className="detail-reviews-score">
        <ReviewStars rating={data.rating} />
        <p><strong>{ratingFormat.format(data.rating)}</strong> из 5</p>
      </div> : <p className="detail-reviews-count">Оценки недоступны</p>}
      <p className="detail-reviews-count">{reviewCount(data.review_count)}</p>
      {distribution && total > 0 && <><h4>{total < data.review_count ? "Распределение доступных оценок" : "Распределение оценок"}</h4>
        <dl className="detail-review-distribution">
          {scores.map((score, index) => {
            const count = distribution[index]
            const label = score === 1 ? "звезда" : score === 5 ? "звёзд" : "звезды"
            return <div key={score}>
              <dt>{score} {label}</dt>
              <dd><span className="detail-review-bar" aria-hidden="true"><span style={{ inlineSize: `${count / total * 100}%` }} /></span>{countFormat.format(count)}</dd>
            </div>
          })}
        </dl>
      </>}
    </aside>
  )
}

function photosForReview(review: Review): ReviewPhoto[] {
  return review.photos.filter(isMediaUrl).map((url, index) => ({ id: `${review.id}-${index}`, url }))
}

function ReviewPhotos({ photos, gallery, onPreview }: {
  photos: ReviewPhoto[]
  gallery?: boolean
  onPreview: PhotoPreviewHandler
}) {
  if (!photos.length) return null
  return <ul className={gallery ? "detail-review-gallery" : "detail-review-photos"} aria-label={gallery ? "Фото к отзывам" : "Фото к отзыву"} role="list">
    {photos.map((photo, index) => <li key={photo.id}>
      <a href={photo.url} target="_blank" rel="noopener noreferrer" aria-label={`Открыть фото ${index + 1} к отзыву`} onClick={event => onPreview(event, photo)}>
        <img src={photo.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      </a>
    </li>)}
  </ul>
}

function ReviewVideos({ videos }: { videos: NonNullable<Review["videos"]> }) {
  const ozonVideos = videos.filter(video => isMediaUrl(video.thumbnail_url) && video.source_url.startsWith("https://www.ozon.ru/product/"))
  if (!ozonVideos.length) return null
  return <ul className="detail-review-photos" aria-label="Видео к отзыву" role="list">
    {ozonVideos.map(video => <li key={video.source_url}>
      <a href={video.source_url} target="_blank" rel="noopener noreferrer" aria-label="Смотреть видео на Ozon" title="Смотреть видео на Ozon">
        <img src={video.thumbnail_url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        <span className="detail-review-video-play" aria-hidden="true" />
      </a>
    </li>)}
  </ul>
}

function dateValue(value: string | null) {
  return value === null ? 0 : Date.parse(value) || 0
}

function WildberriesVideo({ source_url: source, thumbnail_url: thumbnail }: NonNullable<WildberriesReview["video"]>) {
  const [status, setStatus] = useState<"preview" | "playing" | "unavailable">("preview")
  const player = useRef<HTMLVideoElement>(null)
  const poster = thumbnail && isMediaUrl(thumbnail) ? thumbnail : undefined

  useEffect(() => {
    const element = player.current
    if (status !== "playing" || !element) return

    const play = () => { void element.play().catch(() => undefined) }

    element.focus()
    if (!/\.m3u8(?:[?#]|$)/i.test(source) || element.canPlayType("application/vnd.apple.mpegurl")) {
      element.src = source
      play()
      return () => {
        element.removeAttribute("src")
        element.load()
      }
    }

    let active = true
    let destroy: (() => void) | undefined
    function showFallback() {
      if (active) setStatus("unavailable")
    }

    void import("hls.js").then(({ default: Hls }) => {
      if (!active) return
      if (!Hls.isSupported()) {
        showFallback()
        return
      }
      const playback = new Hls({ enableWorker: false })
      destroy = () => playback.destroy()
      playback.on(Hls.Events.ERROR, (_event, error) => {
        if (error.fatal) showFallback()
      })
      playback.on(Hls.Events.MANIFEST_PARSED, play)
      playback.loadSource(source)
      playback.attachMedia(element)
    }).catch(showFallback)

    return () => {
      active = false
      destroy?.()
    }
  }, [source, status])

  if (!isMediaUrl(source)) return null
  if (status === "unavailable") return <p className="detail-review-empty" role="status">Видео можно открыть в карточке на Wildberries.</p>
  if (status === "playing") return (
    <video className="detail-review-video-player" ref={player} poster={poster} controls playsInline preload="none" tabIndex={0}
      aria-label="Видео из отзыва Wildberries" onError={() => setStatus("unavailable")} />
  )

  const label = "Воспроизвести видео из отзыва"
  return <div className={poster ? "detail-review-photos" : "detail-review-filter"}>
    {poster ? (
      <button className="detail-review-video-preview" type="button" aria-label={label} onClick={() => setStatus("playing")}>
        <img src={poster} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        <span className="detail-review-video-play" aria-hidden="true" />
      </button>
    ) : <button type="button" onClick={() => setStatus("playing")}>{label}</button>}
  </div>
}

type ReviewEntry = { review: Review; wildberries?: WildberriesReview }

function ReviewCard({ review, photos, onPreview, wildberries }: {
  review: Review
  photos: ReviewPhoto[]
  onPreview: PhotoPreviewHandler
  wildberries?: WildberriesReview
}) {
  const anonymousBuyer = wildberries ? "Покупатель Wildberries" : "Покупатель Ozon"
  return (
    <article className="detail-review">
      <span className="detail-review-initial" aria-hidden="true">
        {review.author_name ? Array.from(review.author_name)[0] : <svg className="icon" viewBox="0 0 24 24"><circle cx="12" cy="8" r="3" /><path d="M5 20v-1a7 7 0 0 1 14 0v1" /></svg>}
      </span>
      <div className="detail-review-copy">
        <header className="detail-review-header">
          <h4>{review.author_name || anonymousBuyer}</h4>
          <div className="detail-review-meta">
            {review.published_at && dateValue(review.published_at) !== 0 && <time dateTime={review.published_at}>{dateFormat.format(new Date(review.published_at))}</time>}
            {review.rating === null
              ? <span className="detail-review-rating-unavailable">{wildberries ? "Оценка недоступна" : "Оценка скрыта на Ozon"}</span>
              : <><ReviewStars rating={review.rating} /><span className="sr-only">{review.rating} из 5</span></>}
          </div>
        </header>
        <p>{review.text.trim() ? review.text : "Текст отзыва отсутствует"}</p>
        <ReviewPhotos photos={photos} onPreview={onPreview} />
        {review.videos?.length ? <ReviewVideos videos={review.videos} /> : null}
        {wildberries?.video && <WildberriesVideo key={wildberries.video.source_url} {...wildberries.video} />}
        {wildberries && <a className="detail-review-source" href={wildberries.product_url} target="_blank" rel="noopener noreferrer">Карточка товара на Wildberries</a>}
      </div>
    </article>
  )
}

function ReviewFeed({ id, labelledBy, entries, emptyMessage, onPreview }: {
  id: string
  labelledBy: string
  entries: ReviewEntry[]
  emptyMessage: string
  onPreview: PhotoPreviewHandler
}) {
  const [photoOnly, setPhotoOnly] = useState(false)
  const [sort, setSort] = useState<"date" | "rating">("date")
  const reviews = entries.map(entry => ({ ...entry, photos: photosForReview(entry.review) }))
  const hasPhotoFilter = reviews.some(item => item.photos.length > 0) && reviews.some(item => item.photos.length === 0)
  const shownReviews = reviews.filter(item => !photoOnly || item.photos.length > 0).sort((a, b) => {
    const dateOrder = dateValue(b.review.published_at) - dateValue(a.review.published_at)
    return sort === "rating" ? (b.review.rating ?? 0) - (a.review.rating ?? 0) || dateOrder : dateOrder
  })
  const gallery = shownReviews.flatMap(item => item.photos)

  return (
    <section id={id} aria-labelledby={labelledBy}>
      {(hasPhotoFilter || gallery.length > 0 || reviews.length > 1) && <div className="detail-review-toolbar">
        {hasPhotoFilter && <div className="detail-review-filter" role="group" aria-label="Фильтр отзывов">
          <button type="button" aria-pressed={!photoOnly} onClick={() => setPhotoOnly(false)}>Все отзывы</button>
          <button type="button" aria-pressed={photoOnly} onClick={() => setPhotoOnly(true)}>С фото</button>
        </div>}
        <ReviewPhotos photos={gallery} gallery onPreview={onPreview} />
        {reviews.length > 1 && <div className="detail-review-order" role="group" aria-label="Сортировка отзывов">
          <span aria-hidden="true">Показать сначала</span>
          <button type="button" aria-pressed={sort === "date"} onClick={() => setSort("date")}>Новые</button>
          <button type="button" aria-pressed={sort === "rating"} onClick={() => setSort("rating")}>С высокой оценкой</button>
        </div>}
      </div>}
      {shownReviews.length > 0 ? <div className="detail-review-list">
        <p className="sr-only" role="status">Показано {reviewCount(shownReviews.length)}</p>
        {shownReviews.map(({ review, photos, wildberries }) => (
          <ReviewCard key={review.id} review={review} photos={photos} onPreview={onPreview} wildberries={wildberries} />
        ))}
      </div> : <p className="detail-review-empty" role="status">{entries.length ? "Отзывов с фото пока нет." : emptyMessage}</p>}
    </section>
  )
}

export function StoreProductReviews({ state }: { state: ReviewsState }) {
  const { data } = state
  const [selectedSource, setSelectedSource] = useState<"ozon" | "wildberries" | null>(null)
  const [preview, setPreview] = useState<ReviewPhoto | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const sourceId = useId()
  const ozon = data?.reviews.map(review => ({ review })) ?? []
  const wildberries = data?.wildberries_reviews?.map(entry => ({ review: entry.review, wildberries: entry })) ?? []
  const hasOzon = Boolean(data && data.review_count > wildberries.length)
  const source = selectedSource ?? (!hasOzon && wildberries.length ? "wildberries" : "ozon")
  const ozonEmptyMessage = hasOzon
    ? "Отзывы с Ozon пока недоступны."
    : "На Ozon пока нет отзывов."
  const message = state.status === "loading" ? "Загружаем отзывы…"
    : state.status === "unavailable" || data?.review_count ? "Отзывы пока недоступны."
      : "Для этого варианта пока нет отзывов."

  useEffect(() => {
    if (preview && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [preview])

  function previewPhoto(event: MouseEvent<HTMLAnchorElement>, photo: ReviewPhoto) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !dialog.current?.showModal) return
    event.preventDefault()
    setPreview(photo)
  }

  return (
    <section className="detail-reviews frame" id="product-reviews" aria-labelledby="product-reviews-title" tabIndex={-1}>
      <div className="detail-reviews-heading"><h2 className="detail-section-title" id="product-reviews-title">Отзывы о товаре</h2></div>
      <div className={data?.review_count || data?.rating != null ? "detail-reviews-layout" : "detail-reviews-layout detail-reviews-single"}>
        {data && (data.review_count > 0 || data.rating !== null) && <ReviewSummary data={data} />}
        <div className="detail-review-feed">
          {hasOzon || wildberries.length ? <>
            <div className="detail-review-filter detail-review-marketplaces" role="group" aria-label="Источник отзывов">
              <button type="button" id={`${sourceId}-ozon`} aria-pressed={source === "ozon"} aria-controls={sourceId} onClick={() => setSelectedSource("ozon")}>Ozon</button>
              <button type="button" id={`${sourceId}-wildberries`} aria-pressed={source === "wildberries"} aria-controls={sourceId} onClick={() => setSelectedSource("wildberries")}>Wildberries</button>
            </div>
            <ReviewFeed
              key={source}
              id={sourceId}
              labelledBy={`${sourceId}-${source}`}
              entries={source === "ozon" ? ozon : wildberries}
              emptyMessage={source === "ozon" ? ozonEmptyMessage : "На Wildberries пока нет отзывов."}
              onPreview={previewPhoto}
            />
          </> : <p className="detail-review-empty" role="status">{message}</p>}
        </div>
      </div>
      <dialog className="detail-review-photo-dialog" aria-label="Фото к отзыву" ref={dialog} onClose={() => setPreview(null)}>
        <form method="dialog"><button type="submit" aria-label="Закрыть фото"><svg className="icon" aria-hidden="true"><use href="#icon-x" /></svg></button></form>
        {preview && <figure><img src={preview.url} alt="Фото к отзыву" referrerPolicy="no-referrer" /></figure>}
      </dialog>
    </section>
  )
}
