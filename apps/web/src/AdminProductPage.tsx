import { useEffect, useRef, useState } from "react"
import type { FormEvent } from "react"
import { Link, useLocation, useSearchParams } from "react-router"
import { getCatalog, importProduct, isMediaUrl, publishProduct, updateProduct, uploadMedia } from "./api"
import type { CatalogProduct, ImportedProduct, ProductBundle, ProductInput, ProductSpecifications, VariantUpdate } from "./api"
import { AdminProductContentBlocks, createContentBlockDraft, maxContentBlockPhotos } from "./AdminProductContentBlocks"
import type { ContentBlockDraft } from "./AdminProductContentBlocks"
import { useAdminSession } from "./AdminSession"
import { AdminPhotoGallery, AdminProductCover, AdminProductMedia, maxBundlePhotos, maxPhotos } from "./AdminProductMedia"
import { productColors } from "./storeProductColors"

const emptyDraft = {
  title: "",
  sku: "",
  price: "",
  oldPrice: "",
  volume: "",
  specifications: {} as Partial<Record<keyof ProductSpecifications, string>>,
  description: "",
  content: { blocks: [] as ContentBlockDraft[], changed: false },
  category: "",
  color: "",
  size: "",
  material: "",
  cover_image: null as string | null,
  images: [] as string[],
  videos: [] as string[],
}

const categories = ["Вазы", "Цветы", "Композиции", "Картины"]
const materials = ["Керамика", "Текстиль", "Керамика и текстиль", "Бумага и дерево"]
const specifications = [
  ["country", "Страна-изготовитель"],
  ["weight", "Вес товара, г"],
  ["units", "Единиц в одном товаре"],
  ["warranty", "Гарантия"],
  ["production", "Вид выпуска товара"],
  ["placement", "Размещение вазы"],
  ["flower", "Сорт цветов"],
  ["plantType", "Вид растений"],
] as const

type Draft = typeof emptyDraft
type IdentifierField = "offer_id" | "sku"

function draftFromBundle(bundle?: ProductBundle | null) {
  return {
    selection: bundle?.offer_id ?? "",
    photoOfferId: bundle?.offer_id ?? "",
    images: bundle?.images ?? [],
    changed: false,
  }
}

function productEditorUrl(offerId: string) {
  return `/admin/products/edit?${new URLSearchParams({ offer_id: offerId })}`
}

function decimalToHundredths(value: string) {
  const parts = /^(\d{1,8})(?:[,.](\d{1,2}))?$/.exec(value.trim())
  if (!parts) return 0
  return Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"))
}

function draftFromProduct(product: ImportedProduct | CatalogProduct): Draft {
  return {
    ...emptyDraft,
    ...("price_kopecks" in product ? {
      price: (product.price_kopecks / 100).toLocaleString("ru-RU", { useGrouping: false }),
      oldPrice: product.old_price_kopecks == null ? "" : (product.old_price_kopecks / 100).toLocaleString("ru-RU", { useGrouping: false }),
      volume: product.volume_ml == null ? "" : (product.volume_ml / 1000).toLocaleString("ru-RU", { useGrouping: false }),
      specifications: Object.fromEntries(specifications.map(([name]) => [name, String(product.specifications?.[name] ?? "")])),
      category: product.category,
      color: product.color,
      size: product.size,
      material: product.material,
      cover_image: product.cover_image ?? null,
      content: { blocks: draftBlocks(product), changed: false },
    } : {}),
    title: product.title,
    sku: product.sku ?? "",
    description: product.description,
    images: product.images,
    videos: product.videos,
  }
}

function draftBlocks(product: CatalogProduct) {
  const blocks = (product.content_blocks ?? []).map(createContentBlockDraft)
  if (product.bundle && !blocks.some(block => block.kind === "bundle")) {
    blocks.push(createContentBlockDraft({ kind: "bundle", title: "Дополните покупку", description: "", images: [] }))
  }
  return blocks
}

function options(values: string[], selected: string) {
  return [<option key="" value="">Не выбрано</option>, ...(
    selected && !values.includes(selected) ? [...values, selected] : values
  ).map((value) => <option key={value} value={value}>{value}</option>)]
}

function displayError(error: unknown) {
  return error instanceof Error ? error.message : "Не удалось выполнить операцию."
}

