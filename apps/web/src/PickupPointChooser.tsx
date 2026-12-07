import { useEffect, useId, useMemo, useRef, useState } from "react"
import { control, divIcon, layerGroup, map as createMap, marker, tileLayer } from "leaflet"
import type { LayerGroup, Map as LeafletMap, Marker } from "leaflet"
import { CustomerAuthError, getCheckoutPickupPoints } from "./customerAuthApi"
import type { PickupPoint } from "./customerAuthApi"
import "leaflet/dist/leaflet.css"
import "./pickup-point-chooser.css"

const defaultPosition = { lat: 57.6261, lon: 39.8845 }
const initialZoom = 12
const maximumRadius = 35
const emptyPoints: PickupPoint[] = []
const pickupIcon = divIcon({
  className: "pickup-pin",
  html: '<span aria-hidden="true"><img src="/assets/ozon-pickup-mark.svg" alt=""></span>',
  iconSize: [30, 35],
  iconAnchor: [15, 35],
})

type SearchArea = { lat: number; lon: number; radius: number }
type PickupResponse = { area: SearchArea; points: PickupPoint[]; error: string | null }

function searchArea(map: LeafletMap): SearchArea | null {
  if (map.getZoom() < 11) return null
  const center = map.getCenter().wrap()
  const bounds = map.getBounds()
  const radiusKm = Math.max(map.distance(center, bounds.getNorthWest()), map.distance(center, bounds.getSouthEast())) / 1000
  if (radiusKm > maximumRadius || Math.abs(center.lat) > 85) return null

  return { lat: Number(center.lat.toFixed(3)), lon: Number(center.lng.toFixed(3)), radius: Math.max(0.5, Math.min(maximumRadius, Math.ceil(radiusKm))) }
}

function normalizeAddress(value: string) {
  return value.toLocaleLowerCase("ru-RU").replaceAll("ё", "е")
}

