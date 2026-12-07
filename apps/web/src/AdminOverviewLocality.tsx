import { useEffect, useId, useRef, useState } from "react"
import { deliveryClusters } from "./AdminOverviewClusters"
import type { AdminOverview } from "./api"
import clusterGeography from "./admin-cluster-geography.json"
// Approved map geometry from docs/02-design/assets/admin-locality-geography.js.
// Administrative boundaries are from https://www.geoboundaries.org/.
import geometry from "./admin-locality-geography.json"

const number = new Intl.NumberFormat("ru-RU")
const percent = new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 })
const countryOutlines = [...geometry.outlines, ...geometry.regions.filter(({ country }) => country === "KAZ")]

const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru").replaceAll("ё", "е")
const approvedClusters = new Map(deliveryClusters.map(name => [normalize(name), name]))
const zones = clusterGeography.zones.map(({ clusters, path }) => ({
  keys: clusters.map(normalize), names: clusters, path,
}))

type Cluster = {
  name: string
  local: number | null
  total: number | null
  share: number | null
}

function band(share: number | null) {
  if (share === null) return "unavailable"
  if (share < 0.5) return "low"
  return share < 0.7 ? "medium" : "good"
}

function shareLabel(share: number | null, total: number | null) {
  if (share !== null) return percent.format(share)
  return total === 0 ? "Нет доставок" : "Нет данных"
}