export function AdminProductPage() {
  const location = useLocation()
  const [search] = useSearchParams()
  const edit = location.pathname.endsWith("/edit")
  const offerId = edit ? (search.get("offer_id") ?? "") : null
  return <ProductEditor key={offerId === null ? "new" : `edit:${offerId}`} offerId={offerId} />
}

function ProductEditor({ offerId }: { offerId: string | null }) {
  const editorForm = useRef<HTMLFormElement>(null)
  const variantInput = useRef<HTMLInputElement>(null)
  const { csrfToken: token } = useAdminSession()
  const [identifier, setIdentifier] = useState("")
  const [identifierField, setIdentifierField] = useState<IdentifierField>("offer_id")
  const [product, setProduct] = useState<ImportedProduct | CatalogProduct | null>(null)
  const [draft, setDraft] = useState(emptyDraft)
  const [products, setProducts] = useState<CatalogProduct[]>([])
  const [linkOfferId, setLinkOfferId] = useState("")
  const [variantError, setVariantError] = useState("")
  const [bundle, setBundle] = useState(draftFromBundle)
  const [catalogError, setCatalogError] = useState("")
  const [loading, setLoading] = useState(offerId !== null)
  const [operation, setOperation] = useState<"import" | "save" | "upload" | null>(null)
  const [error, setError] = useState("")
  const [status, setStatus] = useState("")
  const editing = offerId !== null || (product !== null && "price_kopecks" in product)
  const busy = loading || operation !== null
  const fieldsDisabled = busy || !product
  const variantInputDisabled = fieldsDisabled || !editing || Boolean(catalogError)
  const variantActionsDisabled = variantInputDisabled || !token.trim()
  const rootOfferId = product && "variant_root_offer_id" in product
    ? product.variant_root_offer_id ?? product.offer_id : product?.offer_id
  const group = products.filter((item) => (item.variant_root_offer_id ?? item.offer_id) === rootOfferId)
  const bundleOptions = products.filter((item) => item.offer_id !== product?.offer_id)

  useEffect(() => {
    const request = new AbortController()
    void getCatalog(request.signal).then((products) => {
      if (request.signal.aborted) return
      setProducts(products)
      if (offerId === null) return
      const found = products.find((item) => item.offer_id === offerId)
      if (!found) throw new Error("Товар с таким артикулом не найден.")
      setProduct(found)
      setDraft(draftFromProduct(found))
      setBundle(draftFromBundle(found.bundle))
    }).catch((failure: unknown) => {
      if (!request.signal.aborted) {
        setCatalogError(displayError(failure))
        if (offerId !== null) setError(displayError(failure))
      }
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false)
    })
    return () => request.abort()
  }, [offerId])

  function updateDraft<Key extends keyof Draft>(field: Key, value: Draft[Key]) {
    setDraft((current) => ({ ...current, [field]: value }))
    setStatus("")
  }

  async function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setError("")
    setStatus("")
    setOperation("import")
    try {
      const loaded = await importProduct(identifier.trim(), identifierField, token.trim())
      setProduct(loaded)
      setDraft(draftFromProduct(loaded))
      setBundle(draftFromBundle())
    } catch (failure) {
      setError(displayError(failure))
    } finally {
      setOperation(null)
    }
  }

  async function addMedia(
    files: File[],
    kind: "image" | "video",
    target: "product" | "cover" | "bundle" | ContentBlockDraft = "product",
  ) {
    if (busy || !product || !token.trim()) return
    const block = typeof target === "object" ? target : null
    const count = target === "cover" ? 0 : (block?.images ?? (target === "bundle" ? bundle.images : draft.images)).length
    const limit = target === "cover" ? 1 : block ? maxContentBlockPhotos : target === "bundle" ? maxBundlePhotos : maxPhotos
    if (kind === "image" && count + files.length > limit) {
      setError(`Можно добавить до ${limit} фотографий в галерею. Удалите лишние фотографии.`)
      return
    }
    const field = kind === "image" ? "images" : "videos"
    setError("")
    setStatus("")
    setOperation("upload")
    try {
      for (const file of files) {
        const media = await uploadMedia(file, token.trim())
        if (media.kind !== kind) throw new Error("Выберите файл подходящего формата.")
        if (block) {
          setDraft(current => ({
            ...current,
            content: {
              changed: true,
              blocks: current.content.blocks.map(item => item.id === block.id
                ? { ...item, images: [...item.images, media.url] } : item),
            },
          }))
        } else if (target === "bundle") {
          setBundle((current) => ({ ...current, changed: true, images: [...current.images, media.url] }))
        } else if (target === "cover") {
          updateDraft("cover_image", media.url)
        } else {
          setDraft((current) => ({
            ...current,
            [field]: kind === "image" ? [...current.images, media.url] : [media.url, ...current.videos.slice(1)],
          }))
        }
      }
      const uploaded = target === "cover" ? "Обложка загружена." : kind === "image" ? "Фотографии добавлены." : "Видео добавлено."
      setStatus(`${uploaded} Сохраните товар, чтобы обновить витрину.`)
    } catch (failure) {
      setError(displayError(failure))
    } finally {
      setOperation(null)
    }
  }

  function selectBundle(selection: string) {
    setBundle((current) => ({
      selection,
      photoOfferId: selection || current.photoOfferId,
      images: !selection || selection === current.photoOfferId ? current.images : [],
      changed: true,
    }))
    setError("")
    setStatus("")
  }

  function changeBlocks(blocks: ContentBlockDraft[]) {
    if (draft.content.blocks.some(block => block.kind === "bundle") && !blocks.some(block => block.kind === "bundle")) {
      setBundle({ ...draftFromBundle(), changed: true })
    }
    updateDraft("content", { blocks, changed: true })
  }

  function linkVariant() {
    if (variantActionsDisabled || !product) return
    setError("")
    setStatus("")
    const query = linkOfferId.trim()
    const target = products.find((item) => item.offer_id.toLocaleUpperCase() === query.toLocaleUpperCase())
    if (!target) {
      setVariantError(query ? "Товар с таким артикулом не найден." : "Введите артикул товара.")
      variantInput.current?.focus()
      return
    }
    const targetRoot = target.variant_root_offer_id ?? target.offer_id
    if (target.offer_id === product.offer_id || targetRoot === rootOfferId) {
      setVariantError(target.offer_id === product.offer_id
        ? "Товар нельзя объединить с самим собой." : "Товары уже объединены в одной карточке.")
      return
    }
    if (target.category !== draft.category) {
      setVariantError("Объединить можно только товары одной категории.")
      return
    }
    void save({ link_variant_offer_id: target.offer_id })
  }

  async function save(variant: VariantUpdate = {}) {
    if (busy || !product || !token.trim() || !editorForm.current?.reportValidity()) return
    setError("")
    setStatus("")
    setVariantError("")
    const {
      price: enteredPrice, oldPrice: enteredOldPrice = "", volume: enteredVolume = "",
      sku: enteredSku = "", specifications: enteredSpecs = {}, content, cover_image: cover, ...fields
    } = draft
    const price = decimalToHundredths(enteredPrice)
    if (!price) {
      setError("Укажите цену больше нуля. Можно ввести до двух знаков после запятой.")
      return
    }
    if (!draft.title.trim()) {
      setError("Введите название товара.")
      return
    }
    const oldPrice = enteredOldPrice.trim() ? decimalToHundredths(enteredOldPrice) : null
    if (oldPrice !== null && oldPrice < price) {
      setError("Цена до скидки должна быть не ниже цены сайта. Можно ввести до двух знаков после запятой.")
      return
    }
    const volume = enteredVolume.trim() ? decimalToHundredths(enteredVolume) * 10 : null
    if (volume !== null && (volume < 10 || volume > 100_000)) {
      setError("Укажите объём от 0,01 до 100 л с точностью до двух знаков после запятой.")
      return
    }
    const productSpecifications: ProductSpecifications = {}
    for (const [name, label] of specifications) {
      const value = enteredSpecs[name]?.trim() ?? ""
      if (name === "weight" || name === "units") {
        const numeric = value ? Number(value) : null
        if (numeric !== null && (!/^\d+$/.test(value) || numeric < 1 || numeric > 2_147_483_647)) {
          setError(`Введите в поле «${label}» целое число от 1 до 2 147 483 647.`)
          return
        }
        productSpecifications[name] = numeric
      } else {
        productSpecifications[name] = value || null
      }
    }
    const savedCover = "price_kopecks" in product ? product.cover_image ?? null : null
    const input: ProductInput = {
      ...fields,
      offer_id: product.offer_id,
      sku: enteredSku.trim() || null,
      price_kopecks: price,
      old_price_kopecks: oldPrice,
      volume_ml: volume,
      specifications: productSpecifications,
      ...(cover !== savedCover ? { cover_image: cover } : {}),
      ...(content.changed ? {
        content_blocks: content.blocks.map(({ kind, title, description, images }) => ({
          kind, title: title.trim(), description, images,
        })),
      } : {}),
      ...(bundle.changed ? { bundle: bundle.selection ? { offer_id: bundle.selection, images: bundle.images } : null } : {}),
    }
    setOperation("save")
    try {
      const saved = await (editing ? updateProduct({ ...input, ...variant }, token.trim()) : publishProduct(input, token.trim()))
      setProduct(saved)
      setDraft(draftFromProduct(saved))
      setBundle(draftFromBundle(saved.bundle))
      if (variant.link_variant_offer_id) setLinkOfferId("")
      setStatus(variant.link_variant_offer_id ? "Товары объединены в группу"
        : variant.unlink_variant_offer_id ? "Товар отделён" : "Товар сохранён.")
      try {
        setProducts(await getCatalog())
        setCatalogError("")
      } catch {
        setCatalogError("Изменения сохранены. Обновите страницу, чтобы снова работать со списком товаров.")
      }
    } catch (failure) {
      if (variant.link_variant_offer_id || variant.unlink_variant_offer_id) setVariantError(displayError(failure))
      else setError(displayError(failure))
    } finally {
      setOperation(null)
    }
  }

  return (
    <section className="admin-panel admin-catalog-editor"
      onPointerDownCapture={event => {
        if (!(event.target instanceof HTMLElement)) return
        const field = event.target.closest("label.admin-field")?.querySelector<HTMLElement>("input, select, textarea")
        if (field) field.dataset.pointerFocus = ""
      }}
      onBlurCapture={event => {
        if (event.target instanceof HTMLElement) delete event.target.dataset.pointerFocus
      }}>
      <div className="admin-panel-head admin-catalog-heading">
        <div>
          <h2 id="admin-catalog-editor-title">{product?.title || (editing ? "Редактирование товара" : "Новый товар")}</h2>
          {product && <p className="admin-muted">Артикул продавца {product.offer_id} · Остаток FBO {product.stock_fbo ?? "уточняется"}</p>}
        </div>
        <Link className="admin-button admin-catalog-secondary" to="/admin">К списку товаров</Link>
      </div>

      {!editing && (
        <form className="admin-toolbar" onSubmit={(event) => void load(event)} aria-label="Импорт из Ozon">
          <label className="admin-field">Поиск товара по
            <select disabled={busy} value={identifierField} onChange={(event) => {
              setIdentifierField(event.target.value === "sku" ? "sku" : "offer_id")
              setIdentifier("")
            }}>
              <option value="offer_id">Артикул продавца</option>
              <option value="sku">SKU Ozon</option>
            </select>
          </label>
          <label className="admin-field">{identifierField === "sku" ? "SKU Ozon" : "Артикул Ozon"}
            <input type="text" required maxLength={identifierField === "sku" ? 20 : 255} inputMode={identifierField === "sku" ? "numeric" : undefined} disabled={busy} value={identifier} onChange={(event) => {
              setIdentifier(event.target.value)
              setProduct(null)
              setDraft(emptyDraft)
              setError("")
            }} />
          </label>
          <button type="submit" className="admin-button admin-button-primary" disabled={busy || !token.trim() || !identifier.trim()}>
            {operation === "import" ? "Загрузка…" : "Загрузить из Ozon"}
          </button>
        </form>
      )}
      {!editing && !product && error && <p className="admin-error" role="alert">{error}</p>}
      {loading && <p className="admin-muted" role="status">Загрузка товара…</p>}

      <form ref={editorForm} className="admin-catalog-form" aria-labelledby="admin-catalog-editor-title" onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}>
        <div className="admin-catalog-column">
          <section className="admin-catalog-section" aria-labelledby="admin-catalog-basics">
            <h3 id="admin-catalog-basics">Основное</h3>
            <div className="admin-catalog-fields">
              <label className="admin-field admin-catalog-wide">Название
                <input name="name" disabled={fieldsDisabled} required maxLength={255} value={draft.title} onChange={(event) => updateDraft("title", event.target.value)} />
              </label>
              <label className="admin-field admin-catalog-wide">SKU Ozon
                <input name="sku" disabled={fieldsDisabled} inputMode="numeric" maxLength={20} pattern="[0-9]{1,20}" value={draft.sku} onChange={(event) => updateDraft("sku", event.target.value)} />
              </label>
              <label className="admin-field admin-catalog-wide">Описание
                <textarea name="description" rows={3} disabled={fieldsDisabled} maxLength={20000} value={draft.description} onChange={(event) => updateDraft("description", event.target.value)} />
              </label>
              <label className="admin-field">Цена сайта, ₽
                <input name="price" disabled={fieldsDisabled} required inputMode="decimal" maxLength={11} value={draft.price} onChange={(event) => updateDraft("price", event.target.value)} />
              </label>
              <label className="admin-field">Цена до скидки, ₽
                <input name="oldPrice" inputMode="decimal" maxLength={11} disabled={fieldsDisabled} value={draft.oldPrice ?? ""} onChange={(event) => updateDraft("oldPrice", event.target.value)} />
              </label>
              <label className="admin-field admin-catalog-wide">Категория
                <select name="category" disabled={fieldsDisabled} value={draft.category} onChange={(event) => updateDraft("category", event.target.value)}>
                  {options(categories, draft.category)}
                </select>
              </label>
            </div>
          </section>

          <section className="admin-catalog-section" aria-labelledby="admin-catalog-specs">
            <h3 id="admin-catalog-specs">Характеристики</h3>
            <div className="admin-catalog-fields">
              <label className="admin-field">Цвет
                <select name="color" disabled={fieldsDisabled} value={draft.color} onChange={(event) => updateDraft("color", event.target.value)}>
                  {options(productColors, draft.color)}
                </select>
              </label>
              <label className="admin-field">Материал
                <select name="material" disabled={fieldsDisabled} value={draft.material} onChange={(event) => updateDraft("material", event.target.value)}>
                  {options(materials, draft.material)}
                </select>
              </label>
              <label className="admin-field">Высота, см
                <input name="size" inputMode="decimal" disabled={fieldsDisabled} maxLength={120} value={draft.size} onChange={(event) => updateDraft("size", event.target.value)} />
              </label>
              <label className="admin-field">Объём, л
                <input name="volumeL" inputMode="decimal" maxLength={6} disabled={fieldsDisabled} value={draft.volume ?? ""} onChange={(event) => updateDraft("volume", event.target.value)} />
              </label>
              {specifications.map(([name, label]) => (
                <label key={name} className="admin-field">{label}
                  <input
                    name={`spec-${name}`}
                    type={name === "weight" || name === "units" ? "number" : "text"}
                    min={name === "weight" || name === "units" ? 1 : undefined}
                    max={name === "weight" || name === "units" ? 2_147_483_647 : undefined}
                    maxLength={120}
                    disabled={fieldsDisabled}
                    value={draft.specifications?.[name] ?? ""}
                    onChange={(event) => updateDraft("specifications", { ...draft.specifications, [name]: event.target.value })}
                  />
                </label>
              ))}
            </div>
            <div><button type="button" className="admin-button admin-catalog-secondary" disabled>Добавить характеристику</button></div>
          </section>

          <section className="admin-catalog-section" aria-labelledby="admin-catalog-variants">
            <h3 id="admin-catalog-variants">Варианты товара</h3>
            <div className="admin-catalog-link-sku">
              <label className="admin-field">Артикул товара для объединения
                <input
                  ref={variantInput}
                  name="linkSku"
                  maxLength={255}
                  autoComplete="off"
                  placeholder="Например, 1685652322"
                  value={linkOfferId}
                  disabled={variantInputDisabled}
                  onChange={(event) => {
                    setLinkOfferId(event.target.value)
                    setVariantError("")
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return
                    event.preventDefault()
                    linkVariant()
                  }}
                />
              </label>
              <button type="button" className="admin-button admin-button-primary" aria-label="Объединить по артикулу" title="Объединить по артикулу" disabled={variantActionsDisabled} onClick={linkVariant}>✓</button>
            </div>
            {variantError && <p className="admin-error" role="alert">{variantError}</p>}
            {group.length > 1 && !catalogError && (
              <ul className="admin-catalog-linked" aria-label="Товары в группе">
                {group.map((item) => {
                  const current = item.offer_id === product?.offer_id
                  const image = item.images.find(isMediaUrl)
                  const label = [item.color, item.size && `${item.size} см`].filter(Boolean).join(" · ")
                  return (
                    <li key={item.offer_id}>
                      <Link className="admin-catalog-linked-product" to={productEditorUrl(item.offer_id)} aria-current={current ? "page" : undefined}>
                        <img src={image ?? "/assets/logo-mark.png"} alt="" width="64" height="64" loading="lazy" referrerPolicy="no-referrer" />
                        <span className="admin-catalog-linked-copy">
                          <strong>{item.title}</strong>
                          {label && <span>{label}</span>}
                          <small>{item.offer_id}{current ? " · Открыта" : ""}</small>
                        </span>
                      </Link>
                      <button type="button" className="admin-button admin-catalog-secondary" aria-label={`Отделить ${item.offer_id}`} disabled={variantActionsDisabled} onClick={() => void save({ unlink_variant_offer_id: item.offer_id })}>Отделить</button>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="admin-catalog-column">
          <AdminProductCover
            cover={draft.cover_image}
            fallback={draft.images.find(isMediaUrl)}
            disabled={fieldsDisabled || !token.trim()}
            upload={(file) => void addMedia([file], "image", "cover")}
            remove={() => updateDraft("cover_image", null)}
          />
          <AdminProductMedia
            key={product?.offer_id ?? "empty"}
            images={draft.images}
            video={draft.videos[0]}
            disabled={fieldsDisabled || !token.trim()}
            setImages={(images) => updateDraft("images", images)}
            upload={(files, kind) => void addMedia(files, kind)}
            removeVideo={() => updateDraft("videos", draft.videos.slice(1))}
          />

          <AdminProductContentBlocks blocks={draft.content.blocks} disabled={fieldsDisabled}
            uploadDisabled={fieldsDisabled || !token.trim()} onChange={changeBlocks}
            upload={(block, files) => void addMedia(files, "image", block)}
            bundleFields={<>
              <label className="admin-field">Какой товар предложить в комплекте
                <select name="bundleProductId" required disabled={fieldsDisabled || Boolean(catalogError)}
                  value={bundle.selection} onChange={(event) => selectBundle(event.target.value)}>
                  <option value="">Выберите товар</option>
                  {bundleOptions.map((item) => (
                    <option key={item.offer_id} value={item.offer_id}>
                      {[item.title, item.color, item.size && `${item.size} см`, item.offer_id].filter(Boolean).join(" · ")}
                    </option>
                  ))}
                </select>
              </label>
              {!!catalogError && <p className="admin-muted" role="status">{catalogError}</p>}
              {bundle.selection && (
                <AdminPhotoGallery key={bundle.selection} bundle images={bundle.images}
                  disabled={fieldsDisabled || !token.trim()}
                  setImages={(images) => setBundle((current) => ({ ...current, changed: true, images }))}
                  upload={(files) => void addMedia(files, "image", "bundle")} />
              )}
            </>} />
        </div>

        <div className="admin-catalog-footer">
          <div className="admin-catalog-messages">
            <p role="status">{operation === "upload" ? "Загрузка файла…" : status}</p>
            <p className="admin-error" role="alert">{editing || product ? error : ""}</p>
          </div>
          <div className="admin-catalog-photo-actions">
            {editing && product && <Link className="admin-button admin-catalog-secondary" to="/">Открыть на витрине</Link>}
            <button type="submit" className="admin-button admin-button-primary" disabled={fieldsDisabled || !token.trim()}>
              {operation === "save" ? "Сохранение…" : "Сохранить товар"}
            </button>
          </div>
        </div>
      </form>
    </section>
  )
}
