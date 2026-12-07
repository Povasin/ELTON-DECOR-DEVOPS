(() => {
  'use strict';

  const number = new Intl.NumberFormat('ru-RU');
  const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 });
  let selectedName;

  const band = (row) => {
    if (row.share === null) return 'unavailable';
    if (row.share < 50) return 'low';
    if (row.share < 70) return 'medium';
    return 'good';
  };
  const shareLabel = (row) => row.share === null ? 'Нет данных' : percent.format(row.share / 100);
  const scopeLabel = (area) => area.country === 'RUS' ? 'Субъект РФ' : 'Единый кластер';

  function mount(container, { from, to }) {
    const { width, height, regions, labels, outlines } = window.EltonLocalityGeography;
    const rows = window.EltonAdminData.localSalesByCluster(from, to);
    const rowsByName = new Map(rows.map((row) => [row.name, row]));
    const areaRows = regions.map((region) => ({ ...region, ...rowsByName.get(region.name) }));
    const separateOutlines = new Set(outlines.map(({ country }) => country));
    const sortedAreas = [...areaRows].sort((a, b) => (a.share ?? Infinity) - (b.share ?? Infinity));
    const selected = rowsByName.get(selectedName) ?? sortedAreas.find((row) => row.share !== null) ?? sortedAreas[0];
    selectedName = selected.name;

    container.innerHTML = `
      <section class="admin-panel admin-locality" aria-labelledby="admin-locality-title">
        <div class="admin-panel-head">
          <div>
            <h2 id="admin-locality-title">Локальные продажи Ozon</h2>
            <p class="admin-muted">Субъекты РФ отдельно, Беларусь и Казахстан — по одному кластеру</p>
          </div>
          <ul class="admin-locality-legend" aria-label="Доля локальных продаж">
            <li class="is-low">Меньше 50 %</li>
            <li class="is-medium">От 50 до 70 %</li>
            <li class="is-good">От 70 до 100 %</li>
            <li class="is-unavailable">Нет доставок</li>
          </ul>
        </div>
        <div class="admin-locality-layout">
          <div class="admin-locality-map">
            <svg viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="admin-locality-map-title">
              <title id="admin-locality-map-title">Доля локальных продаж Ozon по субъектам и областям. Выберите территорию на карте или в списке.</title>
              ${areaRows.map((area) => `<path class="admin-locality-zone is-${band(area)}${separateOutlines.has(area.country) ? ' has-separate-outline' : ''}" data-locality-zone="${area.name}" d="${area.path}" fill-rule="evenodd" tabindex="0" role="button" aria-label="${area.name}: ${shareLabel(area)}"><title>${area.name} · ${shareLabel(area)}</title></path>`).join('')}
              ${outlines.map((outline) => `<path class="admin-locality-country-outline" d="${outline.path}"/>`).join('')}
              ${labels.map(([label, x, y]) => `<text class="admin-locality-country" x="${x}" y="${y}">${label}</text>`).join('')}
              <circle class="admin-locality-marker" r="6" />
            </svg>
          </div>
          <div class="admin-locality-sidebar">
            <div class="admin-locality-reading" aria-live="polite">
              <span class="admin-locality-country-name"></span>
              <div><h3 class="admin-locality-name"></h3><strong class="admin-locality-share"></strong></div>
              <p class="admin-muted admin-locality-volume"></p>
            </div>
            <label class="admin-locality-search-label" for="admin-locality-search">Найти регион</label>
            <input id="admin-locality-search" class="admin-locality-search" type="search" placeholder="Название области или региона" autocomplete="off">
            <ul class="admin-locality-list" aria-label="Субъекты и области по доле локальных продаж">
              ${sortedAreas.map((area) => `<li data-locality-row="${area.name}"><button type="button" class="is-${band(area)}" data-locality-area="${area.name}" aria-pressed="false">
                <span>${area.name}<small>${scopeLabel(area)} · локально ${number.format(area.localOrders)} / ${number.format(area.totalOrders)} доставок</small></span><strong>${shareLabel(area)}</strong>
              </button></li>`).join('')}
            </ul>
          </div>
        </div>
      </section>`;

    const marker = container.querySelector('.admin-locality-marker');
    const areaPaths = [...container.querySelectorAll('[data-locality-zone]')];
    const buttons = [...container.querySelectorAll('[data-locality-area]')];
    function select(name) {
      const area = areaRows.find((item) => item.name === name);
      if (!area) return;
      selectedName = name;
      const status = band(area);
      container.querySelector('.admin-locality-reading').dataset.band = status;
      container.querySelector('.admin-locality-country-name').textContent = scopeLabel(area);
      container.querySelector('.admin-locality-name').textContent = area.name;
      container.querySelector('.admin-locality-share').textContent = shareLabel(area);
      container.querySelector('.admin-locality-volume').textContent = area.total
        ? `Локально: ${number.format(area.local)} из ${number.format(area.total)} шт.`
        : 'За период доставок нет';
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.localityArea === name));
      for (const path of areaPaths) path.classList.toggle('is-selected', path.dataset.localityZone === name);
      marker.setAttribute('cx', area.x);
      marker.setAttribute('cy', area.y);
    }

    container.addEventListener('click', (event) => {
      const area = event.target.closest('[data-locality-zone], [data-locality-area]');
      if (area) select(area.dataset.localityZone ?? area.dataset.localityArea);
    });
    container.addEventListener('keydown', (event) => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-locality-zone]')) {
        event.preventDefault();
        select(event.target.dataset.localityZone);
      }
    });
    container.querySelector('.admin-locality-search').addEventListener('input', (event) => {
      const query = event.target.value.trim().toLocaleLowerCase('ru');
      for (const button of buttons) {
        const matches = button.dataset.localityArea.toLocaleLowerCase('ru').includes(query);
        button.closest('li').hidden = !matches;
      }
      for (const path of areaPaths) {
        path.classList.toggle('is-filtered', !path.dataset.localityZone.toLocaleLowerCase('ru').includes(query));
      }
    });
    select(selected.name);
  }

  window.EltonAdminLocality = { mount };
})();