export function AdminOverviewLocality({ locality }: { locality: AdminOverview["locality"] }) {
  const [selectedKey, setSelectedKey] = useState<string>()
  const [search, setSearch] = useState("")
  const [sharedZoneKeys, setSharedZoneKeys] = useState<string[]>()
  const sharedChoice = useRef<HTMLDivElement>(null)
  const hatchId = useId()
  const chooserId = useId()
  const query = normalize(search)
  const clusters = new Map<string, Cluster>([...approvedClusters].map(([key, name]) => [key, {
    name, local: null, total: null, share: null,
  }]))
  for (const row of locality ?? []) {
    const key = normalize(row.cluster)
    clusters.set(key, {
      name: approvedClusters.get(key) ?? row.cluster,
      local: row.local,
      total: row.total,
      share: row.total > 0 ? row.local / row.total : null,
    })
  }
  const sorted = [...clusters].sort(([, a], [, b]) => (a.share ?? 2) - (b.share ?? 2))
  const activeKey = selectedKey && clusters.has(selectedKey) ? selectedKey : sorted[0][0]
  const selected = clusters.get(activeKey)!
  const activeZones = zones.filter(zone => zone.keys.includes(activeKey))
  const matches = (key: string) => key.includes(query)
  const filtered = sorted.filter(([key]) => matches(key))

  useEffect(() => {
    if (sharedZoneKeys) sharedChoice.current?.querySelector("button")?.focus()
  }, [sharedZoneKeys])

  function selectCluster(key: string) {
    setSelectedKey(key)
    setSharedZoneKeys(undefined)
  }

  function activateZone(keys: string[]) {
    if (keys.length === 1) selectCluster(keys[0])
    else setSharedZoneKeys(keys)
  }

  return (
    <section className="admin-panel admin-locality" aria-labelledby="admin-locality-title">
      <div className="admin-panel-head">
        <div>
          <h2 id="admin-locality-title">Локальные продажи Ozon</h2>
        </div>
        <ul className="admin-locality-legend" aria-label="Доля локальных продаж">
          <li className="is-low">Меньше 50 %</li>
          <li className="is-medium">От 50 до 70 %</li>
          <li className="is-good">От 70 до 100 %</li>
          <li className="is-unavailable">Нет данных</li>
          <li className="is-shared">Зона общего покрытия</li>
        </ul>
      </div>
      <div className="admin-locality-layout">
        <div className="admin-locality-map">
          <svg viewBox={`0 0 ${geometry.width} ${geometry.height}`} role="group" aria-labelledby="admin-locality-map-title">
            <title id="admin-locality-map-title">Доля локальных продаж по кластерам доставки Ozon</title>
            <defs>
              <pattern id={hatchId} className="admin-locality-hatch" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)">
                <rect width="7" height="7" />
                <path d="M 0 0 V 7" />
              </pattern>
            </defs>
            <g aria-hidden="true">
              {geometry.regions.map(({ code, path }) => <path key={code} className="admin-locality-land" d={path} fillRule="evenodd" />)}
            </g>
            {zones.map((zone, index) => {
              const shared = zone.keys.length > 1
              const cluster = clusters.get(zone.keys[0])
              const colorBand = shared ? "shared" : band(cluster?.share ?? null)
              const label = shared
                ? `Общая зона: ${zone.names.join(", ")}`
                : `${zone.names[0]}: ${shareLabel(cluster?.share ?? null, cluster?.total ?? null)}`
              return (
                <path
                  key={index}
                  className={`admin-locality-zone is-${colorBand}${zone.keys.some(matches) ? "" : " is-dimmed"}`}
                  d={zone.path}
                  fill={shared ? `url(#${hatchId})` : undefined}
                  fillRule="evenodd"
                  tabIndex={0}
                  role="button"
                  aria-pressed={zone.keys.includes(activeKey)}
                  aria-label={label}
                  aria-controls={shared ? chooserId : undefined}
                  aria-expanded={shared ? zone.keys === sharedZoneKeys : undefined}
                  onClick={() => activateZone(zone.keys)}
                  onKeyDown={event => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault()
                      activateZone(zone.keys)
                    }
                  }}
                ><title>{label}</title></path>
              )
            })}
            <g aria-hidden="true">
              {countryOutlines.map(outline => <path key={outline.country} className="admin-locality-country-outline" d={outline.path} />)}
              {geometry.labels.map(([label, x, y]) => <text key={label} className="admin-locality-country" x={x} y={y}>{label}</text>)}
              {activeZones.map((zone, index) => <path key={index} className="admin-locality-selection" d={zone.path} />)}
            </g>
          </svg>
        </div>
        <div className="admin-locality-sidebar">
          <div className="admin-locality-reading" data-band={band(selected.share)} aria-live="polite">
            <span className="admin-locality-country-name">Кластер доставки</span>
            <div><h3 className="admin-locality-name">{selected.name}</h3><strong className="admin-locality-share">{shareLabel(selected.share, selected.total)}</strong></div>
            {selected.local !== null && selected.total !== null && selected.total > 0 && (
              <p className="admin-muted admin-locality-volume">Локально: {number.format(selected.local)} из {number.format(selected.total)} шт.</p>
            )}
            {!activeZones.length && <p className="admin-muted">Для этого кластера на карте нет контура</p>}
          </div>
          <div id={chooserId} ref={sharedChoice} className="admin-locality-shared-choice" role="group" aria-label="Кластеры общей зоны" hidden={!sharedZoneKeys}>
            <p className="admin-muted">Выбрать кластер в общей зоне</p>
            <div className="admin-locality-shared-options">
              {sharedZoneKeys?.map(key => (
                <button key={key} type="button" className="admin-button" aria-pressed={key === activeKey} onClick={() => setSelectedKey(key)}>
                  {clusters.get(key)?.name}
                </button>
              ))}
            </div>
          </div>
          <label className="admin-locality-search-label" htmlFor="admin-locality-search">Найти кластер</label>
          <input id="admin-locality-search" className="admin-locality-search" type="search" placeholder="Название кластера" autoComplete="off" value={search} onChange={event => setSearch(event.target.value)} />
          {filtered.length === 0 && <p className="admin-muted">Кластеры не найдены</p>}
          <ul className="admin-locality-list" aria-label="Кластеры доставки Ozon">
            {filtered.map(([key, cluster]) => (
              <li key={key}>
                <button type="button" className={`is-${band(cluster.share)}`} aria-pressed={key === activeKey} onClick={() => selectCluster(key)}>
                  <span>{cluster.name}{cluster.local !== null && cluster.total !== null && <small>Локально {number.format(cluster.local)} / {number.format(cluster.total)} шт.</small>}</span>
                  <strong>{shareLabel(cluster.share, cluster.total)}</strong>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
