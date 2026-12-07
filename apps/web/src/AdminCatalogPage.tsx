import { useEffect, useState } from "react"
import { Link, useOutletContext } from "react-router"
import type { AdminDateRange } from "./AdminLayout"
import { getCatalog, getSiteProductStats, isMediaUrl } from "./api"
import type { CatalogProduct } from "./api"

const currency = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})
const integer = new Intl.NumberFormat("ru-RU")
const percentage = new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 })
const number = (value: number | null) => value === null ? "—" : integer.format(value)
const ratio = (count: number | null, base: number | null) =>
  count === null || base === null || base <= 0 ? "—" : percentage.format(count / base)

type StatsResult = AdminDateRange & {
  attempt: number
  report: Awaited<ReturnType<typeof getSiteProductStats>> | null
}

export function AdminCatalogPage() {
  const { from, to } = useOutletContext<AdminDateRange>()
  const [products, setProducts] = useState<CatalogProduct[] | null>(null)
  const [error, setError] = useState("")
  const [statsAttempt, setStatsAttempt] = useState(0)
  const [statsResult, setStatsResult] = useState<StatsResult>()

  useEffect(() => {
    const controller = new AbortController()
    void getCatalog(controller.signal)
      .then(setProducts)
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Не удалось загрузить каталог.")
        }
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const request = new AbortController()
    void getSiteProductStats(from, to, request.signal).then(report => {
      if (!request.signal.aborted) setStatsResult({ from, to, attempt: statsAttempt, report })
    }, () => {
      if (!request.signal.aborted) setStatsResult({ from, to, attempt: statsAttempt, report: null })
    })
    return () => request.abort()
  }, [from, to, statsAttempt])

  const stats = statsResult?.from === from && statsResult.to === to && statsResult.attempt === statsAttempt ? statsResult.report : undefined
  const statsByOffer = new Map(stats?.rows.map(row => [row.offer_id, row]))
  const defaultCount = stats ? 0 : null
  return (
    <section className="admin-panel" aria-label="Каталог сайта">
      <div className="admin-panel-head">
        <h2 id="admin-site-catalog">Товары на сайте</h2>
        <Link className="admin-button admin-button-primary" to="/admin/products/new">Добавить товар</Link>
      </div>
      {stats === undefined && products?.length ? <p className="admin-muted" role="status">Загрузка статистики…</p> : null}
      {stats === null && (
        <div className="admin-overview-feedback" role="alert">
          <p>Не удалось загрузить статистику товаров.</p>
          <button type="button" className="admin-button" onClick={() => setStatsAttempt(value => value + 1)}>Повторить</button>
        </div>
      )}
      <div className="admin-table-wrap" role="region" aria-labelledby="admin-site-catalog" tabIndex={0}>
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Товар</th>
              <th scope="col">Артикул продавца</th>
              <th scope="col">SKU Ozon</th>
              <th scope="col">Цена сайта</th>
              <th scope="col">Остаток FBO</th>
              <th scope="col">Показы</th>
              <th scope="col">Просмотры</th>
              <th scope="col">Добавления</th>
              <th scope="col" title="Количество заказов сайта с товаром за выбранный период">Заказы</th>
              <th scope="col" className="is-number" title="Просмотры карточки ÷ показы × 100 %">CTR</th>
              <th scope="col" className="is-number" title="Добавления в корзину ÷ просмотры карточки × 100 %">Конверсия в корзину</th>
              <th scope="col" className="is-number" title="Заказы ÷ просмотры карточки × 100 %">Конверсия в заказ</th>
              <th scope="col" className="admin-catalog-edit">Действие</th>
            </tr>
          </thead>
          <tbody data-catalog-rows="">
            {products?.map((product) => {
              const cover = product.images.find(isMediaUrl)
              const editQuery = new URLSearchParams({ offer_id: product.offer_id })
              const activity = statsByOffer.get(product.offer_id)
              const impressions = activity?.impressions ?? defaultCount
              const views = activity?.views ?? defaultCount
              const cart = activity?.cart ?? defaultCount
              const orders = activity?.orders ?? null
              return (
                <tr key={product.offer_id}>
                  <th scope="row" aria-label={product.title} title={product.title}>
                    <span className="admin-product admin-catalog-photo" aria-hidden="true">
                      <span className="admin-leader-image">
                        {cover && <img src={cover} alt="" width={40} height={40} loading="lazy" referrerPolicy="no-referrer" onError={event => { event.currentTarget.hidden = true }} />}
                      </span>
                    </span>
                  </th>
                  <td>{product.offer_id}</td>
                  <td>{product.sku || "—"}</td>
                  <td>{currency.format(product.price_kopecks / 100)}</td>
                  <td>{number(product.stock_fbo)}</td>
                  <td>{number(impressions)}</td>
                  <td>{number(views)}</td>
                  <td>{number(cart)}</td>
                  <td>{number(orders)}</td>
                  <td className="is-number">{ratio(views, impressions)}</td>
                  <td className="is-number">{ratio(cart, views)}</td>
                  <td className="is-number">{ratio(orders, views)}</td>
                  <td className="admin-catalog-edit">
                    <Link className="admin-button" data-edit-product={product.offer_id} to={`/admin/products/edit?${editQuery}`} aria-label={`Редактировать ${product.title}`}>Редактировать</Link>
                  </td>
                </tr>
              )
            })}
            {!products?.length && (
              <tr><td colSpan={13}>
                {error ? <span className="admin-error" role="alert">{error}</span> : products === null ?
                  <span role="status">Загружаем товары…</span> : "Товаров пока нет"}
              </td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
