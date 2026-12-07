import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { CSSProperties, FormEvent, ReactNode } from "react"
import { Link, useLocation } from "react-router"
import { isMediaUrl } from "./api"
import type { CatalogProduct } from "./api"
import { CustomerAvatar } from "./CustomerAvatar"
import { useCustomerSession } from "./CustomerSession"
import { StoreInfoPage } from "./StoreInfoPage"
import { productPalette } from "./storeProductColors"
import type { AnalyticsConsent } from "./storefrontAnalytics"
import { storefrontCategoryPath, storefrontProductPath } from "./storefrontRoutes"
import "./storefront-demo.css"

const searchTerms = [
  ["вазы керамика", "Вазы керамические"],
  ["белые розы", "Белые розы"],
  ["композиции", "Цветочные композиции"],
  ["вазы бежевый", "Бежевые вазы"],
  ["картина", "Картины для интерьера"],
]
const currency = new Intl.NumberFormat("ru-RU", {
  style: "currency",
  currency: "RUB",
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
})

function normalize(value: string) {
  return value.toLocaleLowerCase("ru").replaceAll("ё", "е").trim()
}

function Icon({ name }: { name: string }) {
  return <svg className="icon" aria-hidden="true" focusable="false"><use href={"#icon-" + name} /></svg>
}

function Symbols() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" className="symbols" aria-hidden="true">
      <symbol id="icon-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></symbol>
      <symbol id="icon-bag" viewBox="0 0 24 24"><path d="M5 8h14l1 13H4L5 8Z M9 9V6a3 3 0 0 1 6 0v3"/></symbol>
      <symbol id="icon-grid" viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></symbol>
      <symbol id="icon-vase" viewBox="0 0 24 24"><path d="M9 3h6M9 3c1 3 1 5-2 8a6 6 0 0 0 0 9h10a6 6 0 0 0 0-9c-3-3-3-5-2-8"/></symbol>
      <symbol id="icon-flower" viewBox="0 0 24 24"><circle cx="12" cy="9" r="2"/><path d="M10 7c-4-5 7-5 4 0 6-1 4 7 0 4 0 6-7 5-5 0-5 3-7-5 1-4ZM12 14v7m0-2c-2-3-4-3-6-3m6 4c2-3 4-3 6-3"/></symbol>
      <symbol id="icon-arrangement" viewBox="0 0 24 24"><path d="M5 13h14l-2 8H7l-2-8Zm7 0V3m0 8C7 11 5 7 5 5c4 0 7 2 7 6Zm0 0c5 0 7-4 7-6-4 0-7 2-7 6Z"/></symbol>
      <symbol id="icon-art" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m5 17 4-4 4 3 3-4 4 4"/></symbol>
      <symbol id="icon-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
      <symbol id="icon-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
      <symbol id="icon-x" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol>
      <symbol id="icon-copy" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></symbol>
      <symbol id="icon-trash" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3"/></symbol>
      <symbol id="icon-check" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></symbol>
      <symbol id="icon-arrow-right" viewBox="0 0 24 24"><path d="M4 12h15m-6-6 6 6-6 6"/></symbol>
      <symbol id="icon-arrow-left" viewBox="0 0 24 24"><path d="M20 12H5m6-6-6 6 6 6"/></symbol>
      <symbol id="icon-down" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></symbol>
      <symbol id="icon-send" viewBox="0 0 24 24"><path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/></symbol>
      <symbol id="icon-vk" viewBox="0 0 24 24"><path fill="currentColor" stroke="none" d="M13 18c-5.8 0-9-3.8-9.3-10h2.8c.2 4.8 2.3 6.8 4 7.2V8h2.7v4.1c1.7-.2 3.4-2 4-4.1H20c-.4 2.6-2.4 4.4-3.9 5.2 1.5.7 3.8 2.3 4.7 4.8h-3c-.7-2-2.2-3.4-4.6-3.7V18Z"/></symbol>
      <symbol id="icon-tiktok" viewBox="0 0 24 24"><path d="M14 3v12a4.5 4.5 0 1 1-4.5-4.5h.5M14 3c.4 3 2.3 5 5 5"/></symbol>
      <symbol id="icon-youtube" viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="3"/><path d="m10 9 5 3-5 3V9Z"/></symbol>
      <symbol id="icon-instagram" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="12" cy="12" r="3.5"/><circle cx="17" cy="7" r=".75" fill="currentColor" stroke="none"/></symbol>
    </svg>
  )
}

