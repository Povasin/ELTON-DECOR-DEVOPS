import { Link } from "react-router"
import type { BuyerAnswerPart } from "./buyerSelectionQuestions"
import { storeDecorGuide, storeEditorialNotes } from "./storeAboutEditorial"
import { StoreWarehouseMap } from "./StoreWarehouseMap"

function renderEditorialBody(parts: readonly BuyerAnswerPart[]) {
  return parts.map((part) => typeof part === "string" ? part : <Link key={part.href} to={part.href}>{part.label}</Link>)
}

export function StoreAboutContent() {
  return (
    <div id="about-content" className="about-store frame" tabIndex={-1}>
      <section className="store-poster" aria-labelledby="store-title">
        <div className="store-intro">
          <Link className="cart-back store-back" to="/catalog">
            <svg className="icon" aria-hidden="true"><use href="#icon-arrow-left"/></svg>
            Назад в каталог
          </Link>
          <h1 id="store-title">ELTON</h1>
        </div>
        <div className="store-visual">
          <nav className="store-marketplaces" aria-label="Магазины на маркетплейсах">
            <section className="store-marketplace" aria-labelledby="store-ozon-title">
              <h2 id="store-ozon-title">Ozon</h2>
              <a className="store-marketplace-button" href="https://www.ozon.ru/seller/elton-2239335/" aria-label="Магазин на Ozon">
                <svg className="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M7 17 17 7M7 7h10v10" /></svg>
              </a>
              <p>Вазы, искусственные цветы и композиции.</p>
            </section>
            <section className="store-marketplace" aria-labelledby="store-wildberries-title">
              <h2 id="store-wildberries-title">Wildberries</h2>
              <a className="store-marketplace-button" href="https://www.wildberries.ru/brands/elton-472130" aria-label="Магазин на Wildberries">
                <svg className="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M7 17 17 7M7 7h10v10" /></svg>
              </a>
              <p>Декор для дома. Цены и наличие на витрине.</p>
            </section>
          </nav>
          <div className="store-stage">
            <figure className="store-feature">
              <div className="store-vase">
                <img className="store-photo" src="/assets/product-1-cutout.webp" width="900" height="900" fetchPriority="high" alt="Молочная ваза с широкими вертикальными рёбрами" />
              </div>
              <figcaption className="store-feature-caption">
                <Link to="/catalog">
                  <span>Ваза «Рельеф»</span>
                  <span>Керамика</span>
                </Link>
              </figcaption>
            </figure>
            <Link className="button button-dark store-catalog-link" to="/catalog">
              В каталог
              <svg className="icon" aria-hidden="true"><use href="#icon-arrow-right"/></svg>
            </Link>
            <p className="store-inscription">Дом</p>
          </div>
        </div>
      </section>
      <div className="store-showcase">
        <section className="store-section store-editorial" aria-labelledby="store-editorial-title">
          <div className="store-editorial-lead">
            <h2 id="store-editorial-title">
              <span>Вазы, цветы</span>
              <span>и декор</span>
              <span>для дома</span>
            </h2>
            <div className="store-editorial-controls">
              <p className="store-editorial-tip">
                <strong>{storeDecorGuide.heading}</strong>
                {renderEditorialBody(storeDecorGuide.body)}
              </p>
            </div>
          </div>
          <div className="store-editorial-stage" id="store-editorial-stage">
            <div className="store-editorial-photo">
              <img src="/assets/home-white-peonies-cutout.webp" width="1024" height="1536" loading="lazy" decoding="async" alt="Белые пионы в графитовой керамической вазе" />
            </div>
            <p className="store-editorial-caption" aria-live="polite">Белые пионы<br />в вазе</p>
            <Link className="button button-dark" to="/catalog">
              В каталог <svg className="icon" aria-hidden="true"><use href="#icon-arrow-right"/></svg>
            </Link>
          </div>
          <div className="store-editorial-note">
            {storeEditorialNotes.map(({ heading, body }) => (
              <p key={heading}><strong>{heading}</strong>{renderEditorialBody(body)}</p>
            ))}
          </div>
        </section>
        <section className="store-section" aria-labelledby="store-categories-title">
          <h2 id="store-categories-title">Категории</h2>
          <ul className="store-category-list">
            <li><Link to="/catalog?category=vases"><svg className="icon" aria-hidden="true"><use href="#icon-vase"/></svg>Вазы<svg className="icon store-category-arrow" aria-hidden="true"><use href="#icon-arrow-right"/></svg></Link></li>
            <li><Link to="/catalog?category=flowers"><svg className="icon" aria-hidden="true"><use href="#icon-flower"/></svg>Цветы<svg className="icon store-category-arrow" aria-hidden="true"><use href="#icon-arrow-right"/></svg></Link></li>
            <li><Link to="/catalog?category=arrangements"><svg className="icon" aria-hidden="true"><use href="#icon-arrangement"/></svg>Композиции<svg className="icon store-category-arrow" aria-hidden="true"><use href="#icon-arrow-right"/></svg></Link></li>
            <li><Link to="/catalog?category=art"><svg className="icon" aria-hidden="true"><use href="#icon-art"/></svg>Картины<svg className="icon store-category-arrow" aria-hidden="true"><use href="#icon-arrow-right"/></svg></Link></li>
          </ul>
        </section>
        <section className="store-section store-delivery" aria-labelledby="store-delivery-title">
          <h2 id="store-delivery-title">Склады и доставка</h2>
          <div className="store-delivery-copy">
            <h3>Способы получения</h3>
            <p>После запуска заказов на сайте планируются пункты выдачи Ozon и доставка курьером. Доступность зависит от адреса и состава заказа.</p>
            <dl className="store-delivery-options">
              <div>
                <dt>В пункте выдачи Ozon</dt>
                <dd>Для выбранного пункта сайт показывает ориентировочную дату, если доступен расчёт.</dd>
              </div>
              <div>
                <dt>Курьером</dt>
                <dd>Срок и стоимость для адреса будут показаны перед подтверждением заказа.</dd>
              </div>
            </dl>
            <div className="store-links">
              <Link className="button button-outline" to="/buyers/payment">Оплата</Link>
              <Link className="button button-dark" to="/buyers/returns">Возврат</Link>
            </div>
          </div>
          <StoreWarehouseMap />
        </section>
      </div>
    </div>
  )
}
