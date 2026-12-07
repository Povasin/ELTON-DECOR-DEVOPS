import { Fragment, useState } from "react"
import { Link } from "react-router"
import { isMediaUrl } from "./api"
import type { CatalogProduct, ProductContentBlock } from "./api"
import { useCustomerSession } from "./CustomerSession"
import { getCustomerContactPhone } from "./customerPhone"
import { usePickupDeliveryEstimate } from "./pickupDeliveryEstimate"
import { saveCheckoutSelection } from "./storeCheckoutSelection"
import { ProductAddButton, StoreDeliveryEstimate } from "./StoreDeliveryEstimate"
import { ProductContinuationMark, StoreProductContent } from "./StoreProductContent"
import type { ProductAccentSide } from "./StoreProductContent"
import { StoreProductRecommendations } from "./StoreProductRecommendations"
import { StoreProductRating, StoreProductReviews, useStoreProductReviews } from "./StoreProductReviews"
import { storefrontProductPath } from "./storefrontRoutes"
import "./store-product-details.css"

const rubles = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 2, minimumFractionDigits: 0 })
const decimal = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 })
const numberOfProducts = new Intl.PluralRules("ru-RU")
const fallbackImage = "/assets/logo-mark.png"
const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }

export function formatPrice(kopecks: number) {
  return rubles.format(kopecks / 100)
}

function descriptionLines(description: string) {
  return description
    .replace(/<br\s*\/?>|<\/p\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/gi, (_, entity: string) => entities[entity.toLowerCase()])
    .trim()
    .split(/\n+/)
}

function volume(product: CatalogProduct) {
  return product.volume_ml == null ? "" : decimal.format(product.volume_ml / 1000) + " л"
}

function Icon({ name }: { name: string }) {
  return <svg className="icon" aria-hidden="true"><use href={"#icon-" + name} /></svg>
}

function Price({ product, quantity }: { product: CatalogProduct; quantity?: number }) {
  const count = quantity ?? 1
  const currentPrice = formatPrice(product.price_kopecks * count)
  const before = product.old_price_kopecks ?? product.price_kopecks
  const oldPrice = before > product.price_kopecks && <s className="product-old-price">{formatPrice(before * count)}</s>

  if (quantity !== undefined) return <><strong>{currentPrice}</strong>{oldPrice}</>

  return (
    <span className="product-prices">
      <span className="product-price">{currentPrice}</span>
      {oldPrice && <><span className="sr-only">Старая цена</span>{oldPrice}</>}
    </span>
  )
}

