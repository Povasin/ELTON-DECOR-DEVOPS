import { useEffect, useRef, useState } from "react"
import type { CatalogProduct } from "./api"
import { useCustomerSession } from "./CustomerSession"
import { getCustomerContactPhone } from "./customerPhone"
import { usePickupDeliveryEstimate } from "./pickupDeliveryEstimate"
import { ProductCard } from "./StoreCatalog"

const maxRecommendations = 7

function recommendationsFor(product: CatalogProduct, catalog: CatalogProduct[]) {
  const groupOf = (item: CatalogProduct) => item.variant_root_offer_id ?? item.offer_id
  const ranked = [...catalog].sort((a, b) =>
    Number(b.in_stock) - Number(a.in_stock) ||
    Number(b.category === product.category) - Number(a.category === product.category),
  )
  const used = new Set([groupOf(product)])
  const recommendations: CatalogProduct[] = []
  for (const candidate of ranked) {
    const group = groupOf(candidate)
    if (used.has(group)) continue
    used.add(group)
    recommendations.push(candidate)
    if (recommendations.length === maxRecommendations) break
  }
  return recommendations.length ? recommendations
    : ranked.filter(candidate => candidate.offer_id !== product.offer_id).slice(0, maxRecommendations)
}

export function StoreProductRecommendations({ product, catalog, cartQuantities, onAdd, onQuantity }: {
  product: CatalogProduct
  catalog: CatalogProduct[]
  cartQuantities: ReadonlyMap<string, number>
  onAdd: (product: CatalogProduct) => void
  onQuantity: (product: CatalogProduct, quantity: number) => void
}) {
  const { customer } = useCustomerSession()
  const recommendations = recommendationsFor(product, catalog)
  const viewport = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const [controls, setControls] = useState({ previous: false, next: false })
  const deliveryEstimate = usePickupDeliveryEstimate({
    mode: "individual",
    lines: recommendations.filter(item => item.in_stock && !cartQuantities.has(item.offer_id))
      .map(item => ({ offer_id: item.offer_id, quantity: 1 })),
    contactPhone: getCustomerContactPhone(customer),
    pickupPointId: customer?.pickup_point?.id,
  })

  function updateControls() {
    const element = viewport.current
    if (!element) return
    const previous = element.scrollLeft > 1
    const next = element.scrollLeft < element.scrollWidth - element.clientWidth - 1
    setControls(current => current.previous === previous && current.next === next ? current : { previous, next })
  }

  useEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(updateControls)
    observer.observe(element)
    return () => observer.disconnect()
  }, [recommendations.length])

  function step(direction: -1 | 1) {
    const cards = grid.current
    const first = cards?.firstElementChild
    if (!cards || !first) return
    const gap = Number.parseFloat(getComputedStyle(cards).columnGap) || 0
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    viewport.current?.scrollBy({ left: direction * (first.getBoundingClientRect().width + gap), behavior: reduceMotion ? "instant" : "smooth" })
  }

  return (
    <section className="recommendations frame" id="product-recommendations" aria-labelledby="product-recommendations-title">
      <div className="recommendations-heading">
        <h2 className="detail-section-title" id="product-recommendations-title">Рекомендуем также</h2>
        {recommendations.length > 0 && <div className="recommendations-controls" role="group" aria-label="Листание рекомендаций">
          <button type="button" aria-label="Предыдущие товары" disabled={!controls.previous} onClick={() => step(-1)}>
            <svg className="icon" aria-hidden="true"><use href="#icon-arrow-left" /></svg>
          </button>
          <button type="button" aria-label="Следующие товары" disabled={!controls.next} onClick={() => step(1)}>
            <svg className="icon" aria-hidden="true"><use href="#icon-arrow-right" /></svg>
          </button>
        </div>}
      </div>
      {recommendations.length > 0 ? <div className="recommendations-viewport" ref={viewport} tabIndex={0} role="group" aria-label="Рекомендуемые товары" onScroll={updateControls}>
        <div className="product-grid recommendations-grid" ref={grid}>
          {recommendations.map((item, index) => <ProductCard key={item.offer_id} product={item} index={index}
            quantity={cartQuantities.get(item.offer_id) ?? 0}
            deliveryDate={deliveryEstimate?.items.find(estimate => estimate.offer_id === item.offer_id)?.delivery_date}
            onAdd={onAdd} onQuantity={onQuantity} />)}
        </div>
      </div> : <p>Других товаров пока нет.</p>}
    </section>
  )
}
