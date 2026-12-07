import { useId, useRef, useState } from "react"
import type { ReactNode } from "react"
import { isMediaUrl } from "./api"
import type { ProductContentBlock, ProductContentBlockKind } from "./api"

const maxBlocks = 8
export const maxContentBlockPhotos = 8
const blockKinds: Record<ProductContentBlockKind, string> = {
  materials: "Материалы и размеры",
  instructions: "Инструкция",
  bundle: "Комплект",
  gallery: "Галерея",
}
export type ContentBlockDraft = ProductContentBlock & { id: string; kind: ProductContentBlockKind }

export function createContentBlockDraft(block: ProductContentBlock): ContentBlockDraft {
  return { ...block, kind: block.kind ?? "materials", id: crypto.randomUUID() }
}

function BlockPhotos({ images, disabled, update, upload, actions }: {
  images: string[]
  disabled: boolean
  update: (images: string[]) => void
  upload: (files: File[]) => void
  actions: ReactNode
}) {
  const heading = useId()
  const dragged = useRef<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<number | null>(null)

  function finishDrag() {
    dragged.current = null
    setDropTarget(null)
  }

  function movePhoto(from: number, to: number) {
    if (from === to) return
    const reordered = [...images]
    const [photo] = reordered.splice(from, 1)
    reordered.splice(to, 0, photo)
    update(reordered)
  }

  return (
    <div className="admin-catalog-gallery">
      <div className="admin-catalog-gallery-head">
        <h4 id={heading}>Фотографии блока</h4>
        <span className="admin-catalog-photo-count">{images.length} из {maxContentBlockPhotos}</span>
      </div>
      {images.length > 0 && (
        <ol className="admin-catalog-photos" aria-labelledby={heading}>
          {images.map((image, index) => (
            <li className="admin-catalog-photo-slot admin-content-photo-slot" key={`${image}-${index}`}
              onDragOver={event => {
                if (dragged.current === null || disabled) return
                event.preventDefault()
                event.dataTransfer.dropEffect = "move"
                setDropTarget(index)
              }} onDrop={event => {
                if (dragged.current === null || disabled) return
                event.preventDefault()
                movePhoto(dragged.current, index)
                finishDrag()
              }}>
              <button type="button" className={dropTarget === index ? "admin-catalog-photo-tile is-drop-target" : "admin-catalog-photo-tile"}
                disabled={disabled} draggable={images.length > 1 && !disabled ? true : undefined}
                aria-label={`Фото ${index + 1}`} aria-pressed={selected === index}
                onClick={() => setSelected(selected === index ? null : index)} onKeyDown={event => {
                  if (event.key === "Escape") setSelected(null)
                }} onDragStart={event => {
                  dragged.current = index
                  event.dataTransfer.effectAllowed = "move"
                  event.dataTransfer.setData("text/plain", String(index))
                  setSelected(null)
                }} onDragEnd={finishDrag}>
                {isMediaUrl(image) && <img src={image} alt="" draggable={false} referrerPolicy="no-referrer" />}
              </button>
              {selected === index && <button type="button" className="admin-button admin-content-remove-photo" disabled={disabled}
                aria-label={`Удалить фото ${index + 1}`} title="Удалить фото" onClick={() => {
                  update(images.filter((_, position) => position !== index))
                  setSelected(null)
                }}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3" /></svg>
              </button>}
            </li>
          ))}
        </ol>
      )}
      <footer className="admin-content-block-footer">
        <label className="admin-button admin-content-add-photos admin-catalog-upload">
          <span className="admin-content-plus" aria-hidden="true">+</span>Добавить фотографии блока
          <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={disabled || images.length >= maxContentBlockPhotos}
            onChange={event => {
              const files = Array.from(event.currentTarget.files ?? [])
              event.currentTarget.value = ""
              if (files.length) upload(files)
              setSelected(null)
            }} />
        </label>
        {actions}
      </footer>
    </div>
  )
}

