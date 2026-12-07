export type SiteOrderStatus = "awaiting_payment" | "packing" | "shipping" | "ready" | "delivered" | "cancelled"

export type SiteOrder = {
  id: string
  date: string
  status: SiteOrderStatus
  method: "pickup" | "courier"
  cluster: string
  paidAt?: string
  promisedAt?: string
  readyAt?: string
  receivedAt?: string
  items: { sku: string; name: string; priceRubles: number; quantity: number }[]
}

// Examples from the storefront channel in docs/02-design/admin-data.js.
export const demoOrders: readonly SiteOrder[] = [
  {
    id: "ED-14697", date: "2026-12-01", status: "shipping", method: "pickup", cluster: "Москва и область",
    paidAt: "2026-12-01", promisedAt: "2026-12-02",
    items: [{ sku: "106", name: "Белые розы", priceRubles: 1190, quantity: 1 }],
  },
  {
    id: "ED-14696", date: "2026-12-01", status: "shipping", method: "pickup", cluster: "Санкт-Петербург",
    paidAt: "2026-12-01", promisedAt: "2026-12-03",
    items: [{ sku: "111", name: "Ваза «Рельеф», пыльная роза", priceRubles: 1690, quantity: 1 }],
  },
  {
    id: "ED-14695", date: "2026-12-01", status: "packing", method: "pickup", cluster: "Новосибирск",
    paidAt: "2026-12-01", promisedAt: "2026-12-05",
    items: [{ sku: "103", name: "Розовые хризантемы", priceRubles: 1290, quantity: 1 }],
  },
  {
    id: "ED-14694", date: "2026-12-01", status: "shipping", method: "pickup", cluster: "Новосибирск",
    paidAt: "2026-12-01", promisedAt: "2026-12-05",
    items: [
      { sku: "108", name: "Матовая ваза «Камень»", priceRubles: 1590, quantity: 1 },
      { sku: "106", name: "Белые розы", priceRubles: 1190, quantity: 1 },
    ],
  },
  {
    id: "ED-14687", date: "2026-12-01", status: "cancelled", method: "pickup", cluster: "Санкт-Петербург",
    items: [{ sku: "108", name: "Матовая ваза «Камень»", priceRubles: 1590, quantity: 1 }],
  },
  {
    id: "ED-14656", date: "2026-11-30", status: "ready", method: "pickup", cluster: "Москва и область",
    paidAt: "2026-11-30", promisedAt: "2026-12-01", readyAt: "2026-12-01",
    items: [{ sku: "109", name: "Синие хризантемы", priceRubles: 1390, quantity: 2 }],
  },
  {
    id: "ED-14640", date: "2026-11-30", status: "delivered", method: "courier", cluster: "Москва и область",
    paidAt: "2026-11-30", promisedAt: "2026-12-01", receivedAt: "2026-12-01",
    items: [{ sku: "106", name: "Белые розы", priceRubles: 1190, quantity: 2 }],
  },
  {
    id: "ED-14579", date: "2026-11-28", status: "awaiting_payment", method: "pickup", cluster: "Новосибирск",
    items: [{ sku: "111", name: "Ваза «Рельеф», пыльная роза", priceRubles: 1690, quantity: 1 }],
  },
]
