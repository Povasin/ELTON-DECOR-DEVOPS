(() => {
  'use strict';

  const storageKey = 'elton-decor:demo-catalog';
  const maxPhotos = 7;
  const maxBundlePhotos = 6;
  const maxVideoBytes = 40 * 1024 * 1024;
  const bundleVases = new Set([1, 10, 11]);
  const specificationFields = {
    country: 'Страна-изготовитель',
    weight: 'Вес товара, г',
    units: 'Единиц в одном товаре',
    warranty: 'Гарантия',
    production: 'Вид выпуска товара',
    placement: 'Размещение вазы',
    flower: 'Сорт цветов',
    plantType: 'Вид растений',
  };
  const numericSpecifications = new Set(['weight', 'units']);

  function readEdits() {
    try {
      return JSON.parse(localStorage.getItem(storageKey)) ?? {};
    } catch {
      return {};
    }
  }

  function isPhoto(source) {
    return typeof source === 'string' && (
      /^assets\/product-[a-z0-9-]+\.webp$/.test(source)
      || /^data:image\/webp;base64,[a-z0-9+/=]+$/i.test(source)
    );
  }

  function videoRequest(mode, operation) {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('elton-decor-catalog-media', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('videos');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('videos', mode);
        const result = operation(transaction.objectStore('videos'));
        transaction.oncomplete = () => { db.close(); resolve(result.result); };
        transaction.onabort = () => { db.close(); reject(transaction.error); };
      };
    });
  }

  async function loadVideo(id) {
    try { return await videoRequest('readonly', store => store.get(id)) ?? null; }
    catch { return null; }
  }

  async function deleteVideo(id) {
    if (!id) return;
    try { await videoRequest('readwrite', store => store.delete(id)); }
    catch { /* The catalog already points to the current video. */ }
  }

  function planGroupEdit(product, { category, linkProductId, unlinkProductId }, byId, colorVariants) {
    const rootId = product.modelId ?? product.id;
    const members = [byId.get(rootId), ...(colorVariants.get(rootId) ?? [])];
    if (linkProductId != null && unlinkProductId != null) {
      throw new Error('Выполните одно изменение группы за раз');
    }
    if (linkProductId != null) {
      const candidate = byId.get(linkProductId);
      if (!candidate) throw new Error('Товар с этим артикулом не найден');
      if (candidate.id === product.id) throw new Error('Укажите артикул другого товара');
      if (members.some(member => member.id === candidate.id)) {
        throw new Error('Этот товар уже в группе');
      }
      if (candidate.category !== category) throw new Error('Выберите товар из той же категории');
      members.push(candidate, ...(colorVariants.get(candidate.id) ?? []));
    }
    if (unlinkProductId != null) {
      if (product.modelId != null && unlinkProductId === product.id) {
        return { rootId: product.id, members: [product], detachedId: product.id };
      }
      if (product.id !== rootId || unlinkProductId === rootId || !members.some(member => member.id === unlinkProductId)) {
        throw new Error('Этот товар нельзя отделить от выбранной группы');
      }
      return { rootId, members: members.filter(member => member.id !== unlinkProductId), detachedId: unlinkProductId };
    }
    return { rootId, members, detachedId: null };
  }

  function create(baseProducts, options) {
    const originals = new Map(baseProducts.map(product => [product.id, product]));
    const { categories, colors, materials, specifications } = options;

    function snapshot() {
      const edits = readEdits();
      const all = baseProducts.map(product => {
        const edit = edits[product.id];
        if (!edit) return { ...product };
        const updated = { ...product, ...edit };
        if (typeof edit.name === 'string' && (edit.sharedGroupInfo || edit.name !== product.name)) {
          updated.detailName = edit.name;
          updated.siteEditedName = edit.name;
        }
        if (typeof edit.description === 'string' && (edit.sharedGroupInfo || edit.description !== product.description)) {
          updated.siteEditedDescription = edit.description;
        }
        if (edit.material !== undefined && edit.material !== product.material) {
          updated.siteEditedMaterial = true;
        }
        if (Array.isArray(updated.photos)) {
          updated.photos = updated.photos.filter(isPhoto);
        }
        return updated;
      });
      const byId = new Map(all.map(product => [product.id, product]));
      const colorVariants = new Map();
      for (const product of all) {
        if (product.modelId == null) continue;
        if (!colorVariants.has(product.modelId)) colorVariants.set(product.modelId, []);
        colorVariants.get(product.modelId).push(product);
      }
      return { products: all.filter(product => product.modelId == null), byId, colorVariants };
    }

    function defaultPhotos(product) {
      const original = originals.get(product.id);
      const cover = `assets/${original.image ?? `product-${product.id}.webp`}`;
      return original.category === 'vases'
        ? [cover, `assets/product-${product.id}-cutout.webp`, `assets/product-${product.id}-angle.webp`]
        : [cover];
    }

    function getBundle(product, byId) {
      const bundle = product.bundle === undefined && bundleVases.has(product.id)
        ? { productId: 5, photos: [`assets/product-${product.id}-with-roses.webp`], isDefault: true }
        : product.bundle;
      if (!bundle || bundle.productId === product.id || !byId.has(bundle.productId)) return null;
      return { ...bundle, photos: bundle.photos.filter(isPhoto) };
    }

    function saveEdits(id, input) {
      const { byId, colorVariants } = snapshot();
      const product = byId.get(id);
      const name = input.name.trim();
      const description = input.description.trim();
      const { price, oldPrice, size, volumeL, category, material, color, photos, bundle, videoId } = input;
      const variantLabel = input.variantLabel?.trim() ?? product?.variantLabel ?? '';
      const customSpecifications = (input.customSpecifications ?? product?.customSpecifications ?? [])
        .map(({ name, value }) => ({ name: name.trim(), value: value.trim() }))
        .filter(({ name, value }) => name || value);
      const localSpecs = Object.fromEntries(Object.keys(specificationFields).map(field => {
        const value = input.siteSpecifications[field];
        return [field, numericSpecifications.has(field) ? value : value.trim() || null];
      }));
      if (!product || !name || name.length > 120 || description.length > 1600
        || variantLabel.length > 80
        || !Number.isInteger(price) || price < 1 || price > 10000000
        || !Number.isFinite(size) || size <= 0 || size > 1000
        || (volumeL != null && (!Number.isFinite(volumeL) || volumeL <= 0 || volumeL > 100))
        || Object.entries(localSpecs).some(([field, value]) => value != null && (
          numericSpecifications.has(field) ? !Number.isInteger(value) || value < 1 : value.length > 120
        ))
        || !Object.hasOwn(categories, category) || !Object.hasOwn(materials, material)
        || !Object.hasOwn(colors, color)
        || (photos && (!photos.length || photos.length > maxPhotos || !photos.every(isPhoto)))) {
        throw new Error('Проверьте обязательные поля, размеры и фотографии');
      }
      if (oldPrice != null && (!Number.isInteger(oldPrice) || oldPrice < price || oldPrice > 10000000)) {
        throw new Error('Цена до скидки должна быть целым числом от текущей цены до 10 000 000 ₽');
      }
      if (customSpecifications.some(({ name, value }) => !name || !value || name.length > 80 || value.length > 180)) {
        throw new Error('Укажите название и значение каждой добавленной характеристики');
      }
      if (bundle && (bundle.productId === id || !byId.has(bundle.productId)
        || !Array.isArray(bundle.photos) || bundle.photos.length > maxBundlePhotos || !bundle.photos.every(isPhoto))) {
        throw new Error('Выберите другой товар и проверьте фотографии комплекта');
      }
      const groupEdit = input.syncGroup ? planGroupEdit(product, input, byId, colorVariants) : null;
      const modelId = groupEdit ? (groupEdit.rootId === id ? null : groupEdit.rootId) : input.modelId;
      const edits = readEdits();
      edits[id] = {
        ...edits[id], name, description, price, size, volumeL, category, material, color, modelId,
        siteSpecifications: localSpecs, customSpecifications, variantLabel,
      };
      if (photos) edits[id].photos = photos;
      if (oldPrice !== undefined) edits[id].oldPrice = oldPrice;
      if (bundle !== undefined) edits[id].bundle = bundle;
      if (videoId !== undefined) edits[id].videoId = videoId;
      if (groupEdit) {
        if (groupEdit.detachedId != null && groupEdit.detachedId !== id) {
          edits[groupEdit.detachedId] = { ...edits[groupEdit.detachedId], modelId: null };
        }
        if (groupEdit.members.length > 1) {
          for (const member of groupEdit.members) {
            edits[member.id] = {
              ...edits[member.id], name, description, category, sharedGroupInfo: true,
              modelId: member.id === groupEdit.rootId ? null : groupEdit.rootId,
            };
          }
        }
      } else {
        updateLegacyGroup(id, input, { color, size, volumeL, variantLabel }, byId, colorVariants, edits);
      }
      try {
        localStorage.setItem(storageKey, JSON.stringify(edits));
      } catch {
        throw new Error('Браузер не смог сохранить изменения. Уменьшите число фотографий или освободите место.');
      }
      return { previousVideoId: product.videoId, updated: snapshot().byId.get(id) };
    }

    function updateLegacyGroup(id, { category, modelId, variantIds }, choice, byId, colorVariants, edits) {
      const model = modelId == null ? null : byId.get(modelId);
      const children = colorVariants.get(id) ?? [];
      if (modelId != null && (!model || model.id === id || model.modelId != null || model.category !== category)) {
        throw new Error('Выберите основную карточку из той же категории');
      }
      const selectedChildren = model || variantIds === undefined ? children
        : [...new Set(variantIds)].map(variantId => byId.get(variantId));
      if (selectedChildren.some(child => !child || child.id === id || (child.modelId !== id
        && (child.modelId != null || child.category !== category || colorVariants.has(child.id))))) {
        throw new Error('Выберите отдельные карточки из той же категории');
      }
      const group = [choice, ...selectedChildren,
        ...(model ? [model, ...(colorVariants.get(modelId) ?? []).filter(item => item.id !== id)] : [])];
      const choices = group.map(item => JSON.stringify([item.color, item.variantLabel?.trim().toLocaleLowerCase('ru')
        || [item.size, item.volumeL ?? null]]));
      if (new Set(choices).size !== group.length) {
        throw new Error('У товаров с одинаковыми цветом и размером укажите разные названия вариантов');
      }

      const selectedIds = new Set(selectedChildren.map(child => child.id));
      for (const child of children.filter(child => !selectedIds.has(child.id))) {
        edits[child.id] = { ...edits[child.id], modelId: null };
      }
      for (const child of selectedChildren) {
        edits[child.id] = { ...edits[child.id], category, modelId: modelId ?? id };
      }
    }

    async function save(id, input) {
      const { videoFile } = input;
      let uploadId;
      if (videoFile) {
        if (!['video/mp4', 'video/webm'].includes(videoFile.type) || !videoFile.size || videoFile.size > maxVideoBytes) {
          throw new Error('Выберите видео MP4 или WebM размером до 40 МБ');
        }
        uploadId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
        try { await videoRequest('readwrite', store => store.put(videoFile, uploadId)); }
        catch { throw new Error('Не удалось сохранить видео в браузере. Попробуйте файл меньшего размера.'); }
      }
      let result;
      try {
        result = saveEdits(id, uploadId ? { ...input, videoId: uploadId } : input);
      } catch (failure) {
        await deleteVideo(uploadId);
        throw failure;
      }
      if (result.previousVideoId !== result.updated.videoId) await deleteVideo(result.previousVideoId);
      return result.updated;
    }

    return {
      ...options,
      snapshot,
      save,
      loadVideo,
      getBundle,
      defaultPhotos,
      maxPhotos,
      maxBundlePhotos,
      maxVideoBytes,
      specificationFields,
      numericSpecifications,
      sku: id => specifications[id]?.sku ?? `ELTON-${String(id).padStart(3, '0')}`,
      cover: product => product.photos?.[0] ?? defaultPhotos(product)[0],
    };
  }

  window.EltonCatalogData = { create };
})();
