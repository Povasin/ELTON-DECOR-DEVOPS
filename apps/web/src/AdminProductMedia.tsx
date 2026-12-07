import { useId, useRef, useState } from "react"
import type { ChangeEvent } from "react"
import { isMediaUrl } from "./api"

const demoPhotoSlots = 7
export const maxPhotos = 20
export const maxBundlePhotos = 6

type PhotoGalleryProps = {
  images: string[]
  disabled: boolean
  setImages: (images: string[]) => void
  upload: (files: File[]) => void
  bundle?: boolean
}

type MediaProps = Omit<PhotoGalleryProps, "upload" | "bundle"> & {
  video: string | undefined
  upload: (files: File[], kind: "image" | "video") => void
  removeVideo: () => void
}

function selectedFiles(event: ChangeEvent<HTMLInputElement>) {
  const files = Array.from(event.currentTarget.files ?? [])
  event.currentTarget.value = ""
  return files
}

export function AdminPhotoGallery({ images, disabled, setImages, upload, bundle = false }: PhotoGalleryProps) {
  const heading = useId()
  const help = useId()
  const photoFile = useRef<HTMLInputElement>(null)
  const dragged = useRef<number | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [dropTarget, setDropTarget] = useState<number | null>(null)
  const limit = bundle ? maxBundlePhotos : maxPhotos

  function movePhoto(from: number, to: number) {
    if (from === to || !images[from]) return
    const next = [...images]
    const [photo] = next.splice(from, 1)
    next.splice(to, 0, photo)
    setSelected(null)
    setImages(next)
  }

  function selectTile(index: number) {
    if (selected !== null && selected !== index) {
      movePhoto(selected, index)
    } else if (images[index]) {
      setSelected(selected === index ? null : index)
    } else {
      photoFile.current?.click()
    }
  }

  return (
    <div className="admin-catalog-gallery">
      <div className="admin-catalog-gallery-head">
        <h4 id={heading}>{bundle ? "Фотографии комплекта" : "Фотографии товара"}</h4>
        <span className="admin-catalog-photo-count">{images.length} из {limit}</span>
      </div>
      <p id={help} className="admin-muted">{bundle ? "Без загруженных фото на витрине будет обложка товара из комплекта." : "Перетащите фото или нажмите на него и выберите ячейку."}</p>
      <ol className={bundle ? "admin-catalog-photos" : "admin-catalog-photos admin-catalog-main-photos"} aria-labelledby={heading} aria-describedby={help}>
        {Array.from({ length: Math.max(bundle ? maxBundlePhotos : demoPhotoSlots, images.length) }, (_, index) => {
          const photo = images[index]
          return (
            <li key={index} className="admin-catalog-photo-slot">
              <button
                type="button"
                className={dropTarget === index ? "admin-catalog-photo-tile is-drop-target" : "admin-catalog-photo-tile"}
                aria-label={photo ? `Фото ${index + 1}` : `Добавить фото, ячейка ${index + 1}`}
                aria-pressed={photo ? selected === index : undefined}
                draggable={photo && !disabled ? true : undefined}
                disabled={disabled}
                onClick={() => selectTile(index)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setSelected(null)
                }}
                onDragStart={(event) => {
                  if (!photo || disabled) {
                    event.preventDefault()
                    return
                  }
                  dragged.current = index
                  event.dataTransfer.effectAllowed = "move"
                  event.dataTransfer.setData("text/plain", String(index))
                }}
                onDragOver={(event) => {
                  if (dragged.current === null || disabled) return
                  event.preventDefault()
                  event.dataTransfer.dropEffect = "move"
                  setDropTarget(index)
                }}
                onDrop={(event) => {
                  if (dragged.current === null || disabled) return
                  event.preventDefault()
                  movePhoto(dragged.current, index)
                  dragged.current = null
                  setDropTarget(null)
                }}
                onDragEnd={() => {
                  dragged.current = null
                  setDropTarget(null)
                }}
              >
                {photo && isMediaUrl(photo)
                  ? <img src={photo} alt="" draggable={false} referrerPolicy="no-referrer" />
                  : <span aria-hidden="true">+</span>}
              </button>
            </li>
          )
        })}
      </ol>
      <div className="admin-catalog-photo-actions">
        <label className="admin-button admin-catalog-secondary admin-catalog-upload">{bundle ? "Добавить фото комплекта" : "Добавить фотографии"}
          <input ref={photoFile} name={bundle ? "bundleFiles" : "files"} type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={disabled} onChange={(event) => {
            const files = selectedFiles(event)
            if (files.length) upload(files)
            setSelected(null)
          }} />
        </label>
        <button type="button" className="admin-button admin-catalog-secondary" hidden={selected === null} disabled={disabled} onClick={() => {
          setImages(images.filter((_, index) => index !== selected))
          setSelected(null)
        }}>Удалить выбранное фото</button>
      </div>
    </div>
  )
}

