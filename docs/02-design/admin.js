(() => {
  'use strict';

  const data = window.EltonAdminData;
  const main = document.querySelector('#admin-main');
  const content = document.querySelector('#admin-content');
  const title = document.querySelector('#admin-title');
  const sections = document.querySelector('#admin-sections');
  const period = document.querySelector('#admin-period');
  const status = document.querySelector('#admin-status');
  const dialog = document.querySelector('#admin-dialog');
  const dialogBody = document.querySelector('#admin-dialog-content');
  const day = period.elements;
  const channelNames = { site: 'Сайт', ozon: 'Ozon' };
  const methodNames = { pickup: 'ПВЗ', courier: 'Курьер' };
  const returnStates = { pending: 'Ожидает решения', approved: 'Одобрен', received: 'Получен', refunded: 'Деньги возвращены', rejected: 'Отклонён' };
  const orderStates = { awaiting_payment: 'Ожидает оплаты', packing: 'Собирается', shipping: 'В пути', ready: 'Готов к выдаче', delivered: 'Доставлен', cancelled: 'Отменён' };
  const orderColors = { awaiting_payment: 'yellow', packing: 'yellow', shipping: 'blue', ready: 'blue', delivered: 'green' };
  const pageNames = { funnel: 'Воронка', economics: 'Экономика', orders: 'Заказы', delivery: 'Доставка', returns: 'Возвраты', catalog: 'Товары' };
  const integers = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
  const decimals = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
  const currency = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const dayFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const dates = { from: data.dateShift(data.TODAY, -29), to: data.TODAY };
  const presetDays = { day: 1, week: 7, month: 30 };
  const filters = { product: '', order: '', return: '', negative: false, lateOnly: false };
  let chartObserver;

  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const num = (value) => value == null ? '—' : integers.format(value);
  const money = (value) => value == null ? '—' : currency.format(value);
  const percent = (value) => value == null ? 'Нет данных' : `${decimals.format(value)} %`;
  const days = (value) => value == null ? 'Нет данных' : `${decimals.format(value)} дн.`;
  const shortDate = (value) => dayFormat.format(new Date(`${value.slice(0, 10)}T12:00:00Z`));
  const fullDate = (value) => value ? new Date(value.length === 10 ? `${value}T12:00:00Z` : value).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' }) : '—';
  const dateCount = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const product = (id) => data.products.find((item) => String(item.id) === String(id));
  const routeTo = (channel, section = 'funnel') => `#${channel}/${section}`;
  const orderStatus = (state) => `<span class="admin-order-status is-${orderColors[state] ?? 'neutral'}">${escape(orderStates[state] ?? state)}</span>`;

  function route() {
    const [channel, section, filter] = location.hash.slice(1).split('/');
    if (Object.hasOwn(channelNames, channel)) return { channel, section: Object.hasOwn(pageNames, section) ? section : 'funnel', filter };
    return { channel: channel === 'social' ? 'social' : 'overview' };
  }

  function table(headers, rows, { caption = '', className = '', footer = [] } = {}) {
    if (!rows.length) return '<p class="admin-muted">За выбранный период данных нет</p>';
    return `<div class="admin-table-wrap" tabindex="0" role="region" aria-label="${escape(caption || 'Таблица показателей')}">
      <table class="admin-table ${className}">
        ${caption ? `<caption>${escape(caption)}</caption>` : ''}
        <thead><tr>${headers.map((header) => `<th scope="col" class="${header.className || ''}">${escape(header.label ?? header)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((row) => `<tr>${row.map((cell, index) => {
          const tag = index === 0 ? 'th' : 'td';
          return `<${tag}${index === 0 ? ' scope="row"' : ''}${headers[index].className ? ` class="${headers[index].className}"` : ''}>${cell}</${tag}>`;
        }).join('')}</tr>`).join('')}</tbody>
        ${footer.length ? `<tfoot><tr><th scope="row">${footer[0]}</th>${footer.slice(1).map((cell, index) => `<td class="${headers[index + 1].className ?? ''}">${cell}</td>`).join('')}</tr></tfoot>` : ''}
      </table>
    </div>`;
  }

  function panel(name, body, text = '', action = '') {
    return `<section class="admin-panel"><div class="admin-panel-head"><div><h2>${name}</h2>${text ? `<p class="admin-muted">${text}</p>` : ''}</div>${action}</div>${body}</section>`;
  }

  function notify(message) {
    status.hidden = !message;
    status.textContent = message;
  }

  function getReport(channel, selected = null, from = dates.from, to = dates.to) {
    return data.report(channel, from, to, selected);
  }

  function previousReport(channel, selected = null) {
    const length = dateCount(dates.from, dates.to);
    return getReport(channel, selected, data.dateShift(dates.from, -length), data.dateShift(dates.from, -1));
  }

  function changeLabel(current, previous) {
    if (current == null || previous == null || previous === 0) return 'Нет данных для сравнения';
    const change = (current - previous) / Math.abs(previous) * 100;
    return `${change > 0 ? '+' : ''}${decimals.format(change)} % к пред. периоду`;
  }

  const metrics = [
    ['Выручка после возвратов', 'revenue', money, 'economics'],
    ['Прибыль канала', 'channelProfit', money, 'economics'],
    ['Маржа', 'channelMargin', percent, 'economics'],
    ['ROI', 'channelRoi', percent, 'economics'],
    ['Оформленные заказы', 'orders', num, 'orders'],
    ['Доставленные единицы', 'units', num, 'orders'],
    ['Возвращённые единицы', 'returns', num, 'returns'],
    ['Средний срок доставки', 'avgDelivery', days, 'delivery'],
  ];

  function withChannelRatios(report) {
    return {
      ...report,
      channelMargin: report.revenue ? report.channelProfit / report.revenue * 100 : null,
      channelRoi: report.channelCosts ? report.channelProfit / report.channelCosts * 100 : null,
    };
  }

  function kpi(label, value, note, href, highlight = false, trend = '') {
    return `<a class="admin-kpi${highlight ? ' admin-kpi-highlight' : ''}" href="${href}">
      <span>${label}</span><strong>${value}</strong><small class="${note.startsWith('+') ? 'is-up' : note.startsWith('-') || note.startsWith('−') ? 'is-down' : ''}">${note}</small>
      ${trend ? `<canvas class="admin-sparkline" data-trend="${trend}" aria-hidden="true"></canvas>` : ''}
    </a>`;
  }

  function revenueMix(site, ozon, total) {
    const siteShare = total > 0 ? Math.max(0, Math.min(100, 100 * site.revenue / total)) : 0;
    return `<div class="admin-mix">
      <div class="admin-donut${total > 0 ? '' : ' is-empty'}" style="--site-share:${siteShare}%">
        <div><small>Выручка</small><strong>${money(total)}</strong></div>
      </div>
      <div class="admin-mix-legend">
        ${[['Сайт', 'site', site.revenue, siteShare], ['Ozon', 'ozon', ozon.revenue, 100 - siteShare]].map(([label, channel, value, share]) => `<a href="#${channel}/economics">
          <span class="admin-mix-dot is-${channel}" aria-hidden="true"></span><span>${label}<small>${money(value)}</small></span><strong>${percent(total > 0 ? share : null)}</strong>
        </a>`).join('')}
      </div>
    </div>`;
  }

  function salesLeaders(site, ozon) {
    const combined = new Map(site.productRows.map((row) => [row.id, { ...row }]));
    for (const row of ozon.productRows) {
      const item = combined.get(row.id);
      item.revenue += row.revenue;
      item.units += row.units;
    }
    return [...combined.values()].filter((item) => item.units > 0).sort((a, b) => b.revenue - a.revenue).slice(0, 4);
  }

  function overview() {
    const [site, ozon] = Object.keys(channelNames).map((channel) => withChannelRatios(getReport(channel)));
    const [previousSite, previousOzon] = Object.keys(channelNames).map((channel) => withChannelRatios(previousReport(channel)));
    const totalProfit = site.channelProfit + ozon.channelProfit;
    const totalRevenue = site.revenue + ozon.revenue;
    const totalCosts = site.channelCosts + ozon.channelCosts;
    const lastProfit = previousSite.channelProfit + previousOzon.channelProfit;
    const lastRevenue = previousSite.revenue + previousOzon.revenue;
    const lastCosts = previousSite.channelCosts + previousOzon.channelCosts;
    const margin = totalRevenue ? totalProfit / totalRevenue * 100 : null;
    const roi = totalCosts ? totalProfit / totalCosts * 100 : null;
    const waiting = data.getReturns().filter((item) => item.channel === 'site' && item.status === 'pending').length;
    const summary = metrics.map(([label, key, format, section]) => [label, ...[
      ['site', site, previousSite], ['ozon', ozon, previousOzon],
    ].map(([channel, current, previous]) => `<a class="admin-kpi-link" href="${routeTo(channel, section)}">${format(current[key])}</a><small>${changeLabel(current[key], previous[key])}</small>`)]);
    const recentOrders = [site, ozon].flatMap((report) => report.orderRows.slice(0, 4).map((order, position) => ({ order, position })))
      .sort((a, b) => b.order.date.localeCompare(a.order.date) || a.position - b.position)
      .slice(0, 4).map(({ order }) => order);
    return `<div class="admin-kpis admin-overview-kpis">
      ${kpi('Выручка двух каналов', money(totalRevenue), changeLabel(totalRevenue, lastRevenue), '#site/economics', true, 'revenue')}
      ${kpi('Прибыль двух каналов', money(totalProfit), changeLabel(totalProfit, lastProfit), '#ozon/economics', false, 'profit')}
      ${kpi('Общая маржа', percent(margin), changeLabel(margin, lastRevenue ? lastProfit / lastRevenue * 100 : null), '#site/economics', false, 'margin')}
      ${kpi('Общий ROI', percent(roi), changeLabel(roi, lastCosts ? lastProfit / lastCosts * 100 : null), '#ozon/economics', false, 'roi')}
    </div>
    <div class="admin-overview-grid">
      ${panel('Динамика прибыли', `<canvas class="admin-chart" aria-hidden="true"></canvas><details class="admin-chart-data"><summary>Значения графика</summary><div id="admin-trend-data"></div></details>`, 'После затрат, ₽', '<div class="admin-legend"><span>Сайт</span><span class="is-ozon">Ozon</span></div>')}
      ${panel('Выручка по каналам', revenueMix(site, ozon, totalRevenue), 'После возвратов')}
    </div>
    <div class="admin-overview-lower">
      ${panel('Лидеры продаж', table(['Товар', { label: 'Шт.', className: 'is-number' }, { label: 'Выручка', className: 'is-number' }], salesLeaders(site, ozon).map((item) => [productCell(item), num(item.units), money(item.revenue)])))}
      ${panel('Последние заказы', recentOrders.length ? `<ul class="admin-recent-orders">${recentOrders.map((order) => `<li>
        <button type="button" class="admin-recent-link" data-order="${escape(order.id)}"><strong>${escape(order.id)}</strong><small>${escape(channelNames[order.channel])} · ${fullDate(order.date)}</small></button>
        <span><strong>${money(order.amount)}</strong><small>${orderStatus(order.status)}</small></span>
      </li>`).join('')}</ul>` : '<p class="admin-muted">За выбранный период данных нет</p>')}
      ${panel('Требуют внимания', `<div class="admin-attention">
        <a href="#site/economics/negative">Убыточные артикулы сайта <strong>${num(site.productRows.filter((item) => item.profit < 0).length)}</strong></a>
        <a href="#ozon/economics/negative">Убыточные артикулы Ozon <strong>${num(ozon.productRows.filter((item) => item.profit < 0).length)}</strong></a>
        <a href="#site/returns/pending">Заявки сайта на рассмотрение <strong>${num(waiting)}</strong></a>
        <a href="#site/delivery/late">Опоздания сайта <strong>${percent(site.lateRate)}</strong></a>
        <a href="#ozon/delivery/late">Опоздания Ozon <strong>${percent(ozon.lateRate)}</strong></a>
      </div>`)}
    </div>
    ${panel('Сайт и Ozon', table(['Показатель', { label: 'Сайт', className: 'is-site' }, { label: 'Ozon', className: 'is-ozon' }], summary, { className: 'admin-comparison' }))}
    <div id="admin-locality"></div>`;
  }

  function drawTrend() {
    const canvas = content.querySelector('.admin-chart');
    const sparklines = [...content.querySelectorAll('.admin-sparkline')];
    const styles = getComputedStyle(canvas);
    const colors = {
      site: styles.getPropertyValue('--admin-site').trim(),
      ozon: styles.getPropertyValue('--admin-ozon').trim(),
      accent: styles.getPropertyValue('--admin-accent').trim(),
      muted: styles.getPropertyValue('--admin-muted').trim(),
      grid: styles.getPropertyValue('--admin-line').trim(),
      fill: styles.getPropertyValue('--admin-chart-fill').trim(),
      clear: styles.getPropertyValue('--admin-chart-clear').trim(),
    };
    const length = dateCount(dates.from, dates.to);
    const interval = Math.max(1, Math.ceil(length / 16));
    const points = [];
    for (let offset = 0; offset < length; offset += interval) {
      const start = data.dateShift(dates.from, offset);
      const end = data.dateShift(dates.from, Math.min(offset + interval, length) - 1);
      const site = getReport('site', null, start, end);
      const ozon = getReport('ozon', null, start, end);
      const profit = site.channelProfit + ozon.channelProfit;
      const revenue = site.revenue + ozon.revenue;
      const costs = site.channelCosts + ozon.channelCosts;
      points.push({
        label: end !== start ? `${shortDate(start)} – ${shortDate(end)}` : shortDate(start),
        site: site.channelProfit, ozon: ozon.channelProfit, revenue, profit,
        margin: revenue ? profit / revenue * 100 : null,
        roi: costs ? profit / costs * 100 : null,
      });
    }
    content.querySelector('#admin-trend-data').innerHTML = table(['Период', 'Сайт', 'Ozon'], points.map((point) => [point.label, money(point.site), money(point.ozon)]));
    function renderProfit() {
      const { context, width, height } = chartSurface(canvas);
      if (!width || !height) return;
      const values = points.flatMap(({ site, ozon }) => [site, ozon]);
      const top = 12;
      const bottom = height - 30;
      const left = 54;
      const right = width - 16;
      const max = Math.max(1, ...values);
      const min = Math.min(0, ...values);
      const plotY = (value) => bottom - (value - min) / (max - min) * (bottom - top);
      const plotX = (index) => points.length === 1 ? (right + left) / 2 : left + index / (points.length - 1) * (right - left);
      context.font = '12px Segoe UI';
      context.fillStyle = colors.muted;
      for (let row = 0; row <= 4; row += 1) {
        const value = min + (max - min) * row / 4;
        const y = plotY(value);
        context.strokeStyle = colors.grid;
        context.beginPath();
        context.moveTo(left, y);
        context.lineTo(right, y);
        context.stroke();
        context.fillText(`${decimals.format(value / 1000)} тыс.`, 0, y + 4);
      }
      for (let index = 0; index < points.length; index += Math.max(1, Math.ceil(points.length / (width > 550 ? 6 : 3)))) {
        context.fillText(points[index].label.split(' – ')[0], plotX(index) - 10, height - 5);
      }
      for (const channel of Object.keys(channelNames)) {
        const coordinates = points.map((point, index) => [plotX(index), plotY(point[channel])]);
        if (channel === 'site' && coordinates.length > 1) {
          traceChart(context, coordinates);
          context.lineTo(coordinates.at(-1)[0], plotY(0));
          context.lineTo(coordinates[0][0], plotY(0));
          context.closePath();
          const fill = context.createLinearGradient(0, top, 0, bottom);
          fill.addColorStop(0, colors.fill);
          fill.addColorStop(1, colors.clear);
          context.fillStyle = fill;
          context.fill();
        }
        context.strokeStyle = context.fillStyle = colors[channel];
        context.lineWidth = channel === 'site' ? 2 : 1.5;
        context.setLineDash(channel === 'ozon' ? [5, 4] : []);
        traceChart(context, coordinates);
        context.stroke();
        if (points.length === 1) {
          context.beginPath();
          context.arc(coordinates[0][0], coordinates[0][1], 3, 0, 2 * Math.PI);
          context.fill();
        }
      }
    }

    chartObserver = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        if (target === canvas) renderProfit();
        else renderSparkline(target, points.map((point) => point[target.dataset.trend]), colors);
      }
    });
    chartObserver.observe(canvas);
    sparklines.forEach((sparkline) => chartObserver.observe(sparkline));
  }

  function chartSurface(canvas) {
    const { width, height } = canvas.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const context = canvas.getContext('2d');
    context.scale(ratio, ratio);
    return { context, width, height };
  }

  function traceChart(context, coordinates) {
    context.beginPath();
    context.moveTo(...coordinates[0]);
    for (let index = 1; index < coordinates.length; index += 1) {
      const [x0, y0] = coordinates[index - 1];
      const [x1, y1] = coordinates[index];
      const midpoint = (x0 + x1) / 2;
      context.bezierCurveTo(midpoint, y0, midpoint, y1, x1, y1);
    }
  }

  function renderSparkline(canvas, values, colors) {
    const { context, width, height } = chartSurface(canvas);
    if (!width || !height || values.filter((value) => value != null).length < 2) return;
    const measured = values.filter((value) => value != null);
    const min = Math.min(...measured);
    const scale = Math.max(1, Math.max(...measured) - min);
    const line = values.map((value, index) => value == null ? null : [
      1 + index / (values.length - 1) * (width - 2),
      height - 4 - (value - min) / scale * (height - 8),
    ]);
    const highlight = canvas.closest('.admin-kpi-highlight');
    const fill = context.createLinearGradient(0, 0, 0, height);
    fill.addColorStop(0, colors.fill);
    fill.addColorStop(1, colors.clear);
    context.fillStyle = fill;
    context.strokeStyle = highlight ? colors.accent : colors.site;
    context.lineWidth = 1.45;
    const segments = [[]];
    for (const point of line) {
      if (point) segments.at(-1).push(point);
      else if (segments.at(-1).length) segments.push([]);
    }
    for (const segment of segments.filter((part) => part.length > 1)) {
      traceChart(context, segment);
      context.lineTo(segment.at(-1)[0], height);
      context.lineTo(segment[0][0], height);
      context.closePath();
      context.fill();
      traceChart(context, segment);
      context.stroke();
    }
  }

  function productOptions() {
    return `<option value="">Все товары</option>${data.products.map((item) => `<option value="${escape(item.id)}"${String(item.id) === filters.product ? ' selected' : ''}>${escape(item.name)} · ${escape(item.sku)}</option>`).join('')}`;
  }

  function productCell(item) {
    return `<span class="admin-product">${item.image ? `<img src="${escape(item.image)}" alt="" width="40" height="40" loading="lazy">` : ''}<span>${escape(item.name)}<small>${escape(item.sku)}</small></span></span>`;
  }

  function funnel(channel) {
    const item = filters.product || null;
    const report = item ? getReport(channel, item) : withChannelRatios(getReport(channel));
    const previous = item ? previousReport(channel, item) : withChannelRatios(previousReport(channel));
    const largest = Math.max(1, ...report.funnel.map((entry) => entry.count ?? 0));
    const heading = channel === 'site' ? 'Воронка сайта' : 'Воронка Ozon';
    const description = channel === 'site'
      ? 'Длина полосы показывает долю всех визитов. Просмотры и добавления считаются как действия.'
      : 'Показы, просмотры, добавления и продажи учитываются по данным маркетплейса.';
    const funnelMetrics = item ? [
      metrics[0], ['Прибыль артикула', 'profit', money, 'economics'], ['Маржа', 'margin', percent, 'economics'], ['ROI', 'roi', percent, 'economics'],
    ] : metrics.slice(0, 4);
    return `<div class="admin-toolbar"><label class="admin-field">Артикул<select data-filter="product">${productOptions()}</select></label></div>
      <div class="admin-kpis">${funnelMetrics.map(([label, key, format, section], index) => kpi(label, format(report[key]), changeLabel(report[key], previous[key]), routeTo(channel, section), index === 1)).join('')}</div>
      ${panel(heading, `<ol class="admin-funnel${channel === 'site' ? ' has-conversion' : ''}">${report.funnel.map((entry) => {
          const conversion = entry.productConversion ?? entry.conversion;
          const width = channel === 'site' ? entry.conversion ?? 0 : (entry.count ?? 0) / largest * 100;
          return `<li>
            <span class="admin-funnel-label">${escape(entry.label)}</span>
            <div class="admin-funnel-bar" aria-hidden="true"><span${width > 0 ? ` style="width:max(3px, ${width}%)"` : ''}></span></div>
            <span class="admin-funnel-count"><strong>${entry.count == null ? '—' : num(entry.count)}</strong>${entry.count == null ? '<small>Нет данных</small>' : `<small>${escape(entry.unit)}</small>`}</span>
            ${channel === 'site' ? `<span class="admin-funnel-conversion" aria-label="Конверсия: ${percent(conversion)}">${conversion == null ? '—' : percent(conversion)}</span>` : ''}
          </li>`;
        }).join('')}</ol>`, `${description}${item && channel === 'site' ? ' Для этапов после просмотра процент справа считается от визитов с просмотром выбранного товара.' : ''}`)}`;
  }

  function economics(channel) {
    const report = withChannelRatios(getReport(channel));
    const previous = withChannelRatios(previousReport(channel));
    const display = filters.negative ? report.productRows.filter((item) => item.profit < 0) : report.productRows;
    const isOzon = channel === 'ozon';
    const ozonColumns = [['Оплата за клик (CPC)', 'cpc'], ['Оплата за заказ (CPO)', 'cpo'], ['Расходы FBO', 'fbo']];
    const moneyHeaders = [
      'Выручка', 'Себестоимость', isOzon ? 'Комиссии' : 'Эквайринг', 'Логистика', 'Из них расходы по возвратам',
      ...(isOzon ? ozonColumns.map(([label]) => label) : []),
      isOzon ? 'Прибыль до CPC, CPO и FBO' : 'Прибыль', 'На единицу', 'Маржа', 'ROI',
    ];
    const promotionBySource = new Map();
    for (const { source, amount } of report.expenseRows) {
      promotionBySource.set(source, (promotionBySource.get(source) ?? 0) + amount);
    }
    const sourceNames = { tiktok: 'TikTok', youtube: 'YouTube', instagram: 'Instagram', vk: 'VK', telegram: 'Telegram' };
    const costs = [['Внешнее продвижение', report.expenses.promotion], ...Array.from(promotionBySource, ([source, amount]) => [
      escape(sourceNames[source] ?? source), amount,
    ])];
    const economicsCells = (item) => [
      num(item.units), money(item.revenue), money(item.cogs), money(item.fees), money(item.logistics), money(item.returnExpenses),
      ...(isOzon ? ozonColumns.map(([, key]) => money(item.ozonExpenses[key])) : []),
      money(item.profit), money(item.unitProfit), percent(item.margin), percent(item.roi),
    ];
    let footer = [];
    if (isOzon) {
      const sums = Object.fromEntries(
        ['units', 'revenue', 'cogs', 'fees', 'logistics', 'returnExpenses', 'profit', 'costs']
          .map((key) => [key, display.reduce((sum, item) => sum + item[key], 0)]),
      );
      footer = ['Итого по строкам', ...economicsCells({
        ...sums,
        ozonExpenses: Object.fromEntries(ozonColumns.map(([, key]) => [key, display.reduce((sum, item) => sum + item.ozonExpenses[key], 0)])),
        unitProfit: sums.units ? sums.profit / sums.units : null,
        margin: sums.revenue ? sums.profit / sums.revenue * 100 : null,
        roi: sums.costs ? sums.profit / sums.costs * 100 : null,
      })];
    }
    return `<div class="admin-kpis">${metrics.slice(0, 4).map(([label, key, format, section], index) => kpi(label, format(report[key]), changeLabel(report[key], previous[key]), routeTo(channel, section), index === 1)).join('')}</div>
      ${panel('Экономика по артикулам', `<div class="admin-toolbar"><label><input type="checkbox" data-filter="negative"${filters.negative ? ' checked' : ''}> Только убыточные</label></div>
        ${table(['Товар', { label: 'Доставлено, шт.', className: 'is-number' }, ...moneyHeaders.map((label) => ({ label, className: 'is-number' }))], display.map((item) => [
          productCell(item), ...economicsCells(item),
        ]), { footer })}`)}
      ${isOzon ? '' : panel('Затраты канала', table(['Статья', 'Сумма'], [
        ['Затраты по товарам', money(report.costs)], ...costs.map(([label, value]) => [label, money(value)]), ['Всего затрат', money(report.channelCosts)],
      ]), 'Расходы на продвижение учитываются в целом по сайту.')}`;
  }

  function ordersTable(orders) {
    return table(['Заказ', 'Артикулы', 'Оформлен', 'Статус', 'Способ', 'Кластер', { label: 'Сумма', className: 'is-number' }], orders.map((order) => [
      `<button class="admin-button" data-order="${escape(order.id)}">${escape(order.id)}</button>`,
      order.items.map((item) => escape(product(item.productId)?.[order.channel === 'ozon' ? 'ozonSku' : 'sku'])).join(', '),
      fullDate(order.date), orderStatus(order.status), escape(methodNames[order.method] ?? order.method),
      escape(order.cluster), money(order.amount ?? order.items.reduce((sum, item) => sum + item.price * item.quantity, 0)),
    ]));
  }

  function orders(channel) {
    const report = getReport(channel);
    const orderRows = report.orderRows.filter((item) => !filters.order || item.status === filters.order);
    const choices = [...new Set(report.orderRows.map((item) => item.status))].map((state) => `<option value="${escape(state)}"${filters.order === state ? ' selected' : ''}>${escape(orderStates[state] ?? state)}</option>`);
    return panel('Заказы', `<div class="admin-toolbar"><label class="admin-field">Статус<select data-filter="order"><option value="">Все статусы</option>${choices.join('')}</select></label></div>${ordersTable(orderRows)}`, 'Учитываются оформленные заказы, включая неоплаченные.');
  }

  function delivery(channel) {
    const report = getReport(channel);
    const deliveryRows = report.delivery.map((item) => [
      escape(methodNames[item.method] ?? item.method), num(item.count), days(item.avgDelivery), days(item.readyAvg), percent(item.lateRate),
    ]);
    return `${panel('Скорость доставки', table(['Способ', 'Отправлений', 'До получения', 'До готовности ПВЗ', 'С опозданием'], deliveryRows),
      'Срок отсчитывается от оплаты. Для ПВЗ опоздание считается до готовности к выдаче, для курьера — до вручения.')}
      ${panel('Кластеры назначения', `<div class="admin-toolbar"><label><input type="checkbox" data-filter="lateOnly"${filters.lateOnly ? ' checked' : ''}> Только кластеры с опозданиями</label></div>
        ${table(['Кластер', 'Отправлений', 'Доля', 'До получения', 'До готовности ПВЗ', 'С опозданием'], report.clusters.filter((item) => !filters.lateOnly || item.lateRate > 0).map((item) => [
          `<button class="admin-button" data-cluster="${escape(item.name)}">${escape(item.name)}</button>`, num(item.count), percent(item.share), days(item.avgDelivery), days(item.readyAvg), percent(item.lateRate),
        ]))}`)}`;
  }

  function returns(channel) {
    const range = (item) => filters.return === 'pending'
      ? item.status === 'pending'
      : item.date >= dates.from && item.date <= dates.to && (!filters.return || item.status === filters.return);
    const rows = data.getReturns().filter((item) => item.channel === channel && range(item));
    const choices = Object.entries(returnStates).map(([key, label]) => `<option value="${key}"${filters.return === key ? ' selected' : ''}>${label}</option>`).join('');
    return panel('Заявки и возвраты', `<div class="admin-toolbar"><label class="admin-field">Статус<select data-filter="return"><option value="">Все статусы</option>${choices}</select></label></div>
      ${table(['Заявка', 'Товар', 'Причина', 'Шт.', 'Сумма', 'Статус'], rows.map((item) => [
        `<button class="admin-button" data-return="${escape(item.id)}">${escape(item.id)}</button>`,
        escape(product(item.productId)?.name), escape(item.reason), num(item.quantity), money(returnAmount(item)), escape(returnStates[item.status] ?? item.status),
      ]))}`, channel === 'site' ? 'Рассмотрение заявок и возврат средств в деморежиме.' : 'Операции маркетплейса доступны для просмотра.');
  }

  function ozonCatalog() {
    return panel('Товары на Ozon', table(['Товар', 'Артикул продавца', 'SKU Ozon', 'Цена Ozon', 'Остаток FBO', 'Просмотры', 'Добавления', 'Заказы', 'Данные на'], getReport('ozon').productRows.map((item) => [
      escape(item.name), escape(item.sellerSku), escape(item.ozonSku), money(item.ozonPrice), num(item.stock), num(item.views), num(item.adds), num(item.orders), fullDate(item.stockUpdatedAt ?? data.TODAY),
    ])), 'Сведения маркетплейса. Демоснимок остатков и цен.');
  }

  function openDialog(heading, body) {
    dialog.querySelector('#admin-dialog-title').textContent = heading;
    dialogBody.innerHTML = body;
    if (!dialog.open) dialog.showModal();
  }

  function descriptionList(items) {
    return `<dl>${items.map(([label, value]) => `<dt>${escape(label)}</dt><dd>${escape(value)}</dd>`).join('')}</dl>`;
  }

  function showOrder(id) {
    const order = data.getOrders().find((item) => item.id === id);
    if (!order) return;
    openDialog(`Заказ ${order.id}`, descriptionList([
      ['Канал', channelNames[order.channel]], ['Статус', orderStates[order.status] ?? order.status], ['Способ', methodNames[order.method] ?? order.method],
      ['Кластер', order.cluster], ['Оплата', fullDate(order.paidAt)], ['Обещанный срок', fullDate(order.promisedAt)],
      ['Готовность ПВЗ', fullDate(order.readyAt)], ['Получение', fullDate(order.receivedAt)],
    ]) + table(['Товар', 'Цена при продаже', 'Количество'], order.items.map((item) => [escape(product(item.productId)?.name), money(item.price), num(item.quantity)])));
  }

  function returnAmount(item) {
    const order = data.getOrders().find((orderItem) => orderItem.id === item.orderId);
    const line = order?.items.find((orderItem) => String(orderItem.productId) === String(item.productId));
    return item.refundAmount ?? (line ? line.price * item.quantity : null);
  }

  function returnActions(item) {
    const form = (action, fields, label) => `<form class="admin-form" data-return-action="${action}" data-id="${escape(item.id)}">${fields}<button class="admin-button${action === 'reject' ? '' : ' admin-button-primary'}" type="submit">${label}</button><p class="admin-error" role="alert"></p></form>`;
    if (item.channel !== 'site') return '';
    if (item.status === 'pending') {
      return form('approve', `<label class="admin-field">Служба доставки<select name="carrier"><option>СДЭК</option><option>Почта России</option></select></label>
        <label class="admin-field">Адрес и инструкция для отправки<textarea name="instruction" required maxlength="600"></textarea></label>`, 'Одобрить возврат')
        + form('reject', '<label class="admin-field">Причина отклонения<input name="reason" required maxlength="300"></label>', 'Отклонить заявку');
    }
    if (item.status === 'approved') return form('receive', '<label class="admin-field">Состояние товара<select name="condition"><option value="resellable">Пригоден для продажи</option><option value="damaged">Повреждён</option></select></label>', 'Отметить получение');
    if (item.status === 'received') return form('refund', `<label class="admin-field">Количество к возврату, шт.<input name="quantity" type="number" min="1" max="${item.quantity}" value="${item.quantity}" required></label>`, 'Подтвердить демовозврат');
    return '';
  }

  function showReturn(id) {
    const item = data.getReturns().find((entry) => entry.id === id);
    if (!item) return;
    const order = data.getOrders().find((entry) => entry.id === item.orderId);
    const line = order?.items.find((entry) => String(entry.productId) === String(item.productId));
    const fields = [
      ['Канал', channelNames[item.channel]], ['Заказ', item.orderId], ['Товар', product(item.productId)?.name],
      ['Причина обращения', item.reason], ['Количество', `${item.quantity} из ${line?.quantity ?? item.quantity} шт.`],
      ['Сумма', money(returnAmount(item))], ['Статус', returnStates[item.status] ?? item.status],
    ];
    if (item.carrier) fields.push(['Служба доставки', item.carrier]);
    if (item.instruction) fields.push(['Адрес и инструкция', item.instruction]);
    if (item.condition) fields.push(['Состояние товара', item.condition === 'resellable' ? 'Пригоден для продажи' : 'Повреждён']);
    if (item.requestedQuantity && item.requestedQuantity !== item.quantity) fields.push(['Запрошено', `${item.requestedQuantity} шт.`]);
    if (item.rejectionReason) fields.push(['Причина отклонения', item.rejectionReason]);
    if (item.channel === 'ozon' && item.status === 'refunded' && line) {
      const recovered = (item.feeRecovery ?? 0) + (item.logisticsRecovery ?? 0);
      const impact = -(returnAmount(item) ?? 0) + recovered + (item.condition === 'resellable' ? line.cost * item.quantity : 0);
      fields.push(['Влияние на прибыль', money(impact)]);
    }
    openDialog(`Возврат ${item.id}`, descriptionList(fields) + returnActions(item));
  }

  const views = { funnel, economics, orders, delivery, returns };

  function render(focus = false) {
    chartObserver?.disconnect();
    const { channel, section, filter } = route();
    const channelPage = Object.hasOwn(channelNames, channel);
    const editorId = channel === 'site' && section === 'catalog' && /^\d+$/.test(filter ?? '') ? Number(filter) : null;
    const editorProduct = editorId === null ? null : window.EltonSiteCatalog.snapshot().byId.get(editorId);
    main.style.setProperty('--active-accent', channel === 'ozon' ? 'var(--admin-ozon)' : 'var(--admin-site)');
    const context = document.querySelector('#admin-context');
    context.hidden = channel !== 'overview' && channel !== 'ozon';
    context.textContent = channel === 'overview' ? 'Показатели сайта и Ozon за выбранный период' : 'Ozon · Демоданные, просмотр';
    title.textContent = editorProduct ? 'Редактирование товара' : channelPage ? `${channelNames[channel]} / ${pageNames[section]}` : channel === 'social' ? 'Внешнее продвижение' : 'Сводка продаж';
    period.hidden = Boolean(editorProduct);
    document.querySelectorAll('[data-nav]').forEach((link) => {
      if (link.dataset.nav === channel) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    sections.hidden = !channelPage;
    sections.innerHTML = channelPage ? Object.entries(pageNames).map(([key, label]) => `<a href="${routeTo(channel, key)}"${section === key ? ' aria-current="page"' : ''}>${label}</a>`).join('') : '';
    document.querySelector('#admin-range').textContent = dates.from === dates.to ? fullDate(dates.to) : `${shortDate(dates.from)} — ${fullDate(dates.to)}`;
    content.innerHTML = '';
    if (channel === 'overview') {
      content.innerHTML = overview();
      drawTrend();
      window.EltonAdminLocality.mount(content.querySelector('#admin-locality'), dates);
    } else if (channel === 'social') {
      window.EltonAdminSocial.mount(content, { ...dates });
    } else if (section === 'catalog' && channel === 'site') {
      if (editorProduct) window.EltonAdminCatalog.mountEditor(content, editorId);
      else window.EltonAdminCatalog.mount(content);
    } else if (section === 'catalog') {
      content.innerHTML = ozonCatalog();
    } else {
      content.innerHTML = views[section](channel);
    }
    if (focus) title.focus({ preventScroll: true });
  }

  function applyRoute(focus = false) {
    const { filter } = route();
    Object.assign(filters, { order: '', return: filter === 'pending' ? 'pending' : '', negative: filter === 'negative', lateOnly: filter === 'late' });
    notify('');
    render(focus);
    window.scrollTo(0, 0);
  }

  day.preset.addEventListener('change', () => {
    const custom = day.preset.value === 'custom';
    period.querySelector('.admin-dates').hidden = !custom;
    day.from.disabled = day.to.disabled = !custom;
    if (custom) {
      day.from.value = dates.from;
      day.to.value = dates.to;
      return;
    }
    dates.to = data.TODAY;
    dates.from = data.dateShift(dates.to, 1 - presetDays[day.preset.value]);
    render();
  });

  period.addEventListener('submit', (event) => {
    event.preventDefault();
    day.to.setCustomValidity(day.from.value > day.to.value ? 'Конец периода должен быть позже начала или совпадать с ним' : '');
    if (!period.reportValidity()) return;
    dates.from = day.from.value;
    dates.to = day.to.value;
    render();
  });
  for (const field of [day.from, day.to]) field.addEventListener('input', () => day.to.setCustomValidity(''));

  document.querySelector('.admin-skip').addEventListener('click', (event) => {
    event.preventDefault();
    main.focus();
    main.scrollIntoView();
  });

  content.addEventListener('change', (event) => {
    const key = event.target.dataset.filter;
    if (!Object.hasOwn(filters, key)) return;
    filters[key] = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    render();
    content.querySelector(`[data-filter="${key}"]`)?.focus({ preventScroll: true });
  });

  function openDetail(event) {
    const control = event.target.closest('button');
    if (!control) return;
    if (control.dataset.order) showOrder(control.dataset.order);
    if (control.dataset.return) showReturn(control.dataset.return);
    if (control.dataset.cluster) {
      const cluster = getReport(route().channel).clusters.find((item) => item.name === control.dataset.cluster);
      if (cluster) openDialog(cluster.name, ordersTable(filters.lateOnly ? cluster.orders.filter((item) => item.late) : cluster.orders));
    }
  }

  content.addEventListener('click', openDetail);
  dialogBody.addEventListener('click', openDetail);
  dialogBody.addEventListener('submit', (event) => {
    const { returnAction, id } = event.target.dataset;
    if (!returnAction) return;
    event.preventDefault();
    try {
      const fields = Object.fromEntries(new FormData(event.target));
      data.updateReturn(id, returnAction, fields);
      render();
      showReturn(id);
      notify('Заявка обновлена');
    } catch (error) {
      event.target.querySelector('[role="alert"]').textContent = error.message;
    }
  });

  window.addEventListener('hashchange', () => {
    if (location.hash === '#admin-main') return;
    applyRoute(true);
  });
  applyRoute();
})();