export default function PickupPointChooser({ selected, onSelect, disabled, confirmSelection = true, onCancel }: {
  selected: PickupPoint | null
  onSelect: (point: PickupPoint) => void
  disabled: boolean
  confirmSelection?: boolean
  onCancel?: () => void
}) {
  const filterId = useId()
  const mapRoot = useRef<HTMLDivElement>(null)
  const markersRef = useRef<LayerGroup | null>(null)
  const markerById = useRef(new Map<string, Marker>())
  const currentRequest = useRef<AbortController | null>(null)
  const initialPosition = useRef(selected ? { lat: selected.latitude, lon: selected.longitude } : defaultPosition)
  const [pendingCandidate, setPendingCandidate] = useState(selected)
  const candidate = confirmSelection ? pendingCandidate : selected
  const choosePoint = confirmSelection ? setPendingCandidate : onSelect
  const [area, setArea] = useState<SearchArea | null>(null)
  const [moving, setMoving] = useState(true)
  const [response, setResponse] = useState<PickupResponse | null>(null)
  const [revision, setRevision] = useState(0)
  const [filter, setFilter] = useState("")
  const [tileError, setTileError] = useState(false)

  useEffect(() => {
    const node = mapRoot.current
    if (!node) return

    const { lat, lon } = initialPosition.current
    const map = createMap(node, {
      minZoom: 3,
      maxZoom: 19,
      maxBounds: [[-85, -180], [85, 180]],
      maxBoundsViscosity: 1,
      trackResize: false,
      scrollWheelZoom: true,
      zoomControl: false,
    }).setView([lat, lon], initialZoom)
    markersRef.current = layerGroup().addTo(map)
    const zoom = control.zoom({ position: "topright", zoomInTitle: "Приблизить", zoomOutTitle: "Отдалить" })
    zoom.addTo(map)
    map.attributionControl.setPrefix(false)
    const tiles = tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>',
      noWrap: true,
      maxZoom: 19,
      keepBuffer: 0,
      updateWhenIdle: true,
      updateWhenZooming: false,
      referrerPolicy: "strict-origin-when-cross-origin",
    })
    tiles.on("tileerror", () => setTileError(true))
    tiles.on("tileload", () => setTileError(false))
    tiles.addTo(map)

    function movementStarted() {
      currentRequest.current?.abort()
      setMoving(true)
      setArea(null)
    }

    function movementFinished() {
      setMoving(false)
      const next = searchArea(map)
      setArea(previous => previous?.lat === next?.lat && previous?.lon === next?.lon && previous?.radius === next?.radius ? previous : next)
    }

    map.on("movestart zoomstart", movementStarted)
    map.on("moveend resize", movementFinished)
    // Keep the geographic center when the visible checkout changes size.
    const observer = new ResizeObserver(() => {
      if (node.clientWidth && node.clientHeight) map.invalidateSize()
    })
    observer.observe(node)
    movementFinished()

    return () => {
      observer.disconnect()
      currentRequest.current?.abort()
      markersRef.current = null
      tiles.off()
      map.remove()
    }
  }, [])

  useEffect(() => {
    if (!area) return
    const controller = new AbortController()
    currentRequest.current = controller
    const timer = window.setTimeout(() => {
      void getCheckoutPickupPoints(area.lat, area.lon, area.radius, controller.signal)
        .then(({ points }) => {
          if (!Array.isArray(points)) throw new Error("Пункты выдачи недоступны")
          if (!controller.signal.aborted) setResponse({ area, points, error: null })
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          const message = error instanceof CustomerAuthError && error.status === 401
            ? "Время входа истекло. Войдите в личный кабинет снова."
            : "Не удалось загрузить пункты выдачи. Попробуйте ещё раз."
          setResponse({ area, points: [], error: message })
        })
    }, 350)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [area, revision])

  const result = response?.area === area ? response : null
  const points = result?.points ?? emptyPoints
  const visiblePoints = useMemo(() => {
    const terms = normalizeAddress(filter).trim().split(/\s+/).filter(Boolean)
    return terms.length ? points.filter(point => {
      const address = normalizeAddress(point.address)
      return terms.every(term => address.includes(term))
    }) : points
  }, [filter, points])

  useEffect(() => {
    const markers = markersRef.current
    if (!markers) return
    markers.clearLayers()
    markerById.current.clear()
    for (const point of visiblePoints) {
      const pin = marker([point.latitude, point.longitude], {
        title: point.address,
        alt: point.address,
        icon: pickupIcon,
      })
      pin.on("add", () => pin.getElement()?.setAttribute("aria-label", point.address))
      pin.on("click", () => choosePoint(point))
      pin.addTo(markers)
      markerById.current.set(point.id, pin)
    }
  }, [choosePoint, visiblePoints])

  useEffect(() => {
    for (const [id, pin] of markerById.current) {
      const active = id === candidate?.id
      pin.getElement()?.classList.toggle("is-selected", active)
      pin.getElement()?.setAttribute("aria-pressed", String(active))
      pin.setZIndexOffset(active ? 200 : 0)
    }
  }, [candidate?.id, visiblePoints])

  return (
    <div className="pickup-chooser" inert={disabled}>
      <div className="pickup-chooser-results">
        <div className="pickup-map-area">
          <div className="pickup-map" ref={mapRoot} role="region" aria-label="Карта пунктов выдачи Ozon" />
          {tileError && <p className="pickup-tile-status" role="status">Подложка карты пока недоступна. Можно выбрать пункт в списке.</p>}
        </div>
        <section className="pickup-list" aria-label="Пункты выдачи рядом">
          <label className="checkout-field" htmlFor={filterId}>Адрес в списке
            <input id={filterId} type="search" value={filter} placeholder="Улица или номер дома" onChange={event => setFilter(event.target.value)}
              onKeyDown={event => { if (event.key === "Enter") event.preventDefault() }} />
          </label>
          {(!area || !result) && <p className="pickup-chooser-status" role="status">
            {moving || area ? "Загружаем пункты выдачи…" : "Приблизьте карту, чтобы увидеть пункты выдачи."}
          </p>}
          {result?.error && <div className="pickup-chooser-status" role="status"><p>{result.error}</p>
            <button type="button" className="button button-outline" onClick={() => { setResponse(null); setRevision(value => value + 1) }}>Повторить</button>
          </div>}
          {result && !result.error && !visiblePoints.length && <p className="pickup-chooser-status" role="status">
            {points.length ? "В этом списке нет адресов по запросу." : "Рядом с центром карты пунктов выдачи нет. Переместите карту."}
          </p>}
          {visiblePoints.length > 0 && <ul aria-label="Адреса пунктов выдачи">
            {visiblePoints.map(point => <li key={point.id}>
              <button type="button" aria-pressed={candidate?.id === point.id} onClick={() => choosePoint(point)}>{point.address}</button>
            </li>)}
          </ul>}
        </section>
      </div>
      <footer className="pickup-chooser-footer">
        <p role="status">{candidate?.address ?? "Выберите пункт на карте или в списке."}</p>
        {confirmSelection && (
          <div className="pickup-chooser-actions">
            {onCancel && <button className="button button-outline" type="button" onClick={onCancel}>Отмена</button>}
            <button className="button button-dark" type="button" disabled={!candidate || candidate.id === selected?.id}
              onClick={() => { if (candidate) onSelect(candidate) }}>Подтвердить выбор</button>
          </div>
        )}
      </footer>
    </div>
  )
}
