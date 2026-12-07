import { useEffect, useRef, useState } from "react"
import type { CSSProperties, PointerEvent } from "react"
import { Link } from "react-router"
import { isMediaUrl } from "./api"
import type { CatalogProduct } from "./api"
import { useCustomerSession } from "./CustomerSession"
import { getCustomerContactPhone } from "./customerPhone"
import { MAX_INDIVIDUAL_ESTIMATE_LINES, usePickupDeliveryEstimate } from "./pickupDeliveryEstimate"
import { ProductAddButton } from "./StoreDeliveryEstimate"
import { ProductRatingDetails } from "./StoreProductReviews"
import { CatalogIcon, CatalogSelect, useCatalogOptions } from "./storeCatalogControls"
import { productPalette } from "./storeProductColors"
import { storefrontProductPath } from "./storefrontRoutes"
import { storefrontCategory } from "./storefrontSeo"

type CatalogProps = {
  products: CatalogProduct[] | null
  error: string
  onRetry: () => void
  query: string
  onQueryChange: (query: string) => void
  category: string
  onCategoryChange: (category: string) => void
  onAdd: (product: CatalogProduct) => void
  onQuantity: (product: CatalogProduct, quantity: number) => void
  onProductImpression?: (offerId: string, position: number) => void
  onProductClick?: (product: CatalogProduct, position: number) => void
  cartQuantities?: ReadonlyMap<string, number>
  hidden?: boolean
}

const categories = [
  { value: "all", label: "Все товары", icon: "grid" },
  { value: "vases", label: "Вазы", icon: "vase" },
  { value: "flowers", label: "Цветы", icon: "flower" },
  { value: "arrangements", label: "Композиции", icon: "arrangement" },
  { value: "art", label: "Картины", icon: "art" },
] as const

const baseColors = [
  { value: "ivory", label: "Молочный" },
  { value: "pink", label: "Розовый" },
  { value: "blue", label: "Синий" },
  { value: "white", label: "Белый" },
  { value: "beige", label: "Бежевый" },
] as const

const knownColors = [
  ...baseColors,
  { value: "dustyRose", label: "Пыльная роза" },
  { value: "sage", label: "Шалфейный" },
  { value: "slate", label: "Серо-синий" },
] as const

const baseMaterials = [
  { value: "", label: "Любой" },
  { value: "ceramic", label: "Керамика" },
  { value: "textile", label: "Текстиль" },
  { value: "mixed", label: "Керамика и текстиль" },
  { value: "paper", label: "Бумага и дерево" },
] as const

const sortOptions = [
  { value: "featured", label: "По умолчанию" },
  { value: "price-asc", label: "Сначала дешевле" },
  { value: "price-desc", label: "Сначала дороже" },
  { value: "newest", label: "Сначала новые" },
] as const

const priceFormat = new Intl.NumberFormat("ru-RU", {
  style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2,
})
const numberFormat = new Intl.NumberFormat("ru-RU")
const pluralRules = new Intl.PluralRules("ru-RU")
const itemLabels = { one: "товар", few: "товара", many: "товаров", other: "товара", zero: "товаров", two: "товара" }

const normalize = (value: string) => value.toLocaleLowerCase("ru").replaceAll("ё", "е").trim()

function optionFor(value: string, entries: readonly { value: string; label: string }[]) {
  const match = entries.find((entry) => entry.value === value || normalize(entry.label) === normalize(value))
  return match ?? { value, label: value }
}

function optionsFromCatalog(
  values: string[],
  defaults: readonly { value: string; label: string }[],
  known = defaults,
) {
  const options = new Map(defaults.map((option) => [option.value, option]))
  values.filter(Boolean).forEach((value) => {
    const option = optionFor(value, known)
    options.set(option.value, option)
  })
  return [...options.values()]
}

function numericValue(text: string) {
  const normalized = text.trim().replace(",", ".")
  if (!normalized || !Number.isFinite(Number(normalized))) return null
  return Number(normalized)
}

function productSize(value: string) {
  return numericValue(value.replace(/\s*см$/iu, ""))
}

function productVolume(product: CatalogProduct) {
  return product.volume_ml == null ? null : product.volume_ml / 1000
}

