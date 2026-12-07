(() => {
  'use strict';

  const platforms = [
    { source: 'tiktok', name: 'TikTok', scale: 12, hasReach: true, titles: ['Ваза «Рельеф» при дневном свете', 'Собираем букет из трёх роз', 'Три оттенка одной вазы'] },
    { source: 'youtube', name: 'YouTube', scale: 8, videoSubscriptions: true, titles: ['Вазы ELTON & DECOR крупным планом', 'Как подобрать цветы к вазе', 'Композиция для прикроватной тумбы'] },
    { source: 'instagram', name: 'Instagram', scale: 10, hasReach: true, titles: ['Керамика в интерьере', 'Полка с белыми розами', 'Вазы в молочном и шалфейном цвете'] },
    { source: 'vk', name: 'VK', scale: 7, hasReach: true, titles: ['Подбираем вазу для комода', 'Керамика с рельефом', 'Искусственные цветы для дома'] },
    { source: 'telegram', name: 'Telegram', scale: 4, titles: ['Новые оттенки «Рельефа»', 'Сочетания для открытой полки', 'Ваза «Камень» в интерьере'] },
  ];
  const publicationDates = ['2026-09-01', '2026-09-04', '2026-09-08'];
  const metricStart = '2026-09-15';
  const stateKey = 'elton-decor:admin-social-connections';
  const dayMs = 86_400_000;
  const integer = new Intl.NumberFormat('ru-RU');
  const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 2 });
  const dayFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'Europe/Moscow' });
  const connectionStates = new Set(['connected', 'disconnected', 'error']);
  const defaultConnections = Object.fromEntries(platforms.map(({ source }, index) => [
    source,
    {
      status: index === 4 ? 'disconnected' : 'connected',
      updatedAt: index === 4 ? null : '2026-12-01T06:42:00.000Z',
    },
  ]));
  const memory = { ...defaultConnections };
  const unavailable = '<span class="admin-muted" title="Нет данных" aria-label="Нет данных">—</span>';
  let selectedSource = platforms[0].source;
  let expenseMessage = '';

  function readConnections() {
    try {
      const saved = JSON.parse(localStorage.getItem(stateKey) || '{}');
      Object.entries(saved).forEach(([source, record]) => {
        if (Object.hasOwn(defaultConnections, source) && record && connectionStates.has(record.status)) {
          memory[source] = record;
        }
      });
    } catch {
      // The simulated connection state can also live in the current page.
    }
    return memory;
  }

  function changeConnection(source, status) {
    const connections = readConnections();
    const old = connections[source];
    connections[source] = { status, updatedAt: status === 'connected' ? new Date().toISOString() : old.updatedAt };
    try {
      localStorage.setItem(stateKey, JSON.stringify(connections));
    } catch {
      // Retain the current page's changes when storage is unavailable.
    }
  }

  function isoDay(date) {
    return Date.parse(date + 'T00:00:00Z') / dayMs;
  }

  function platformData(platform, from, to, today) {
    const first = Math.max(isoDay(from), isoDay(metricStart));
    const last = Math.min(isoDay(to), isoDay(today));
    const hasDays = last >= first;
    const channelViewers = hasDays && platform.hasReach ? new Set() : null;
    const publications = platform.titles.map((title, index) => {
      const viewers = channelViewers && new Set();
      const publication = {
        id: platform.source + '-' + (index + 1),
        title,
        date: publicationDates[index],
        views: hasDays ? 0 : null,
        likes: hasDays ? 0 : null,
        comments: hasDays && (platform.source !== 'telegram' || index !== 2) ? 0 : null,
        shares: hasDays ? 0 : null,
        subscriptions: hasDays && platform.videoSubscriptions ? 0 : null,
      };
      for (let day = first; day <= last; day += 1) {
        const seed = day * 17 + platform.scale * 3 + index * 11;
        const views = platform.scale * (5 + seed % 19) + (index + 1) * (seed % 7);
        publication.views += views;
        if (viewers) {
          for (let viewer = 0; viewer < Math.floor(views * .76); viewer += 1) {
            const id = (day * 107 + index * 159 + viewer) % 9413;
            viewers.add(id);
            channelViewers.add(id);
          }
        }
        publication.likes += Math.floor(views / 16);
        publication.shares += Math.floor(views / 77);
        if (publication.comments !== null) publication.comments += seed % 5 > 2 ? 1 + seed % 6 : 0;
        if (publication.subscriptions !== null) publication.subscriptions += seed % 8 === 1 ? 2 : 0;
      }
      return { ...publication, reach: viewers?.size ?? null };
    });
    let accountSubscriptions = null;
    if (hasDays) {
      accountSubscriptions = 0;
      for (let day = first; day <= last; day += 1) {
        const follows = (day * 3 + platform.scale) % 8;
        const unfollows = (day + platform.scale) % 5;
        accountSubscriptions += follows - unfollows;
      }
    }
    const totals = {};
    for (const metric of ['views', 'likes', 'comments', 'shares']) {
      const measured = publications.filter((publication) => publication[metric] !== null);
      totals[metric] = measured.length === publications.length
        ? measured.reduce((total, publication) => total + publication[metric], 0)
        : null;
    }
    return { ...platform, ...totals, reach: channelViewers?.size ?? null, accountSubscriptions, publications };
  }

  function showNumber(value) {
    return Number.isFinite(value) ? integer.format(value) : unavailable;
  }

  function showMoney(value) {
    return Number.isFinite(value) ? money.format(value) : unavailable;
  }

  function escapeText(text) {
    return String(text).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
  }

  function table(label, columns, rows, emptyLabel = 'За выбранный период данных нет') {
    const header = columns.map((column) => `<th scope="col">${column}</th>`).join('');
    const body = rows.map(([first, ...cells]) =>
      `<tr><th scope="row">${first}</th>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('');
    return `<div class="admin-table-wrap" role="region" aria-label="${label}" tabindex="0">
      <table class="admin-table">
        <thead><tr>${header}</tr></thead>
        <tbody>${body || `<tr><td colspan="${columns.length}">${emptyLabel}</td></tr>`}</tbody>
      </table>
    </div>`;
  }

  function channelButton(platform) {
    return `<button type="button" class="admin-button" data-social-source="${platform.source}" aria-pressed="${platform.source === selectedSource}">${platform.name}</button>`;
  }

  function channelOverview(platformsWithData, traffic) {
    const rows = platformsWithData.map((platform) => {
      const sales = traffic.find(({ source }) => source === platform.source);
      return [channelButton(platform), showNumber(platform.reach), showNumber(platform.views), showNumber(platform.likes),
        showNumber(platform.comments), showNumber(platform.shares), showNumber(platform.accountSubscriptions),
        showNumber(sales?.visitors), showNumber(sales?.visits), showNumber(sales?.orders), showNumber(sales?.delivered),
        showMoney(sales?.revenue)];
    });
    const unknown = traffic.find(({ source }) => source === 'unknown');
    if (unknown) rows.push([
      'Источник неизвестен', unavailable, unavailable, unavailable, unavailable, unavailable, unavailable,
      showNumber(unknown.visitors), showNumber(unknown.visits), showNumber(unknown.orders),
      showNumber(unknown.delivered), showMoney(unknown.revenue),
    ]);
    return table('Каналы продвижения', [
      'Канал', 'Охват', 'Просмотры', 'Лайки и реакции', 'Комментарии', 'Репосты', 'Изменение подписчиков аккаунта',
      'Посетители сайта', 'Визиты на сайт', 'Заказы сайта', 'Доставлено заказов', 'Выручка сайта',
    ], rows);
  }

  function channelDetail(platform, traffic, connection) {
    const actions = connection.status === 'connected'
      ? `<button type="button" class="admin-button admin-button-primary" data-social-connection="connected">Обновить демоданные</button>
         <button type="button" class="admin-button admin-button-primary" data-social-connection="error">Смоделировать потерю доступа</button>
         <button type="button" class="admin-button admin-button-primary" data-social-connection="disconnected">Отключить</button>`
      : `<button type="button" class="admin-button admin-button-primary" data-social-connection="connected">${connection.status === 'error' ? 'Восстановить демодоступ' : 'Подключить в демо'}</button>`;
    const channelSales = traffic.channels.find(({ source }) => source === platform.source);
    const rows = platform.publications.map((item) => {
      const sales = traffic.publications.find(({ content }) => content === item.id);
      return [escapeText(item.title), showNumber(item.reach), showNumber(item.views), showNumber(item.likes), showNumber(item.comments), showNumber(item.shares),
        showNumber(item.subscriptions), showNumber(sales?.visits), showNumber(sales?.orders), showNumber(sales?.ozonClicks)];
    });
    return `<section class="admin-panel" aria-labelledby="admin-social-channel-title">
      <div class="admin-panel-head">
        <h2 id="admin-social-channel-title">${platform.name}</h2>
        <div class="admin-social-actions">${actions}</div>
      </div>
      ${connection.status === 'error' ? '<p role="status">Доступ к новым данным потерян. Показаны сохранённые показатели.</p>' : ''}
      <p>Переходы на Ozon <strong>${showNumber(channelSales?.ozonClicks)}</strong> · Подтверждённые Ozon заказы <strong>${showNumber(channelSales?.ozonOrders)}</strong></p>
      ${table('Публикации ' + platform.name, [
        'Публикация', 'Охват', 'Просмотры', 'Лайки и реакции', 'Комментарии', 'Репосты', 'Подписки с публикации',
        'Визиты на сайт', 'Заказы сайта', 'Переходы на Ozon',
      ], rows)}
    </section>`;
  }

  function expensePanel(data, from, to) {
    const expenses = data.getExpenses().filter((expense) => expense.date >= from && expense.date <= to)
      .sort((left, right) => right.date.localeCompare(left.date));
    const sourceOptions = platforms.map(({ source, name }) => `<option value="${source}">${name}</option>`).join('');
    const rows = expenses.map((expense) => [
      dayFormat.format(new Date(expense.date)),
      escapeText(platforms.find(({ source }) => source === expense.source)?.name ?? expense.source),
      showMoney(expense.amount),
    ]);
    return `<section class="admin-panel" aria-labelledby="admin-social-expenses-title">
      <h2 id="admin-social-expenses-title">Расходы на продвижение сайта</h2>
      <form class="admin-form" data-social-expense>
        <label class="admin-field">Дата<input type="date" name="date" value="${to}" max="${data.TODAY}" required></label>
        <label class="admin-field">Канал<select name="source">${sourceOptions}</select></label>
        <label class="admin-field">Сумма, ₽<input type="number" name="amount" min="0.01" step="0.01" required></label>
        <button class="admin-button" type="submit">Добавить расход</button>
      </form>
      <p data-social-expense-status role="status">${expenseMessage}</p>
      ${table('Расходы на продвижение', ['Дата', 'Канал', 'Сумма'], rows, 'За выбранный период расходов нет')}
    </section>`;
  }

  function mount(container, { from, to, onChange } = {}) {
    const data = window.EltonAdminData;
    const sources = platforms.map((platform) => platformData(platform, from, to, data.TODAY));
    const traffic = data.socialReport(from, to);

    function render() {
      const selected = sources.find((platform) => platform.source === selectedSource);
      container.innerHTML = `<section class="admin-panel" aria-labelledby="admin-social-title">
        <h2 id="admin-social-title">Каналы продвижения</h2>
        ${channelOverview(sources, traffic.channels)}
      </section>
      ${channelDetail(selected, traffic, readConnections()[selectedSource])}
      ${expensePanel(data, from, to)}`;
    }

    container.onclick = (event) => {
      const button = event.target.closest('button');
      if (!button || !container.contains(button)) return;
      const { socialSource, socialConnection } = button.dataset;
      let focus;
      if (socialSource) {
        selectedSource = socialSource;
        focus = '[aria-pressed="true"][data-social-source]';
      } else if (socialConnection) {
        changeConnection(selectedSource, socialConnection);
        focus = '[data-social-connection]';
      } else return;
      render();
      container.querySelector(focus)?.focus();
    };

    container.onsubmit = (event) => {
      if (!event.target.matches('[data-social-expense]')) return;
      event.preventDefault();
      const values = new FormData(event.target);
      const date = values.get('date');
      try {
        data.addExpense({ date, source: values.get('source'), amount: Number(values.get('amount')) });
      } catch {
        container.querySelector('[data-social-expense-status]').textContent = 'Не удалось сохранить расход. Проверьте сумму и дату.';
        return;
      }
      expenseMessage = date >= from && date <= to ? 'Расход сохранён.' : 'Расход сохранён за пределами выбранного периода.';
      render();
      onChange?.();
      container.querySelector('[data-social-expense] [name="amount"]')?.focus();
    };

    render();
  }

  window.EltonAdminSocial = { mount };
})();
