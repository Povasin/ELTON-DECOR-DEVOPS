(() => {
  'use strict';

  const currency = new Intl.NumberFormat('ru-RU', {
    style: 'currency', currency: 'RUB', maximumFractionDigits: 0,
  });
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
  const option = (value, label, active) => `<option value="${value}"${active ? ' selected' : ''}>${escape(label)}</option>`;

  async function preparePhoto(file) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) {
      throw new Error('Выберите JPEG, PNG или WebP размером до 15 МБ');
    }

    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const ratio = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/webp', 0.84);
    } catch {
      throw new Error('Не удалось открыть фотографию. Выберите другой файл.');
    } finally {
      bitmap?.close();
    }
  }

  function mount(container) {
    const catalog = window.EltonSiteCatalog;
    container.innerHTML = `
      <section class="admin-panel" aria-label="Каталог сайта">
        <div class="admin-catalog-toolbar">
          <label class="admin-field">Поиск по названию или артикулу
            <input data-catalog-search type="search" placeholder="Например, Рельеф">
          </label>
        </div>
        <div class="admin-table-wrap">
          <table class="admin-table">
            <thead><tr><th scope="col">Товар</th><th scope="col">Артикул</th><th scope="col">Категория</th><th scope="col">Группа</th><th scope="col">Цена сайта</th><th scope="col"><span>Действие</span></th></tr></thead>
            <tbody data-catalog-rows></tbody>
          </table>
        </div>
      </section>
    `;
    const search = container.querySelector('[data-catalog-search]');
    const rows = container.querySelector('[data-catalog-rows]');

    function renderRows() {
      const { byId, colorVariants } = catalog.snapshot();
      const query = search.value.trim().toLocaleLowerCase('ru-RU');
      const items = [...byId.values()].filter(product => (
        `${product.name} ${catalog.colors[product.color]} ${catalog.sku(product.id)}`.toLocaleLowerCase('ru-RU').includes(query)
      ));
      rows.innerHTML = items.map(product => {
        const group = byId.get(product.modelId);
        const groupLabel = group?.name ?? (colorVariants.has(product.id) ? 'Основная карточка' : 'Отдельный товар');
        return `<tr>
          <th scope="row"><span class="admin-catalog-product"><img class="admin-catalog-thumb" src="${escape(catalog.cover(product))}" alt="" width="44" height="44" loading="lazy"><span>${escape(product.name)}<small>${escape(catalog.colors[product.color])}</small></span></span></th>
          <td>${catalog.sku(product.id)}</td><td>${escape(catalog.categories[product.category])}</td><td>${escape(groupLabel)}</td>
          <td>${currency.format(product.price)}</td><td><a class="admin-button" href="#site/catalog/${product.id}" data-edit-product="${product.id}" aria-label="Редактировать ${escape(product.name)}, ${escape(catalog.colors[product.color])}">Редактировать</a></td>
        </tr>`;
      }).join('') || '<tr><td colspan="6">Товары не найдены</td></tr>';
    }

    search.addEventListener('input', renderRows);
    renderRows();
  }

  function mountEditor(container, id) {
    const catalog = window.EltonSiteCatalog;
    container.innerHTML = '<section class="admin-panel admin-catalog-editor" data-catalog-editor></section>';
    const editor = container.firstElementChild;
    let { byId, colorVariants } = catalog.snapshot();
    const product = byId.get(id);
    const specifications = { ...catalog.specifications[id], ...product.siteSpecifications };
    const bundle = catalog.getBundle(product, byId);
    const options = (values, selected) => Object.entries(values).map(([key, label]) => option(key, label, key === selected)).join('');
    const productOption = item => `${item.name} · ${catalog.colors[item.color]} · ${item.size} см · ${catalog.sku(item.id)}`;
    let photosChanged = false;
    let bundleChanged = false;
    let busy = false;
    let videoId = product.videoId ?? null;
    let videoFile = null;
    let videoRemoved = false;
    let videoPreviewUrl = '';
    let bundleMediaProductId = bundle?.productId ?? null;

    editor.innerHTML = `
      <div class="admin-panel-head admin-catalog-heading">
        <div><h2 id="admin-catalog-editor-title">${escape(product.name)}</h2><p class="admin-muted">Артикул ${catalog.sku(id)}</p></div>
        <a class="admin-button admin-catalog-secondary" href="#site/catalog">К списку товаров</a>
      </div>
      <form class="admin-catalog-form" aria-labelledby="admin-catalog-editor-title">
        <div class="admin-catalog-column">
          <section class="admin-catalog-section" aria-labelledby="admin-catalog-basics">
            <h3 id="admin-catalog-basics">Основное</h3>
            <div class="admin-catalog-fields">
              <label class="admin-field admin-catalog-wide">Название <input name="name" value="${escape(product.name)}" required maxlength="120"></label>
              <label class="admin-field admin-catalog-wide">Описание <textarea name="description" rows="3" maxlength="1600">${escape(product.description)}</textarea></label>
              <label class="admin-field">Цена сайта, ₽ <input name="price" type="number" value="${product.price}" required min="1" max="10000000"></label>
              <label class="admin-field">Цена до скидки, ₽ <input name="oldPrice" type="number" value="${product.oldPrice ?? ''}" min="1" max="10000000" step="1"></label>
              <label class="admin-field admin-catalog-wide">Категория <select name="category">${options(catalog.categories, product.category)}</select></label>
            </div>
          </section>
          <section class="admin-catalog-section" aria-labelledby="admin-catalog-specs">
            <h3 id="admin-catalog-specs">Характеристики</h3>
            <div class="admin-catalog-fields">
              <label class="admin-field">Цвет <select name="color">${options(catalog.colors, product.color)}</select></label>
              <label class="admin-field">Материал <select name="material">${options(catalog.materials, product.material)}</select></label>
              <label class="admin-field">Высота, см <input name="size" type="number" value="${product.size}" min="0.1" max="1000" step="0.1" required></label>
              <label class="admin-field">Объём, л <input name="volumeL" type="number" value="${product.volumeL ?? ''}" min="0.01" max="100" step="0.01"></label>
              ${Object.entries(catalog.specificationFields).map(([field, label]) => `<label class="admin-field">${label}
                <input name="spec-${field}" value="${escape(specifications[field])}" ${catalog.numericSpecifications.has(field) ? 'type="number" min="1" step="1"' : 'maxlength="120"'}>
              </label>`).join('')}
            </div>
            <div class="admin-catalog-custom-specs" data-custom-specs></div>
            <div><button type="button" class="admin-button admin-catalog-secondary" data-add-spec>Добавить характеристику</button></div>
          </section>
          <section class="admin-catalog-section" aria-labelledby="admin-catalog-variants">
            <h3 id="admin-catalog-variants">Варианты товара</h3>
            <div class="admin-catalog-link-sku">
              <label class="admin-field">Артикул товара для объединения
                <input name="linkSku" maxlength="40" autocomplete="off" placeholder="Например, 1685652322">
              </label>
              <button type="button" class="admin-button admin-button-primary" data-link-sku aria-label="Объединить по артикулу" title="Объединить по артикулу">✓</button>
            </div>
            <p class="admin-error" role="alert" data-variant-error hidden></p>
            <ul class="admin-catalog-linked" aria-label="Товары в одной карточке" data-linked-variants hidden></ul>
          </section>
        </div>
        <div class="admin-catalog-column">
          <section class="admin-catalog-section" aria-labelledby="admin-catalog-media">
            <h3 id="admin-catalog-media">Фото и видео</h3>
            <div class="admin-catalog-gallery">
              <div class="admin-catalog-gallery-head">
                <h4 id="admin-catalog-main-photos">Фотографии товара</h4>
                <span class="admin-catalog-photo-count" data-main-photo-count></span>
              </div>
              <p id="admin-catalog-photo-help" class="admin-muted">Перетащите фото или нажмите на него и выберите ячейку. Большая ячейка — обложка.</p>
              <ol class="admin-catalog-photos admin-catalog-main-photos" data-main-photos aria-labelledby="admin-catalog-main-photos" aria-describedby="admin-catalog-photo-help"></ol>
              <div class="admin-catalog-photo-actions">
                <label class="admin-button admin-catalog-secondary admin-catalog-upload">Добавить фотографии
                  <input name="files" type="file" accept="image/jpeg,image/png,image/webp" multiple>
                </label>
                <button type="button" class="admin-button admin-catalog-secondary" data-remove-photo hidden>Удалить выбранное фото</button>
              </div>
            </div>
            <div class="admin-catalog-gallery admin-catalog-video-block">
              <h4>Видео товара</h4>
              <p class="admin-muted">Одно видео в формате MP4 или WebM, до ${catalog.maxVideoBytes / (1024 * 1024)} МБ.</p>
              <button type="button" class="admin-catalog-photo-tile admin-catalog-video-slot" data-add-video aria-label="Добавить видео"><span aria-hidden="true">+</span></button>
              <video class="admin-catalog-video" data-catalog-video controls playsinline preload="metadata" aria-label="Видео товара" hidden></video>
              <div class="admin-catalog-photo-actions">
                <label class="admin-button admin-catalog-secondary admin-catalog-upload" data-replace-video hidden>Заменить видео
                  <input name="videoFile" type="file" accept="video/mp4,video/webm,.mp4,.webm" aria-label="Загрузить видео товара">
                </label>
                <button type="button" class="admin-button admin-catalog-secondary" data-remove-video hidden>Удалить видео</button>
              </div>
            </div>
          </section>
          <section class="admin-catalog-section" aria-labelledby="admin-catalog-bundle">
            <h3 id="admin-catalog-bundle">Комплект</h3>
            <label class="admin-field">Какой товар предложить в комплекте
              <select name="bundleProductId">
                ${option('', 'Не предлагать комплект', !bundle)}
                ${[...byId.values()].filter(item => item.id !== id).map(item => option(item.id, productOption(item), item.id === bundle?.productId)).join('')}
              </select>
            </label>
            <div class="admin-catalog-gallery" data-bundle-gallery${bundle ? '' : ' hidden'}>
              <div class="admin-catalog-gallery-head">
                <h4 id="admin-catalog-bundle-photos">Фотографии комплекта</h4>
                <span class="admin-catalog-photo-count" data-bundle-photo-count></span>
              </div>
              <p id="admin-catalog-bundle-help" class="admin-muted">Без загруженных фото на витрине будет обложка товара из комплекта.</p>
              <ol class="admin-catalog-photos" data-bundle-photos aria-labelledby="admin-catalog-bundle-photos" aria-describedby="admin-catalog-bundle-help"></ol>
              <div class="admin-catalog-photo-actions">
                <label class="admin-button admin-catalog-secondary admin-catalog-upload">Добавить фото комплекта
                  <input name="bundleFiles" type="file" accept="image/jpeg,image/png,image/webp" multiple>
                </label>
                <button type="button" class="admin-button admin-catalog-secondary" data-remove-photo hidden>Удалить выбранное фото</button>
              </div>
            </div>
          </section>
        </div>
        <div class="admin-catalog-footer">
          <div class="admin-catalog-messages">
            <p role="status" data-catalog-status></p>
            <p class="admin-error" role="alert" data-catalog-error></p>
          </div>
          <div class="admin-catalog-photo-actions">
            <a class="admin-button admin-catalog-secondary" href="index.html#product/${id}" target="_blank" rel="noopener">Открыть на витрине</a>
            <button type="submit" class="admin-button admin-button-primary">Сохранить товар</button>
          </div>
        </div>
      </form>`;

    const form = editor.querySelector('form');
    const fields = form.elements;
    const status = form.querySelector('[data-catalog-status]');
    const error = form.querySelector('[data-catalog-error]');
    const saveButton = form.querySelector('[type="submit"]');
    const customSpecs = form.querySelector('[data-custom-specs]');
    const linkedVariants = form.querySelector('[data-linked-variants]');
    const variantError = form.querySelector('[data-variant-error]');
    const bundleGallery = form.querySelector('[data-bundle-gallery]');
    const video = form.querySelector('[data-catalog-video]');
    const videoRemove = form.querySelector('[data-remove-video]');
    const videoAdd = form.querySelector('[data-add-video]');
    const videoReplace = form.querySelector('[data-replace-video]');

    function setBusy(value) {
      busy = value;
      saveButton.disabled = value;
      fields.files.disabled = value;
      fields.bundleFiles.disabled = value;
      fields.videoFile.disabled = value;
    }

    function clearMessages() {
      status.textContent = '';
      error.textContent = '';
    }

    function addSpecification({ name = '', value = '' } = {}, focus = false) {
      const row = document.createElement('div');
      row.className = 'admin-catalog-spec-row';
      row.dataset.customSpec = '';
      row.innerHTML = `
        <label class="admin-field">Название характеристики <input data-spec-name maxlength="80" value="${escape(name)}" placeholder="Например, Диаметр"></label>
        <label class="admin-field">Значение <input data-spec-value maxlength="180" value="${escape(value)}" placeholder="Например, 12 см"></label>
        <button type="button" class="admin-button admin-catalog-secondary" data-remove-spec aria-label="Удалить характеристику">Удалить</button>`;
      customSpecs.append(row);
      if (focus) row.querySelector('[data-spec-name]').focus();
    }

    for (const spec of product.customSpecifications ?? []) addSpecification(spec);
    const addSpecButton = form.querySelector('[data-add-spec]');
    addSpecButton.addEventListener('click', () => addSpecification(undefined, true));
    customSpecs.addEventListener('click', event => {
      const button = event.target.closest('[data-remove-spec]');
      if (!button) return;
      const row = button.closest('[data-custom-spec]');
      const next = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      (next?.querySelector('[data-spec-name]') ?? addSpecButton).focus();
    });

    function renderLinkedVariants() {
      const current = byId.get(id);
      const root = byId.get(current.modelId ?? id);
      const members = colorVariants.get(root.id) ?? [];
      linkedVariants.hidden = members.length === 0;
      linkedVariants.innerHTML = members.length ? [root, ...members].map(item => {
        const label = `${catalog.colors[item.color]} · ${item.size} см${item.variantLabel ? ` · ${item.variantLabel}` : ''}`;
        const canUnlink = item.modelId != null && (root.id === id || item.id === id);
        return `<li>
          <a class="admin-catalog-linked-product" href="#site/catalog/${item.id}"${item.id === id ? ' aria-current="page"' : ''}>
            <img src="${escape(catalog.cover(item))}" alt="" width="64" height="64" loading="lazy">
            <span class="admin-catalog-linked-copy">
              <strong>${escape(item.name)}</strong>
              <span>${escape(label)}</span>
              <small>${escape(catalog.sku(item.id))}${item.id === root.id ? ' · Основная карточка' : ''}${item.id === id ? ' · Открыта' : ''}</small>
            </span>
          </a>
          ${canUnlink ? `<button type="button" class="admin-button admin-catalog-secondary" data-unlink-sku="${item.id}" aria-label="Отделить ${escape(catalog.sku(item.id))}">Отделить</button>` : ''}
        </li>`;
      }).join('') : '';
    }

    renderLinkedVariants();

    function setupGallery(list, input, initialPhotos, onChange, isMain = false) {
      let photos = [...initialPhotos];
      const maxPhotos = isMain ? catalog.maxPhotos : catalog.maxBundlePhotos;
      const count = list.parentElement.querySelector('[data-main-photo-count], [data-bundle-photo-count]');
      const removeButton = list.parentElement.querySelector('[data-remove-photo]');
      let selectedIndex = null;
      let draggedIndex = null;
      let dropTarget;

      function renderPhotos(focusIndex) {
        count.textContent = `${photos.length} из ${maxPhotos}`;
        removeButton.hidden = selectedIndex === null || (isMain && photos.length < 2);
        list.innerHTML = Array.from({ length: maxPhotos }, (_, index) => {
          const photo = photos[index];
          const cover = isMain && index === 0;
          const label = cover ? 'Обложка' : `Фото ${index + 1}`;
          return `<li class="admin-catalog-photo-slot${cover ? ' is-cover' : ''}">
            <button type="button" class="admin-catalog-photo-tile" data-photo-slot="${index}" aria-label="${photo ? label : `Добавить фото, ячейка ${index + 1}`}"${photo ? ` draggable="true" aria-pressed="${selectedIndex === index}"` : ''}>
              ${photo ? `<img src="${escape(photo)}" alt="" draggable="false">` : '<span aria-hidden="true">+</span>'}
            </button>
          </li>`;
        }).join('');
        if (focusIndex != null) list.querySelector(`[data-photo-slot="${focusIndex}"]`)?.focus({ preventScroll: true });
      }

      function markDropTarget(tile) {
        dropTarget?.classList.remove('is-drop-target');
        dropTarget = tile;
        dropTarget?.classList.add('is-drop-target');
      }

      function movePhoto(from, to) {
        if (from === to) return;
        const [photo] = photos.splice(from, 1);
        photos.splice(to, 0, photo);
        selectedIndex = null;
        onChange();
        clearMessages();
        renderPhotos(Math.min(to, photos.length - 1));
      }

      list.addEventListener('click', event => {
        const tile = event.target.closest('[data-photo-slot]');
        if (!tile || busy) return;
        const index = Number(tile.dataset.photoSlot);
        if (selectedIndex != null && selectedIndex !== index) movePhoto(selectedIndex, index);
        else if (photos[index]) {
          selectedIndex = selectedIndex === index ? null : index;
          renderPhotos(index);
        } else input.click();
      });
      list.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || selectedIndex === null) return;
        const index = selectedIndex;
        selectedIndex = null;
        renderPhotos(index);
      });
      list.addEventListener('dragstart', event => {
        const tile = event.target.closest('[data-photo-slot][draggable]');
        if (!tile || busy) { event.preventDefault(); return; }
        draggedIndex = Number(tile.dataset.photoSlot);
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', tile.dataset.photoSlot);
      });
      list.addEventListener('dragover', event => {
        const tile = event.target.closest('[data-photo-slot]');
        if (draggedIndex === null || !tile || busy) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        markDropTarget(tile);
      });
      list.addEventListener('drop', event => {
        const tile = event.target.closest('[data-photo-slot]');
        if (draggedIndex === null || !tile || busy) return;
        event.preventDefault();
        const from = draggedIndex;
        draggedIndex = null;
        markDropTarget(null);
        movePhoto(from, Number(tile.dataset.photoSlot));
      });
      list.addEventListener('dragend', () => {
        draggedIndex = null;
        markDropTarget(null);
      });
      removeButton.addEventListener('click', () => {
        if (busy || selectedIndex === null || (isMain && photos.length < 2)) return;
        const index = selectedIndex;
        photos.splice(index, 1);
        selectedIndex = null;
        onChange();
        clearMessages();
        renderPhotos(Math.max(0, Math.min(index, photos.length - 1)));
      });

      input.addEventListener('change', async () => {
        const files = [...input.files];
        input.value = '';
        if (!files.length || busy) return;
        clearMessages();
        if (photos.length + files.length > maxPhotos) {
          error.textContent = `Можно добавить до ${maxPhotos} фотографий в галерею`;
          return;
        }
        setBusy(true);
        fields.bundleProductId.disabled = true;
        try {
          photos.push(...await Promise.all(files.map(preparePhoto)));
          onChange();
          renderPhotos();
          status.textContent = 'Фотографии добавлены. Сохраните товар, чтобы обновить витрину.';
        } catch (failure) {
          error.textContent = failure.message;
        } finally {
          fields.bundleProductId.disabled = false;
          setBusy(false);
        }
      });

      renderPhotos();
      return { getPhotos: () => photos, clear: () => { photos = []; selectedIndex = null; renderPhotos(); } };
    }

    const photos = setupGallery(form.querySelector('[data-main-photos]'), fields.files,
      product.photos?.length ? product.photos : catalog.defaultPhotos(product),
      () => { photosChanged = true; }, true);
    const bundlePhotos = setupGallery(form.querySelector('[data-bundle-photos]'), fields.bundleFiles,
      bundle?.photos ?? [], () => { bundleChanged = true; });
    fields.bundleProductId.addEventListener('change', () => {
      const partnerId = Number(fields.bundleProductId.value) || null;
      if (partnerId && partnerId !== bundleMediaProductId) {
        bundlePhotos.clear();
        bundleMediaProductId = partnerId;
      }
      bundleChanged = true;
      bundleGallery.hidden = !partnerId;
      clearMessages();
    });

    function updateVideoControls() {
      videoRemove.hidden = !videoId && !videoFile;
      videoAdd.hidden = !videoRemove.hidden;
      videoReplace.hidden = videoRemove.hidden;
    }

    videoAdd.addEventListener('click', () => { if (!busy) fields.videoFile.click(); });

    function showVideo(blob) {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      videoPreviewUrl = blob ? URL.createObjectURL(blob) : '';
      video.hidden = !blob;
      if (blob) video.src = videoPreviewUrl;
      else if (video.hasAttribute('src')) {
        video.removeAttribute('src');
        video.load();
      }
      updateVideoControls();
    }

    async function restoreVideo(idToLoad) {
      try {
        const blob = await catalog.loadVideo(idToLoad);
        if (!editor.isConnected || videoId !== idToLoad || videoFile) return;
        showVideo(blob);
        if (!blob) error.textContent = 'Файл сохранённого видео недоступен. Его можно заменить.';
      } catch {
        if (editor.isConnected && videoId === idToLoad && !videoFile) {
          error.textContent = 'Не удалось открыть сохранённое видео.';
        }
      }
    }

    updateVideoControls();
    if (videoId) void restoreVideo(videoId);
    const removeVideoPreview = new MutationObserver(() => {
      if (editor.isConnected) return;
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      removeVideoPreview.disconnect();
    });
    removeVideoPreview.observe(container, { childList: true });

    fields.videoFile.addEventListener('change', () => {
      const file = fields.videoFile.files[0];
      fields.videoFile.value = '';
      if (!file || busy) return;
      clearMessages();
      const isVideo = ['video/mp4', 'video/webm'].includes(file.type);
      if (!isVideo || !file.size || file.size > catalog.maxVideoBytes) {
        error.textContent = `Выберите видео MP4 или WebM размером до ${catalog.maxVideoBytes / (1024 * 1024)} МБ`;
        return;
      }
      videoFile = file;
      showVideo(file);
      status.textContent = 'Видео добавлено. Сохраните товар, чтобы обновить витрину.';
    });
    videoRemove.addEventListener('click', () => {
      if (busy) return;
      videoFile = null;
      videoId = null;
      videoRemoved = true;
      showVideo(null);
      clearMessages();
      videoAdd.focus();
    });

    function showVariantError(message) {
      variantError.hidden = !message;
      variantError.textContent = message;
    }

    function linkSku() {
      const sku = fields.linkSku.value.trim().toUpperCase();
      const target = [...catalog.snapshot().byId.values()].find(item => catalog.sku(item.id).toUpperCase() === sku);
      if (!target) {
        showVariantError(sku ? 'Товар с таким артикулом не найден.' : 'Введите артикул товара.');
        fields.linkSku.focus();
        return;
      }
      void saveProduct({ linkProductId: target.id });
    }

    form.querySelector('[data-link-sku]').addEventListener('click', linkSku);
    fields.linkSku.addEventListener('input', () => showVariantError(''));
    fields.linkSku.addEventListener('keydown', event => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      linkSku();
    });
    linkedVariants.addEventListener('click', event => {
      const button = event.target.closest('[data-unlink-sku]');
      if (button) void saveProduct({ unlinkProductId: Number(button.dataset.unlinkSku) });
    });
    form.addEventListener('submit', event => {
      event.preventDefault();
      void saveProduct();
    });

    async function saveProduct({ linkProductId, unlinkProductId } = {}) {
      if (busy || !form.reportValidity()) return;
      clearMessages();
      showVariantError('');
      const requestedBundleId = Number(fields.bundleProductId.value) || null;
      const customSpecifications = [...customSpecs.querySelectorAll('[data-custom-spec]')].map(row => ({
        name: row.querySelector('[data-spec-name]').value.trim(),
        value: row.querySelector('[data-spec-value]').value.trim(),
      })).filter(spec => spec.name || spec.value);
      if (customSpecifications.some(spec => !spec.name || !spec.value)) {
        error.textContent = 'Заполните название и значение каждой добавленной характеристики.';
        const incomplete = [...customSpecs.querySelectorAll('input')].find(input => !input.value.trim());
        incomplete?.focus();
        return;
      }
      setBusy(true);
      form.inert = true;
      try {
        const saved = await catalog.save(id, {
          name: fields.name.value,
          description: fields.description.value,
          price: fields.price.valueAsNumber,
          oldPrice: fields.oldPrice.value ? fields.oldPrice.valueAsNumber : null,
          size: fields.size.valueAsNumber,
          volumeL: fields.volumeL.value ? fields.volumeL.valueAsNumber : null,
          category: fields.category.value,
          material: fields.material.value,
          color: fields.color.value,
          syncGroup: true,
          linkProductId,
          unlinkProductId,
          photos: photosChanged ? photos.getPhotos() : undefined,
          customSpecifications,
          videoId: videoRemoved ? null : undefined,
          videoFile,
          bundle: !bundleChanged ? undefined : requestedBundleId ? {
            productId: requestedBundleId, photos: bundlePhotos.getPhotos(),
          } : null,
          siteSpecifications: Object.fromEntries(Object.keys(catalog.specificationFields).map(field => {
            const control = fields[`spec-${field}`];
            return [field, control.type === 'number' ? (control.value ? control.valueAsNumber : null) : control.value];
          })),
        });
        photosChanged = false;
        bundleChanged = false;
        if (!requestedBundleId) {
          bundlePhotos.clear();
          bundleMediaProductId = null;
        }
        const savedVideoId = saved.videoId ?? null;
        const videoChangedElsewhere = !videoFile && !videoRemoved && savedVideoId !== videoId;
        videoId = savedVideoId;
        videoFile = null;
        videoRemoved = false;
        if (videoChangedElsewhere) {
          showVideo(null);
          if (videoId) void restoreVideo(videoId);
        }
        updateVideoControls();
        ({ byId, colorVariants } = catalog.snapshot());
        renderLinkedVariants();
        editor.querySelector('#admin-catalog-editor-title').textContent = saved.name;
        if (linkProductId) fields.linkSku.value = '';
        status.textContent = linkProductId ? 'Товары объединены в одной карточке' : unlinkProductId ? 'Товар отделён' : 'Изменения сохранены';
      } catch (failure) {
        if (linkProductId || unlinkProductId) showVariantError(failure.message);
        else error.textContent = failure.message;
      } finally {
        form.inert = false;
        setBusy(false);
        (linkProductId || unlinkProductId ? fields.linkSku : saveButton).focus({ preventScroll: true });
      }
    }
  }

  window.EltonAdminCatalog = { mount, mountEditor };
})();