function Photo({ src, alt, className, size }: { src?: string; alt: string; className?: string; size?: number }) {
  return (
    <img
      className={className}
      src={src || fallbackImage}
      alt={alt}
      width={size}
      height={size}
      loading={size === undefined ? undefined : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={(event) => {
        if (event.currentTarget.getAttribute("src") !== fallbackImage) event.currentTarget.src = fallbackImage
      }}
    />
  )
}

type SpecRow = [label: string, value: string | number | null | undefined, accent?: boolean]

function SpecificationRows({ rows }: { rows: SpecRow[] }) {
  return rows.filter(([, value]) => value != null && value !== "").map(([label, value, accent]) => (
    <div key={label}><dt>{label}</dt><dd className={accent ? "detail-color-value" : undefined}>{value}</dd></div>
  ))
}

function ProductVariants({ product, variants }: { product: CatalogProduct; variants: CatalogProduct[] }) {
  return (
    <div className="detail-variants" role="group" aria-labelledby="product-variants-label">
      <h3 id="product-variants-label">Варианты товара</h3>
      <div className="detail-variant-covers">
        {variants.map((item) => {
          const label = [item.title, item.color, numericSize(item.size), `Артикул ${item.offer_id}`].filter(Boolean).join(" · ")
          return (
            <Link key={item.offer_id} className="detail-variant-cover" to={storefrontProductPath(item.offer_id)} aria-label={label} title={label} aria-current={item.offer_id === product.offer_id ? "true" : undefined}>
              <Photo src={item.images.find(isMediaUrl)} alt="" size={64} />
            </Link>
          )
        })}
      </div>
    </div>
  )
}

function numericSize(size: string) {
  return /^\d+(?:[.,]\d+)?$/.test(size.trim()) ? size + " см" : size
}

type ProductDetailProps = {
  product: CatalogProduct
  variants?: CatalogProduct[]
  bundlePartner?: CatalogProduct
  catalog: CatalogProduct[]
  cartQuantities: ReadonlyMap<string, number>
  onAdd: (product: CatalogProduct) => void
  onQuantity: (product: CatalogProduct, quantity: number) => void
  onAddBundle?: (product: CatalogProduct, partner: CatalogProduct) => void
}

function ProductBundle({ product, partner, block, accentSide, showContinuation, onAdd }: {
  product: CatalogProduct
  partner: CatalogProduct
  block?: ProductContentBlock
  accentSide: ProductAccentSide
  showContinuation: boolean
  onAdd: () => void
}) {
  const [chosenPhoto, setChosenPhoto] = useState(0)
  const photos = product.bundle?.images.filter(isMediaUrl) ?? []
  const cover = partner.images.find(isMediaUrl)
  const alt = photos.length ? `${product.title} и ${partner.title}` : partner.title
  const title = block?.title.trim() || "Дополните покупку"
  const description = block?.description.trim()
  const partnerLink = <Link className="detail-bundle-flower" to={storefrontProductPath(partner.offer_id)}>{partner.title}</Link>
  return (
    <section className="detail-bundle" data-content-kind="bundle" data-accent-side={accentSide} aria-labelledby="product-bundle-title">
      {showContinuation && <ProductContinuationMark />}
      <div className="detail-bundle-layout frame">
        <figure className="detail-bundle-media">
          <Photo className="detail-bundle-image" src={photos[chosenPhoto] ?? cover} alt={alt} size={1000} />
          {photos.length > 1 && <div className="detail-bundle-thumbnails" role="group" aria-label="Фотографии комплекта">
            {photos.map((src, index) => <button key={index} type="button" aria-label={`Фото комплекта ${index + 1}`} aria-pressed={index === chosenPhoto} onClick={() => setChosenPhoto(index)}>
              <Photo src={src} alt="" size={56} />
            </button>)}
          </div>}
        </figure>
        <div className="detail-bundle-copy">
          <p className="detail-scale-kicker">Комплект</p>
          <h2 className="detail-section-title" id="product-bundle-title">{title}</h2>
          <p className="detail-bundle-description">
            {description ? <>{description}<br />{partnerLink}</> : <>К этому товару подойдёт {partnerLink}.</>}
          </p>
          <div className="detail-bundle-actions">
            <button type="button" className="button button-dark" disabled={!product.in_stock || !partner.in_stock} onClick={onAdd}><Icon name="plus" /> Собрать комплект</button>
          </div>
        </div>
      </div>
    </section>
  )
}

function additionalBlockAccent(index: number): ProductAccentSide {
  return index % 2 === 0 ? "right" : "left"
}

export function StoreProductView(props: ProductDetailProps) {
  return <ProductDetail key={props.product.offer_id} {...props} />
}

function ProductDetail({ product, variants = [], bundlePartner, catalog, cartQuantities, onAdd, onQuantity, onAddBundle }: ProductDetailProps) {
  const { customer } = useCustomerSession()
  const reviewsState = useStoreProductReviews(product.offer_id)
  const [photo, setPhoto] = useState(0)
  const [copied, setCopied] = useState(false)
  const quantity = cartQuantities.get(product.offer_id) ?? 0
  const deliveryEstimate = usePickupDeliveryEstimate({
    mode: "individual",
    lines: product.in_stock && !quantity ? [{ offer_id: product.offer_id, quantity: 1 }] : [],
    contactPhone: getCustomerContactPhone(customer),
    pickupPointId: customer?.pickup_point?.id,
  })
  const deliveryDate = deliveryEstimate?.items.find(item => item.offer_id === product.offer_id)?.delivery_date
  const photos = product.images.filter(isMediaUrl)
  const selectedPhoto = photos[photo] ?? photos[0]
  const video = product.videos.find(isMediaUrl)
  const bundle = bundlePartner && onAddBundle
    ? { partner: bundlePartner, onAdd: () => onAddBundle(product, bundlePartner) }
    : null
  const contentBlocks = (product.content_blocks ?? []).filter(block =>
    (block.kind !== "bundle" || bundle !== null) && (block.kind !== "gallery" || block.images.some(isMediaUrl)),
  )
  const hasBundleMarker = contentBlocks.some(block => block.kind === "bundle")
  const specs = product.specifications
  const lines = descriptionLines(product.description)
  const descriptionAvailable = lines.some(Boolean)
  const hasVariants = variants.length > 1
  const shortSpecs: SpecRow[] = [
    ["Цвет", product.color, true],
    ["Высота", numericSize(product.size)],
    ["Объём", volume(product)],
    ["Материал", product.material],
  ]
  const hasShortSpecs = shortSpecs.some(([, value]) => value != null && value !== "")

  function stepPhoto(step: number) {
    setPhoto((current) => ((current % photos.length) + photos.length + step) % photos.length)
  }

  async function copySku() {
    if (!product.sku) return
    try {
      await navigator.clipboard.writeText(product.sku)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section className="product-page" id="product-page" aria-labelledby="product-title">
      <div className="product-hero">
        <Link className="product-back frame" to="/catalog"><Icon name="arrow-left" /><span>Вернуться в каталог</span></Link>
        <div className="detail-layout frame">
          <div className="detail-media">
            <div className="detail-photo-stage">
              <span className="detail-watermark" aria-hidden="true">ELTON</span>
              <Photo className="detail-image" src={selectedPhoto} alt={product.title} />
            </div>
            {!!photos.length && (
              <div className="detail-gallery-controls" role="group" aria-label="Фотографии товара">
                <span className="detail-gallery-count" aria-hidden="true">{photo + 1} / {photos.length}</span>
                <button className="detail-gallery-arrow" type="button" data-detail-gallery-step="-1" aria-label="Предыдущая фотография" hidden={photos.length < 2} onClick={() => stepPhoto(-1)}><Icon name="down" /></button>
                <button className="detail-gallery-arrow" type="button" data-detail-gallery-step="1" aria-label="Следующая фотография" hidden={photos.length < 2} onClick={() => stepPhoto(1)}><Icon name="down" /></button>
                <span className="sr-only" role="status">Фото {photo + 1} из {photos.length}</span>
              </div>
            )}
          </div>
          <div className="detail-copy">
            <div className="detail-heading">
              <div className="detail-heading-meta">
                {product.category && <p className="detail-category">{product.category}</p>}
                <StoreProductRating data={reviewsState.data} />
              </div>
              <h1 id="product-title" tabIndex={-1}>
                {product.sku && /^[0-9]{1,20}$/.test(product.sku)
                  ? <a href={`https://www.ozon.ru/product/${product.sku}/`} target="_blank" rel="noopener noreferrer"
                      aria-description="Открывает товар на Ozon в новой вкладке">{product.title}</a>
                  : product.title}
              </h1>
            </div>
            <div className="detail-price"><Price product={product} /></div>
            {descriptionAvailable && (
              <section className="detail-intro" aria-labelledby="product-description-title">
                <h2 id="product-description-title">Описание товара</h2>
                <p className="detail-description">{lines.map((line, index) => <Fragment key={index}>{index > 0 && <br />}{line}</Fragment>)}</p>
              </section>
            )}
            {(hasShortSpecs || hasVariants) && (
              <section className="detail-specifications" aria-labelledby="product-specifications-title">
                <h2 id="product-specifications-title">Характеристики</h2>
                <div className="detail-options">
                  {hasShortSpecs && <dl className="detail-specs"><SpecificationRows rows={shortSpecs} /></dl>}
                  {hasVariants && <ProductVariants product={product} variants={variants} />}
                </div>
              </section>
            )}
            <div className="detail-actions">
              {product.in_stock ? (
                <div className="product-cart-control" data-cart-control={product.offer_id}>
                  {quantity > 0 ? (
                    <div className="product-stepper" role="group" aria-label={"Количество товара " + product.title}>
                      <button className="product-stepper-button" type="button" aria-label={"Уменьшить количество: " + product.title} onClick={() => onQuantity(product, quantity - 1)}>
                        <Icon name="minus" />
                      </button>
                      <output className="product-stepper-count" aria-live="polite">{quantity}</output>
                      <button className="product-stepper-button" type="button" aria-label={"Увеличить количество: " + product.title} disabled={product.stock_fbo !== null && quantity >= product.stock_fbo} onClick={() => onAdd(product)}>
                        <Icon name="plus" />
                      </button>
                    </div>
                  ) : (
                    <ProductAddButton offerId={product.offer_id} title={product.title} deliveryDate={deliveryDate} onAdd={() => onAdd(product)} />
                  )}
                </div>
              ) : <span className="product-stock">Нет в наличии</span>}
            </div>
          </div>
        </div>
      </div>
      {video && (
        <section className="detail-product-video frame" aria-labelledby="product-video-title">
          <h2 className="detail-section-title" id="product-video-title">Видео товара</h2>
          <video src={video} controls playsInline preload="metadata" aria-labelledby="product-video-title" />
        </section>
      )}
      {contentBlocks.map((block, index) => {
        const accentSide = additionalBlockAccent(index)
        const showContinuation = index === 0
        if (block.kind === "bundle") return bundle &&
          <ProductBundle key={index} product={product} {...bundle} block={block} accentSide={accentSide} showContinuation={showContinuation} />
        return <StoreProductContent key={index} block={block} accentSide={accentSide} showContinuation={showContinuation} />
      })}
      {bundle && !hasBundleMarker && <ProductBundle product={product} {...bundle} accentSide={additionalBlockAccent(contentBlocks.length)}
        showContinuation={contentBlocks.length === 0} />}
      <section className="detail-product-specs frame" aria-labelledby="product-full-specifications-title">
        <h2 className="detail-section-title" id="product-full-specifications-title">Характеристики</h2>
        <div className="detail-product-specs-grid">
          <dl>
            <div>
              <dt>SKU Ozon</dt>
              <dd>
                {product.sku ? (
                  <button className="detail-copy-sku" type="button" aria-label={"Скопировать SKU Ozon " + product.sku} onClick={() => void copySku()}>
                    <span>{product.sku}</span><Icon name={copied ? "check" : "copy"} />
                  </button>
                ) : <span>—</span>}
                <span className="sr-only" role="status">{copied && "SKU Ozon скопирован"}</span>
              </dd>
            </div>
            <SpecificationRows rows={[
              ["Тип", product.category], ["Сорт цветов", specs?.flower], ["Страна-изготовитель", specs?.country],
              ["Вид растений", specs?.plantType], ["Материал", product.material],
            ]} />
          </dl>
          <dl><SpecificationRows rows={[
            ["Высота, см", product.size], ["Цвет", product.color, true], ["Вес товара, г", specs?.weight],
            ["Единиц в одном товаре", specs?.units], ["Гарантия", specs?.warranty],
            ["Вид выпуска товара", specs?.production], ["Размещение вазы", specs?.placement], ["Объём", volume(product)],
          ]} /></dl>
        </div>
      </section>
      <StoreProductRecommendations product={product} catalog={catalog} cartQuantities={cartQuantities} onAdd={onAdd} onQuantity={onQuantity} />
      <StoreProductReviews key={product.offer_id} state={reviewsState} />
    </section>
  )
}

export type CartLine = { product: CatalogProduct; quantity: number }

export function StoreCart({ lines, onQuantity }: { lines: CartLine[]; onQuantity: (product: CatalogProduct, quantity: number) => void }) {
  const { customer } = useCustomerSession()
  const [deselected, setDeselected] = useState<Set<string>>(() => new Set())
  const selected = lines.filter(({ product }) => !deselected.has(product.offer_id))
  const deliveryEstimate = usePickupDeliveryEstimate({
    mode: "order",
    lines: selected.map(({ product, quantity }) => ({ offer_id: product.offer_id, quantity })),
    contactPhone: getCustomerContactPhone(customer),
    pickupPointId: customer?.pickup_point?.id,
  })
  const totals = selected.reduce((amount, { product, quantity }) => ({
    quantity: amount.quantity + quantity,
    total: amount.total + product.price_kopecks * quantity,
    before: amount.before + Math.max(product.price_kopecks, product.old_price_kopecks ?? 0) * quantity,
  }), { quantity: 0, total: 0, before: 0 })
  const plural = numberOfProducts.select(totals.quantity)
  const itemCount = totals.quantity + " " + (plural === "one" ? "товар" : plural === "few" ? "товара" : "товаров")

  function toggle(product: CatalogProduct, checked: boolean) {
    setDeselected((current) => {
      const next = new Set(current)
      if (checked) next.delete(product.offer_id)
      else next.add(product.offer_id)
      return next
    })
  }

  return (
    <section className="cart-page frame" id="cart" aria-labelledby="cart-title">
      <Link className="cart-back" to="/catalog"><Icon name="arrow-left" />Назад в каталог</Link>
      <div className="cart-heading"><h1 id="cart-title" tabIndex={-1}>Корзина</h1></div>
      <div id="cart-content">
        {lines.length === 0 ? (
          <div className="cart-empty">
            <span className="cart-empty-icon"><Icon name="bag" /></span>
            <h2>Корзина пуста</h2>
            <p>Выберите вазу, цветы или другой декор для дома в каталоге.</p>
            <Link className="button button-dark" to="/catalog" data-cart-browse="">Перейти в каталог <Icon name="arrow-right" /></Link>
          </div>
        ) : (
          <div className="cart-layout">
            <section className="cart-items-section" aria-label="Товары в корзине">
              <div className="cart-selection-toolbar">
                <label>
                  <input type="checkbox" checked={selected.length === lines.length} onChange={(event) => {
                    setDeselected(new Set(event.target.checked ? [] : lines.map(({ product }) => product.offer_id)))
                  }} />
                  Выбрать все
                </label>
                <button className="cart-remove-selected" type="button" aria-label="Удалить выбранные товары" disabled={!selected.length} onClick={() => {
                  for (const { product } of selected) onQuantity(product, 0)
                }}><Icon name="trash" /></button>
              </div>
              <ul className="cart-items">
                {lines.map(({ product, quantity }) => (
                  <li className="cart-item" key={product.offer_id} data-cart-item={product.offer_id}>
                    <label className="cart-item-select">
                      <input type="checkbox" checked={!deselected.has(product.offer_id)} onChange={(event) => toggle(product, event.target.checked)} />
                      <span className="sr-only">Выбрать {product.title} для заказа</span>
                    </label>
                    <Photo src={product.images.find(isMediaUrl)} alt="" />
                    <div className="cart-item-copy">
                      <h3><Link to={storefrontProductPath(product.offer_id)}>{product.title}</Link></h3>
                      <span className="product-meta">{[product.color, product.size && product.size + " см", product.material].filter(Boolean).join(" · ")}</span>
                    </div>
                    <div className="cart-quantity" role="group" aria-label={"Количество товара " + product.title}>
                      <button type="button" aria-label={"Уменьшить количество: " + product.title} onClick={() => onQuantity(product, quantity - 1)}><Icon name="minus" /></button>
                      <span>{quantity}</span>
                      <button type="button" aria-label={"Увеличить количество: " + product.title} disabled={!product.in_stock || (product.stock_fbo !== null && quantity >= product.stock_fbo)} onClick={() => onQuantity(product, quantity + 1)}><Icon name="plus" /></button>
                    </div>
                    <div className="cart-line-price"><Price product={product} quantity={quantity} /></div>
                    <button className="cart-remove" type="button" aria-label={"Убрать из корзины: " + product.title} onClick={() => onQuantity(product, 0)}><Icon name="trash" /></button>
                  </li>
                ))}
              </ul>
            </section>
            <section className="cart-summary" aria-labelledby="cart-summary-title">
              <h2 id="cart-summary-title">Сумма заказа</h2>
              <dl>
                <div><dt>Выбрано товаров</dt><dd>{itemCount}</dd></div>
                <div><dt>Товары</dt><dd>{formatPrice(totals.before)}</dd></div>
                <div className="cart-discount"><dt>Скидка</dt><dd>−{formatPrice(totals.before - totals.total)}</dd></div>
                <div className="cart-total"><dt>Итого за товары</dt><dd>{formatPrice(totals.total)}</dd></div>
              </dl>
              <StoreDeliveryEstimate date={deliveryEstimate?.delivery_date} />
              {selected.length ? (
                <Link className="button button-dark" to="/checkout" onClick={() => saveCheckoutSelection(selected.map(({ product }) => product.offer_id))}>
                  Перейти к оформлению <Icon name="arrow-right" />
                </Link>
              ) : <button className="button button-dark is-disabled" type="button" disabled>Перейти к оформлению <Icon name="arrow-right" /></button>}
            </section>
          </div>
        )}
      </div>
    </section>
  )
}