export function AdminProductContentBlocks({ blocks, disabled, uploadDisabled, onChange, upload, bundleFields }: {
  blocks: ContentBlockDraft[]
  disabled: boolean
  uploadDisabled: boolean
  onChange: (blocks: ContentBlockDraft[]) => void
  upload: (block: ContentBlockDraft, files: File[]) => void
  bundleFields: ReactNode
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const nonBundleFull = blocks.filter(block => block.kind !== "bundle").length >= maxBlocks
  const hasBundle = blocks.some(block => block.kind === "bundle")

  function updateBlock(id: string, fields: Partial<ProductContentBlock>) {
    onChange(blocks.map(block => block.id === id ? { ...block, ...fields } : block))
  }

  function moveBlock(index: number, offset: -1 | 1) {
    const reordered = [...blocks]
    const [block] = reordered.splice(index, 1)
    reordered.splice(index + offset, 0, block)
    onChange(reordered)
  }

  function addBlock(kind: ProductContentBlockKind) {
    setMenuOpen(false)
    onChange([...blocks, createContentBlockDraft({
      kind,
      title: kind === "bundle" ? "Дополните покупку" : blockKinds[kind],
      description: "",
      images: [],
    })])
    addButton.current?.focus()
  }

  return (
    <section className="admin-catalog-section" aria-labelledby="admin-content-blocks">
      <h3 id="admin-content-blocks">Дополнительные блоки</h3>
      {blocks.map((block, index) => {
        const number = index + 2
        const heading = `admin-content-block-${block.id}`
        const actions = (
          <div className="admin-content-block-actions">
            {blocks.length > 1 && <div className="admin-content-block-order" role="group" aria-label="Порядок блока">
              <button type="button" className="admin-button" aria-label={`Переместить блок ${number} выше`} title="Выше"
                disabled={disabled || index === 0} onClick={() => moveBlock(index, -1)}><span aria-hidden="true">↑</span></button>
              <button type="button" className="admin-button" aria-label={`Переместить блок ${number} ниже`} title="Ниже"
                disabled={disabled || index === blocks.length - 1} onClick={() => moveBlock(index, 1)}><span aria-hidden="true">↓</span></button>
            </div>}
            <button type="button" className="admin-button admin-content-remove" disabled={disabled}
              onClick={() => onChange(blocks.filter(item => item.id !== block.id))}>Удалить блок</button>
          </div>
        )
        return (
          <section className="admin-catalog-section admin-content-block" key={block.id} aria-labelledby={heading}>
            <h4 id={heading}>Блок {number} · {blockKinds[block.kind]}</h4>
            {block.kind !== "gallery" && <>
              <label className="admin-field">Заголовок блока
                <input value={block.title} maxLength={150} disabled={disabled}
                  required pattern={String.raw`.*\S.*`}
                  onChange={event => updateBlock(block.id, { title: event.target.value })} />
              </label>
              <label className="admin-field">Описание блока
                <textarea rows={3} value={block.description} maxLength={5000} disabled={disabled}
                  onChange={event => updateBlock(block.id, { description: event.target.value })} />
              </label>
            </>}
            {block.kind === "bundle" ? <>{bundleFields}<footer className="admin-content-block-footer">{actions}</footer></>
              : <BlockPhotos images={block.images} disabled={uploadDisabled}
              update={images => updateBlock(block.id, { images })}
              upload={files => upload(block, files)} actions={actions} />}
          </section>
        )
      })}
      <div className="admin-block-picker" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false)
      }} onKeyDown={event => {
        if (event.key !== "Escape" || !menuOpen) return
        event.preventDefault()
        setMenuOpen(false)
        addButton.current?.focus()
      }}>
        <button type="button" className="admin-button admin-content-add-block"
          ref={addButton} aria-expanded={menuOpen} aria-controls={menuId}
          disabled={disabled || (nonBundleFull && hasBundle)}
          onClick={() => setMenuOpen(open => !open)}><span className="admin-content-plus" aria-hidden="true">+</span>Добавить блок</button>
        <div className="admin-block-picker-options" id={menuId} role="group" aria-label="Тип блока" hidden={!menuOpen}>
          {(Object.keys(blockKinds) as ProductContentBlockKind[]).map(kind => (
            <button type="button" className="admin-button admin-catalog-secondary" key={kind}
              disabled={disabled || (kind === "bundle" ? hasBundle : nonBundleFull)}
              onClick={() => addBlock(kind)}>{blockKinds[kind]}</button>
          ))}
        </div>
      </div>
    </section>
  )
}