function StorefrontFooter() {
  return (
    <footer className="footer">
      <div className="footer-inner frame">
        <div className="footer-main">
          <section className="footer-column" id="footer-contacts" aria-labelledby="footer-contacts-title">
            <h2 id="footer-contacts-title">Контакты</h2>
            <ul className="footer-contact-list">
              <li><a className="footer-phone" href="tel:+79108148822">+7 910 814-88-22</a></li>
              <li><a href="mailto:eltondecor09@gmail.com">eltondecor09@gmail.com</a></li>
              <li>Круглосуточно</li>
            </ul>
          </section>
          <nav className="footer-column" aria-labelledby="footer-catalog-title">
            <h2 id="footer-catalog-title"><Link to="/catalog">Каталог</Link></h2>
            <ul>
              <li><Link to={storefrontCategoryPath("vases")}>Вазы</Link></li>
              <li><Link to={storefrontCategoryPath("flowers")}>Цветы</Link></li>
              <li><Link to={storefrontCategoryPath("arrangements")}>Композиции</Link></li>
              <li><Link to={storefrontCategoryPath("art")}>Картины</Link></li>
            </ul>
          </nav>
          <nav className="footer-column" id="buyers" aria-labelledby="footer-buyers-title">
            <h2 id="footer-buyers-title"><Link to="/buyers">Покупателям</Link></h2>
            <ul>
              <li><Link to="/buyers/delivery">Доставка и оплата</Link></li>
              <li><Link to="/buyers/returns">Возврат</Link></li>
              <li><Link to="/buyers/faq">Частые вопросы</Link></li>
              <li><Link to="/buyers/contacts">Контакты</Link></li>
            </ul>
          </nav>
          <section className="footer-column" aria-labelledby="footer-about-title">
            <h2 id="footer-about-title"><Link to="/about">О магазине</Link></h2>
            <p className="footer-note"><Link to="/buyers/contacts">Сотрудничество</Link></p>
          </section>
        </div>
        <div className="footer-social-row">
          <ul className="footer-socials" aria-label="Социальные сети">
            <li><a className="footer-social" href="https://t.me/kirill_fdx" aria-label="Поддержка в Telegram" title="Telegram"><svg className="icon" aria-hidden="true"><use href="#icon-send"/></svg></a></li>
            <li><span className="footer-social" role="img" aria-label="VK" title="VK"><svg className="icon" aria-hidden="true"><use href="#icon-vk"/></svg></span></li>
            <li><span className="footer-social" role="img" aria-label="TikTok" title="TikTok"><svg className="icon" aria-hidden="true"><use href="#icon-tiktok"/></svg></span></li>
            <li><span className="footer-social" role="img" aria-label="YouTube" title="YouTube"><svg className="icon" aria-hidden="true"><use href="#icon-youtube"/></svg></span></li>
            <li><span className="footer-social" role="img" aria-label="Instagram" title="Instagram"><svg className="icon" aria-hidden="true"><use href="#icon-instagram"/></svg></span></li>
          </ul>
        </div>
        <div className="footer-bottom">
          <small className="footer-copyright">© 2026 ELTON &amp; DECOR</small>
          <ul className="footer-legal" aria-label="Документы магазина">
            <li><Link to="/privacy">Политика обработки персональных данных</Link></li>
            <li><Link to="/offer">Публичная оферта</Link></li>
            <li><Link to="/agreement">Пользовательское соглашение</Link></li>
          </ul>
        </div>
      </div>
    </footer>
  )
}

type StorefrontShellProps = {
  children: ReactNode
  view: "catalog" | "product" | "cart" | "checkout" | "info" | "account"
  productColor?: string
  cartCount: number
  products: readonly CatalogProduct[]
  announcement?: string
  onSearch: (query: string) => void
  analyticsConsent: AnalyticsConsent | null
  onAnalyticsConsent: (choice: AnalyticsConsent) => void
}

