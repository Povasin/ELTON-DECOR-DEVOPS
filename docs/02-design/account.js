(() => {
  'use strict';

  const session = window.demoAccount.read();
  const guest = document.querySelector('#account-guest');
  const layout = document.querySelector('#account-layout');
  const view = document.querySelector('#account-view');
  const main = document.querySelector('#account-content');
  const accountTitle = document.title;
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload();
  });

  document.querySelector('.skip-link').addEventListener('click', (event) => {
    event.preventDefault();
    main.focus();
    main.scrollIntoView();
  });

  if (!session) {
    guest.hidden = false;
    return;
  }

  const products = {
    1: { name: 'Ваза «Рельеф»', price: 1690 },
    2: { name: 'Розовые хризантемы', price: 1290 },
    3: { name: 'Синие цветы в кашпо', price: 1890 },
    5: { name: 'Белые розы', price: 1190 },
    6: { name: 'Белая композиция Life', price: 2390 },
    7: { name: 'Матовая ваза «Камень»', price: 1590 },
  };

  const orders = [
    {
      id: '2711-042', date: '2026-11-27', status: 'В пути', delivery: 'Самовывоз из ПВЗ Ozon',
      destination: 'Ярославль, Московский проспект, 90', estimate: '29 ноября — 1 декабря',
      shipping: 249, items: [[1, 1], [3, 1]],
      shipments: [
        { items: [1], status: 'В пути', date: '29 ноября' },
        { items: [3], status: 'Собирается', date: '1 декабря' },
      ],
    },
    {
      id: '2611-038', date: '2026-11-26', status: 'Собирается', delivery: 'Курьер Ozon',
      destination: 'Ярославль, улица Свободы, 12', estimate: '30 ноября', canCancel: true,
      shipping: 399, items: [[6, 1]],
    },
    {
      id: '2111-031', date: '2026-11-21', status: 'Получен', delivery: 'Курьер Ozon',
      destination: 'Ярославль, улица Свободы, 12', received: '24 ноября',
      shipping: 399, items: [[7, 2], [2, 1]],
    },
    {
      id: '1611-024', date: '2026-11-16', status: 'Получен', delivery: 'Самовывоз из ПВЗ Ozon',
      destination: 'Ярославль, Московский проспект, 90', received: '19 ноября',
      shipping: 249, items: [[5, 1]],
      claim: {
        status: 'Одобрена', items: [[5, 1]], reason: 'Не соответствует описанию',
        carrier: 'СДЭК', address: 'Демонстрационный адрес магазина: Ярославль, ул. Свободы, 12',
        code: 'ED-1611-024',
      },
    },
  ];

  const reasons = [
    'Не понравился',
    'Повреждён или брак',
    'Не соответствует описанию',
    'Получен другой товар',
    'Другая причина',
  ];

  const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });
  const dateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  const dateLabel = (date) => dateFormat.format(new Date(`${date}T12:00:00`));
  const photo = (id) => `<img src="assets/product-${id}.webp" alt="" width="64" height="64">`;
  const money = (amount) => rubles.format(amount);
  const row = (label, value) => `<div class="account-data-row"><dt>${label}</dt><dd>${value}</dd></div>`;
  const statusStyles = {
    'В пути': 'active',
    'Собирается': 'preparing',
    'Получен': 'received',
    'Одобрена': 'active',
    'На рассмотрении': 'active',
  };
  const statusTag = (status) => {
    const style = statusStyles[status];
    return `<span class="account-status${style ? ` account-status-${style}` : ''}">${status}</span>`;
  };

  function changes(order) {
    return session.orderChanges?.[order.id] ?? {};
  }

  function saveChange(order, change) {
    const next = { ...session.orderChanges, [order.id]: { ...changes(order), ...change } };
    if (!window.demoAccount.save({ ...session, orderChanges: next })) {
      const error = view.querySelector('.account-error');
      error.textContent = 'Браузер не сохранил изменения. Попробуйте снова.';
      return false;
    }
    session.orderChanges = next;
    return true;
  }

  function orderItemClaim(order, id) {
    const change = changes(order);
    const savedClaim = change.itemClaims?.[id] ?? change.claim;
    if (savedClaim?.items.some(([claimId]) => claimId === id)) {
      return { ...savedClaim, status: 'На рассмотрении' };
    }
    if (!order.claim?.items.some(([claimId]) => claimId === id)) return null;
    return change.returnShipped ? { ...order.claim, status: 'Товар отправлен' } : order.claim;
  }

  function orderItemDetails(order, id, quantity) {
    const shipment = order.shipments?.find((entry) => entry.items.includes(id));
    const change = changes(order);
    const cancelled = change.cancelledItems?.includes(id) || (change.cancelled && order.items.length === 1);
    const status = cancelled ? 'Отменён' : shipment?.status ?? order.status;
    const deliveryDate = status === 'Получен' ? order.received : shipment?.date ?? order.estimate;
    return { id, quantity, status, deliveryDate, claim: orderItemClaim(order, id) };
  }

  function orderListItem(order, id, quantity) {
    const { status, deliveryDate, claim } = orderItemDetails(order, id, quantity);
    const deliveryMethod = order.delivery.startsWith('Самовывоз') ? 'ПВЗ ОЗОН' : 'Курьер';
    const destination = order.destination.replace('Ярославль, ', '').replace('улица ', 'ул. ');
    return `<article class="account-order">
      <div class="account-order-preview">
        <div class="account-order-thumbs">${photo(id)}</div>
        <div class="account-order-info">
          <h3><a class="account-order-link" href="#order/${order.id}/${id}" aria-label="О заказе № ${order.id}, ${products[id].name}">Заказ № ${order.id}</a></h3>
          <p>${products[id].name}${quantity > 1 ? ` · ${quantity} шт.` : ''}</p>
          <p class="account-meta"><time datetime="${order.date}">${dateLabel(order.date)}</time></p>
        </div>
        ${status !== 'Отменён' ? `<div class="account-order-delivery account-meta">
          <p>${deliveryMethod}: ${destination}</p>
          ${deliveryDate ? `<p>Доставка: ${deliveryDate}</p>` : ''}
          ${claim ? `<p>Возврат: ${claim.status === 'Одобрена' ? 'одобрен' : claim.status.toLowerCase()}</p>` : ''}
        </div>` : ''}
      </div>
      <div class="account-order-side">
        ${statusTag(claim ? 'Возврат' : status)}
        <strong>${money(products[id].price)}</strong>
      </div>
    </article>`;
  }

  function orderList() {
    return `<section class="account-panel" aria-labelledby="account-view-title">
      <h2 id="account-view-title" tabindex="-1">Мои заказы</h2>
      <div class="account-orders">
        ${orders.flatMap((order) => order.items.map(([id, quantity]) => orderListItem(order, id, quantity))).join('')}
      </div>
    </section>`;
  }

  function returnForm({ quantity }) {
    return `<form class="account-form account-return-form" id="return-form-panel" data-return-form hidden>
      ${quantity > 1 ? `<label>Количество для возврата
        <select name="return-quantity">
          ${Array.from({ length: quantity }, (_, index) => `<option>${index + 1}</option>`).join('')}
        </select>
      </label>` : ''}
      <label>Причина возврата
        <select name="reason" required>
          <option value="">Выберите причину</option>
          ${reasons.map((reason) => `<option>${reason}</option>`).join('')}
        </select>
      </label>
      <label>Комментарий (необязательно)
        <textarea name="comment" maxlength="500" rows="3"></textarea>
      </label>
      <label>Фотографии товара
        <input type="file" name="photos" accept="image/*" multiple required aria-describedby="return-photo-hint">
      </label>
      <p class="account-meta" id="return-photo-hint">В демо фотографии остаются на вашем устройстве.</p>
      <div class="account-form-actions">
        <button class="button button-dark" type="submit">Создать заявку в демо</button>
        <button class="button button-outline" type="button" data-close-return>Закрыть форму</button>
      </div>
    </form>`;
  }

  function returnClaimView({ claim, id }) {
    const canConfirmShipment = claim.code && claim.status === 'Одобрена';

    return `<section class="account-section account-return-claim" aria-labelledby="return-title">
      <div class="account-return-heading">
        <h2 id="return-title" tabindex="-1">Заявка на возврат</h2>
        ${statusTag(claim.status)}
      </div>
      <div class="account-return-summary">
        <dl class="account-data">
          ${row('Количество', `${claim.items.find(([claimId]) => claimId === id)[1]} шт.`)}
          ${row('Причина', '<span data-return-reason></span>')}
          ${claim.comment ? row('Комментарий', '<span data-return-comment></span>') : ''}
          ${claim.code ? `
            ${row('Код отправления', claim.code)}
            ${row('Адрес отправления', claim.address)}
          ` : ''}
        </dl>
        ${canConfirmShipment ? `
          <p class="account-return-instructions">Передайте товар в ${claim.carrier} и назовите код отправления. Доставку оплачивает магазин.</p>
          <button type="button" class="button button-dark" data-confirm-shipment>Подтвердить отправку</button>
        ` : ''}
      </div>
    </section>`;
  }

  function orderView(order, item) {
    const { id, quantity, status, deliveryDate, claim } = item;
    const product = products[id];
    const cancelled = status === 'Отменён';
    const canReturn = status === 'Получен' && !claim;
    const subtotal = product.price * quantity;
    const paid = money(subtotal);
    return `<article class="account-panel account-order-detail" aria-labelledby="account-view-title">
      <a class="account-back" href="#orders">
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m6-6-6 6 6 6"/></svg>
        Назад к заказам
      </a>
      <div class="account-detail-heading">
        <div>
          <h1 id="account-view-title" tabindex="-1">Заказ № ${order.id}</h1>
          <p class="account-meta account-detail-date"><time datetime="${order.date}">${dateLabel(order.date)}</time></p>
        </div>
        ${statusTag(claim ? 'Возврат' : status)}
      </div>
      <div class="account-order-detail-layout">
        <div class="account-order-detail-main">
          <section aria-label="Товар">
            <ul class="account-items">
              <li class="account-item">
                ${photo(id)}
                <div><a href="index.html#product/${id}">${product.name}</a><span class="account-meta">${quantity} шт.</span></div>
                <strong>${money(subtotal)}</strong>
              </li>
            </ul>
          </section>
          <section class="account-section" aria-labelledby="delivery-title">
            <h2 id="delivery-title">Доставка</h2>
            <dl class="account-data">
              ${row('Способ получения', order.delivery)}
              ${row('Адрес', order.destination)}
              ${!cancelled && deliveryDate ? row(status === 'Получен' ? 'Получен' : 'Ожидается', deliveryDate) : ''}
            </dl>
          </section>
          ${canReturn ? returnForm(item) : ''}
        </div>
        <aside class="account-order-summary" aria-labelledby="order-summary-title">
          <h2 id="order-summary-title">Стоимость товара</h2>
          <dl class="account-data">
            ${row('Цена за штуку', money(product.price)) + row('Количество', `${quantity} шт.`)}
            <div class="account-data-row account-total"><dt>Итого за товар</dt><dd>${money(subtotal)}</dd></div>
            ${cancelled ? row('К возврату', paid) : ''}
          </dl>
          ${canReturn ? '<button type="button" class="button button-dark" data-open-return aria-expanded="false" aria-controls="return-form-panel">Оформить возврат</button>' : ''}
          ${!cancelled && status !== 'Получен' && !claim ? '<button type="button" class="button button-dark" data-cancel-order>Отменить заказ</button>' : ''}
        </aside>
        ${status === 'Получен' && claim ? returnClaimView(item) : ''}
      </div>
      <p class="account-error" role="alert"></p>
      <p class="account-feedback sr-only" role="status"></p>
    </article>`;
  }

  function render(focusSelector, message = '') {
    const [route, orderId, itemId] = location.hash.slice(1).split('/');
    const order = route === 'order' ? orders.find(({ id }) => id === orderId) : null;
    const orderLine = itemId === undefined ? order?.items[0] : order?.items.find(([id]) => String(id) === itemId);
    const item = orderLine ? orderItemDetails(order, ...orderLine) : null;
    const enteringDetail = item && !main.classList.contains('is-order-detail');
    main.classList.toggle('is-order-detail', Boolean(item));
    document.title = item ? `${products[item.id].name} | ELTON & DECOR` : accountTitle;
    view.innerHTML = item ? orderView(order, item) : orderList();

    if (item) {
      const reason = view.querySelector('[data-return-reason]');
      if (reason) {
        reason.textContent = item.claim.reason;
        const comment = view.querySelector('[data-return-comment]');
        if (comment) comment.textContent = item.claim.comment;
      }
      bindOrderActions(order, item);
      view.querySelector('[role="status"]').textContent = message;
    }

    if (enteringDetail) window.scrollTo(0, 0);
    if (focusSelector) view.querySelector(focusSelector).focus({ preventScroll: Boolean(enteringDetail) });
  }

  function bindOrderActions(order, item) {
    const cancel = view.querySelector('[data-cancel-order]');
    cancel?.addEventListener('click', () => {
      if (!window.confirm('Отменить этот товар? К возврату будет показана его стоимость.')) return;
      const cancelledItems = [...new Set([...(changes(order).cancelledItems ?? []), item.id])];
      if (saveChange(order, { cancelledItems })) render('#account-view-title', 'Товар отменён в демо');
    });

    const confirmShipment = view.querySelector('[data-confirm-shipment]');
    confirmShipment?.addEventListener('click', () => {
      if (saveChange(order, { returnShipped: true })) {
        render('#return-title', 'Отправка подтверждена в демо');
      }
    });

    const form = view.querySelector('[data-return-form]');
    if (!form) return;

    const open = view.querySelector('[data-open-return]');
    const quantity = form.elements.namedItem('return-quantity');
    const photos = form.elements.namedItem('photos');
    open.addEventListener('click', () => {
      form.hidden = !form.hidden;
      open.setAttribute('aria-expanded', String(!form.hidden));
      if (!form.hidden) (quantity ?? form.elements.namedItem('reason')).focus();
    });
    form.querySelector('[data-close-return]').addEventListener('click', () => {
      form.hidden = true;
      open.setAttribute('aria-expanded', 'false');
      open.focus();
    });
    photos.addEventListener('change', () => {
      const onlyImages = [...photos.files].every(({ type }) => type.startsWith('image/'));
      photos.setCustomValidity(onlyImages ? '' : 'Выберите файлы изображений');
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const claim = {
        items: [[item.id, Number(quantity?.value ?? 1)]],
        reason: form.elements.namedItem('reason').value,
        comment: form.elements.namedItem('comment').value.trim(),
      };
      const itemClaims = { ...changes(order).itemClaims, [item.id]: claim };
      if (saveChange(order, { itemClaims })) render('#return-title', 'Заявка создана в демо');
    });
  }

  async function resizeProfilePhoto(file) {
    const image = await createImageBitmap(file);
    try {
      const size = Math.min(image.width, image.height);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(
        image, (image.width - size) / 2, (image.height - size) / 2, size, size,
        0, 0, canvas.width, canvas.height,
      );
      return canvas.toDataURL('image/jpeg', 0.86);
    } finally {
      image.close();
    }
  }

  function setupProfile() {
    const logout = document.querySelector('#account-logout');
    const name = document.querySelector('#profile-name');
    const nameActions = document.querySelector('#profile-name-actions');
    const saveName = document.querySelector('#profile-name-save');
    const cancelName = document.querySelector('#profile-name-cancel');
    const phone = document.querySelector('#profile-phone');
    const photo = document.querySelector('#profile-photo');
    const error = document.querySelector('#profile-error');
    const feedback = document.querySelector('#profile-feedback');

    function updateProfile() {
      name.value = session.name || '';
      name.placeholder = session.name ? '' : 'Не указано';
      phone.textContent = session.phone;
      layout.querySelector('[data-profile-photo]').src = window.demoAccount.photoSource(session);
    }

    let initialName = session.name || '';

    function confirmName() {
      const updated = { ...session, name: name.value.trim() };
      if (!window.demoAccount.save(updated)) {
        error.textContent = 'Браузер не сохранил изменения. Попробуйте снова.';
        name.setAttribute('aria-invalid', 'true');
        return;
      }
      Object.assign(session, updated);
      initialName = session.name;
      name.value = session.name;
      name.placeholder = session.name ? '' : 'Не указано';
      name.removeAttribute('aria-invalid');
      error.textContent = '';
      nameActions.hidden = true;
      feedback.textContent = 'Имя сохранено';
      name.blur();
    }

    function rejectName() {
      name.value = initialName;
      name.placeholder = initialName ? '' : 'Не указано';
      name.removeAttribute('aria-invalid');
      error.textContent = '';
      nameActions.hidden = true;
      name.blur();
    }

    name.addEventListener('focus', () => {
      initialName = session.name || '';
      nameActions.hidden = false;
      feedback.textContent = '';
    });
    saveName.addEventListener('click', confirmName);
    cancelName.addEventListener('click', rejectName);
    name.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        confirmName();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        rejectName();
      }
    });

    photo.addEventListener('change', async () => {
      error.textContent = '';
      photo.removeAttribute('aria-invalid');
      const file = photo.files[0];
      if (!file) return;
      if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024)) {
        error.textContent = 'Выберите фото в формате JPG, PNG или WebP размером до 10 МБ';
        photo.setAttribute('aria-invalid', 'true');
        photo.value = '';
        return;
      }

      photo.disabled = true;
      try {
        const updated = { ...session, photo: await resizeProfilePhoto(file) };
        if (!window.demoAccount.save(updated)) {
          error.textContent = 'Браузер не сохранил фотографию. Попробуйте другой файл';
          return;
        }
        Object.assign(session, updated);
        updateProfile();
        feedback.textContent = 'Фотография обновлена';
      } catch {
        error.textContent = 'Не удалось открыть это фото. Выберите другой файл';
        photo.setAttribute('aria-invalid', 'true');
      } finally {
        photo.disabled = false;
        photo.value = '';
      }
    });

    logout.addEventListener('click', () => {
      window.demoAccount.clear();
      window.location.replace('login.html');
    });
    updateProfile();
  }

  setupProfile();
  layout.hidden = false;
  render();
  window.addEventListener('hashchange', () => {
    if (location.hash === '#profile') {
      render();
      document.querySelector('#account-profile-title').focus();
      return;
    }
    render('#account-view-title');
  });
})();
