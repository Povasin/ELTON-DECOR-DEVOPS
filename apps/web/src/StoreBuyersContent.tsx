import { Link } from "react-router"
import { buyerSelectionQuestions } from "./buyerSelectionQuestions"
import { onlineOrderStatus } from "./StoreOfferContent"
import { storeCompanyName, storeEmail, storeLegalAddress, storePhone, storeRegistrationCountry, storeTelephone } from "./storefrontSeo"

export function StoreBuyersContent() {
  return (
    <div className="buyers-main frame" id="buyers-content" tabIndex={-1}>
      <Link className="cart-back" to="/catalog">
        <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m6-6-6 6 6 6"/></svg>
        Назад в каталог
      </Link>
      <h1>Покупателям</h1>

      <div className="buyers-layout">
        <nav className="buyers-nav" aria-label="Разделы страницы">
          <Link to="/buyers/delivery">Доставка</Link>
          <Link to="/buyers/payment">Оплата</Link>
          <Link to="/buyers/returns">Возврат</Link>
          <Link to="/buyers/faq">Частые вопросы</Link>
          <Link to="/buyers/contacts">Контакты и реквизиты</Link>
        </nav>

        <div className="buyers-sections">
          <section id="delivery" tabIndex={-1} aria-labelledby="delivery-title">
            <h2 id="delivery-title">Доставка</h2>
            <p>После запуска заказов на сайте планируются два способа получения — в пункте выдачи Ozon или курьером. Доступные способы, стоимость и ориентировочный срок будут показаны перед подтверждением и оплатой заказа. Они зависят от наличия и количества товаров, выбранного пункта выдачи или адреса.</p>
            <dl className="buyers-rows">
              <div>
                <dt>Как проверить дату</dt>
                <dd>Выберите пункт выдачи Ozon и сохраните контактный номер в профиле. Если для вашей корзины и пункта выдачи доступен расчёт, сайт покажет ориентировочную дату. Для заказа на Ozon или Wildberries проверьте дату и стоимость при оформлении на соответствующей витрине.</dd>
              </div>
              <div>
                <dt>Как забрать в пункте выдачи</dt>
                <dd>Дождитесь уведомления о готовности и следуйте указанным в заказе инструкциям о получении.</dd>
              </div>
              <div>
                <dt>Сколько заказ хранится в ПВЗ</dt>
                <dd>Последний день хранения указан в информации о получении конкретного заказа.</dd>
              </div>
              <div>
                <dt>Как получить у курьера</dt>
                <dd>Если курьерская доставка доступна, укажите адрес и проверьте срок и стоимость перед подтверждением заказа. Для покупки на маркетплейсе ориентируйтесь на сведения выбранной площадки.</dd>
              </div>
            </dl>
          </section>

          <section id="payment" tabIndex={-1} aria-labelledby="payment-title">
            <h2 id="payment-title">Оплата</h2>
            <p><strong>{onlineOrderStatus}</strong> Для покупки на Ozon и Wildberries выберите способ оплаты при оформлении на соответствующей площадке. <Link to="/about">Ссылки на витрины</Link>.</p>
            <dl className="buyers-rows">
              <div>
                <dt>Как будет проходить оплата на сайте</dt>
                <dd>После запуска интернет-эквайринга планируется оплата в рублях. Перед оплатой проверьте состав заказа и итоговую сумму. Для оплаты картой введите реквизиты на защищённой странице банка. Для оплаты через Систему быстрых платежей (СБП) подтвердите операцию в приложении своего банка. <Link to="/offer">Публичная оферта</Link>.</dd>
              </div>
              <div>
                <dt>Как защитить данные</dt>
                <dd>Сайт магазина не запрашивает реквизиты карты. Не сообщайте сотрудникам магазина ПИН-код или коды из СМС и банковских уведомлений. Вводите реквизиты только на защищённой странице банка после перехода из оформления заказа.</dd>
              </div>
              <div>
                <dt>Куда приходит чек</dt>
                <dd>После запуска онлайн-оплаты электронный кассовый чек об успешной оплате заказа с сайта будет отправляться на почту, указанную при оформлении. Для покупки на маркетплейсе проверьте документы в заказе.</dd>
              </div>
              <div>
                <dt>Если платёж не прошёл</dt>
                <dd>Проверьте статус операции в приложении банка. Если средства списались, а подтверждения оплаты нет, обратитесь в поддержку по номеру заказа. Для покупки на маркетплейсе контакты поддержки доступны на его странице заказа. <Link to="/buyers/contacts">Контакты магазина</Link>.</dd>
              </div>
            </dl>
          </section>

          <section id="returns" tabIndex={-1} aria-labelledby="returns-title">
            <h2 id="returns-title">Отказ и возврат</h2>
            <p>Условия ниже описывают покупки, оформленные на elton-decor.ru. Для покупок на Ozon и Wildberries сведения об отмене и возврате доступны на странице заказа соответствующей площадки.</p>
            <h3>При получении</h3>
            <p>Вы можете отказаться от товара до того, как его примете. Сообщите об этом сотруднику пункта выдачи или курьеру Ozon.</p>
            <h3>Если вы уже получили товар</h3>
            <p><strong>Возврат товара надлежащего качества можно оформить в течение 7 дней после получения.</strong></p>
            <ol className="buyers-steps">
              <li>Напишите на <a href="mailto:eltondecor09@gmail.com">eltondecor09@gmail.com</a>. Укажите сведения о покупке и требование о возврате.</li>
              <li>Магазин сообщит адрес возврата. Товар можно отправить СДЭК или другим способом, который позволяет магазину проверить его состояние при получении. Обратную доставку товара надлежащего качества оплачивает покупатель.</li>
              <li>Сроки и условия возврата денег указаны в <Link to="/offer">публичной оферте</Link>.</li>
            </ol>
            <div className="buyers-note">
              <h3>Если товар повреждён или пришёл с браком</h3>
              <p><Link to="/buyers/contacts">Свяжитесь с поддержкой</Link> и укажите номер заказа. Если возможно, приложите фото повреждения. Магазин подскажет, как вернуть товар. Расходы на обратную доставку товара с недостатками несёт магазин.</p>
            </div>
          </section>

          <section id="faq" tabIndex={-1} aria-labelledby="faq-title">
            <h2 id="faq-title">Частые вопросы</h2>
            <div className="buyers-faq">
              <details>
                <summary>Где посмотреть заказ?</summary>
                <p>Покупки на Ozon и Wildberries отображаются в разделе заказов соответствующей площадки. {onlineOrderStatus}</p>
              </details>
              <details>
                <summary>Можно ли отменить заказ?</summary>
                <p>До передачи товара можно отказаться от заказа. Напишите в <Link to="/buyers/contacts">поддержку</Link> или сообщите об отказе при получении.</p>
              </details>
              <details>
                <summary>Что делать, если товар повреждён?</summary>
                <p>Если заметили повреждение при выдаче, сообщите об этом сотруднику ПВЗ или курьеру. Если уже получили товар, <Link to="/buyers/contacts">напишите в поддержку</Link> и, если возможно, приложите фото товара и упаковки.</p>
              </details>
              <details>
                <summary>Что делать, если не пришёл чек?</summary>
                <p>Проверьте почту, указанную при оформлении, и папку «Спам». Если чека там нет, <Link to="/buyers/contacts">напишите в поддержку</Link> и сообщите номер заказа.</p>
              </details>
              {buyerSelectionQuestions.map(({ question, answer }) => (
                <details key={question}>
                  <summary>{question}</summary>
                  <p>{answer.map((part) => typeof part === "string" ? part : <Link key={part.href} to={part.href}>{part.label}</Link>)}</p>
                </details>
              ))}
            </div>
          </section>

          <section id="contacts" tabIndex={-1} aria-labelledby="buyers-contacts-title">
            <h2 id="buyers-contacts-title">Контакты и реквизиты</h2>
            <div className="buyers-contact-grid">
              <div className="buyers-contact-card">
                <h3>Поддержка</h3>
                <ul>
                  <li><a href="https://t.me/kirill_fdx">Telegram @kirill_fdx</a></li>
                  <li><a href={`tel:${storeTelephone}`}>{storePhone}</a></li>
                  <li><a href={`mailto:${storeEmail}`}>{storeEmail}</a></li>
                </ul>
                <p>Круглосуточно</p>
              </div>
              <div className="buyers-contact-card">
                <h3>{storeCompanyName}</h3>
                <dl className="buyers-requisites">
                  <div><dt>ИНН</dt><dd>7604397930</dd></div>
                  <div><dt>КПП</dt><dd>760401001</dd></div>
                  <div><dt>ОГРН</dt><dd>1247600007126</dd></div>
                  <div><dt>Страна регистрации</dt><dd>{storeRegistrationCountry}</dd></div>
                </dl>
                <p>Юридический адрес — {storeLegalAddress}.</p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