export function AdminProductCover({ cover, fallback, disabled, upload, remove }: {
  cover: string | null
  fallback: string | undefined
  disabled: boolean
  upload: (file: File) => void
  remove: () => void
}) {
  const uploaded = cover && isMediaUrl(cover) ? cover : null
  const preview = uploaded ?? fallback

  return (
    <section className="admin-catalog-section" aria-labelledby="admin-catalog-cover">
      <h3 id="admin-catalog-cover">Обложка в каталоге</h3>
      <div className="admin-catalog-gallery">
        {preview && <img className="admin-catalog-cover-preview" src={preview} alt="Обложка товара" referrerPolicy="no-referrer" />}
        {!uploaded && <p className="admin-muted">Если обложка не загружена, в каталоге показывается первое фото товара.</p>}
        <div className="admin-catalog-photo-actions">
          <label className="admin-button admin-catalog-secondary admin-catalog-upload">{uploaded ? "Заменить обложку" : "Загрузить обложку"}
            <input name="coverFile" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Загрузить обложку" disabled={disabled} onChange={(event) => {
              const [file] = selectedFiles(event)
              if (file) upload(file)
            }} />
          </label>
          {uploaded && <button type="button" className="admin-button admin-catalog-secondary" disabled={disabled} onClick={remove}>Убрать отдельную обложку</button>}
        </div>
      </div>
    </section>
  )
}

export function AdminProductMedia({ images, video, disabled, setImages, upload, removeVideo }: MediaProps) {
  const videoFile = useRef<HTMLInputElement>(null)

  return (
    <section className="admin-catalog-section" aria-labelledby="admin-catalog-media">
      <h3 id="admin-catalog-media">Блок 1 · Фото и видео</h3>

      <AdminPhotoGallery images={images} disabled={disabled} setImages={setImages} upload={(files) => upload(files, "image")} />

      <div className="admin-catalog-gallery admin-catalog-video-block">
        <h4>Видео товара</h4>
        <p className="admin-muted">Одно видео в формате MP4 или WebM, до 64 МБ.</p>
        <button type="button" className="admin-catalog-photo-tile admin-catalog-video-slot" aria-label="Добавить видео" hidden={Boolean(video)} disabled={disabled} onClick={() => videoFile.current?.click()}><span aria-hidden="true">+</span></button>
        {video && isMediaUrl(video) && <video className="admin-catalog-video" src={video} controls playsInline preload="metadata" aria-label="Видео товара" />}
        <div className="admin-catalog-photo-actions">
          <label className="admin-button admin-catalog-secondary admin-catalog-upload" hidden={!video}>Заменить видео
            <input ref={videoFile} name="videoFile" type="file" accept="video/mp4,video/webm,.mp4,.webm" aria-label="Загрузить видео товара" disabled={disabled} onChange={(event) => {
              const files = selectedFiles(event)
              if (files.length) upload(files, "video")
            }} />
          </label>
          <button type="button" className="admin-button admin-catalog-secondary" hidden={!video} disabled={disabled} onClick={removeVideo}>Удалить видео</button>
        </div>
      </div>
    </section>
  )
}
