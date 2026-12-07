(() => {
  'use strict';

  const categories = {
    vases: 'Вазы',
    flowers: 'Цветы',
    arrangements: 'Композиции',
    art: 'Картины',
  };

  const colors = {
    ivory: 'Молочный', pink: 'Розовый', blue: 'Синий', white: 'Белый', beige: 'Бежевый',
  };
  const detailPalettes = {
    ivory: { tone: '#523b30', stage: '#f0e9dc', swatch: '#e5d9c2' },
    pink: { tone: '#5e3d42', stage: '#efddda', swatch: '#d0a5a0' },
    blue: { tone: '#2b414b', stage: '#dce6e8' },
    white: { tone: '#343e35', stage: '#e6e9df' },
    beige: { tone: '#4b4134', stage: '#e9e0d1', swatch: '#b8a385' },
    dustyRose: { name: 'Пыльная роза', tone: '#633a43', stage: '#f1dcdd', swatch: '#a66c68' },
    sage: { name: 'Шалфейный', tone: '#354539', stage: '#e3eadd', swatch: '#748058' },
    slate: { name: 'Серо-синий', tone: '#283e4c', stage: '#dce7ee', swatch: '#506475' },
  };
  const materials = {
    ceramic: 'Керамика', textile: 'Текстиль', mixed: 'Керамика и текстиль', paper: 'Бумага и дерево',
  };

  const defaultProducts = [
    { id: 1, name: 'Ваза «Рельеф»', category: 'vases', color: 'ivory', size: 15, volumeL: 0.6, material: 'ceramic', price: 1690, oldPrice: 1990, rating: 4.9, reviewCount: 2116, available: true,
      description: 'Невысокая керамическая ваза с широкими рёбрами для сухих веток.' },
    { id: 2, name: 'Розовые хризантемы', category: 'flowers', color: 'pink', size: 40, material: 'textile', price: 1290, oldPrice: 1590, rating: 4.8, reviewCount: 348, available: true,
      description: 'Интерьерный букет с пышными розовыми соцветиями. Его можно поставить в высокую вазу или добавить к другим искусственным цветам.' },
    { id: 3, name: 'Синие цветы в кашпо', category: 'arrangements', color: 'blue', size: 20, volumeL: 0.8, material: 'mixed', price: 1890, oldPrice: 2290, rating: 5.0, reviewCount: 1207, available: true,
      description: 'Композиция из синих искусственных цветов в светлом керамическом кашпо. Помещается на прикроватной тумбе, полке или рабочем столе.' },
    { id: 4, name: 'Розовая ваза «Рельеф»', detailName: 'Ваза «Рельеф» с узким горлышком', category: 'vases', color: 'pink', size: 15, volumeL: 0.45, material: 'ceramic', price: 1790, oldPrice: 2090, rating: 4.7, reviewCount: 94, available: false,
      description: 'Керамическая ваза с узким горлышком и продольными рёбрами. Матовая поверхность подчёркивает рельеф.' },
    { id: 5, name: 'Белые розы', category: 'flowers', color: 'white', size: 36, material: 'textile', price: 1190, oldPrice: 1490, rating: 4.9, reviewCount: 517, available: true,
      description: 'Три искусственные розы на отдельных стеблях. Их можно поставить вместе или распределить по нескольким небольшим вазам.' },
    { id: 6, name: 'Белая композиция Life', category: 'arrangements', color: 'white', size: 35, volumeL: 1.2, material: 'mixed', price: 2390, oldPrice: 2790, rating: 4.8, reviewCount: 1630, available: true,
      description: 'Белые искусственные цветы в керамическом горшке. Готовая композиция для консоли, журнального стола или подоконника.' },
    { id: 7, name: 'Матовая ваза «Камень»', category: 'vases', color: 'beige', size: 15, volumeL: 0.6, material: 'ceramic', price: 1590, oldPrice: 1890, rating: 4.9, reviewCount: 281, available: true,
      description: 'Матовая керамическая ваза с округлым силуэтом. Фактура напоминает натуральный камень и сочетается с деревом и льном.' },
    { id: 8, name: 'Синие хризантемы', category: 'flowers', color: 'blue', size: 40, material: 'textile', price: 1390, oldPrice: 1690, rating: 5.0, reviewCount: 76, available: true,
      description: 'Искусственные хризантемы с синими соцветиями. Подходят для высокой вазы и композиций с зелёными ветками.' },
    { id: 9, name: 'Картина «Бабочка»', category: 'art', color: 'beige', size: 30, material: 'paper', price: 2190, oldPrice: 2490, rating: 4.8, reviewCount: 42, available: false,
      description: 'Изображение бабочки на светлом фоне в тонкой деревянной раме. Картину можно поставить на полку или повесить на стену.' },
  ];

  const defaultVariants = new Map([
    [1, [
      { id: 10, color: 'dustyRose', image: 'product-1-rose.webp' },
      { id: 11, color: 'sage', image: 'product-1-sage.webp' },
    ]],
    [4, [
      { id: 12, name: 'Молочная ваза «Рельеф» с узким горлышком', color: 'ivory', image: 'product-4-ivory.webp', available: true },
    ]],
    [7, [{ id: 13, color: 'slate', image: 'product-7-slate.webp' }]],
  ]);
  const ozonSpecifications = {
    1: { sku: '1685621800', weight: 400, country: 'Россия', material: 'Керамика', units: 1, warranty: '1 год', production: 'Фабричное производство', placement: 'Настольное, настенное' },
    2: { sku: '1685651117', weight: 150, country: 'Россия', material: 'ABS-пластик, пластик', units: 1, warranty: '1 год', flower: 'Хризантема', plantType: 'Цветущие' },
    3: { sku: '1685621635', weight: 500, country: 'Китай', material: 'ABS-пластик, керамика', units: 1, warranty: '1 год', production: 'Фабричное производство', flower: 'Гортензия, хризантема, георгин, роза, астильба', plantType: 'Цветущие' },
    5: { sku: '1926502030', weight: 49, country: 'Россия', material: 'Пластик, текстиль, шёлк', units: 1, warranty: '1 год', flower: 'Роза', plantType: 'Цветущие' },
    6: { sku: '3821249724', weight: 500, country: 'Китай', material: 'ABS-пластик, керамика', units: 1, warranty: '1 год', production: 'Фабричное производство', flower: 'Хризантема', plantType: 'Цветущие' },
    8: { sku: '1685621639', weight: 150, country: 'Россия', material: 'ABS-пластик', units: 1, warranty: '1 год', flower: 'Кустовые хризантемы', plantType: 'Цветущие' },
    10: { sku: '1685652322', weight: 400, country: 'Россия', material: 'Керамика', units: 1, warranty: '1 год', production: 'Фабричное производство', placement: 'Настольное, настенное' },
  };
  const productTypes = { vases: 'Ваза', flowers: 'Искусственные цветы', arrangements: 'Искусственные цветы в горшке', art: 'Картина' };
  // Visible bounds within each 900 × 900 cutout, excluding transparent margins.
  const scaleCutoutBounds = {
    1: [106, 122, 685, 658],
    4: [277, 70, 346, 752],
    7: [185, 100, 521, 699],
    10: [93, 171, 702, 646],
    11: [106, 140, 686, 656],
    12: [275, 68, 341, 745],
    13: [170, 86, 550, 733],
  };
  const scaleBottle = { src: 'assets/product-scale-bottle.webp', height: 21, size: [280, 840], bounds: [24, 15, 231, 808] };
  // Approximate opening diameters measured against the front-view cutouts.
  const scaleVaseOpenings = { 1: 7.5, 4: 3.5, 7: 4.5 };
  const scaleVaseCopy = {
    1: ['Керамика с рельефом', 'Широкие рёбра подчёркивают округлую форму вазы. При боковом свете рельеф заметнее.', 'Поставьте вазу на комод или открытую полку. Для горлышка такого размера подойдут несколько сухих веток.'],
    4: ['Ваза с узким горлышком', 'Вертикальные рёбра подчёркивают вытянутый силуэт, а матовая поверхность мягко рассеивает свет.', 'Узкое горлышко подходит для одной выразительной ветки или нескольких тонких стеблей. Поставьте вазу на узкую полку или консоль.'],
    7: ['Матовая керамика', 'Неровный силуэт и матовая фактура напоминают натуральный камень.', 'Поставьте вазу рядом с деревом или льном. На полке она может стоять сама по себе или с короткими сухими ветками.'],
  };
  const scaleCategoryCopy = {
    flowers: ['Букет для интерьера', 'Искусственные цветы сохраняют форму в композиции и подходят для сухой вазы.', 'Поставьте букет отдельно или добавьте ветки другого оттенка. По высоте на схеме можно подобрать вазу и место для букета.'],
    arrangements: ['Цветы в готовой композиции', 'Цветы и горшок уже собраны вместе. Композицию можно поставить сразу.', 'Примерьте её по высоте к полке, консоли или прикроватной тумбе.'],
    art: ['Картина для полки или стены', 'Рамка подчёркивает рисунок и позволяет использовать картину как самостоятельный акцент.', 'Поставьте картину на полку или повесьте на стену. Сравнение справа поможет оценить нужную высоту.'],
  };
  const baseProducts = defaultProducts.flatMap(model => [
    model,
    ...(defaultVariants.get(model.id) ?? []).map(variant => ({ ...model, ...variant, modelId: model.id })),
  ]);
  const colorNames = { ...colors, dustyRose: detailPalettes.dustyRose.name, sage: detailPalettes.sage.name, slate: detailPalettes.slate.name };
  const siteCatalog = window.EltonCatalogData?.create(baseProducts, {
    categories, colors: colorNames, materials, specifications: ozonSpecifications,
  });
  if (siteCatalog) window.EltonSiteCatalog = siteCatalog;
  if (!document.querySelector('.topbar')) return;

  const { products, byId, colorVariants } = siteCatalog?.snapshot() ?? {
    products: defaultProducts,
    byId: new Map(baseProducts.map(product => [product.id, product])),
    colorVariants: defaultVariants,
  };
  const demoReviews = {
    1: [
      { author: 'Анна', rating: 5, date: '2026-11-24', variantId: 1, photos: ['product-1.webp', 'product-1-angle.webp'], text: 'Поставила на комод с двумя сухими ветками. Рёбра хорошо заметны при боковом свете.' },
      { author: 'Мария', rating: 5, date: '2026-11-18', variantId: 10, text: 'Ваза компактная и стоит устойчиво. На полке красиво смотрится и сама по себе.' },
      { author: 'Елена', rating: 4, date: '2026-11-11', variantId: 11, photos: ['product-1-sage.webp', 'product-11-angle.webp'], text: 'Форма понравилась. Горлышко удобнее для нескольких веток, чем для пышного букета.' },
    ],
    2: [{ author: 'Ольга', rating: 5, date: '2026-11-20', text: 'Пышные соцветия заполняют вазу даже без дополнительных веток.' }],
    3: [{ author: 'Ирина', rating: 5, date: '2026-11-22', photos: ['product-3.webp'], text: 'Композиция хорошо поместилась на прикроватной тумбе.' }],
    4: [{ author: 'Софья', rating: 5, date: '2026-11-19', text: 'Узкое горлышко удобно для одной длинной ветки. Рельеф хорошо виден на свету.' }],
    5: [{ author: 'Вера', rating: 5, date: '2026-11-16', text: 'Разделила три стебля по маленьким вазам. У лепестков мягкий оттенок.' }],
    6: [{ author: 'Алина', rating: 5, date: '2026-11-25', text: 'Поставила композицию на консоль. Не пришлось отдельно искать горшок.' }],
    7: [{ author: 'Нина', rating: 5, date: '2026-11-21', text: 'Матовая поверхность приятная на ощупь. Нравится, как ваза выглядит рядом со светлым деревом.' }],
    8: [{ author: 'Юлия', rating: 5, date: '2026-11-17', text: 'Синие соцветия хорошо смотрятся в высокой светлой вазе.' }],
    9: [{ author: 'Дарья', rating: 5, date: '2026-11-15', text: 'Тонкая рамка хорошо сочетается со светлой полкой.' }],
  };
  const cartStorageKey = 'elton-decor:demo-cart';
  const cartSelectionStorageKey = 'elton-decor:demo-cart-selection';
  const cart = loadCart();
  const selectedCartItems = loadSelectedCartItems();
  const priceFormat = new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency: 'RUB', maximumFractionDigits: 0,
  });
  const volumeFormat = new Intl.NumberFormat('ru-RU');
  const reviewCountFormat = new Intl.NumberFormat('ru-RU');
  const itemCountRules = new Intl.PluralRules('ru-RU');
  const itemLabels = { one: 'товар', few: 'товара', many: 'товаров', other: 'товара' };
  const reviewLabels = { one: 'отзыв', few: 'отзыва', many: 'отзывов', other: 'отзыва' };

  const get = (id) => document.getElementById(id);
  const site = get('top');
  const catalogSection = get('catalog');
  const aboutSection = get('about');
  const productPage = get('product-page');
  const catalog = get('catalog-results');
  const catalogPath = catalog ? '' : 'index.html';
  const categoryList = get('category-list');
  const searchForm = get('catalog-search');
  const search = get('search');
  const headerSearchForm = get('header-search-form');
  const headerSearchInput = get('header-search-input');
  const searchSuggestions = get('search-suggestions');
  const searchLauncher = document.querySelector('[data-search-focus]');
  const searchPopular = get('search-popular');
  const searchClear = document.querySelector('[data-search-clear]');
  const catalogSearchClear = document.querySelector('[data-catalog-search-clear]');
  const sort = get('sort');
  const materialFilter = get('filter-material');
  const sizeFilter = get('filter-size');
  const volumeFilter = get('filter-volume');
  const priceRange = get('price-range');
  const priceInputs = [get('price-from'), get('price-to')];
  const priceThumbs = [get('price-min-thumb'), get('price-max-thumb')];
  const prices = products.map((product) => product.price);
  const priceLimits = [Math.min(...prices), Math.max(...prices)];
  const availableOnly = get('available-only');
  const colorFilter = get('filter-color');
  const colorToggle = get('color-toggle');
  const colorOptions = get('color-options');
  const colorTags = get('color-tags');
  const colorPlaceholder = get('color-placeholder');
  const selectedColors = new Set();
  const cartPage = get('cart');
  const cartContent = get('cart-content');
  const checkoutPage = get('checkout');
  const checkoutForm = get('checkout-form');
  const cartLink = document.querySelector('[data-open-cart]');
  const catalogLink = document.querySelector('[data-catalog-link]');
  const skipLink = document.querySelector('.skip-link');
  const baseDocumentTitle = document.title;
  const topbar = document.querySelector('.topbar');
  const topbarScrollThreshold = 24;
  const topbarAnchor = document.createComment('Original topbar position');
  const announcement = get('announcement');

  let activeCategory = 'all';
  let topbarIsFixed = false;
  let openSelectControl = null;
  let activeProductId = null;
  let clearProductVideo = () => {};
  let renderProductRecommendations = null;
  let productReturnState = null;
  let pendingProductReturnState = null;

  function updateTopbarPosition() {
    const shouldBeFixed = window.scrollY > topbarScrollThreshold;
    if (shouldBeFixed === topbarIsFixed) return;
    const focusedElement = topbar.contains(document.activeElement) ? document.activeElement : null;
    const pointerFocus = focusedElement?.hasAttribute('data-pointer-focus');

    if (shouldBeFixed) {
      topbar.before(topbarAnchor);
      document.body.append(topbar);
      topbar.classList.add('is-fixed');
    } else {
      topbarAnchor.before(topbar);
      topbarAnchor.remove();
      topbar.classList.remove('is-fixed');
    }

    topbarIsFixed = shouldBeFixed;
    if (focusedElement && document.activeElement !== focusedElement) {
      if (pointerFocus) focusedElement.setAttribute('data-pointer-focus', '');
      focusedElement.focus({ preventScroll: true });
    }
    if (searchSuggestions && !searchSuggestions.hidden) updateHeaderSearchPosition();
  }

  const imagePath = (id) => byId.get(id)?.photos?.[0] ?? `assets/${byId.get(id)?.image ?? `product-${id}.webp`}`;
  const htmlText = (value) => String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
  const icon = (name) => `<svg class="icon" aria-hidden="true" focusable="false"><use href="#icon-${name}"></use></svg>`;
  const ratingStarIcon = '<svg class="icon product-rating-star" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.75 5.57 6.15.89-4.45 4.34 1.05 6.13L12 17.04l-5.5 2.89 1.05-6.13L3.1 9.46l6.15-.89L12 3Z"/></svg>';
  const itemCount = (count) => `${count} ${itemLabels[itemCountRules.select(count)]}`;
  const reviewCount = (count) => `${reviewCountFormat.format(count)} ${reviewLabels[itemCountRules.select(count)]}`;
  const productVolume = (product) => `${volumeFormat.format(product.volumeL)} л`;
  const productColorName = (product) => colors[product.color] ?? detailPalettes[product.color].name;
  const detailProductName = (model, product) => product.siteEditedName ?? model.detailName ?? model.name;
  const detailProductDescription = (model, product) => product.siteEditedDescription ?? model.description;
  const detailMaterial = (product) => product.siteEditedMaterial
    ? materials[product.material]
    : ozonSpecifications[product.id]?.material ?? materials[product.material];
  const productLabel = (product) => {
    const modelId = product.modelId ?? product.id;
    if (!colorVariants.has(modelId)) return product.name;
    const model = byId.get(modelId);
    return `${detailProductName(model, product)}, ${productColorName(product).toLowerCase()}`;
  };
  const itemMeta = (product) => {
    const parts = [productColorName(product), `${product.size} см`];
    if (product.volumeL != null) parts.push(productVolume(product));
    return parts.join(', ');
  };
  const productPrice = (value) => priceFormat.format(value);
  const productPriceBlock = (product) => `<span class="product-prices">
    <span class="product-price">${productPrice(product.price)}</span>
    <span class="sr-only">Старая цена: </span>
    ${product.oldPrice > product.price ? `<s class="product-old-price">${productPrice(product.oldPrice)}</s>` : ''}
  </span>`;
  const normalize = (value) => value.toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
  const searchTokens = (value) => normalize(value).split(/\s+/).filter(Boolean);
  const productMatchesQuery = (product, tokens) => {
    const searchable = normalize(`${product.name} ${categories[product.category]} ${itemMeta(product)} ${materials[product.material]}`);
    return tokens.every((word) => searchable.includes(word));
  };

  function renderPopularSearchProducts() {
    if (!searchPopular) return;
    const tokens = searchTokens(headerSearchInput?.value ?? '');
    const matching = tokens.length ? products.filter((product) => productMatchesQuery(product, tokens)).slice(0, 3)
      : products.filter((product) => product.available).slice(0, 3);
    const title = get('search-popular-title');
    const empty = get('search-popular-empty');
    if (title) title.textContent = tokens.length ? 'Результаты поиска' : 'Популярные товары';
    if (empty) empty.hidden = !tokens.length || matching.length > 0;
    searchPopular.innerHTML = matching.map((product) => `<a class="search-popular-item" href="${catalogPath}#product/${product.id}" data-product="${product.id}" aria-label="Открыть товар: ${htmlText(product.name)}">
      <img src="${imagePath(product.id)}" alt="" loading="lazy" decoding="async">
      <span class="search-popular-copy"><span class="search-popular-name">${htmlText(product.name)}</span><span class="search-popular-price">${productPrice(product.price)}</span></span>
    </a>`).join('');
  }

  function updateHeaderSearchPosition() {
    if (!headerSearchForm || !searchLauncher) return;
    const center = document.querySelector('.header-center');
    if (!center) return;
    const centerRect = center.getBoundingClientRect();
    const launcherSlot = searchLauncher.closest('.search-launcher-slot') ?? searchLauncher;
    const launcherRect = launcherSlot.getBoundingClientRect();
    const centerY = centerRect.top + centerRect.height / 2;
    const launcherY = launcherRect.top + launcherRect.height / 2;
    const sameRow = Math.abs(launcherY - centerY) <= 2;
    const extension = sameRow ? Math.max(0, launcherRect.right - centerRect.right) : 0;
    const finalRight = centerRect.right + extension;
    headerSearchForm.style.setProperty('--header-search-extension', `${extension}px`);
    headerSearchForm.style.setProperty('--header-search-origin-x', `${launcherRect.right - finalRight}px`);
    headerSearchForm.style.setProperty('--header-search-origin-y', `${launcherY - centerY}px`);
    searchLauncher.style.setProperty('--search-launcher-move-x', `${centerRect.left - launcherRect.left}px`);
    searchLauncher.style.setProperty('--search-launcher-move-y', `${centerY - launcherY}px`);
  }

  function setSearchSuggestionsOpen(open, restoreFocus = false) {
    if (!searchSuggestions || !searchLauncher) return;
    if (open) updateHeaderSearchPosition();
    searchSuggestions.hidden = !open;
    if (headerSearchForm) headerSearchForm.hidden = !open;
    topbar?.classList.toggle('search-open', open);
    searchLauncher.setAttribute('aria-expanded', String(open));
    searchLauncher.setAttribute('aria-label', open ? 'Закрыть поиск' : 'Открыть поиск');
    if (open) {
      if (search && headerSearchInput) headerSearchInput.value = search.value;
      syncHeaderSearchClear();
      renderPopularSearchProducts();
      headerSearchInput?.focus();
    }
    else if (restoreFocus) searchLauncher.focus();
  }

  function syncHeaderSearchClear() {
    if (searchClear && headerSearchInput) {
      searchClear.setAttribute('aria-label', headerSearchInput.value ? 'Очистить запрос' : 'Закрыть поиск');
    }
  }

  function runHeaderSearch(query) {
    if (!catalog) {
      const destination = new URL(`${catalogPath}#catalog`, window.location.href);
      if (query) destination.searchParams.set('q', query);
      setSearchSuggestionsOpen(false);
      window.location.assign(destination.href);
      return;
    }

    const fromOtherPage = activeProductId !== null || !cartPage.hidden;
    search.value = query;
    renderCatalog();
    renderPopularSearchProducts();
    setSearchSuggestionsOpen(false, true);
    if (fromOtherPage) {
      productReturnState = null;
      pendingProductReturnState = null;
      if (window.location.hash !== '#catalog') window.location.hash = 'catalog';
      else syncStoreRoute();
    } else {
      catalog.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function setupHeaderSearch() {
    if (!headerSearchForm || !headerSearchInput || !searchLauncher || !searchSuggestions) return;

    headerSearchInput.addEventListener('pointerdown', () => headerSearchInput.setAttribute('data-pointer-focus', ''));
    headerSearchInput.addEventListener('blur', () => headerSearchInput.removeAttribute('data-pointer-focus'));
    headerSearchForm.addEventListener('submit', (event) => {
      event.preventDefault();
      runHeaderSearch(headerSearchInput.value.trim());
    });
    headerSearchInput.addEventListener('input', () => {
      syncHeaderSearchClear();
      renderPopularSearchProducts();
    });
    searchClear?.addEventListener('click', (event) => {
      if (!headerSearchInput.value) {
        setSearchSuggestionsOpen(false, true);
        return;
      }
      headerSearchInput.value = '';
      if (search) {
        search.value = '';
        renderCatalog();
      }
      syncHeaderSearchClear();
      renderPopularSearchProducts();
      if (event.detail > 0) headerSearchInput.setAttribute('data-pointer-focus', '');
      headerSearchInput.focus();
    });
    document.addEventListener('click', (event) => {
      if (searchSuggestions.hidden) return;
      if (event.target.closest('.brand, [data-open-cart]')) {
        setSearchSuggestionsOpen(false);
        return;
      }
      if (!topbar.contains(event.target)) setSearchSuggestionsOpen(false);
    });
    document.addEventListener('focusin', (event) => {
      if (!searchSuggestions.hidden && !topbar.contains(event.target)) setSearchSuggestionsOpen(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || searchSuggestions.hidden) return;
      event.preventDefault();
      setSearchSuggestionsOpen(false, true);
    });
    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-search-focus], [data-search-query]');
      if (!trigger) return;
      if (trigger === searchLauncher) {
        event.preventDefault();
        if (event.detail > 0 && searchSuggestions.hidden) headerSearchInput.setAttribute('data-pointer-focus', '');
        setSearchSuggestionsOpen(searchSuggestions.hidden);
      } else {
        const query = trigger.dataset.searchQuery || trigger.textContent.trim();
        headerSearchInput.value = query;
        syncHeaderSearchClear();
        runHeaderSearch(query);
      }
    });

    renderPopularSearchProducts();
    syncHeaderSearchClear();
    setSearchSuggestionsOpen(false);
  }

  function loadCart(fallback = new Map()) {
    try {
      const entries = JSON.parse(localStorage.getItem(cartStorageKey) ?? '[]');
      if (!Array.isArray(entries)) return new Map();
      return new Map(entries.filter((entry) => Array.isArray(entry)
        && byId.get(entry[0])?.available && Number.isSafeInteger(entry[1]) && entry[1] > 0));
    } catch {
      return fallback;
    }
  }

  function loadSelectedCartItems(items = cart, fallback = new Set(items.keys())) {
    try {
      const storedItems = JSON.parse(localStorage.getItem(cartSelectionStorageKey) ?? 'null');
      if (!Array.isArray(storedItems)) return fallback;
      return new Set(storedItems.filter((id) => items.has(id)));
    } catch {
      return fallback;
    }
  }

  function saveCartState() {
    try {
      localStorage.setItem(cartStorageKey, JSON.stringify([...cart]));
      localStorage.setItem(cartSelectionStorageKey, JSON.stringify([...selectedCartItems]));
    } catch {
      // Keep the cart usable for the current session if browser storage is blocked.
    }
  }

  function cartQuantity(items = cart) {
    return [...items.values()].reduce((sum, quantity) => sum + quantity, 0);
  }

  function cartControl(product, quantity = cart.get(product.id) ?? 0) {
    const label = htmlText(productLabel(product));
    if (!quantity) {
      return `<button class="product-add" type="button" data-add="${product.id}" aria-label="Добавить в корзину: ${label}">${icon('plus')}<span>В корзину</span></button>`;
    }
    return `<div class="product-stepper" role="group" aria-label="Количество товара ${label}">
      <button class="product-stepper-button" type="button" data-quantity-action="decrease" data-product-id="${product.id}" aria-label="Уменьшить количество: ${label}">${icon('minus')}</button>
      <output class="product-stepper-count" aria-live="polite">${quantity}</output>
      <button class="product-stepper-button" type="button" data-quantity-action="increase" data-product-id="${product.id}" aria-label="Увеличить количество: ${label}">${icon('plus')}</button>
    </div>`;
  }

  function cartButton(product) {
    if (!product.available) return '<span class="product-stock">Нет в наличии</span>';
    return `<div class="product-cart-control" data-cart-control="${product.id}">${cartControl(product)}</div>`;
  }

  function detailActions(product) {
    return cartButton(product) + (product.available
      ? '<p class="detail-delivery-date">Доставим <time datetime="2026-12-03">3 декабря</time></p>'
      : '');
  }

  function productFeedback(product) {
    const rating = product.rating.toFixed(1);
    return `<span class="product-rating" role="img" aria-label="Демонстрационный рейтинг ${rating} из 5">
      ${ratingStarIcon}
      <span>${rating}</span>
    </span>
    <span class="product-review-count">
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/></svg>
      <span>${reviewCount(product.reviewCount)}</span>
    </span>`;
  }

  function card(product, index) {
    return `<article class="product-card">
      <div class="product-media">
        <img class="product-image" src="${imagePath(product.id)}" alt="" ${index > 2 ? 'loading="lazy"' : ''} decoding="async">
        <span class="product-category">${categories[product.category]}</span>
      </div>
      <div class="product-info">
        <div class="product-copy">
          <h3><a class="product-name" href="${catalogPath}#product/${product.id}" data-product="${product.id}">${htmlText(product.name)}</a></h3>
          <span class="product-meta">${itemMeta(product)}</span>
        </div>
        <div class="product-actions">
          <div class="product-summary">
            <div class="product-feedback">${productFeedback(product)}</div>
            ${productPriceBlock(product)}
          </div>
          ${cartButton(product)}
        </div>
      </div>
    </article>`;
  }

  function priceValues() {
    return priceInputs.map((input, index) => Number.isFinite(input.valueAsNumber)
      ? input.valueAsNumber
      : priceLimits[index]);
  }

  function limitPrice(value) {
    return Math.min(priceLimits[1], Math.max(priceLimits[0], value));
  }

  function syncPriceThumbs() {
    const [from, to] = priceValues().map(limitPrice);
    const width = priceLimits[1] - priceLimits[0] || 1;
    const toPercent = (value) => `${(value - priceLimits[0]) / width * 100}%`;
    priceRange.style.setProperty('--price-start', toPercent(from));
    priceRange.style.setProperty('--price-end', toPercent(Math.max(from, to)));
    priceThumbs[0].value = from;
    priceThumbs[1].value = to;
    priceThumbs.forEach((thumb) => thumb.setAttribute('aria-valuetext', productPrice(thumb.valueAsNumber)));
  }

  function setPriceBoundary(index, value) {
    const other = limitPrice(priceValues()[1 - index]);
    const bounded = limitPrice(Math.round(value));
    priceInputs[index].value = index === 0 ? Math.min(bounded, other) : Math.max(bounded, other);
    syncPriceThumbs();
    renderCatalog();
  }

  function resetPriceRange() {
    priceInputs.forEach((input, index) => { input.value = priceLimits[index]; });
    syncPriceThumbs();
  }

  function positionOptions(control, options) {
    const bounds = control.getBoundingClientRect();
    const topOffset = topbarIsFixed ? topbar.getBoundingClientRect().bottom : 0;
    const above = Math.max(0, bounds.top - topOffset - 8);
    const below = Math.max(0, window.innerHeight - bounds.bottom - 8);
    const opensAbove = below < Math.min(options.scrollHeight + 2, 196) && above > below;
    options.toggleAttribute('data-above', opensAbove);
    options.style.setProperty('--options-room', `${opensAbove ? above : below}px`);
  }

  function enhanceSelect(field) {
    const label = field.labels[0];
    const control = document.createElement('div');
    control.className = 'select-control';
    control.innerHTML = `<button class="select-toggle" id="${field.id}-toggle" type="button" role="combobox"
      aria-expanded="false" aria-controls="${field.id}-options" aria-labelledby="${field.id}-label ${field.id}-value">
      <span id="${field.id}-value"></span>${icon('down')}</button>
      <div class="catalog-options" id="${field.id}-options" role="listbox" aria-labelledby="${field.id}-label" hidden></div>`;
    field.after(control);
    field.hidden = true;
    const [toggle, options] = control.children;
    label.id = `${field.id}-label`;
    label.htmlFor = toggle.id;
    const chosenLabel = toggle.firstElementChild;
    const items = Array.from(field.options, (option, index) => {
      const item = document.createElement('div');
      item.id = `${field.id}-option-${index}`;
      item.className = 'select-option';
      item.setAttribute('role', 'option');
      item.innerHTML = `<span></span>${icon('check')}`;
      item.firstElementChild.textContent = option.textContent;
      options.append(item);
      item.addEventListener('mousedown', (event) => event.preventDefault());
      item.addEventListener('click', () => choose(index));
      return item;
    });
    let activeIndex = -1;

    function sync() {
      chosenLabel.textContent = field.selectedOptions[0]?.textContent ?? '';
      items.forEach((item, index) => item.setAttribute('aria-selected', String(index === field.selectedIndex)));
    }

    function focusOption(index) {
      const next = Math.max(0, Math.min(items.length - 1, index));
      items[activeIndex]?.removeAttribute('data-active');
      const item = items[next];
      item.setAttribute('data-active', '');
      toggle.setAttribute('aria-activedescendant', item.id);
      if (item.offsetTop < options.scrollTop) options.scrollTop = item.offsetTop;
      const itemBottom = item.offsetTop + item.offsetHeight;
      if (itemBottom > options.scrollTop + options.clientHeight) options.scrollTop = itemBottom - options.clientHeight;
      activeIndex = next;
    }

    function close() {
      options.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      toggle.removeAttribute('aria-activedescendant');
      if (openSelectControl?.control === control) openSelectControl = null;
    }

    function open(index = field.selectedIndex) {
      openSelectControl?.close();
      setColorOptionsOpen(false);
      openSelectControl = { control, close, options };
      options.hidden = false;
      positionOptions(control, options);
      toggle.setAttribute('aria-expanded', 'true');
      focusOption(index);
    }

    function choose(index) {
      const nextIndex = field === materialFilter && index === field.selectedIndex ? 0 : index;
      if (nextIndex !== field.selectedIndex) {
        field.selectedIndex = nextIndex;
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
      close();
      toggle.focus({ preventScroll: true });
    }

    toggle.addEventListener('click', () => options.hidden ? open() : close());
    toggle.addEventListener('keydown', (event) => {
      const { key } = event;
      const navigationKeys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
      if (navigationKeys.includes(key)) {
        event.preventDefault();
        if (key === 'Home' || key === 'End') {
          const index = key === 'Home' ? 0 : items.length - 1;
          if (options.hidden) open(index);
          else focusOption(index);
        } else if (options.hidden) open();
        else focusOption(activeIndex + (key === 'ArrowDown' ? 1 : -1));
      } else if (!options.hidden && ['Enter', ' ', 'Escape'].includes(key)) {
        event.preventDefault();
        if (key === 'Escape') close();
        else choose(activeIndex);
      } else if (key === 'Tab') close();
    });
    field.addEventListener('change', sync);
    sync();
    return sync;
  }

  function setColorOptionsOpen(open) {
    if (open) openSelectControl?.close();
    colorToggle.setAttribute('aria-expanded', String(open));
    colorOptions.hidden = !open;
    if (open) positionOptions(colorFilter, colorOptions);
  }

  function syncColorFilter() {
    const hasSelection = selectedColors.size !== 0;
    colorTags.hidden = !hasSelection;
    colorPlaceholder.hidden = hasSelection;
    colorToggle.setAttribute('aria-label', hasSelection
      ? `Цвет: ${Array.from(selectedColors, (color) => colors[color]).join(', ')}`
      : 'Цвет: любой');
    colorTags.innerHTML = Array.from(selectedColors, (color) => `<button class="color-tag" type="button"
      data-remove-color="${color}" aria-label="${colors[color]}: убрать из выбранных цветов">${colors[color]}${icon('x')}</button>`).join('');
    for (const input of colorOptions.querySelectorAll('input')) {
      input.checked = selectedColors.has(input.value);
    }
    if (!colorOptions.hidden) positionOptions(colorFilter, colorOptions);
  }

  function setColorSelected(color, checked) {
    if (checked) selectedColors.add(color);
    else selectedColors.delete(color);
    syncColorFilter();
    renderCatalog();
  }

  function syncHeaderCart(count) {
    get('cart-count').textContent = count;
    cartLink.setAttribute('aria-label', count ? `Корзина, ${itemCount(count)}` : 'Корзина, пуста');
  }

  function syncCartIndicators(focusControl = null, focusAction = 'increase') {
    syncHeaderCart(cartQuantity());
    document.querySelectorAll('[data-cart-control]').forEach((control) => {
      const product = byId.get(Number(control.dataset.cartControl));
      control.innerHTML = cartControl(product);
    });
    const focusTarget = focusControl?.querySelector(`[data-quantity-action="${focusAction}"]`)
      ?? focusControl?.querySelector('[data-add]');
    focusTarget?.focus();
  }

  function renderCatalog() {
    const query = searchTokens(search.value);
    const [from, to] = priceValues();
    const selected = products.filter((product) => {
      if (activeCategory !== 'all' && product.category !== activeCategory) return false;
      if (availableOnly.checked && !product.available) return false;
      if (selectedColors.size && !selectedColors.has(product.color)) return false;
      if (materialFilter.value && materialFilter.value !== product.material) return false;
      if (sizeFilter.value && sizeFilter.valueAsNumber !== product.size) return false;
      if (volumeFilter.value && volumeFilter.valueAsNumber !== product.volumeL) return false;
      if (product.price < from || product.price > to) return false;
      return productMatchesQuery(product, query);
    });

    if (sort.value === 'price-asc') selected.sort((a, b) => a.price - b.price);
    if (sort.value === 'price-desc') selected.sort((a, b) => b.price - a.price);
    if (sort.value === 'newest') selected.sort((a, b) => b.id - a.id);

    catalog.innerHTML = selected.map(card).join('');
    catalog.hidden = selected.length === 0;
    get('catalog-count').textContent = itemCount(selected.length);
    get('catalog-empty').hidden = selected.length !== 0;
    syncCartIndicators();
  }

  function setCategory(category) {
    activeCategory = category;
    categoryList.querySelectorAll('[data-category]').forEach((button) => {
      const selected = button.dataset.category === category;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('is-active', selected);
    });
    renderCatalog();
  }

  function resetFilters() {
    search.value = '';
    sort.value = 'featured';
    materialFilter.value = '';
    sizeFilter.value = '';
    volumeFilter.value = '';
    availableOnly.checked = false;
    resetPriceRange();
    selectControls.forEach((sync) => sync());
    openSelectControl?.close();
    selectedColors.clear();
    syncColorFilter();
    setColorOptionsOpen(false);
    setCategory('all');
    search.focus();
  }

  const reviewDateFormat = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
  function detailImageAlt(model, product, view) {
    const label = `${detailProductName(model, product)}, цвет: ${productColorName(product).toLowerCase()}`;
    return view ? `${label}, ${view}` : label;
  }

  function productPhotos(product) {
    if (product.photos?.length) return product.photos.map(src => ({ src }));
    if (product.category !== 'vases' || !scaleCutoutBounds[product.id]) return [{ src: imagePath(product.id) }];
    return [
      { src: `assets/product-${product.id}-cutout.webp`, view: 'вид спереди' },
      { src: `assets/product-${product.id}-angle.webp`, view: 'вид сверху под углом' },
    ];
  }

  function applyProductPalette(product) {
    const { tone, stage } = detailPalettes[product.color];
    site.style.setProperty('--detail-tone', tone);
    site.style.setProperty('--detail-stage', stage);
  }

  function colorPicker(model, product) {
    const variants = colorVariants.get(model.id);
    if (!variants) return '';
    const options = [model, ...variants.map(({ id }) => byId.get(id))];
    if (new Set(options.map(option => option.color)).size !== options.length || options.some(option => option.variantLabel)) {
      const optionLabel = (option) => [productColorName(option), option.variantLabel || `${option.size} см`,
        !option.variantLabel && option.volumeL != null ? productVolume(option) : ''].filter(Boolean).join(' · ');
      const labels = options.map(optionLabel);
      return `<label class="detail-variants detail-variant-select">Вариант товара
        <select name="product-variant">${options.map((option, index) => {
          const label = labels[index];
          const display = labels.indexOf(label) === labels.lastIndexOf(label) ? label : `${label} · ${siteCatalog.sku(option.id)}`;
          return `<option value="${option.id}"${option.id === product.id ? ' selected' : ''}>${htmlText(display)}</option>`;
        }).join('')}</select>
      </label>`;
    }
    return `<fieldset class="detail-variants">
      <legend>Цвет: <span data-selected-color>${productColorName(product)}</span></legend>
      <div class="detail-swatches">
        ${options.map((option) => `<label class="detail-swatch" title="${productColorName(option)}">
          <input class="sr-only" type="radio" name="product-color" value="${option.id}" aria-label="${productColorName(option)}"${option.id === product.id ? ' checked' : ''}>
          <span class="detail-swatch-dot" style="--swatch-color: ${detailPalettes[option.color].swatch ?? detailPalettes[option.color].stage}" aria-hidden="true"></span>
        </label>`).join('')}
      </div>
    </fieldset>`;
  }

  function scaleFigure({ src, alt, size, bounds, heightShare, heightLabel, widthLabel, neckLabel, neckShare, bottle = false }) {
    const [imageWidth, imageHeight] = size;
    const [left, top, width, height] = bounds ?? [0, 0, imageWidth, imageHeight];
    return `<figure class="detail-scale-item${bounds ? '' : ' is-framed-photo'}${bottle ? ' is-bottle' : ''}">
      <div class="detail-scale-drawing" style="--height-share: ${heightShare}; --object-ratio: ${width} / ${height}">
        <div class="detail-scale-object">
          <img src="${src}" alt="${htmlText(alt)}" loading="lazy" decoding="async" style="
            --image-width: ${imageWidth / width * 100}%; --image-height: ${imageHeight / height * 100}%;
            --image-left: ${-left / width * 100}%; --image-top: ${-top / height * 100}%">
        </div>
        <div class="detail-scale-measure is-height"><span>${heightLabel}</span></div>
        ${neckLabel ? `<div class="detail-scale-measure is-neck" style="--measure-width: ${neckShare}%" role="img" aria-label="Внутренний диаметр горлышка ${neckLabel}"><span>Ø ${neckLabel}</span></div>` : ''}
        ${widthLabel ? `<div class="detail-scale-measure is-width" role="img" aria-label="Ширина ${widthLabel}"><span>${widthLabel}</span></div>` : ''}
      </div>
      ${bottle ? '<figcaption>Бутылка 0,5 л</figcaption>' : ''}
    </figure>`;
  }

  function productScaleContent(product) {
    const cutout = product.category === 'vases' && !product.photos?.length ? scaleCutoutBounds[product.id] : null;
    const maxHeight = Math.max(product.size, scaleBottle.height);
    const centimeters = (value) => `${volumeFormat.format(value)} см`;
    const heightLabel = centimeters(product.size);
    const modelId = product.modelId ?? product.id;
    const [heading, description, use] = (product.category === 'vases' && scaleVaseCopy[modelId])
      || scaleCategoryCopy[product.category] || ['Размеры вазы', 'Высота товара указана на схеме.', 'Подберите место для вазы по её высоте.'];
    const width = cutout ? product.size * cutout[2] / cutout[3] : 0;
    const vaseWidth = width ? `≈ ${centimeters(Math.round(width))}` : '';
    const opening = cutout ? scaleVaseOpenings[product.id] ?? scaleVaseOpenings[modelId] : null;
    return `
      <div class="detail-scale-copy">
        <p class="detail-scale-kicker">Материал и размеры</p>
        <h2 class="detail-section-title" id="product-scale-title">${heading}</h2>
        <p class="detail-scale-description">${description}</p>
        <div class="detail-scale-use"><h3>Как разместить</h3><p>${use}</p></div>
        ${cutout ? '' : '<p class="detail-scale-estimate">Высота рамки соответствует высоте товара в этом сравнении.</p>'}
      </div>
      <div class="detail-scale-visual">
        <div class="detail-scale-stage">
          ${scaleFigure({
            src: productPhotos(product)[0].src,
            alt: productLabel(product),
            size: [900, 900],
            bounds: cutout,
            heightShare: product.size / maxHeight,
            heightLabel,
            widthLabel: vaseWidth,
            neckLabel: opening ? `≈ ${centimeters(opening)}` : '',
            neckShare: opening ? opening / width * 100 : 0,
          })}
          ${scaleFigure({
            ...scaleBottle,
            alt: '',
            bottle: true,
            heightShare: scaleBottle.height / maxHeight,
            heightLabel: `≈ ${centimeters(scaleBottle.height)}`,
          })}
        </div>
      </div>`;
  }

  function fullSpecifications(product) {
    const source = { ...ozonSpecifications[product.id], ...product.siteSpecifications };
    const sku = source.sku ?? `ELTON-${String(product.id).padStart(3, '0')}`;
    const renderRows = (rows) => rows.filter(([, value]) => value != null)
      .map(([label, value]) => `<div><dt>${htmlText(label)}</dt><dd>${htmlText(value)}</dd></div>`).join('');
    return `
      <dl>
        <div><dt>${source.sku ? 'Артикул' : 'Демо-артикул'}</dt>
          <dd><button class="detail-copy-sku" type="button" aria-label="Скопировать артикул ${sku}">
            <span>${sku}</span>${icon('copy')}
          </button></dd>
        </div>
        ${renderRows([
          ['Тип', productTypes[product.category]],
          ['Сорт цветов', source?.flower],
          ['Страна-изготовитель', source?.country],
          ['Вид растений', source?.plantType],
          ['Материал', detailMaterial(product)],
        ])}
      </dl>
      <dl>
        ${renderRows([
          ['Высота, см', product.size],
          ['Цвет', productColorName(product)],
          ['Вес товара, г', source?.weight],
          ['Единиц в одном товаре', source?.units],
          ['Гарантия', source?.warranty],
          ['Вид выпуска товара', source?.production],
          ['Размещение вазы', source?.placement],
          ['Объём', product.volumeL == null ? undefined : productVolume(product)],
          ...(product.customSpecifications ?? []).map(({ name, value }) => [name, value]),
        ])}
      </dl>`;
  }

  function reviewStars(rating) {
    const stars = ratingStarIcon.repeat(5);
    return `<span class="detail-review-stars" aria-hidden="true">
      <span>${stars}</span>
      <span class="detail-review-stars-fill" style="--stars-unfilled: ${(5 - rating) * 20}%">${stars}</span>
    </span>`;
  }

  function reviewDistribution(reviews) {
    return [5, 4, 3, 2, 1].map((score) => {
      const count = reviews.filter((review) => review.rating === score).length;
      const share = reviews.length ? count / reviews.length * 100 : 0;
      const label = score === 1 ? 'звезда' : score === 5 ? 'звёзд' : 'звезды';
      return `<div>
        <dt>${score} ${label}</dt>
        <dd><span class="detail-review-bar" aria-hidden="true"><span style="inline-size: ${share}%"></span></span>${count}</dd>
      </div>`;
    }).join('');
  }

  function reviewPhotoLinks(review) {
    return (review.photos ?? []).map((file, index) => {
      const caption = `Иллюстрация к отзыву · ${review.author}`;
      return `<li><a href="assets/${file}" target="_blank" rel="noopener" data-review-photo="${caption}" aria-label="Открыть фото ${index + 1} к отзыву (${review.author})">
        <img src="assets/${file}" alt="" loading="lazy" decoding="async">
      </a></li>`;
    }).join('');
  }

  function reviewArticle(review) {
    const photos = reviewPhotoLinks(review);
    return `<article class="detail-review">
      <span class="detail-review-initial" aria-hidden="true">${review.author[0]}</span>
      <div class="detail-review-copy">
        <header class="detail-review-header">
          <h3>${review.author}</h3>
          <div class="detail-review-meta">
            <time datetime="${review.date}">${reviewDateFormat.format(new Date(`${review.date}T12:00:00`))}</time>
            ${reviewStars(review.rating)}
            <span class="sr-only">${review.rating} из 5</span>
          </div>
        </header>
        <p>${review.text}</p>
        ${photos ? `<ul class="detail-review-photos" aria-label="Фото к отзыву" role="list">${photos}</ul>` : ''}
      </div>
    </article>`;
  }

  function reviewSection(model, reviews) {
    const rating = model.rating.toLocaleString('ru-RU', { minimumFractionDigits: 1 });
    const hasVariants = colorVariants.has(model.id);
    return `<section class="detail-reviews frame" id="product-reviews" aria-labelledby="product-reviews-title">
      <div class="detail-reviews-heading">
        <h2 class="detail-section-title" id="product-reviews-title" tabindex="-1">Отзывы о товаре</h2>
      </div>
      <div class="detail-reviews-layout">
        <aside class="detail-reviews-summary" aria-labelledby="detail-reviews-summary-title">
          <h3 id="detail-reviews-summary-title">Рейтинг товара</h3>
          <div class="detail-reviews-score">
            ${reviewStars(model.rating)}
            <p><strong>${rating}</strong> из 5</p>
          </div>
          <p class="detail-reviews-count">${reviewCount(model.reviewCount)}</p>
          <h4>Оценки в этих отзывах</h4>
          <dl class="detail-review-distribution"></dl>
        </aside>
        <div class="detail-review-feed">
          <div class="detail-review-toolbar">
            ${hasVariants ? `<div class="detail-review-filter" role="group" aria-label="Фильтр отзывов">
              <button type="button" aria-pressed="true" data-review-filter="all">Все отзывы</button>
              <button type="button" aria-pressed="false" data-review-filter="variant">Этот вариант товара</button>
            </div>` : ''}
            <ul class="detail-review-gallery" aria-label="Фото к отзывам" role="list" hidden></ul>
            ${reviews.length > 1 ? `<div class="detail-review-order" role="group" aria-label="Сортировка отзывов">
              <span aria-hidden="true">Показать сначала</span>
              <button type="button" aria-pressed="true" data-review-sort="date">Новые</button>
              <button type="button" aria-pressed="false" data-review-sort="rating">С высокой оценкой</button>
            </div>` : ''}
          </div>
          <p class="sr-only" role="status" data-review-status></p>
          <div class="detail-review-list"></div>
        </div>
      </div>
      <dialog class="detail-review-photo-dialog" aria-label="Фото к отзыву">
        <form method="dialog"><button type="submit" aria-label="Закрыть фото">${icon('x')}</button></form>
        <figure><img alt=""><figcaption></figcaption></figure>
      </dialog>
    </section>`;
  }

  function setupProductReviews(model, reviews, product) {
    const section = get('product-reviews');
    const gallery = section.querySelector('.detail-review-gallery');
    const list = section.querySelector('.detail-review-list');
    const status = section.querySelector('[data-review-status]');
    const toolbar = section.querySelector('.detail-review-toolbar');
    const variantButton = section.querySelector('[data-review-filter="variant"]');
    const distribution = section.querySelector('.detail-review-distribution');
    const dialog = section.querySelector('dialog');
    let variantId = product.id;
    let filter = 'all';
    let sort = 'date';

    function render() {
      const variantReviews = reviews.filter((review) => (review.variantId ?? model.id) === variantId);
      if (variantButton) variantButton.textContent = `Этот вариант товара (${variantReviews.length})`;
      const filtered = filter === 'variant' ? variantReviews : reviews;
      const visibleReviews = [...filtered].sort((a, b) => {
        const byDate = b.date.localeCompare(a.date);
        return sort === 'rating' ? b.rating - a.rating || byDate : byDate;
      });
      const photos = visibleReviews.map(reviewPhotoLinks).join('');
      gallery.innerHTML = photos;
      gallery.hidden = !photos;
      toolbar.hidden = !variantButton && !photos && reviews.length < 2;
      list.innerHTML = visibleReviews.map(reviewArticle).join('')
        || '<p class="detail-review-empty">Для этого варианта пока нет отзывов.</p>';
      distribution.innerHTML = reviewDistribution(visibleReviews);
    }

    section.addEventListener('click', (event) => {
      const button = event.target.closest('[data-review-filter], [data-review-sort]');
      if (button) {
        if (button.getAttribute('aria-pressed') === 'true') return;
        if (button.dataset.reviewFilter) filter = button.dataset.reviewFilter;
        else sort = button.dataset.reviewSort;
        const group = button.parentElement;
        group.querySelector('[aria-pressed="true"]').setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        render();
        status.textContent = `Показано ${reviewCount(list.querySelectorAll('article').length)}`;
        return;
      }

      const link = event.target.closest('[data-review-photo]');
      if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !dialog.showModal) return;
      event.preventDefault();
      dialog.querySelector('img').src = link.href;
      dialog.querySelector('figcaption').textContent = link.dataset.reviewPhoto;
      dialog.showModal();
    });

    render();
    return (variant) => {
      variantId = variant.id;
      render();
    };
  }

  function productBundle(product, bundle) {
    if (!bundle) return '';
    const partner = byId.get(bundle.productId);
    const photos = bundle.photos.length ? bundle.photos : [siteCatalog.cover(partner)];
    const photoAlt = bundle.photos.length ? `${productLabel(product)} и ${productLabel(partner)}` : productLabel(partner);
    const title = bundle.isDefault ? 'Ваза с белыми розами' : 'Дополните покупку';
    const partnerLink = `<a class="detail-bundle-flower" href="#product/${partner.id}">${htmlText(bundle.isDefault ? 'белые розы' : productLabel(partner))}</a>`;
    const description = bundle.isDefault
      ? `Поставьте три ${partnerLink} в вазу «Рельеф». Небольшой букет украсит комод, полку или прикроватную тумбу.`
      : `К этому товару подойдёт ${partnerLink}.`;
    return `<section class="detail-bundle" aria-labelledby="product-bundle-title">
      <div class="detail-bundle-layout frame">
        <figure class="detail-bundle-media">
          <img class="detail-bundle-image" src="${htmlText(photos[0])}" alt="${htmlText(photoAlt)}" width="1000" height="1000" loading="lazy" decoding="async">
          ${photos.length > 1 ? `<div class="detail-bundle-thumbnails" role="group" aria-label="Фотографии комплекта">
            ${photos.map((src, index) => `<button type="button" data-bundle-photo="${index}" aria-label="Фото комплекта ${index + 1}" aria-pressed="${index === 0}"><img src="${htmlText(src)}" alt="" width="56" height="56" loading="lazy"></button>`).join('')}
          </div>` : ''}
        </figure>
        <div class="detail-bundle-copy">
          <h2 class="detail-section-title" id="product-bundle-title">${title}</h2>
          <p class="detail-bundle-description">${description}</p>
          ${bundle.isDefault ? `<div class="detail-bundle-care">
            <h3>Уход после получения</h3>
            <p>После распаковки протрите вазу мягкой влажной салфеткой, чтобы убрать пыль.</p>
          </div>` : ''}
          <div class="detail-bundle-actions">
            <button type="button" class="button button-dark" data-bundle-add${product.available && partner.available ? '' : ' disabled'}>${icon('plus')} Собрать комплект</button>
          </div>
        </div>
      </div>
    </section>`;
  }

  function detailSpecificationRows(product, showColor) {
    return [
      ...(showColor ? [['Цвет', productColorName(product)]] : []),
      ['Высота', `${product.size} см`],
      ...(product.volumeL == null ? [] : [['Объём', productVolume(product)]]),
      ['Материал', detailMaterial(product)],
    ].map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
  }

  function showProduct(product) {
    clearProductVideo();
    const model = byId.get(product.modelId ?? product.id);
    const reviews = demoReviews[model.id];
    const isVase = model.category === 'vases';
    let activeBundle = siteCatalog?.getBundle(product, byId);
    const variantPicker = colorPicker(model, product);
    let galleryProduct = product;
    let photos = productPhotos(product);
    let photoIndex = 0;
    function photoStatus() {
      const { view } = photos[photoIndex];
      return `Фото ${photoIndex + 1} из ${photos.length}${view ? `, ${view}` : ''}`;
    }
    document.title = `${productLabel(product)} — ELTON & DECOR`;
    applyProductPalette(product);
    productPage.innerHTML = `<div class="product-hero">
      <a class="product-back frame" href="#catalog">${icon('arrow-left')}<span>Вернуться в каталог</span></a>
      <div class="detail-layout frame">
        <div class="detail-media${isVase ? ' detail-media-cutout' : ''}">
          <div class="detail-photo-stage">
            ${isVase ? '<span class="detail-watermark" aria-hidden="true">ELTON</span>' : ''}
            <img class="detail-image" src="${photos[0].src}" alt="${htmlText(detailImageAlt(model, product, photos[0].view))}" decoding="async">
          </div>
          <div class="detail-gallery-controls" role="group" aria-label="Фотографии товара">
            <span class="detail-gallery-count" data-detail-gallery-count aria-hidden="true">1 / ${photos.length}</span>
            <button class="detail-gallery-arrow" type="button" data-detail-gallery-step="-1" aria-label="Предыдущая фотография"${photos.length > 1 ? '' : ' hidden'}>${icon('down')}</button>
            <button class="detail-gallery-arrow" type="button" data-detail-gallery-step="1" aria-label="Следующая фотография"${photos.length > 1 ? '' : ' hidden'}>${icon('down')}</button>
            <span class="sr-only" data-detail-gallery-status role="status">${photoStatus()}</span>
          </div>
        </div>
        <div class="detail-copy">
          <div class="detail-heading">
            <div class="detail-heading-meta">
              <p class="detail-category">${categories[model.category]}</p>
              ${reviews?.length ? `<button type="button" class="product-feedback detail-rating" data-view-reviews aria-controls="product-reviews">${productFeedback(model)}</button>`
                : `<div class="product-feedback detail-rating">${productFeedback(model)}</div>`}
            </div>
            <h1 id="product-title" tabindex="-1">${htmlText(detailProductName(model, product))}</h1>
          </div>
          <div class="detail-price">${productPriceBlock(product)}</div>
          <section class="detail-intro" aria-labelledby="product-description-title">
            <h2 id="product-description-title">Описание товара</h2>
            <p class="detail-description">${htmlText(detailProductDescription(model, product))}</p>
          </section>
          <section class="detail-specifications" aria-labelledby="product-specifications-title">
            <h2 id="product-specifications-title">Характеристики</h2>
            <div class="detail-options">
              ${variantPicker}
              <dl class="detail-specs">
                ${detailSpecificationRows(product, !variantPicker)}
              </dl>
            </div>
          </section>
          <div class="detail-actions">${detailActions(product)}</div>
        </div>
      </div>
    </div>
      <section class="detail-product-video frame" aria-labelledby="product-video-title" hidden>
        <h2 class="detail-section-title" id="product-video-title">Видео товара</h2>
        <video controls playsinline preload="metadata" aria-labelledby="product-video-title"></video>
      </section>
      <section class="detail-scale" aria-labelledby="product-scale-title">
        ${isVase ? '<span class="detail-watermark detail-scale-watermark" aria-hidden="true">DECOR</span>' : ''}
        <div class="detail-scale-layout frame">${productScaleContent(product)}</div>
      </section>
      <div data-product-bundle>${productBundle(product, activeBundle)}</div>
      <section class="detail-product-specs frame" aria-labelledby="product-full-specifications-title">
        <h2 class="detail-section-title" id="product-full-specifications-title">Характеристики</h2>
        <div class="detail-product-specs-grid">${fullSpecifications(product)}</div>
      </section>
      ${reviews?.length ? reviewSection(model, reviews) : ''}`;

    if (productRecommendations) {
      productPage.querySelector('.detail-product-specs').after(productRecommendations);
      if (renderProductRecommendations) renderProductRecommendations(model.id);
      else renderProductRecommendations = setupRecommendations(productRecommendations, model.id);
    }

    const updateReviewVariant = reviews?.length ? setupProductReviews(model, reviews, product) : null;
    const scaleLayout = productPage.querySelector('.detail-scale-layout');
    const bundlePanel = productPage.querySelector('[data-product-bundle]');
    bundlePanel.addEventListener('click', (event) => {
      if (!activeBundle) return;
      const thumbnail = event.target.closest('[data-bundle-photo]');
      if (thumbnail) {
        bundlePanel.querySelector('.detail-bundle-image').src = activeBundle.photos[Number(thumbnail.dataset.bundlePhoto)];
        for (const item of bundlePanel.querySelectorAll('[data-bundle-photo]')) {
          item.setAttribute('aria-pressed', String(item === thumbnail));
        }
        return;
      }
      if (!event.target.closest('[data-bundle-add]:not(:disabled)')) return;
      for (const id of [galleryProduct.id, activeBundle.productId]) {
        if (!cart.has(id)) cart.set(id, 1);
        selectedCartItems.add(id);
      }
      saveCartState();
      syncCartIndicators();
      announcement.textContent = 'Товары комплекта в корзине';
      window.location.hash = 'cart';
    });
    const video = productPage.querySelector('.detail-product-video video');
    let videoUrl;
    let videoRevision = 0;
    clearProductVideo = () => {
      videoRevision += 1;
      video.parentElement.hidden = true;
      if (!videoUrl) return;
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(videoUrl);
      videoUrl = undefined;
    };
    async function updateProductVideo(currentProduct) {
      clearProductVideo();
      if (!currentProduct.videoId) return;
      const revision = videoRevision;
      const file = await siteCatalog.loadVideo(currentProduct.videoId);
      if (!file || revision !== videoRevision || !video.isConnected) return;
      videoUrl = URL.createObjectURL(file);
      video.src = videoUrl;
      video.parentElement.hidden = false;
    }
    updateProductVideo(product);
    const fullSpecGrid = productPage.querySelector('.detail-product-specs-grid');
    fullSpecGrid.addEventListener('click', async (event) => {
      const skuButton = event.target.closest('.detail-copy-sku');
      if (!skuButton) return;
      const sku = skuButton.firstElementChild;
      try {
        await navigator.clipboard.writeText(sku.textContent);
        announcement.textContent = 'Артикул скопирован';
        skuButton.querySelector('use').setAttribute('href', '#icon-check');
      } catch {
        const range = document.createRange();
        range.selectNodeContents(sku);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        announcement.textContent = 'Артикул выделен для копирования';
      }
    });
    const image = productPage.querySelector('.detail-image');
    const galleryControls = productPage.querySelector('.detail-gallery-controls');
    const galleryCount = galleryControls.querySelector('[data-detail-gallery-count]');
    const galleryStatus = galleryControls.querySelector('[data-detail-gallery-status]');
    const galleryArrows = galleryControls.querySelectorAll('[data-detail-gallery-step]');

    function updatePhoto() {
      const photo = photos[photoIndex];
      image.src = photo.src;
      image.alt = detailImageAlt(model, galleryProduct, photo.view);
      galleryCount.textContent = `${photoIndex + 1} / ${photos.length}`;
      galleryStatus.textContent = photoStatus();
      galleryArrows.forEach(arrow => { arrow.hidden = photos.length < 2; });
    }

    galleryControls.addEventListener('click', (event) => {
      const arrow = event.target.closest('[data-detail-gallery-step]');
      if (!arrow) return;
      photoIndex = (photoIndex + Number(arrow.dataset.detailGalleryStep) + photos.length) % photos.length;
      updatePhoto();
    });

    productPage.querySelector('.detail-variants')?.addEventListener('change', (event) => {
      const variant = byId.get(Number(event.target.value));
      if (!variant) return;
      activeProductId = variant.id;
      window.history.replaceState(window.history.state, '', `#product/${variant.id}`);
      document.title = `${productLabel(variant)} — ELTON & DECOR`;
      applyProductPalette(variant);

      galleryProduct = variant;
      photos = productPhotos(variant);
      photoIndex = 0;
      updatePhoto();
      const selectedColor = productPage.querySelector('[data-selected-color]');
      if (selectedColor) selectedColor.textContent = productColorName(variant);
      productPage.querySelector('#product-title').textContent = detailProductName(model, variant);
      productPage.querySelector('.detail-description').textContent = detailProductDescription(model, variant);
      productPage.querySelector('.detail-specs').innerHTML = detailSpecificationRows(variant, false);
      scaleLayout.innerHTML = productScaleContent(variant);
      activeBundle = siteCatalog?.getBundle(variant, byId);
      bundlePanel.innerHTML = productBundle(variant, activeBundle);
      updateProductVideo(variant);
      fullSpecGrid.innerHTML = fullSpecifications(variant);
      productPage.querySelector('.detail-price').innerHTML = productPriceBlock(variant);
      productPage.querySelector('.detail-actions').innerHTML = detailActions(variant);
      updateReviewVariant?.(variant);
    });

    productPage.querySelector('[data-view-reviews]')?.addEventListener('click', () => {
      get('product-reviews-title').focus({ preventScroll: true });
      get('product-reviews').scrollIntoView({ block: 'start' });
    });
  }

  function syncStoreRoute() {
    if (window.location.hash === '#buyers') {
      window.location.replace('buyers.html');
      return;
    }

    const isCheckout = window.location.hash === '#checkout';
    if (isCheckout || window.location.hash === '#cart') {
      const currentPage = isCheckout ? checkoutPage : cartPage;
      if (!currentPage.hidden) return;

      const session = isCheckout ? window.demoAccount.read() : null;
      if (isCheckout && selectedCartItems.size && !session) {
        window.location.replace('login.html?next=checkout');
        return;
      }

      activeProductId = null;
      clearProductVideo();
      productReturnState = null;
      pendingProductReturnState = null;
      site.classList.remove('is-product-page');
      site.classList.add('is-cart-page');
      productPage.hidden = true;
      catalogSection.hidden = true;
      aboutSection.hidden = true;
      cartPage.hidden = isCheckout;
      checkoutPage.hidden = !isCheckout;
      catalogLink.removeAttribute('aria-current');
      cartLink.setAttribute('aria-current', isCheckout ? 'location' : 'page');
      skipLink.href = isCheckout ? '#checkout' : '#cart';
      skipLink.textContent = isCheckout ? 'Перейти к оформлению' : 'Перейти к корзине';
      setSearchSuggestionsOpen(false);
      if (isCheckout) {
        checkoutForm.reset();
        get('checkout-name').value = session?.name ?? '';
        get('checkout-email').value = session?.email ?? '';
        get('checkout-phone').value = session?.phone ?? '';
        get('checkout-success').hidden = true;
        get('checkout-update').hidden = true;
        syncCheckoutDelivery();
        renderCheckout();
      } else {
        renderCart();
      }
      document.title = `${isCheckout ? 'Оформление заказа' : 'Корзина'} — ELTON & DECOR`;
      window.scrollTo({ top: 0, behavior: 'auto' });
      if (isCheckout) {
        requestAnimationFrame(() => {
          if (!checkoutPage.hidden) get('checkout-title').focus({ preventScroll: true });
        });
      } else {
        get('cart-title').focus({ preventScroll: true });
      }
      return;
    }

    const wasCart = !cartPage.hidden || !checkoutPage.hidden;
    if (wasCart) {
      cartPage.hidden = true;
      checkoutPage.hidden = true;
      site.classList.remove('is-cart-page');
      cartLink.removeAttribute('aria-current');
      catalogLink.setAttribute('aria-current', 'location');
      skipLink.href = '#catalog';
      skipLink.textContent = 'Перейти к каталогу';
    }

    const match = window.location.hash.match(/^#product\/(\d+)$/);
    const product = match ? byId.get(Number(match[1])) : null;
    if (match && !product) {
      const fallback = new URL(window.location.href);
      fallback.hash = 'catalog';
      window.history.replaceState(null, '', fallback);
    }
    if (product) {
      if (activeProductId === product.id && !productPage.hidden) return;

      if (activeProductId === null) {
        productReturnState = pendingProductReturnState;
      }
      pendingProductReturnState = null;
      activeProductId = product.id;
      site.classList.add('is-product-page');
      catalogSection.hidden = true;
      aboutSection.hidden = true;
      productPage.hidden = false;
      if (searchSuggestions && !searchSuggestions.hidden) setSearchSuggestionsOpen(false);
      showProduct(product);
      window.scrollTo({ top: 0, behavior: 'auto' });
      productPage.querySelector('#product-title').focus({ preventScroll: true });
      return;
    }

    const categoryTarget = window.location.hash.startsWith('#category-')
      ? get(window.location.hash.slice(1))
      : null;
    if (categoryTarget?.matches('[data-category]') && categoryTarget.dataset.category !== activeCategory) {
      setCategory(categoryTarget.dataset.category);
    }

    if (activeProductId === null && !wasCart) return;
    activeProductId = null;
    clearProductVideo();
    site.classList.remove('is-product-page');
    productPage.hidden = true;
    catalogSection.hidden = false;
    aboutSection.hidden = false;
    document.title = baseDocumentTitle;

    const hashTargetId = decodeURIComponent(window.location.hash.slice(1));
    const hashTarget = hashTargetId ? get(hashTargetId) : null;
    const restoreCatalog = (!hashTargetId || hashTargetId === 'catalog') && productReturnState;
    const returnState = restoreCatalog ? productReturnState : null;
    productReturnState = null;

    requestAnimationFrame(() => {
      if (returnState) {
        window.scrollTo({ top: returnState.scrollY, behavior: 'auto' });
        if (returnState.focusElement?.isConnected) returnState.focusElement.focus({ preventScroll: true });
      } else if (hashTarget?.isConnected) {
        hashTarget.scrollIntoView({ block: 'start' });
      }
    });
  }

  function cartRow([id, quantity]) {
    const product = byId.get(id);
    const label = htmlText(productLabel(product));
    return `<li class="cart-item" data-cart-item="${id}">
      <label class="cart-item-select"><input type="checkbox" data-cart-select="${id}"${selectedCartItems.has(id) ? ' checked' : ''}><span class="sr-only">Выбрать ${label} для заказа</span></label>
      <img src="${imagePath(id)}" alt="">
      <div class="cart-item-copy">
        <h3><a href="#product/${id}">${htmlText(product.name)}</a></h3>
        <span class="product-meta">${itemMeta(product)}</span>
      </div>
      <div class="cart-quantity" role="group" aria-label="Количество товара ${label}">
        <button type="button" data-cart-action="decrease" aria-label="Уменьшить количество: ${label}">${icon('minus')}</button>
        <span>${quantity}</span>
        <button type="button" data-cart-action="increase" aria-label="Увеличить количество: ${label}">${icon('plus')}</button>
      </div>
      <div class="cart-line-price">
        <strong>${productPrice(product.price * quantity)}</strong>
        ${product.oldPrice > product.price ? `<s class="product-old-price">${productPrice(product.oldPrice * quantity)}</s>` : ''}
      </div>
      <button class="cart-remove" type="button" data-cart-action="remove" aria-label="Убрать из корзины: ${label}">${icon('trash')}</button>
    </li>`;
  }

  function selectedCartRows() {
    return [...cart].filter(([id]) => selectedCartItems.has(id));
  }

  function cartTotals(rows) {
    return rows.reduce((totals, [id, quantity]) => {
      const product = byId.get(id);
      totals.quantity += quantity;
      totals.total += product.price * quantity;
      totals.beforeDiscount += Math.max(product.price, product.oldPrice) * quantity;
      return totals;
    }, { quantity: 0, total: 0, beforeDiscount: 0 });
  }

  function cartTotalsMarkup({ quantity, total, beforeDiscount }, checkout = false) {
    return `
      <div><dt>Выбрано товаров</dt><dd>${itemCount(quantity)}</dd></div>
      <div><dt>Товары</dt><dd>${productPrice(beforeDiscount)}</dd></div>
      <div class="cart-discount"><dt>Скидка</dt><dd>−${productPrice(beforeDiscount - total)}</dd></div>
      ${checkout ? `<div><dt>Доставка</dt><dd>${productPrice(0)}</dd></div>` : ''}
      <div class="cart-total"><dt>Итого за товары</dt><dd>${productPrice(total)}</dd></div>`;
  }

  function renderCart() {
    const rows = [...cart.entries()];
    if (!rows.length) {
      cartContent.innerHTML = `<div class="cart-empty">
        <span class="cart-empty-icon">${icon('bag')}</span>
        <h2>Корзина пуста</h2>
        <p>Выберите вазу, цветы или другой декор для дома в каталоге.</p>
        <a class="button button-dark" href="#catalog" data-cart-browse>Перейти в каталог ${icon('arrow-right')}</a>
      </div>`;
      return;
    }

    const selectedRows = selectedCartRows();
    cartContent.innerHTML = `<div class="cart-layout">
      <section class="cart-items-section" aria-label="Товары в корзине">
        <div class="cart-selection-toolbar">
          <label><input type="checkbox" data-cart-select-all${selectedRows.length === rows.length ? ' checked' : ''}>Выбрать все</label>
          <button class="cart-remove-selected" type="button" aria-label="Удалить выбранные товары" data-cart-remove-selected${selectedRows.length ? '' : ' disabled'}>${icon('trash')}</button>
        </div>
        <ul class="cart-items">${rows.map(cartRow).join('')}</ul>
      </section>
      <section class="cart-summary" aria-labelledby="cart-summary-title">
        <h2 id="cart-summary-title">Сумма заказа</h2>
        <dl>${cartTotalsMarkup(cartTotals(selectedRows))}</dl>
        <a class="button button-dark${selectedRows.length ? '' : ' is-disabled'}" href="${selectedRows.length ? '#checkout' : '#cart'}"${selectedRows.length ? '' : ' aria-disabled="true" tabindex="-1"'}>Перейти к оформлению ${icon('arrow-right')}</a>
      </section>
    </div>`;
  }

  function renderCheckout() {
    const rows = selectedCartRows();
    get('checkout-empty').hidden = rows.length > 0;
    checkoutForm.hidden = rows.length === 0;
    get('checkout-items').innerHTML = rows.map(([id, quantity]) => {
      const product = byId.get(id);
      return `<li>
        <img src="${imagePath(id)}" alt="">
        <div>
          <a href="#product/${id}" target="_blank" rel="noopener" aria-description="Откроется в новой вкладке">${htmlText(product.name)}</a>
          <span>${itemMeta(product)} · ${quantity} шт.</span>
        </div>
        <b>${productPrice(product.price * quantity)}</b>
      </li>`;
    }).join('');
    get('checkout-totals').innerHTML = cartTotalsMarkup(cartTotals(rows), true);
  }

  function syncCheckoutDelivery() {
    const courierSelected = checkoutForm.elements.delivery.value === 'courier';
    const pickup = get('checkout-pickup');
    const courier = get('checkout-courier');
    pickup.hidden = pickup.disabled = courierSelected;
    courier.hidden = courier.disabled = !courierSelected;
    get('checkout-apartment').required = get('checkout-house-type').value === 'apartment';
  }

  function submitCheckout(event) {
    event.preventDefault();
    if (checkoutForm.hidden || checkoutPage.hidden) return;
    if (!window.demoAccount.read()) {
      window.location.replace('login.html?next=checkout');
      return;
    }

    const rows = selectedCartRows();
    const storedCart = loadCart(new Map(cart));
    const storedSelection = loadSelectedCartItems(storedCart, new Set(selectedCartItems));
    const selectionMatches = rows.length === storedSelection.size
      && rows.every(([id, quantity]) => storedSelection.has(id) && storedCart.get(id) === quantity);
    cart.clear();
    for (const [id, quantity] of storedCart) cart.set(id, quantity);
    selectedCartItems.clear();
    for (const id of storedSelection) {
      if (cart.has(id)) selectedCartItems.add(id);
    }

    if (!selectionMatches) {
      syncCartIndicators();
      renderCheckout();
      const notice = get('checkout-update');
      notice.hidden = checkoutForm.hidden;
      (notice.hidden ? get('checkout-title') : notice).focus();
      return;
    }

    const delivery = checkoutForm.elements.delivery.value === 'courier' ? 'курьером Ozon' : 'в пункте выдачи Ozon';
    const { total } = cartTotals(rows);
    for (const [id] of rows) {
      cart.delete(id);
      selectedCartItems.delete(id);
    }
    saveCartState();
    syncCartIndicators();
    checkoutForm.reset();
    checkoutForm.hidden = true;
    get('checkout-success-copy').textContent = `Сумма за товары ${productPrice(total)}. Получение ${delivery}.`;
    get('checkout-success').hidden = false;
    window.scrollTo({ top: 0, behavior: 'auto' });
    get('checkout-success-title').focus({ preventScroll: true });
  }

  function changeQuantity(product, quantity, button = null) {
    const rows = [...cart.keys()];
    const previousIndex = rows.indexOf(product.id);
    if (quantity > 0) {
      cart.set(product.id, quantity);
      if (!selectedCartItems.has(product.id) && quantity === 1) selectedCartItems.add(product.id);
    } else {
      cart.delete(product.id);
      selectedCartItems.delete(product.id);
    }
    saveCartState();
    const label = productLabel(product);
    const message = quantity ? `В корзине: ${label}, ${quantity} шт.` : `Товар убран из корзины: ${label}`;
    const focusControl = button?.closest('[data-cart-control]') ?? null;
    const focusAction = button?.dataset.quantityAction ?? 'increase';
    syncCartIndicators(focusControl, focusAction);

    if (cartPage && !cartPage.hidden) {
      renderCart();
      if (!focusControl) {
        const retained = cartContent.querySelector(`[data-cart-item="${product.id}"] [data-cart-action="${button?.dataset.cartAction}"]`);
        const nearest = cartContent.querySelectorAll('[data-cart-item]')[Math.min(previousIndex, cart.size - 1)];
        (retained ?? nearest?.querySelector('[data-cart-action]') ?? cartContent.querySelector('[data-cart-browse]'))?.focus();
      }
    }
    announcement.textContent = message;
  }

  function changeCardQuantity(button) {
    const isAdd = button.hasAttribute('data-add');
    const product = byId.get(Number(isAdd ? button.dataset.add : button.dataset.productId));
    if (!product?.available) return;
    const quantity = cart.get(product.id) ?? 0;
    const step = button.dataset.quantityAction === 'decrease' ? -1 : 1;
    changeQuantity(product, quantity + step, button);
  }

  function repositionOpenOptions() {
    if (openSelectControl) positionOptions(openSelectControl.control, openSelectControl.options);
    if (!colorOptions.hidden) positionOptions(colorFilter, colorOptions);
    if (searchSuggestions && !searchSuggestions.hidden) updateHeaderSearchPosition();
  }

  function setupRecommendations(section, excludedId) {
    const grid = section.querySelector('.recommendations-grid');
    const viewport = section.querySelector('.recommendations-viewport');
    const previous = section.querySelector('[data-recommendations-scroll="prev"]');
    const next = section.querySelector('[data-recommendations-scroll="next"]');
    const updateControls = () => {
      const maxScroll = viewport.scrollWidth - viewport.clientWidth;
      previous.disabled = viewport.scrollLeft <= 1;
      next.disabled = viewport.scrollLeft >= maxScroll - 1;
    };

    for (const button of [previous, next]) {
      button.addEventListener('click', () => {
        const firstCard = grid.firstElementChild;
        const gap = Number.parseFloat(getComputedStyle(grid).columnGap) || 0;
        const step = firstCard.getBoundingClientRect().width + gap;
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        viewport.scrollBy({ left: button === next ? step : -step, behavior: reduceMotion ? 'instant' : 'smooth' });
      });
    }

    viewport.addEventListener('scroll', updateControls, { passive: true });
    new ResizeObserver(updateControls).observe(viewport);

    function render(exclude) {
      grid.innerHTML = [2, 6, 8, 1, 3, 5, 7]
        .filter(id => id !== exclude && (exclude === undefined || byId.get(id)?.modelId !== exclude))
        .map((id, index) => card(byId.get(id), index)).join('');
      section.hidden = false;
      viewport.scrollTo({ left: 0, behavior: 'instant' });
      updateControls();
    }

    render(excludedId);
    return render;
  }

  function setupStoreGallery(dots) {
    const stage = get('store-editorial-stage');
    const image = stage.querySelector('.store-editorial-photo img');
    const caption = stage.querySelector('.store-editorial-caption');
    const buttons = [...dots.querySelectorAll('button[data-photo]')];

    for (const button of buttons) {
      button.addEventListener('click', () => {
        if (button.getAttribute('aria-pressed') === 'true') return;
        image.src = button.dataset.photo;
        image.alt = button.dataset.alt;
        caption.textContent = button.dataset.caption ?? button.getAttribute('aria-label');
        for (const dot of buttons) dot.setAttribute('aria-pressed', String(dot === button));
      });
    }

    dots.hidden = false;
  }

  function setupStoreReviews(section) {
    const list = get('store-reviews-list');
    list.innerHTML = [1, 2, 6].map((id) => {
      const product = byId.get(id);
      const [review] = demoReviews[id];
      const date = reviewDateFormat.format(new Date(`${review.date}T12:00:00`));
      return `<article class="store-review">
        <h3><a class="store-review-product" href="${catalogPath}#product/${id}">
          <img src="${imagePath(id)}" width="56" height="56" loading="lazy" decoding="async" alt="">
          <span>${htmlText(product.name)}</span>
        </a></h3>
        <p class="store-review-rating">${icon('star')} ${review.rating} из 5</p>
        <blockquote>${review.text}</blockquote>
        <p class="store-review-author"><strong>${review.author}</strong><time datetime="${review.date}">${date}</time></p>
      </article>`;
    }).join('');
    section.hidden = false;
  }

  function setupStoreQuiz(dialog) {
    const openButton = get('store-quiz-open');
    const form = get('store-quiz-form');
    const status = get('store-quiz-status');
    const results = get('store-quiz-results');
    const lightColors = new Set(['ivory', 'white', 'beige']);

    openButton.addEventListener('click', () => dialog.showModal());
    openButton.hidden = false;

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const answers = new FormData(form);
      const category = answers.get('category');
      const tone = answers.get('tone');
      const budget = answers.get('budget');
      const matches = products.filter((product) =>
        product.available
        && (category === 'all' || product.category === category)
        && (tone === 'all' || lightColors.has(product.color) === (tone === 'light'))
        && (budget === 'all' || product.price <= Number(budget))
      ).sort((first, second) => first.price - second.price).slice(0, 3);

      results.innerHTML = matches.map((product) => `
        <li>
          <a class="store-product" href="${catalogPath}#product/${product.id}">
            <img src="${imagePath(product.id)}" alt="" decoding="async">
            <span class="store-product-copy">
              <span class="store-product-name">${htmlText(product.name)}</span>
              <span class="store-product-price">${productPrice(product.price)}</span>
            </span>
          </a>
        </li>
      `).join('');
      results.hidden = matches.length === 0;
      status.textContent = matches.length
        ? 'Подходящие товары в наличии'
        : 'По этим ответам товаров в наличии нет. Попробуйте изменить оттенок, бюджет или тип товара.';
    });
  }

  setupHeaderSearch();
  const cartRecommendations = get('cart-recommendations');
  const productRecommendations = cartRecommendations?.cloneNode(true);
  if (productRecommendations) {
    productRecommendations.id = 'product-recommendations';
    productRecommendations.classList.add('frame');
    productRecommendations.setAttribute('aria-labelledby', 'product-recommendations-title');
    const heading = productRecommendations.querySelector('h2');
    heading.id = 'product-recommendations-title';
    heading.classList.add('detail-section-title');
  }
  if (cartRecommendations) setupRecommendations(cartRecommendations);
  if (!catalog) {
    const storeGallery = get('store-editorial-dots');
    if (storeGallery) setupStoreGallery(storeGallery);
    const storeQuiz = get('store-quiz');
    if (storeQuiz) setupStoreQuiz(storeQuiz);
    const storeReviews = get('store-reviews');
    if (storeReviews) setupStoreReviews(storeReviews);
    const storePicks = get('store-picks');
    if (storePicks) {
      setupRecommendations(storePicks);
      storePicks.addEventListener('click', (event) => {
        const button = event.target.closest('[data-add], [data-quantity-action]');
        if (button) changeCardQuantity(button);
      });
    }
    const accountRecommendations = get('account-recommendations');
    if (accountRecommendations && window.demoAccount?.read()) {
      setupRecommendations(accountRecommendations);
    }
    const syncTopbarShadow = () => topbar.classList.toggle('has-scroll-shadow', window.scrollY > topbarScrollThreshold);
    const syncPageCart = () => {
      const storedCart = loadCart();
      if (!storePicks) {
        syncHeaderCart(cartQuantity(storedCart));
        return;
      }
      cart.clear();
      for (const [id, quantity] of storedCart) cart.set(id, quantity);
      selectedCartItems.clear();
      for (const id of loadSelectedCartItems()) selectedCartItems.add(id);
      syncCartIndicators();
    };
    syncTopbarShadow();
    window.addEventListener('scroll', syncTopbarShadow, { passive: true });
    syncHeaderCart(cartQuantity());
    window.addEventListener('pageshow', () => {
      syncTopbarShadow();
      setSearchSuggestionsOpen(false);
      syncPageCart();
    });
    window.addEventListener('storage', (event) => {
      if (event.key === cartStorageKey || (storePicks && event.key === cartSelectionStorageKey)) syncPageCart();
    });
    window.addEventListener('resize', () => {
      if (!searchSuggestions.hidden) updateHeaderSearchPosition();
    });
    return;
  }

  window.addEventListener('scroll', () => {
    updateTopbarPosition();
    repositionOpenOptions();
  }, { passive: true });
  window.addEventListener('resize', repositionOpenOptions);
  updateTopbarPosition();

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    renderCatalog();
  });
  catalogSearchClear?.addEventListener('click', (event) => {
    search.value = '';
    renderCatalog();
    if (event.detail > 0) search.setAttribute('data-pointer-focus', '');
    search.focus();
  });
  search.addEventListener('input', renderCatalog);
  [sizeFilter, volumeFilter].forEach((field) => field.addEventListener('input', renderCatalog));
  [sort, materialFilter, availableOnly].forEach((field) => {
    field.addEventListener('change', renderCatalog);
  });
  const selectControls = [sort, materialFilter].map(enhanceSelect);
  [search, sizeFilter, volumeFilter, ...priceInputs].filter(Boolean).forEach((input) => {
    input.addEventListener('pointerdown', () => input.setAttribute('data-pointer-focus', ''));
    input.addEventListener('blur', () => input.removeAttribute('data-pointer-focus'));
  });

  [...priceInputs, ...priceThumbs].forEach((field) => {
    [field.min, field.max] = priceLimits;
  });
  priceInputs.forEach((input, index) => {
    input.addEventListener('input', () => {
      syncPriceThumbs();
      renderCatalog();
    });
    input.addEventListener('change', () => setPriceBoundary(index, priceValues()[index]));
  });
  priceThumbs.forEach((thumb, index) => {
    thumb.addEventListener('input', () => setPriceBoundary(index, thumb.valueAsNumber));
  });
  const priceTrack = priceRange.querySelector('.price-track');
  priceRange.addEventListener('pointerdown', (event) => {
    if (event.target.closest('.price-thumb') || event.button !== 0) return;
    event.preventDefault();
    const bounds = priceTrack.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - bounds.left) / bounds.width));
    const value = priceLimits[0] + fraction * (priceLimits[1] - priceLimits[0]);
    const [from, to] = priceValues();
    const distanceFrom = Math.abs(value - from);
    const distanceTo = Math.abs(value - to);
    const isTo = distanceTo < distanceFrom || (distanceTo === distanceFrom && value > from);
    setPriceBoundary(Number(isTo), value);
    priceThumbs[Number(isTo)].focus({ preventScroll: true });
  });
  resetPriceRange();

  colorOptions.innerHTML = Object.entries(colors).map(([color, name]) => `<label class="color-option">
    <input type="checkbox" value="${color}">
    <span class="color-swatch" data-color="${color}" aria-hidden="true"></span>
    <span>${name}</span>
  </label>`).join('');
  colorToggle.addEventListener('click', () => setColorOptionsOpen(colorOptions.hidden));
  colorOptions.addEventListener('change', (event) => {
    const input = event.target;
    setColorSelected(input.value, input.checked);
  });
  colorTags.addEventListener('click', (event) => {
    const tag = event.target.closest('[data-remove-color]');
    if (!tag) return;
    const adjacent = tag.nextElementSibling ?? tag.previousElementSibling;
    const nextColor = adjacent?.dataset.removeColor;
    setColorSelected(tag.dataset.removeColor, false);
    const focusTarget = nextColor ? colorTags.querySelector(`[data-remove-color="${nextColor}"]`) : colorToggle;
    focusTarget.focus();
  });
  colorFilter.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || colorOptions.hidden) return;
    event.preventDefault();
    setColorOptionsOpen(false);
    colorToggle.focus();
  });
  function closeOptionsFromOutside(event) {
    if (!colorOptions.hidden && !colorFilter.contains(event.target)) setColorOptionsOpen(false);
    if (openSelectControl && !openSelectControl.control.contains(event.target)) openSelectControl.close();
  }
  document.addEventListener('click', closeOptionsFromOutside);
  document.addEventListener('focusin', closeOptionsFromOutside);
  document.addEventListener('click', (event) => {
    const categoryLink = event.target.closest('.footer-column a[href^="#category-"]');
    if (!categoryLink) return;
    const categoryButton = get(decodeURIComponent(categoryLink.hash.slice(1)));
    if (categoryButton?.matches('[data-category]')) setCategory(categoryButton.dataset.category);
  });

  document.addEventListener('change', (event) => {
    const selection = event.target.closest('[data-cart-select], [data-cart-select-all]');
    if (!selection || cartPage.hidden) return;

    if (selection.matches('[data-cart-select-all]')) {
      if (selection.checked) cart.keys().forEach((id) => selectedCartItems.add(id));
      else selectedCartItems.clear();
    } else {
      const id = Number(selection.dataset.cartSelect);
      if (selection.checked) selectedCartItems.add(id);
      else selectedCartItems.delete(id);
    }

    saveCartState();
    renderCart();
    if (selection.matches('[data-cart-select-all]')) cartContent.querySelector('[data-cart-select-all]')?.focus();
    else cartContent.querySelector(`[data-cart-select="${selection.dataset.cartSelect}"]`)?.focus();
  });

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-category], [data-product], [data-add], [data-quantity-action], [data-cart-action], [data-cart-remove-selected], [data-reset]');
    if (!trigger) return;

    if (trigger.matches('[data-category]') && categoryList.contains(trigger)) setCategory(trigger.dataset.category);
    if (trigger.matches('[data-reset]')) resetFilters();
    if (trigger.matches('[data-product]')) {
      const fromSearch = searchPopular?.contains(trigger);
      const plainProductClick = trigger instanceof HTMLAnchorElement && /^#product\/\d+$/.test(trigger.hash)
        && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
      if (plainProductClick && cartPage.hidden) {
        pendingProductReturnState = {
          scrollY: window.scrollY,
          focusElement: fromSearch ? searchLauncher : trigger,
        };
      }
      if (fromSearch && plainProductClick) setSearchSuggestionsOpen(false);
    }
    if (trigger.matches('[data-add], [data-quantity-action]')) changeCardQuantity(trigger);
    if (trigger.matches('[data-cart-action]')) {
      const product = byId.get(Number(trigger.closest('[data-cart-item]').dataset.cartItem));
      const quantity = cart.get(product.id);
      const values = { increase: quantity + 1, decrease: quantity - 1, remove: 0 };
      changeQuantity(product, values[trigger.dataset.cartAction], trigger);
    }
    if (trigger.matches('[data-cart-remove-selected]')) {
      const removedIds = [...selectedCartItems];
      removedIds.forEach((id) => cart.delete(id));
      selectedCartItems.clear();
      saveCartState();
      syncCartIndicators();
      renderCart();
      announcement.textContent = removedIds.length ? `Удалено товаров: ${removedIds.length}` : 'Нет выбранных товаров';
      cartContent.querySelector('[data-cart-select-all]')?.focus();
    }
  });

  const initialQuery = new URLSearchParams(window.location.search).get('q');
  if (initialQuery !== null) search.value = initialQuery;
  checkoutForm.addEventListener('change', syncCheckoutDelivery);
  checkoutForm.addEventListener('submit', submitCheckout);
  setCategory('all');
  window.addEventListener('hashchange', syncStoreRoute);
  window.addEventListener('popstate', syncStoreRoute);
  syncStoreRoute();
})();
