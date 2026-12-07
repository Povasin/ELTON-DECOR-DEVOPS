(() => {
  'use strict';

  const plot = document.getElementById('store-map-plot');
  const status = document.getElementById('store-map-status');
  const wideMap = window.matchMedia('(width > 980px)');
  const markers = [];
  // Percent positions for the compact conic and wide equidistant Natural Earth maps.
  const cities = [
    ['Санкт-Петербург', 17.08, 41.08, 9.09, 52.35],
    ['Москва', 16.63, 51.83, 13.09, 61.95],
    ['Уфа', 26.68, 64.87, 23.16, 64.29],
    ['Воронеж', 13.97, 58.7, 13.95, 71.34],
    ['Ярославль', 19.4, 50.8, 14.33, 57.65],
    ['Краснодар', 8.1, 67.95, 13.83, 86.59],
    ['Новосибирск', 45.58, 72.63, 37.95, 63.62],
    ['Омск', 38.69, 71.06, 32.71, 63.71],
    ['Красноярск', 52.78, 70.94, 43.42, 61.35],
    ['Владивосток', 88.32, 77.11, 64.82, 91],
    ['Екатеринбург', 30.83, 63.45, 25.7, 59.46],
    ['Пермь', 28.79, 59.53, 23.31, 56.77],
    ['Тюмень', 34.14, 64.79, 28.41, 58.74],
    ['Самара', 21.89, 64.09, 19.94, 67.83],
    ['Астана', 36.09, 77.56, 31.65, 72.49],
    ['Минск', 9.92, 46.1, 7.57, 66.21],
  ];
  const countries = [
    ['Россия', 45, 48, 47.32, 43.01],
    ['Казахстан', 31.6, 84.91, 28.11, 87.13],
    ['Беларусь', 9.9, 36.5, 8.63, 58.75],
  ];

  function positionMarkers() {
    for (const { element, coordinates: [compactX, compactY, wideX, wideY] } of markers) {
      const x = wideMap.matches ? wideX : compactX;
      const y = wideMap.matches ? wideY : compactY;
      element.style.setProperty('--map-x', `${x}%`);
      element.style.setProperty('--map-y', `${y}%`);
      if (element.classList.contains('store-map-pin')) {
        element.classList.toggle('store-map-pin-start', x < 15);
        element.classList.toggle('store-map-pin-end', x > 85);
      }
    }
  }

  for (const [name, ...coordinates] of countries) {
    const label = document.createElement('span');
    label.className = 'store-map-country';
    label.textContent = name;
    markers.push({ element: label, coordinates });
    plot.append(label);
  }

  let activePin;
  for (const [name, ...coordinates] of cities) {
    const pin = document.createElement('button');
    pin.className = 'store-map-pin';
    pin.type = 'button';
    pin.dataset.city = name;
    pin.setAttribute('aria-label', name);
    pin.setAttribute('aria-pressed', 'false');
    markers.push({ element: pin, coordinates });
    plot.append(pin);

    const select = () => {
      if (activePin === pin) return;
      activePin?.classList.remove('is-active');
      activePin?.setAttribute('aria-pressed', 'false');
      pin.classList.add('is-active');
      pin.setAttribute('aria-pressed', 'true');
      status.textContent = `На карте: ${name}`;
      activePin = pin;
    };

    pin.addEventListener('click', select);
    pin.addEventListener('focus', select);
    pin.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse') select();
    });
  }

  positionMarkers();
  wideMap.addEventListener('change', positionMarkers);
})();
