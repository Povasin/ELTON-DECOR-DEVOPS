import { useState } from "react"
import type { CSSProperties } from "react"
import { Link } from "react-router"

// Percent positions for the approved compact and wide Natural Earth maps.
const cities = [
  ["Санкт-Петербург", 17.08, 41.08, 9.09, 52.35],
  ["Москва", 16.63, 51.83, 13.09, 61.95],
  ["Уфа", 26.68, 64.87, 23.16, 64.29],
  ["Воронеж", 13.97, 58.7, 13.95, 71.34],
  ["Ярославль", 19.4, 50.8, 14.33, 57.65],
  ["Краснодар", 8.1, 67.95, 13.83, 86.59],
  ["Новосибирск", 45.58, 72.63, 37.95, 63.62],
  ["Омск", 38.69, 71.06, 32.71, 63.71],
  ["Красноярск", 52.78, 70.94, 43.42, 61.35],
  ["Владивосток", 88.32, 77.11, 64.82, 91],
  ["Екатеринбург", 30.83, 63.45, 25.7, 59.46],
  ["Пермь", 28.79, 59.53, 23.31, 56.77],
  ["Тюмень", 34.14, 64.79, 28.41, 58.74],
  ["Самара", 21.89, 64.09, 19.94, 67.83],
  ["Астана", 36.09, 77.56, 31.65, 72.49],
  ["Минск", 9.92, 46.1, 7.57, 66.21],
] as const

const countries = [
  ["Россия", 45, 48, 47.32, 43.01],
  ["Казахстан", 31.6, 84.91, 28.11, 87.13],
  ["Беларусь", 9.9, 36.5, 8.63, 58.75],
] as const

function mapPosition(x: number, y: number, wideX: number, wideY: number) {
  return {
    "--map-compact-x": `${x}%`,
    "--map-compact-y": `${y}%`,
    "--map-wide-x": `${wideX}%`,
    "--map-wide-y": `${wideY}%`,
    "--map-compact-tooltip-start": x < 15 ? "0" : "auto",
    "--map-compact-tooltip-end": x > 85 ? "0" : "auto",
    "--map-wide-tooltip-start": wideX < 15 ? "0" : "auto",
    "--map-wide-tooltip-end": wideX > 85 ? "0" : "auto",
  } as CSSProperties
}

export function StoreWarehouseMap() {
  const [activeCity, setActiveCity] = useState("")

  return (
    <figure className="store-warehouse-map">
      <div className="store-map-plot" id="store-map-plot" role="group" aria-label="16 городов на карте складов Ozon и Wildberries">
        <picture>
          <source media="(width > 980px)" srcSet="/assets/store-warehouse-map-wide.webp" width="1440" height="535" />
          <img src="/assets/store-warehouse-map-editorial.webp" width="1440" height="969" alt="Карта России, Беларуси и Казахстана" loading="lazy" decoding="async" />
        </picture>
        <p className="store-map-summary">
          <strong>16 городов</strong>
          Склады Ozon и Wildberries
        </p>
        {countries.map(([name, x, y, wideX, wideY]) => (
          <span className="store-map-country" key={name} style={mapPosition(x, y, wideX, wideY)}>{name}</span>
        ))}
        {cities.map(([name, x, y, wideX, wideY]) => (
          <button
            type="button"
            className={activeCity === name ? "store-map-pin is-active" : "store-map-pin"}
            key={name}
            style={mapPosition(x, y, wideX, wideY)}
            data-city={name}
            aria-label={name}
            aria-pressed={activeCity === name}
            onFocus={() => setActiveCity(name)}
            onClick={() => setActiveCity(name)}
            onPointerEnter={event => {
              if (event.pointerType === "mouse") setActiveCity(name)
            }}
          />
        ))}
      </div>
      <p className="sr-only" id="store-map-status" role="status">{activeCity && `На карте: ${activeCity}`}</p>
      <Link className="button button-dark store-map-link" to="/buyers/delivery">
        Условия доставки <svg className="icon" aria-hidden="true"><use href="#icon-arrow-right" /></svg>
      </Link>
    </figure>
  )
}