export function StorefrontShell({ children, view, productColor, cartCount, products, announcement, onSearch, analyticsConsent, onAnalyticsConsent }: StorefrontShellProps) {
  const { customer } = useCustomerSession()
  const { pathname: address, search } = useLocation()
  const pathname = address.replace(/\/+$/, "") || "/"
  const [fixed, setFixed] = useState(() => window.scrollY > 24)
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [analyticsSettings, setAnalyticsSettings] = useState(false)
  const topbar = useRef<HTMLDivElement>(null)
  const center = useRef<HTMLDivElement>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const launcherSlot = useRef<HTMLDivElement>(null)
  const searchForm = useRef<HTMLFormElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const analyticsHeading = useRef<HTMLHeadingElement>(null)
  const showAnalytics = analyticsConsent === null || analyticsSettings

  useEffect(() => {
    if (analyticsSettings) analyticsHeading.current?.focus({ preventScroll: true })
  }, [analyticsSettings])

  function closeAnalyticsSettings() {
    setAnalyticsSettings(false)
    if (analyticsSettings) settingsButton.current?.focus({ preventScroll: true })
  }

  function chooseAnalytics(choice: AnalyticsConsent) {
    onAnalyticsConsent(choice)
    closeAnalyticsSettings()
  }

  useEffect(() => {
    const updateTopbar = () => setFixed(window.scrollY > 24)
    window.addEventListener("scroll", updateTopbar, { passive: true })
    return () => window.removeEventListener("scroll", updateTopbar)
  }, [])

  useLayoutEffect(() => {
    if (!searchOpen) return

    const positionSearch = () => {
      if (!center.current || !launcherSlot.current || !launcher.current || !searchForm.current) return
      const centerRect = center.current.getBoundingClientRect()
      const launcherRect = launcherSlot.current.getBoundingClientRect()
      const centerY = centerRect.top + centerRect.height / 2
      const launcherY = launcherRect.top + launcherRect.height / 2
      const sameRow = Math.abs(launcherY - centerY) <= 2
      const extension = sameRow ? Math.max(0, launcherRect.right - centerRect.right) : 0
      searchForm.current.style.setProperty("--header-search-extension", extension + "px")
      searchForm.current.style.setProperty("--header-search-origin-x", launcherRect.right - centerRect.right - extension + "px")
      searchForm.current.style.setProperty("--header-search-origin-y", launcherY - centerY + "px")
      launcher.current.style.setProperty("--search-launcher-move-x", centerRect.left - launcherRect.left + "px")
      launcher.current.style.setProperty("--search-launcher-move-y", centerY - launcherY + "px")
    }

    positionSearch()
    window.addEventListener("resize", positionSearch)
    return () => window.removeEventListener("resize", positionSearch)
  }, [searchOpen, fixed])

  useLayoutEffect(() => {
    if (searchOpen) searchInput.current?.focus({ preventScroll: true })
  }, [searchOpen])

  useEffect(() => {
    if (!searchOpen) return

    function closeOutside(event: Event) {
      if (event.target instanceof Node && !topbar.current?.contains(event.target)) setSearchOpen(false)
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return
      event.preventDefault()
      setSearchOpen(false)
      launcher.current?.focus()
    }

    document.addEventListener("click", closeOutside)
    document.addEventListener("focusin", closeOutside)
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      document.removeEventListener("click", closeOutside)
      document.removeEventListener("focusin", closeOutside)
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [searchOpen])

  function submitSearch(next: string) {
    setQuery(next)
    onSearch(next)
    setSearchOpen(false)
    launcher.current?.focus({ preventScroll: true })
  }

  function searchFromHeader(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    submitSearch(query.trim())
  }

  const tokens = normalize(query).split(/\s+/).filter(Boolean)
  const suggestions = (tokens.length > 0
    ? products.filter((product) => {
        const searchable = normalize([product.title, product.category, product.color, product.size, product.material, product.offer_id].join(" "))
        return tokens.every((word) => searchable.includes(word))
      })
    : products.filter((product) => product.in_stock)
  ).slice(0, 3)

  const siteClass = view === "catalog" ? "site" : "site is-" + view + "-page"
  const detailPalette = view === "product" && productColor
    ? productPalette(productColor)
    : undefined
  const detailStyle = detailPalette && {
    "--detail-tone": detailPalette.tone,
    "--detail-stage": detailPalette.stage,
  } as CSSProperties
  const topbarClass = ["topbar", "frame", fixed && view !== "account" && "is-fixed", searchOpen && "search-open"].filter(Boolean).join(" ")

  return (
    <div className="storefront">
      <Symbols />
      {view === "info" || view === "account" || view === "checkout" ? (
        <button type="button" className="skip-link" onClick={() => document.getElementById(view === "account" ? "account-content" : view === "checkout" ? "checkout-title" : "store-info-content")?.focus()}>Перейти к содержанию</button>
      ) : <Link className="skip-link" to={pathname === "/catalog" ? { pathname, search } : "/catalog"} state={{ focusCatalog: true }}>Перейти к каталогу</Link>}
      <div className={siteClass} id="top" style={detailStyle}>
        <header className="hero">
          {view === "catalog" && <img className="hero-image" src="/assets/hero.webp" alt="" width="1536" height="1024" fetchPriority="high" />}
          <div className={topbarClass} ref={topbar}>
            <Link className="brand" to="/catalog" state={{ catalogAtTop: true }} aria-label="ELTON &amp; DECOR, каталог" onClick={() => setSearchOpen(false)}>
              <img src="/assets/logo-mark.png" alt="" width="36" height="40" />
              <span>ELTON <span className="brand-and">&amp;</span> DECOR</span>
            </Link>
            <div className="header-center" ref={center}>
              <nav aria-label="Основная навигация">
                <Link to="/catalog" state={{ catalogAtTop: true }} aria-current={view === "catalog" ? "location" : undefined} data-catalog-link="" onClick={() => setSearchOpen(false)}>Каталог</Link>
                <Link to="/about" aria-current={pathname === "/about" ? "page" : undefined} onClick={() => setSearchOpen(false)}>О магазине</Link>
                <Link to="/buyers" aria-current={pathname === "/buyers" || pathname.startsWith("/buyers/") ? "page" : undefined} onClick={() => setSearchOpen(false)}>Покупателям</Link>
              </nav>
              <form id="header-search-form" className="header-search" role="search" aria-label="Поиск по товарам" ref={searchForm} hidden={!searchOpen} onSubmit={searchFromHeader}>
                <label className="sr-only" htmlFor="header-search-input">Поиск по каталогу</label>
                <input type="search" id="header-search-input" className="ym-disable-keys" placeholder="Например, белые розы" autoComplete="off" ref={searchInput} value={query} onChange={(event) => setQuery(event.target.value)} />
                <button className="search-clear" type="button" data-search-clear="" aria-label={query ? "Очистить запрос" : "Закрыть поиск"} onClick={() => {
                  if (query) {
                    setQuery("")
                    searchInput.current?.focus()
                  } else {
                    setSearchOpen(false)
                    launcher.current?.focus()
                  }
                }}><Icon name="x" /></button>
                <button className="header-search-submit" type="submit">Найти</button>
              </form>
            </div>
            <div className="header-actions">
              <div className="header-tools">
                <div className="search-launcher-slot" ref={launcherSlot}>
                  <button type="button" className="icon-button" data-search-focus="" aria-label={searchOpen ? "Закрыть поиск" : "Открыть поиск"} aria-expanded={searchOpen} aria-controls="header-search-form search-suggestions" ref={launcher} onClick={() => setSearchOpen((open) => !open)}><Icon name="search" /></button>
                </div>
                <Link className="bag-button" to="/cart" data-open-cart="" aria-current={view === "cart" ? "page" : undefined} aria-label={cartCount ? "Количество товаров в корзине: " + cartCount : "Корзина, пуста"} onClick={() => setSearchOpen(false)}><Icon name="bag" /><span id="cart-count">{cartCount}</span></Link>
              </div>
              <div className="header-auth">
                {customer ? (
                  <Link className="button button-outline account-avatar ym-hide-content" to="/account" aria-label="Личный кабинет" aria-current={view === "account" ? "page" : undefined} title="Личный кабинет" data-account-avatar="">
                    <CustomerAvatar photo={customer.avatar_url} />
                  </Link>
                ) : (
                  <>
                    <Link className="button button-outline" to="/login" data-account-entry="">Войти</Link>
                    <Link className="button button-dark" to="/register" data-account-register="">Зарегистрироваться</Link>
                  </>
                )}
              </div>
            </div>
            <div className="search-suggestions" id="search-suggestions" hidden={!searchOpen}>
              <div className="search-suggestions-inner">
                <section className="search-suggestions-terms" aria-labelledby="search-terms-title">
                  <h2 id="search-terms-title">Часто ищут</h2>
                  <ul>
                    {searchTerms.map(([term, label]) => <li key={term}><button type="button" data-search-query={term} onClick={() => submitSearch(term)}>{label}</button></li>)}
                  </ul>
                </section>
                <section className="search-suggestions-popular" aria-labelledby="search-popular-title">
                  <h2 id="search-popular-title">{tokens.length ? "Результаты поиска" : "Популярные товары"}</h2>
                  <div className="search-popular" id="search-popular">
                    {suggestions.map((product) => {
                      const image = product.images.find(isMediaUrl) ?? "/assets/logo-mark.png"
                      return (
                        <Link className="search-popular-item" to={storefrontProductPath(product.offer_id)} data-product={product.offer_id} aria-label={"Открыть товар: " + product.title} key={product.offer_id} onClick={() => setSearchOpen(false)}>
                          <img src={image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
                          <span className="search-popular-copy"><span className="search-popular-name">{product.title}</span><span className="search-popular-price">{currency.format(product.price_kopecks / 100)}</span></span>
                        </Link>
                      )
                    })}
                  </div>
                  <p className="search-popular-empty" id="search-popular-empty" role="status" hidden={!tokens.length || suggestions.length > 0}>Товары не найдены</p>
                </section>
              </div>
            </div>
          </div>
          {view === "catalog" && <div className="hero-content frame"><h1>Декор</h1></div>}
        </header>
        <main>
          {children}
          {view === "info" && (
            <StoreInfoPage path={pathname} analyticsSettings={analyticsConsent !== null && (
              <button type="button" className="button button-outline" ref={settingsButton} aria-expanded={analyticsSettings}
                aria-controls={analyticsSettings ? "storefront-analytics" : undefined} onClick={() => {
                  if (analyticsSettings) analyticsHeading.current?.focus({ preventScroll: true })
                  else setAnalyticsSettings(true)
                }}>
                Настройки аналитики
              </button>
            )} />
          )}
          {view === "catalog" && (
            <section className="about frame" id="about" aria-labelledby="about-title">
              <div className="about-content">
                <h2 id="about-title">Украсьте дом своей композицией</h2>
                <Link className="button about-button" to="/catalog">Подобрать композицию <svg className="icon" aria-hidden="true"><use href="#icon-arrow-right"/></svg></Link>
              </div>
              <div className="about-details">
                <svg className="about-wave" viewBox="0 0 100 16" aria-hidden="true" focusable="false"><path d="M1 8C9 8 10 2 17 2s9 12 16 12 10-12 17-12 10 12 17 12 9-12 16-12 8 6 16 6"/></svg>
                <p className="about-description">Начните с вазы, которая вам по душе. В подборке найдутся цветы, которые дополнят её по цвету и форме — для обеденного стола, полки или консоли.</p>
              </div>
            </section>
          )}
        </main>
        <StorefrontFooter />
      </div>
      {showAnalytics && (
        <section id="storefront-analytics" className={analyticsConsent === null ? "storefront-analytics is-first-visit" : "storefront-analytics"} aria-labelledby="storefront-analytics-title" onKeyDown={event => {
          if (event.key === "Escape" && analyticsSettings && analyticsConsent !== null) closeAnalyticsSettings()
        }}>
          <div className="storefront-analytics-head">
            <h2 id="storefront-analytics-title" ref={analyticsHeading} tabIndex={-1}>{analyticsSettings ? "Настройки аналитики" : "Согласие на аналитику"}</h2>
            {analyticsSettings && analyticsConsent !== null && (
              <button type="button" className="storefront-analytics-close" aria-label="Закрыть настройки аналитики" onClick={closeAnalyticsSettings}><Icon name="x" /></button>
            )}
          </div>
          <p>С вашего разрешения мы и Яндекс Метрика учитываем посещения и действия на сайте. Вебвизор помогает понять, как покупатели пользуются витриной. <Link to="/privacy">Политика обработки персональных данных</Link></p>
          <div className="storefront-analytics-actions">
            <button type="button" className="button button-dark" onClick={() => chooseAnalytics("granted")}>Разрешить аналитику</button>
            <button type="button" className="button button-outline" onClick={() => chooseAnalytics("denied")}>Отклонить</button>
          </div>
        </section>
      )}
      <div id="announcement" className="sr-only" aria-live="polite" aria-atomic="true">{announcement}</div>
    </div>
  )
}
