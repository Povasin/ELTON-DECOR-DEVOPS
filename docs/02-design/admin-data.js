(() => {
  'use strict';

  const TODAY = '2026-12-01';
  const DAY_MS = 86400000;
  const HISTORY_DAYS = 120;
  const STORAGE = 'elton-decor:admin-';
  const sources = ['tiktok', 'youtube', 'instagram', 'vk', 'telegram'];
  const publicationDates = ['2026-09-01', '2026-09-04', '2026-09-08'];
  const clusters = ['Москва и область', 'Санкт-Петербург', 'Казань', 'Ярославль', 'Екатеринбург', 'Новосибирск'];
  const ozonClusters = window.EltonLocalityGeography.regions.map(({ name }) => name);

  function dateShift(date, days) {
    return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
  }

  const products = [
    [1, '101', 'Ваза «Рельеф»', '1685621800', 1690, 1790, 380, 148],
    [2, '103', 'Розовые хризантемы', '1685651117', 1290, 1390, 380, 112],
    [3, '104', 'Синие цветы в кашпо', '1685621635', 1890, 2090, 600, 82],
    [4, '105', 'Розовая ваза «Рельеф»', 'DEMO-105', 1790, 1990, 550, 0],
    [5, '106', 'Белые розы', '1926502030', 1190, 1390, 350, 201],
    [6, '107', 'Белая композиция Life', '3821249724', 2390, 2590, 640, 54],
    [7, '108', 'Матовая ваза «Камень»', 'DEMO-108', 1590, 1790, 510, 68],
    [8, '109', 'Синие хризантемы', '1685621639', 1390, 1590, 420, 73],
    [9, '110', 'Картина «Бабочка»', 'DEMO-110', 2190, 2290, 1650, 6],
    [10, '111', 'Ваза «Рельеф», пыльная роза', '1685652322', 1690, 1790, 380, 91, 'product-1-rose.webp'],
    [11, '112', 'Ваза «Рельеф», шалфейный', 'DEMO-112', 1690, 1790, 380, 96, 'product-1-sage.webp'],
    [12, '113', 'Молочная ваза с узким горлышком', 'DEMO-113', 1790, 1890, 550, 51, 'product-4-ivory.webp'],
    [13, '114', 'Ваза «Камень», серо-синяя', 'DEMO-114', 1590, 1690, 510, 47, 'product-7-slate.webp'],
  ].map(([id, sellerSku, name, ozonSku, sitePrice, ozonPrice, cost, stock, asset]) => ({
    id, sku: ozonSku.startsWith('DEMO-') ? `ELTON-${String(id).padStart(3, '0')}` : ozonSku,
    sellerSku, name, ozonSku, sitePrice, ozonPrice, cost, stock, image: `assets/${asset ?? 'product-' + id + '.webp'}`,
  }));
  const byProduct = new Map(products.map((product) => [product.id, product]));
  const availableIds = products.filter(({ id }) => id !== 4).map(({ id }) => id);
  const inPeriod = (date, from, to) => !!date && date >= from && date <= to;
  const ratio = (value, base) => base ? 100 * value / base : null;
  const average = (values) => values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
  const duration = (start, end) => (Date.parse(end) - Date.parse(start)) / DAY_MS;
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

  let seed = 329621;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const pick = (items) => items[Math.floor(random() * items.length)];
  const visits = [];
  const orders = [];
  const marketplaceDays = [];
  const expenses = [];
  const ozonReferrals = [];
  const originalReturns = [];

  function orderItem(productId, channel) {
    const product = byProduct.get(productId);
    const price = (channel === 'site' ? product.sitePrice : product.ozonPrice) - (random() < .12 ? 160 : 0);
    return {
      productId,
      quantity: random() < .16 ? 2 : 1,
      price,
      cost: product.cost,
      fee: Math.round(price * (channel === 'site' ? .022 : .25)),
      logistics: channel === 'site' ? 154 : 218,
    };
  }

  function placeOrder(channel, date, productIds, attribution = null) {
    const id = (channel === 'site' ? 'ED-' : 'OZ-') + String(10000 + orders.length);
    const baseCluster = pick([clusters[0], clusters[0], clusters[1], clusters[2], clusters[3], clusters[4], clusters[5]]);
    const orderSeed = orders.length;
    const clusterIndex = channel === 'ozon'
      ? (orderSeed * 73 + 41) % ozonClusters.length : -1;
    const cluster = channel === 'ozon' ? ozonClusters[clusterIndex] : baseCluster;
    const method = random() < .75 ? 'pickup' : 'courier';
    const promisedDays = channel === 'ozon'
      ? 1 + ((clusterIndex * 7 + 3) % 6)
      : 1 + Math.ceil(clusters.indexOf(cluster) / 2);
    const trip = Math.max(1, promisedDays + pick([-1, 0, 0, 0, 1, 2]));
    const cancelled = random() < .035;
    const paidAt = !cancelled && random() < .87 ? date : null;
    const promisedAt = paidAt ? dateShift(paidAt, promisedDays) : null;
    const readyDate = paidAt && method === 'pickup' ? dateShift(paidAt, trip) : null;
    const receiveDate = paidAt ? dateShift(paidAt, trip + (method === 'pickup' ? pick([0, 1, 1, 2]) : 0)) : null;
    const readyAt = readyDate <= TODAY ? readyDate : null;
    const receivedAt = receiveDate <= TODAY ? receiveDate : null;
    const preparing = paidAt === TODAY && orders.length % 3 === 0;
    const status = receivedAt ? 'delivered' : readyAt ? 'ready' : preparing ? 'packing' : paidAt ? 'shipping' : cancelled ? 'cancelled' : 'awaiting_payment';
    const order = {
      id, channel, date, paidAt, readyAt, receivedAt, promisedAt, method, cluster, status, attribution,
      items: productIds.map((productId) => orderItem(productId, channel)),
    };
    if (channel === 'ozon') {
      for (const [index, item] of order.items.entries()) {
        const score = ((orderSeed + 1) * 7919 + item.productId * 691 + index * 257) % 1009;
        const targetLocalRate = 40 + ((clusterIndex * 37 + 13) % 56);
        item.dispatchCluster = score < targetLocalRate * 10.09
          ? cluster : ozonClusters[(clusterIndex + 1 + score % (ozonClusters.length - 1)) % ozonClusters.length];
      }
    }
    orders.push(order);
    return order;
  }

  const lastTouch = new Map();
  for (let offset = -HISTORY_DAYS + 1; offset <= 0; offset++) {
    const date = dateShift(TODAY, offset);
    const weekend = [0, 6].includes(new Date(date).getUTCDay());
    const intensity = 1 + .21 * Math.sin(offset * .29) + (weekend ? .17 : 0);
    const dailyVisits = Math.round((145 + random() * 40) * intensity);

    for (let index = 0; index < dailyVisits; index++) {
      const visitorId = random() < .45 ? Math.floor(random() * 2100) : `${date}-${index}`;
      const source = random() < .44 ? pick(sources) : null;
      const publication = source ? Math.floor(random() * 3) : null;
      const touch = source && date >= publicationDates[publication] ? { source, content: `${source}-${publication + 1}`, date } : null;
      if (touch) lastTouch.set(visitorId, touch);
      const previousTouch = lastTouch.get(visitorId);
      const attribution = previousTouch && duration(previousTouch.date, date) <= 30 ? previousTouch : null;
      const primary = pick([1, 1, 2, 5, 6, 8, 10, ...availableIds]);
      const viewed = random() < .74;
      const added = viewed && random() < .31;
      const checkout = added && random() < .70;
      const primaryActivity = { productId: primary, views: viewed ? pick([1, 1, 1, 2, 3]) : 0, adds: added ? pick([1, 1, 2]) : 0, checkout };
      const activity = [primaryActivity];
      if (viewed && primary !== 5 && random() < .24) {
        const crossSale = added && random() < .28;
        activity.push({ productId: 5, views: 1, adds: crossSale ? 1 : 0, checkout: crossSale && checkout });
      }
      const order = checkout && random() < .66
        ? placeOrder('site', date, activity.filter((item) => item.checkout).map((item) => item.productId), attribution)
        : null;
      visits.push({ date, visitorId, touch, activity, order });
    }

    for (const id of availableIds) {
      const ozonOrderCount = Math.floor((id === 1 || id === 10 ? 8 : 3.8) * intensity * random());
      const productOrders = Array.from({ length: ozonOrderCount }, () => placeOrder('ozon', date, [id]));
      const ordered = productOrders.reduce((total, order) => total + sum(order.items, 'quantity'), 0);
      const views = Math.round((67 + random() * 51) * intensity * (id === 1 ? 1.8 : 1));
      marketplaceDays.push({
        date, productId: id, impressions: views * pick([8, 10, 11, 12, 14]), views,
        adds: Math.max(ordered, Math.round(views * (.09 + random() * .10))), ordered,
        delivered: productOrders.reduce((total, order) => total + (order.receivedAt ? sum(order.items, 'quantity') : 0), 0),
      });
    }

    for (const source of sources) {
      for (let index = 1; index <= 3; index++) {
        const clicks = Math.floor(random() * intensity * 5);
        if (date >= publicationDates[index - 1]) ozonReferrals.push({ date, source, content: `${source}-${index}`, clicks });
      }
    }
    if (offset % 5 === 0) {
      expenses.push({ channel: 'site', date, source: pick(sources), amount: 1400 + Math.floor(random() * 35) * 100 });
      const charges = [
        ['cpc', 2400 + Math.floor(random() * 44) * 100],
        ['cpo', 1600 + Math.floor(random() * 36) * 100],
        ['fbo', 1000 + Math.floor(random() * 11) * 100],
      ];
      // Build itemized demo charges while retaining each existing channel total.
      charges.forEach(([source, amount], index) => {
        const first = Math.round(amount * .55);
        const second = Math.round(amount * .30);
        [first, second, amount - first - second].forEach((charge, position) => {
          expenses.push({
            channel: 'ozon', date, source, amount: charge,
            productId: availableIds[(-offset / 5 + index + position) % availableIds.length],
          });
        });
      });
    }
  }

  const orderById = new Map(orders.map((order) => [order.id, order]));
  for (const order of orders) {
    if (!order.receivedAt || duration(order.receivedAt, TODAY) < 3 || random() > .045) continue;
    const item = pick(order.items);
    const date = dateShift(order.receivedAt, pick([1, 2, 3]));
    const finished = order.channel === 'ozon' || random() < .69;
    const status = finished ? 'refunded' : pick(['pending', 'pending', 'approved', 'received', 'rejected']);
    const condition = finished || status === 'received' ? pick(['resellable', 'resellable', 'damaged']) : '';
    originalReturns.push({
      id: 'R-' + (7000 + originalReturns.length), channel: order.channel, orderId: order.id,
      productId: item.productId, quantity: 1, reason: pick(['Не подошёл размер', 'Повреждение при доставке', 'Не подошёл цвет', 'Передумали']),
      status, date, condition, instruction: ['approved', 'received', 'refunded'].includes(status) ? 'Упакуйте товар и отправьте по адресу из заявки.' : '',
      carrier: order.channel === 'site' ? 'СДЭК' : 'Ozon', feeRecovery: finished ? Math.round(item.fee * .4) : 0,
      logisticsRecovery: 0, refundAmount: finished ? item.price : 0,
      refundedAt: finished ? (date < TODAY ? dateShift(date, 1) : TODAY) : null,
    });
  }
  // Keep the most recent request actionable for the demo, with a second
  // unit on the original order available to demonstrate a partial return.
  const example = orders.findLast((order) => order.channel === 'site' && order.receivedAt
    && order.receivedAt < TODAY && order.items.some((item) => item.quantity > 1)
    && !originalReturns.some((record) => record.orderId === order.id));
  if (example) {
    originalReturns.push({
      id: 'R-9999', channel: 'site', orderId: example.id, productId: example.items.find((item) => item.quantity > 1).productId,
      quantity: 2, reason: 'Не подошёл цвет', status: 'pending', date: TODAY, condition: '', instruction: '',
      carrier: '', feeRecovery: 0, logisticsRecovery: 0, refundAmount: 0, refundedAt: null,
    });
  }

  function readStored(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE + key));
      return Array.isArray(value) ? value : structuredClone(fallback);
    } catch {
      return structuredClone(fallback);
    }
  }

  function getReturns() {
    return readStored('returns-v1', originalReturns);
  }

  function getExpenses() {
    return [...expenses, ...readStored('expenses-v1', [])].map((record) => ({ ...record }));
  }

  function addExpense({ date, source, amount }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))
      || dateShift(date, 0) !== date || !sources.includes(source) || !Number.isFinite(amount) || amount <= 0) {
      throw new Error('Укажите дату, канал и положительную сумму расхода.');
    }
    const entry = { channel: 'site', date, source, amount: Math.round(amount * 100) / 100 };
    if (!entry.amount) throw new Error('Минимальная сумма расхода — 0,01 ₽.');
    localStorage.setItem(STORAGE + 'expenses-v1', JSON.stringify([...readStored('expenses-v1', []), entry]));
    return entry;
  }

  function updateReturn(id, action, fields = {}) {
    const rows = getReturns();
    const record = rows.find((row) => row.id === id);
    if (record?.channel !== 'site') throw new Error('Возврат доступен только для просмотра.');
    if (action === 'refund' && record.status === 'refunded') return record;
    const allowed = { approve: 'pending', reject: 'pending', receive: 'approved', refund: 'received' };
    if (!Object.hasOwn(allowed, action) || record.status !== allowed[action]) throw new Error('Действие недоступно для этого статуса.');
    const item = orderById.get(record.orderId).items.find((row) => row.productId === record.productId);
    if (action === 'approve') {
      const instruction = String(fields.instruction ?? '').trim();
      const carrier = String(fields.carrier ?? '').trim();
      if (!instruction) throw new Error('Укажите адрес и инструкцию отправки.');
      Object.assign(record, { status: 'approved', instruction, carrier });
    } else if (action === 'reject') {
      const rejectionReason = String(fields.rejectionReason ?? fields.reason ?? '').trim();
      if (!rejectionReason) throw new Error('Укажите причину отклонения.');
      Object.assign(record, { status: 'rejected', rejectionReason });
    } else if (action === 'receive') {
      if (!['resellable', 'damaged'].includes(fields.condition)) throw new Error('Укажите состояние полученного товара.');
      Object.assign(record, { status: 'received', condition: fields.condition });
    } else {
      const quantity = Number(fields.quantity ?? record.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > Math.min(record.quantity, item.quantity)) {
        throw new Error('Укажите количество для возврата в пределах заявки.');
      }
      const feeRecovery = Number(fields.feeRecovery ?? 0);
      const logisticsRecovery = Number(fields.logisticsRecovery ?? 0);
      if (!Number.isFinite(feeRecovery) || feeRecovery < 0 || feeRecovery > item.fee * quantity
        || !Number.isFinite(logisticsRecovery) || logisticsRecovery < 0 || logisticsRecovery > item.logistics * quantity) {
        throw new Error('Возмещение не может превышать сумму исходных расходов.');
      }
      Object.assign(record, {
        status: 'refunded', requestedQuantity: record.quantity, quantity, refundAmount: quantity * item.price,
        refundedAt: TODAY, feeRecovery, logisticsRecovery,
      });
    }
    localStorage.setItem(STORAGE + 'returns-v1', JSON.stringify(rows));
    return record;
  }

  function returnedItems() {
    return new Map(getReturns().filter(({ status }) => status === 'refunded')
      .map((record) => [`${record.orderId}/${record.productId}`, record]));
  }

  function rowEconomics(order, item, returned) {
    const { quantity, price, cost, fee, logistics } = item;
    const record = returned.get(`${order.id}/${item.productId}`);
    const returnedQty = record?.quantity ?? 0;
    return {
      units: quantity - returnedQty,
      returns: returnedQty,
      revenue: quantity * price - (record?.refundAmount ?? 0),
      cogs: cost * (quantity - (record?.condition === 'resellable' ? returnedQty : 0)),
      fees: quantity * fee - (record?.feeRecovery ?? 0),
      logistics: quantity * logistics - (record?.logisticsRecovery ?? 0),
      returnExpenses: returnedQty * (fee + logistics + (record?.condition === 'damaged' ? cost : 0))
        - (record?.feeRecovery ?? 0) - (record?.logisticsRecovery ?? 0),
    };
  }

  function finishEconomics(row) {
    const costs = row.cogs + row.fees + row.logistics;
    const profit = row.revenue - costs;
    return { ...row, costs, profit, margin: ratio(profit, row.revenue), roi: ratio(profit, costs), unitProfit: row.units ? profit / row.units : null };
  }

  const siteLabels = ['Посещения', 'Просмотры карточек', 'Добавления в корзину', 'Начало оформления', 'Успешная оплата', 'Получение'];
  const siteUnits = ['визиты', 'просмотры', 'добавления', 'оформления', 'заказы', 'заказы'];
  function siteFunnel(selectedVisits, productId) {
    const counts = Array(6).fill(0);
    const distinct = Array(6).fill(0);
    for (const visit of selectedVisits) {
      const relevant = productId === null ? visit.activity : visit.activity.filter((item) => item.productId === productId);
      const hasOrder = visit.order && visit.order.items.some((item) => productId === null || item.productId === productId);
      const reached = [
        1, sum(relevant, 'views'), sum(relevant, 'adds'), Number(relevant.some((item) => item.checkout)),
        Number(!!(hasOrder && visit.order.paidAt)), Number(!!(hasOrder && visit.order.receivedAt)),
      ];
      for (let stage = 0; stage < reached.length; stage++) {
        counts[stage] += reached[stage];
        distinct[stage] += Number(reached[stage] > 0);
      }
    }
    const visitConversions = distinct.map((number) => ratio(number, counts[0]));
    return {
      visitConversions,
      funnel: siteLabels.map((label, index) => ({
        label, count: counts[index], unit: siteUnits[index], conversion: visitConversions[index],
        productConversion: productId !== null && index >= 2 ? ratio(distinct[index], distinct[1]) : null,
      })),
    };
  }

  const marketplaceStages = [
    ['Показы', 'показы', 'impressions'], ['Просмотры карточек', 'просмотры', 'views'],
    ['Добавления в корзину', 'добавления', 'adds'], ['Заказано', 'единицы', 'ordered'], ['Доставлено', 'единицы', 'delivered'],
  ];
  function marketplaceFunnel(days, productId) {
    const selected = productId === null ? days : days.filter((day) => day.productId === productId);
    const funnel = marketplaceStages.map(([label, unit, key]) => ({
      label, unit, count: selected.length ? sum(selected, key) : null, conversion: null,
    }));
    return { funnel, visitConversions: [] };
  }

  function deliveryStats(rows) {
    const received = rows.filter((order) => order.receivedAt && order.paidAt);
    const ready = rows.filter((order) => order.readyAt && order.paidAt);
    const checked = rows.filter(({ late }) => late !== null);
    return {
      count: rows.filter((order) => order.paidAt).length,
      avgDelivery: average(received.map((order) => duration(order.paidAt, order.receivedAt))),
      readyAvg: average(ready.map((order) => duration(order.paidAt, order.readyAt))),
      lateRate: ratio(checked.filter(({ late }) => late).length, checked.length),
    };
  }

  function markOrder(order) {
    const measured = order.method === 'pickup' ? order.readyAt : order.receivedAt;
    const late = measured && order.promisedAt ? measured > order.promisedAt : null;
    return { ...order, amount: order.items.reduce((total, item) => total + item.quantity * item.price, 0), late };
  }

  function report(channel, from, to, productId = null) {
    const filterId = productId === null || productId === 'all' ? null : Number(productId);
    const selectedProducts = products.filter((product) => filterId === null || product.id === filterId);
    const selectedVisits = channel === 'site' ? visits.filter((visit) => inPeriod(visit.date, from, to)) : [];
    const days = channel === 'ozon' ? marketplaceDays.filter((day) => inPeriod(day.date, from, to)) : [];
    const filteredOrders = orders.filter((order) => order.channel === channel
      && (filterId === null || order.items.some((item) => item.productId === filterId)));
    const orderRows = filteredOrders.filter((order) => inPeriod(order.date, from, to)).map(markOrder).reverse();
    const receivedRows = filteredOrders.filter((order) => inPeriod(order.receivedAt, from, to));
    const returned = returnedItems();
    const expenseRows = getExpenses().filter((entry) => entry.channel === channel && inPeriod(entry.date, from, to)
      && (channel !== 'ozon' || filterId === null || entry.productId === filterId));
    const ozonExpensesByProduct = new Map();
    if (channel === 'ozon') {
      for (const { productId, source, amount } of expenseRows) {
        if (!ozonExpensesByProduct.has(productId)) ozonExpensesByProduct.set(productId, { cpc: 0, cpo: 0, fbo: 0 });
        ozonExpensesByProduct.get(productId)[source] += amount;
      }
    }
    const productRows = selectedProducts.map((product) => {
      const channelFunnel = channel === 'site' ? siteFunnel(selectedVisits, product.id).funnel : marketplaceFunnel(days, product.id).funnel;
      const history = receivedRows.flatMap((order) => order.items.filter((item) => item.productId === product.id)
        .map((item) => rowEconomics(order, item, returned)));
      const totals = Object.fromEntries(['units', 'returns', 'revenue', 'cogs', 'fees', 'logistics', 'returnExpenses'].map((key) => [key, sum(history, key)]));
      return finishEconomics({
        ...product, productId: product.id, ...totals, views: channelFunnel[1].count, adds: channelFunnel[2].count,
        ozonExpenses: ozonExpensesByProduct.get(product.id) ?? { cpc: 0, cpo: 0, fbo: 0 },
        orders: orderRows.filter((order) => order.items.some((item) => item.productId === product.id)).length,
      });
    });
    const totals = Object.fromEntries(['units', 'returns', 'revenue', 'cogs', 'fees', 'logistics', 'returnExpenses'].map((key) => [key, sum(productRows, key)]));
    const spending = {
      promotion: channel === 'site' ? sum(expenseRows, 'amount') : 0,
      cpc: sum(expenseRows.filter((entry) => entry.source === 'cpc'), 'amount'),
      cpo: sum(expenseRows.filter((entry) => entry.source === 'cpo'), 'amount'),
      fbo: sum(expenseRows.filter((entry) => entry.source === 'fbo'), 'amount'),
      total: sum(expenseRows, 'amount'),
    };
    const shipmentRows = orderRows.filter((order) => order.paidAt);
    const delivery = deliveryStats(shipmentRows);
    const economics = finishEconomics(totals);
    const channelProfit = economics.profit - spending.total;
    const channelCosts = economics.costs + spending.total;
    const returnRows = getReturns().filter((row) => row.channel === channel && inPeriod(row.date, from, to)
      && (filterId === null || row.productId === filterId)).reverse();
    return {
      ...economics, ...delivery, orders: orderRows.length, returns: economics.returns,
      channelProfit, channelCosts, channelMargin: ratio(channelProfit, economics.revenue), channelRoi: ratio(channelProfit, channelCosts),
      expenses: spending, expenseRows, orderRows, productRows, returnRows,
      delivery: ['pickup', 'courier'].map((method) => ({ method, ...deliveryStats(orderRows.filter((order) => order.method === method)) })),
      clusters: (channel === 'ozon' ? ozonClusters : clusters).map((name) => {
        const rows = shipmentRows.filter((order) => order.cluster === name);
        const stats = deliveryStats(rows);
        return { name, ...stats, share: ratio(stats.count, delivery.count), orders: rows };
      }).filter((cluster) => cluster.count > 0).sort((a, b) => b.count - a.count),
      ...(channel === 'site' ? siteFunnel(selectedVisits, filterId) : marketplaceFunnel(days, filterId)),
    };
  }

  function socialReport(from, to) {
    const publishedVisits = visits.filter((visit) => inPeriod(visit.date, from, to));
    const siteOrders = orders.filter((order) => order.channel === 'site' && inPeriod(order.date, from, to));
    const returned = returnedItems();
    const links = ozonReferrals.filter((visit) => inPeriod(visit.date, from, to));

    function summarize(source, content) {
      const matches = (touch) => (touch?.source ?? 'unknown') === source && (!content || touch?.content === content);
      const reached = publishedVisits.filter((visit) => matches(visit.touch));
      const attributed = siteOrders.filter((order) => matches(order.attribution));
      const delivered = attributed.filter((order) => order.receivedAt);
      const netRevenue = delivered.reduce((total, order) => total + order.items.reduce(
        (orderTotal, item) => orderTotal + rowEconomics(order, item, returned).revenue, 0), 0);
      return {
        source, content, visitors: new Set(reached.map((visit) => visit.visitorId)).size, visits: reached.length,
        orders: attributed.length, delivered: delivered.length, revenue: netRevenue,
        ozonClicks: source === 'unknown' ? null : sum(links.filter(matches), 'clicks'), ozonOrders: null,
      };
    }
    return {
      channels: [...sources, 'unknown'].map((source) => summarize(source, null)),
      publications: sources.flatMap((source) => [1, 2, 3].map((index) => summarize(source, `${source}-${index}`))),
    };
  }

  function localSalesByCluster(from, to) {
    const rows = new Map(ozonClusters.map((name) => [name, { name, total: 0, local: 0, totalOrders: 0, localOrders: 0 }]));
    for (const { channel, cluster, receivedAt, items } of orders) {
      if (channel !== 'ozon' || !inPeriod(receivedAt, from, to)) continue;
      const row = rows.get(cluster);
      row.totalOrders += 1;
      if (items.length && items.every((item) => item.dispatchCluster === cluster)) row.localOrders += 1;
      for (const { quantity, dispatchCluster } of items) {
        row.total += quantity;
        if (dispatchCluster === cluster) row.local += quantity;
      }
    }
    return [...rows.values()].map((row) => ({ ...row, share: ratio(row.local, row.total) }));
  }

  window.EltonAdminData = {
    TODAY, products, dateShift, report, getOrders: () => structuredClone(orders), getReturns, updateReturn, getExpenses, addExpense, socialReport, localSalesByCluster,
  };
})();
