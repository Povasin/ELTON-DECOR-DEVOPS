# ELTON & DECOR — итоговый проект DevOps

Основной продукт — интернет-магазин декора ELTON & DECOR. В учебной копии показан DevOps-процесс для REST API каталога. [Рабочая витрина ELTON & DECOR](https://elton-decor.ru/).

[Отчёт и доказательства для защиты DevOps](REPORT.md) · [GitHub Actions](https://github.com/Povasin/ELTON-DECOR-DEVOPS/actions) · [Docker-образ](https://github.com/Povasin/ELTON-DECOR-DEVOPS/releases/tag/v0.10.0) · [Скриншоты и доказательства](evidence/README.md).

## Учебный запуск REST API

Нужны запущенный Docker и Docker Compose. Из корня репозитория выполните одну команду:

```sh
docker compose --env-file .env.demo.example -f compose.demo.yaml up -d --build --wait --wait-timeout 120
```

Compose поднимает отдельную PostgreSQL, собирает API из исходников, применяет миграции Alembic и добавляет два вымышленных товара. Рабочий `.env` и ключи Ozon для этого стенда не нужны. База доступна только в сети Compose, API отвечает на `127.0.0.1:18180`. Первый запуск скачивает образы и зависимости. Если этот порт занят, задайте другой в `DEMO_API_PORT` в `.env.demo.example` и подставьте его в команды ниже.

```sh
curl -fsS http://127.0.0.1:18180/health
curl -fsS http://127.0.0.1:18180/api/products
```

В Windows PowerShell используйте `curl.exe`. Оба запроса должны вернуть HTTP 200. `/health` возвращает `{"status":"ok"}` после проверки подключения к базе. `/api/products` на чистом стенде возвращает массив из двух товаров. У `demo-vase` цена `price_kopecks: 79000` и `in_stock: true`, у `demo-bouquet` цена `price_kopecks: 59000` и `in_stock: false`.

Для остановки используйте `docker compose --env-file .env.demo.example -f compose.demo.yaml down`. Данные учебной базы сохраняются в отдельном томе. При повторном запуске демотовары не дублируются.

### Мониторинг учебного API

Эта же команда запускает Prometheus, Blackbox Exporter и Grafana. Интерфейсы мониторинга доступны на localhost. Grafana автоматически подключается к Prometheus и открывает дашборд в режиме просмотра без входа.

- [Дашборд Grafana](http://127.0.0.1:13000/d/elton-api) показывает запросы в секунду, время ответа p95, ошибки 5xx и доступность API.
- [Цели Prometheus](http://127.0.0.1:19090/targets) показывают два задания сбора. `elton-api` читает `/metrics` каждые 5 секунд. `elton-health` забирает результат отдельного HTTP-запроса Blackbox Exporter к `/health`. `probe_success` равен `1`, когда `/health` вернул HTTP 200, и `0` при сбое проверки. Метрика `up` показывает, удалось ли собрать данные.

Чтобы на дашборде появились запросы и время ответа, отправьте серию запросов к каталогу. Пример для PowerShell:

```powershell
1..30 | ForEach-Object {
    curl.exe -fsS --noproxy "*" http://127.0.0.1:18180/api/products -o NUL
    if ($LASTEXITCODE -ne 0) { throw "Проверка каталога не прошла" }
    Start-Sleep -Seconds 1
}
```

Откройте дашборд и дождитесь обновления. Проверки `/health` исключены из графиков запросов, времени ответа и ошибок. Если порт занят, измените `DEMO_GRAFANA_PORT` или `DEMO_PROMETHEUS_PORT` в `.env.demo.example` и подставьте его в адрес.

[Скриншот дашборда во время нагрузки](docs/other/devops/grafana-load-2026-12-07.png).


Сценарий и команды нагрузочного теста описаны в [tests/load/README.md](tests/load/README.md). Конфигурация GitHub Actions находится в [.github/workflows/ci.yml](.github/workflows/ci.yml).