function itemMeta(product: CatalogProduct) {
  const height = productSize(product.size)
  const volume = productVolume(product)
  return [
    optionFor(product.color, knownColors).label,
    height === null ? product.size : numberFormat.format(height) + " см",
    volume === null ? "" : numberFormat.format(volume) + " л",
  ].filter(Boolean).join(", ")
}

export function ProductCard({
  product, index, quantity, deliveryDate, coverImage, onAdd, onQuantity, onProductClick,
}: { product: CatalogProduct; index: number; quantity: number; deliveryDate: string | null | undefined; coverImage?: string | null; onAdd: (product: CatalogProduct) => void; onQuantity: (product: CatalogProduct, quantity: number) => void; onProductClick?: (product: CatalogProduct, position: number) => void }) {
  const photo = coverImage && isMediaUrl(coverImage) ? coverImage : product.images.find(isMediaUrl)
  const [unavailablePhoto, setUnavailablePhoto] = useState("")
  const category = optionFor(storefrontCategory(product) || product.category, categories).label
  const meta = itemMeta(product)
  const oldPrice = product.old_price_kopecks

  return (
    <article className="product-card" data-impression-offer={product.offer_id} data-impression-position={index + 1}>
      <div className="product-media">
        {photo && unavailablePhoto !== photo && (
          <img
            className="product-image"
            src={photo}
            alt=""
            loading={index > 2 ? "lazy" : undefined}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setUnavailablePhoto(photo)}
          />
        )}
        {category && <span className="product-category">{category}</span>}
      </div>
      <div className="product-info">
        <div className="product-copy">
          <h3><Link className="product-name" to={storefrontProductPath(product.offer_id)} data-product={product.offer_id} onClick={() => onProductClick?.(product, index + 1)}>{product.title}</Link></h3>
          {meta && <span className="product-meta">{meta}</span>}
        </div>
        <div className="product-actions">
          <div className="product-summary">
            <div className="product-feedback">
              <ProductRatingDetails rating={product.rating ?? 0} count={product.review_count ?? 0} />
            </div>
            <span className="product-prices">
              <span className="product-price">{priceFormat.format(product.price_kopecks / 100)}</span>
              {oldPrice != null && oldPrice > product.price_kopecks && (
                <>
                  <span className="sr-only">Старая цена: </span>
                  <s className="product-old-price">{priceFormat.format(oldPrice / 100)}</s>
                </>
              )}
            </span>
          </div>
          {product.in_stock ? (
            <div className="product-cart-control" data-cart-control={product.offer_id}>
              {quantity > 0 ? (
                <div className="product-stepper" role="group" aria-label={"Количество товара " + product.title}>
                  <button className="product-stepper-button" type="button" aria-label={"Уменьшить количество: " + product.title} onClick={() => onQuantity(product, quantity - 1)}>
                    <CatalogIcon name="minus" />
                  </button>
                  <output className="product-stepper-count" aria-live="polite">{quantity}</output>
                  <button className="product-stepper-button" type="button" aria-label={"Увеличить количество: " + product.title} disabled={product.stock_fbo !== null && quantity >= product.stock_fbo} onClick={() => onAdd(product)}>
                    <CatalogIcon name="plus" />
                  </button>
                </div>
              ) : (
                <ProductAddButton offerId={product.offer_id} title={product.title} deliveryDate={deliveryDate} onAdd={() => onAdd(product)} />
              )}
            </div>
          ) : <span className="product-stock">Нет в наличии</span>}
        </div>
      </div>
    </article>
  )
}

type Popup = "color" | "material" | "sort" | null

export function StoreCatalog({ products, error, onRetry, query, onQueryChange, category: selectedCategory, onCategoryChange, onAdd, onQuantity, onProductImpression, onProductClick, cartQuantities, hidden }: CatalogProps) {
  const { customer } = useCustomerSession()
  const contactPhone = getCustomerContactPhone(customer)
  const category = categories.find(({ value }) => value === selectedCategory)?.value ?? "all"
  const [selectedColors, setSelectedColors] = useState<string[]>([])
  const [material, setMaterial] = useState("")
  const [height, setHeight] = useState("")
  const [volume, setVolume] = useState("")
  const [availableOnly, setAvailableOnly] = useState(false)
  const [sort, setSort] = useState<string>("featured")
  const [popup, setPopup] = useState<Popup>(null)
  const [from, setFrom] = useState<string | null>(null)
  const [to, setTo] = useState<string | null>(null)
  const [deliveryWindow, setDeliveryWindow] = useState<{ catalog: string; offers: string[] } | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const colorControl = useRef<HTMLDivElement>(null)
  const colorOptions = useRef<HTMLDivElement>(null)
  const colorToggle = useRef<HTMLButtonElement>(null)
  const priceTrack = useRef<HTMLDivElement>(null)
  const lowThumb = useRef<HTMLInputElement>(null)
  const highThumb = useRef<HTMLInputElement>(null)
  const grid = useRef<HTMLDivElement>(null)

  useCatalogOptions(popup === "color", colorControl, colorOptions, () => setPopup(null))

  const catalog = products ?? []
  const hasProducts = catalog.length > 0
  const [min, max] = hasProducts ? catalog.reduce(([low, high], product) => [
    Math.min(low, Math.floor(product.price_kopecks / 100)),
    Math.max(high, Math.ceil(product.price_kopecks / 100)),
  ], [Infinity, -Infinity]) : [0, 0]
  const lower = numericValue(from ?? "") ?? min
  const upper = numericValue(to ?? "") ?? max
  const clampPrice = (value: number) => Math.min(max, Math.max(min, value))
  const priceWidth = max - min || 1
  const percent = (price: number) => (clampPrice(price) - min) / priceWidth * 100 + "%"
  const rangeStyle = {
    "--price-start": percent(lower),
    "--price-end": min === max ? "100%" : percent(Math.max(lower, upper)),
  } as CSSProperties

  const colors = optionsFromCatalog(catalog.map((product) => product.color), baseColors, knownColors)
  const materials = optionsFromCatalog(catalog.map((product) => product.material), baseMaterials)
  const tokens = normalize(query).split(/\s+/).filter(Boolean)
  const desiredHeight = numericValue(height)
  const desiredVolume = numericValue(volume)
  const visible = catalog.filter((product) => {
    const productCategory = optionFor(storefrontCategory(product) || product.category, categories)
    const productColor = optionFor(product.color, knownColors)
    const productMaterial = optionFor(product.material, materials)
    const price = product.price_kopecks / 100
    if (category !== "all" && productCategory.value !== category) return false
    if (availableOnly && !product.in_stock) return false
    if (selectedColors.length > 0 && !selectedColors.includes(productColor.value)) return false
    if (material && productMaterial.value !== material) return false
    if (desiredHeight !== null && productSize(product.size) !== desiredHeight) return false
    if (desiredVolume !== null && productVolume(product) !== desiredVolume) return false
    if (price < lower || price > upper) return false
    const searchable = normalize([product.title, productCategory.label, itemMeta(product), productMaterial.label, product.offer_id].join(" "))
    return tokens.every((token) => searchable.includes(token))
  })
  if (sort === "price-asc") visible.sort((a, b) => a.price_kopecks - b.price_kopecks)
  if (sort === "price-desc") visible.sort((a, b) => b.price_kopecks - a.price_kopecks)

  const eligibleOffers = !hidden && !error && contactPhone && customer?.pickup_point
    ? visible.filter(product => product.in_stock).map(product => product.offer_id)
    : []
  const estimateCatalog = eligibleOffers.length ? JSON.stringify(eligibleOffers) : null
  const observeDeliveryWindow = typeof IntersectionObserver !== "undefined"

  useEffect(() => {
    const container = grid.current
    if (!container || !estimateCatalog || !observeDeliveryWindow) return
    const offers = JSON.parse(estimateCatalog) as string[]
    const eligible = new Set(offers)
    const nearby = new Set<string>()
    const observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        const offer = (target as HTMLElement).dataset.impressionOffer
        if (!offer) continue
        if (isIntersecting) nearby.add(offer)
        else nearby.delete(offer)
      }
      const batch = offers.filter(offer => nearby.has(offer)).slice(0, MAX_INDIVIDUAL_ESTIMATE_LINES)
      setDeliveryWindow(previous => previous?.catalog === estimateCatalog && previous.offers.length === batch.length
        && batch.every((offer, index) => offer === previous.offers[index]) ? previous : { catalog: estimateCatalog, offers: batch })
    }, { rootMargin: "300px 0px" })
    container.querySelectorAll<HTMLElement>("[data-impression-offer]").forEach(card => {
      if (eligible.has(card.dataset.impressionOffer ?? "")) observer.observe(card)
    })
    return () => observer.disconnect()
  }, [estimateCatalog, observeDeliveryWindow])

  const estimateOffers = observeDeliveryWindow
    ? (deliveryWindow?.catalog === estimateCatalog ? deliveryWindow.offers : [])
    : eligibleOffers.slice(0, MAX_INDIVIDUAL_ESTIMATE_LINES)
  const deliveryEstimate = usePickupDeliveryEstimate({
    mode: "individual",
    lines: estimateOffers.map(offer_id => ({ offer_id, quantity: 1 })),
    contactPhone,
    pickupPointId: customer?.pickup_point?.id,
  })
  const deliveryDates = new Map(deliveryEstimate?.items.map(item => [item.offer_id, item.delivery_date]))

  const observedProducts = !hidden && onProductImpression && visible.length
    ? JSON.stringify(visible.map(product => product.offer_id))
    : ""

  useEffect(() => {
    const container = grid.current
    if (!container || !onProductImpression || !observedProducts || typeof IntersectionObserver === "undefined") return
    let observer: IntersectionObserver | undefined
    const seen = new Set<string>()

    const observeVisibleTab = () => {
      observer?.disconnect()
      observer = undefined
      if (document.visibilityState !== "visible" || container.closest("[hidden]")) return

      const next = new IntersectionObserver(entries => {
        if (observer !== next || document.visibilityState !== "visible" || container.closest("[hidden]")) return
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRect.width <= 0 || entry.intersectionRect.height <= 0) continue
          if (!(entry.target instanceof HTMLElement) || !container.contains(entry.target)) continue
          const offerId = entry.target.dataset.impressionOffer
          if (!offerId || seen.has(offerId)) continue
          seen.add(offerId)
          onProductImpression(offerId, Number(entry.target.dataset.impressionPosition))
        }
      }, { threshold: Number.EPSILON })
      observer = next
      container.querySelectorAll("[data-impression-offer]").forEach(card => next.observe(card))
    }

    observeVisibleTab()
    document.addEventListener("visibilitychange", observeVisibleTab)
    return () => {
      document.removeEventListener("visibilitychange", observeVisibleTab)
      observer?.disconnect()
      observer = undefined
    }
  }, [observedProducts, onProductImpression])

  function setPriceBoundary(boundary: "from" | "to", value: number) {
    const bounded = clampPrice(Math.round(value))
    if (boundary === "from") setFrom(String(Math.min(bounded, clampPrice(upper))))
    else setTo(String(Math.max(bounded, clampPrice(lower))))
  }

  function onTrackPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!hasProducts || min === max || event.button !== 0 || !priceTrack.current) return
    if (event.target instanceof Element && event.target.closest(".price-thumb")) return
    event.preventDefault()
    const rectangle = priceTrack.current.getBoundingClientRect()
    if (!rectangle.width) return
    const fraction = Math.min(1, Math.max(0, (event.clientX - rectangle.left) / rectangle.width))
    const price = min + fraction * (max - min)
    const lowDistance = Math.abs(price - lower)
    const highDistance = Math.abs(price - upper)
    const useUpper = highDistance < lowDistance || (highDistance === lowDistance && price > lower)
    setPriceBoundary(useUpper ? "to" : "from", price)
    const target = useUpper ? highThumb.current : lowThumb.current
    target?.focus({ preventScroll: true })
  }

  function selectColor(value: string, checked: boolean) {
    setSelectedColors((previous) => checked ? [...previous, value] : previous.filter((color) => color !== value))
  }

  function reset() {
    onQueryChange("")
    onCategoryChange("all")
    setSelectedColors([])
    setMaterial("")
    setHeight("")
    setVolume("")
    setAvailableOnly(false)
    setSort("featured")
    setFrom(null)
    setTo(null)
    setPopup(null)
    search.current?.focus()
  }

  const colorNames = selectedColors.map((value) => colors.find((color) => color.value === value)?.label ?? value)

  return (
    <section className="catalog frame" id="catalog" aria-labelledby="catalog-title" tabIndex={-1} hidden={hidden}>
      <div className="catalog-heading">
        <h2 id="catalog-title">Каталог</h2>
        <form id="catalog-search" className="search" role="search" aria-label="Поиск по каталогу" onSubmit={(event) => event.preventDefault()}>
          <label className="sr-only" htmlFor="search">Поиск по названию</label>
          <CatalogIcon name="search" />
          <input ref={search} type="search" id="search" placeholder="Найти в каталоге" autoComplete="off" value={query} onChange={(event) => onQueryChange(event.target.value)} />
          <button className="search-clear" type="button" data-catalog-search-clear="" aria-label="Очистить поиск по каталогу" onClick={() => {
            onQueryChange("")
            search.current?.focus()
          }}><CatalogIcon name="x" /></button>
          <button type="submit" className="button button-dark">Найти</button>
        </form>
      </div>

      <div className="catalog-layout">
        <aside className="filters" aria-label="Фильтры каталога">
          <h3>Категории</h3>
          <div id="category-list" className="category-list" role="group" aria-label="Категории">
            {categories.map(({ value, label, icon }) => (
              <button
                key={value}
                type="button"
                id={value === "all" ? undefined : "category-" + value}
                data-category={value}
                className={category === value ? "is-active" : undefined}
                aria-pressed={category === value}
                onClick={() => onCategoryChange(value)}
              >
                <CatalogIcon name={icon} />{label}
              </button>
            ))}
          </div>
          <div className="extra-filters">
            <div className="filter-fields">
              <fieldset className="price-filter">
                <legend>Цена, ₽</legend>
                <div className="price-numbers">
                  <label><span aria-hidden="true">От</span>
                    <input id="price-from" type="number" step={1} min={min} max={max} inputMode="numeric" aria-label="Цена от, в рублях" disabled={!hasProducts} value={from ?? (hasProducts ? min : "")} onChange={(event) => setFrom(event.target.value)} onBlur={() => {
                      if (from === "") setFrom(null)
                      else if (from !== null && hasProducts) setPriceBoundary("from", lower)
                    }} />
                  </label>
                  <label><span aria-hidden="true">До</span>
                    <input id="price-to" type="number" step={1} min={min} max={max} inputMode="numeric" aria-label="Цена до, в рублях" disabled={!hasProducts} value={to ?? (hasProducts ? max : "")} onChange={(event) => setTo(event.target.value)} onBlur={() => {
                      if (to === "") setTo(null)
                      else if (to !== null && hasProducts) setPriceBoundary("to", upper)
                    }} />
                  </label>
                </div>
                <div className="price-range" id="price-range" style={rangeStyle} onPointerDown={onTrackPointerDown}>
                  <div className="price-track" aria-hidden="true" ref={priceTrack}></div>
                  <input className="price-thumb" id="price-min-thumb" ref={lowThumb} type="range" min={min} max={max} step={1} disabled={!hasProducts} value={clampPrice(lower)} aria-valuetext={priceFormat.format(clampPrice(lower))} aria-label="Нижняя граница цены" onChange={(event) => setPriceBoundary("from", event.target.valueAsNumber)} />
                  <input className="price-thumb" id="price-max-thumb" ref={highThumb} type="range" min={min} max={max} step={1} disabled={!hasProducts} value={clampPrice(upper)} aria-valuetext={priceFormat.format(clampPrice(upper))} aria-label="Верхняя граница цены" onChange={(event) => setPriceBoundary("to", event.target.valueAsNumber)} />
                </div>
              </fieldset>
              <div className="color-filter" id="filter-color" role="group" aria-labelledby="color-filter-label" ref={colorControl} onKeyDown={(event) => {
                if (event.key !== "Escape" || popup !== "color") return
                event.preventDefault()
                setPopup(null)
                colorToggle.current?.focus()
              }}>
                <span id="color-filter-label">Цвет</span>
                <div className="color-field">
                  <div className="color-tags" id="color-tags" hidden={!selectedColors.length}>
                    {selectedColors.map((value, index) => (
                      <button key={value} className="color-tag" type="button" data-remove-color={value} aria-label={colorNames[index] + ": убрать из выбранных цветов"} onClick={(event) => {
                        const adjacent = event.currentTarget.nextElementSibling ?? event.currentTarget.previousElementSibling
                        selectColor(value, false)
                        if (adjacent instanceof HTMLButtonElement) adjacent.focus()
                        else colorToggle.current?.focus()
                      }}>{colorNames[index]}<CatalogIcon name="x" /></button>
                    ))}
                  </div>
                  <button className="color-toggle" id="color-toggle" type="button" ref={colorToggle} aria-label={selectedColors.length ? "Цвет: " + colorNames.join(", ") : "Цвет: любой"} aria-expanded={popup === "color"} aria-controls="color-options" onClick={() => setPopup(popup === "color" ? null : "color")}>
                    <span id="color-placeholder" hidden={selectedColors.length > 0}>Любой</span>
                    <CatalogIcon name="down" />
                  </button>
                </div>
                <div className="catalog-options" id="color-options" role="group" aria-label="Варианты цвета" hidden={popup !== "color"} ref={colorOptions}>
                  {colors.map(({ value, label }) => (
                    <label className="color-option" key={value}>
                      <input type="checkbox" value={value} checked={selectedColors.includes(value)} onChange={(event) => selectColor(value, event.target.checked)} />
                      <span className="color-swatch" data-color={value} aria-hidden="true"
                        style={baseColors.some(color => color.value === value) ? undefined : { backgroundColor: productPalette(label)?.swatch }}></span>
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="select-filter">
                <label htmlFor="filter-size">Высота</label>
                <div className="unit-field">
                  <input id="filter-size" type="number" min={1} step={1} inputMode="numeric" placeholder="Любая" aria-label="Высота в сантиметрах" value={height} onChange={(event) => setHeight(event.target.value)} />
                  <span aria-hidden="true">см</span>
                </div>
              </div>
              <div className="select-filter">
                <label htmlFor="filter-volume">Объём</label>
                <div className="unit-field">
                  <input id="filter-volume" type="number" min={0.01} step="any" inputMode="decimal" placeholder="Любой" aria-label="Объём в литрах" value={volume} onChange={(event) => setVolume(event.target.value)} />
                  <span aria-hidden="true">л</span>
                </div>
              </div>
              <div className="select-filter">
                <CatalogSelect id="filter-material" label="Материал" value={material} options={materials} open={popup === "material"} onOpen={() => setPopup("material")} onClose={() => setPopup(null)} onChange={setMaterial} clearOnRepeat />
              </div>
            </div>
          </div>
          <label className="stock-filter"><input type="checkbox" id="available-only" checked={availableOnly} onChange={(event) => setAvailableOnly(event.target.checked)} /> Только в наличии</label>
        </aside>

        <div className="catalog-listing">
          <div className="listing-bar">
            <p id="catalog-count" role="status">{!error && products === null ? "Загружаем товары…" : !error ? visible.length + " " + itemLabels[pluralRules.select(visible.length)] : ""}</p>
            <div className="sort">
              <CatalogSelect id="sort" label="Сортировка" labelClassName="sr-only" value={sort} options={sortOptions} open={popup === "sort"} onOpen={() => setPopup("sort")} onClose={() => setPopup(null)} onChange={setSort} />
            </div>
          </div>
          <div id="catalog-results" className="product-grid" ref={grid} hidden={!visible.length}>
            {visible.map((product, index) => <ProductCard key={product.offer_id} product={product} index={index} quantity={cartQuantities?.get(product.offer_id) ?? 0}
              deliveryDate={deliveryDates.get(product.offer_id)} coverImage={product.cover_image} onAdd={onAdd} onQuantity={onQuantity} onProductClick={onProductClick} />)}
          </div>
          <div id="catalog-empty" className="catalog-empty" hidden={Boolean(error) || products === null || visible.length > 0}>
            <h3>Товары не найдены</h3>
            <p>Попробуйте другое название или сбросьте фильтры</p>
            <button type="button" className="button button-outline" data-reset="" onClick={reset}>Сбросить фильтры</button>
          </div>
          {error && (
            <div className="catalog-empty">
              <p role="alert">{error}</p>
              <button type="button" className="button button-outline" onClick={onRetry}>Повторить попытку</button>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
