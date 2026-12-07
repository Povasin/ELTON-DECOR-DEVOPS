# Итоговый проект DevOps — ELTON & DECOR

Основной продукт — интернет-магазин декора ELTON & DECOR. Для защиты используется учебный запуск REST API каталога. Он поднимает FastAPI, PostgreSQL 17, Prometheus, Blackbox Exporter и Grafana с двумя вымышленными товарами. Исходная версия приложения — `v0.10.0`, коммит `d372994461f18633b9e4cd9bbb0fc7d0df1445b9`. [Рабочая витрина ELTON & DECOR](https://elton-decor.ru/).

## Как повторить демонстрацию

В корне проекта выполните команду. Нужен запущенный Docker с Compose и доступ к реестрам образов при первом запуске.

```sh
docker compose --env-file .env.demo.example -f compose.demo.yaml up -d --build --wait --wait-timeout 120
```

```sh
curl -fsS http://127.0.0.1:18180/health
curl -fsS http://127.0.0.1:18180/api/products
```

На Windows используйте `curl.exe`. Оба запроса должны вернуть HTTP 200. Первый возвращает `{"status":"ok"}`, второй — JSON с товарами `demo-vase` и `demo-bouquet`. [Команды запуска и остановки](README.md#учебный-запуск-rest-api)

## Архитектура

```mermaid
flowchart LR
    U["curl / JMeter"] --> API["FastAPI"]
    API --> DB["PostgreSQL 17"]
    P["Prometheus"] -->|"/metrics"| API
    P --> B["Blackbox Exporter"]
    B -->|"/health"| API
    G["Grafana"] --> P
```

API применяет миграции Alembic и загружает демоданные перед стартом. `/health` проверяет соединение с базой. Prometheus собирает счётчики запросов и гистограмму длительности. Blackbox Exporter отдельно проверяет доступность API вместе с PostgreSQL. [Dockerfile](apps/api/Dockerfile) · [Миграции](apps/api/migration/versions) · [Демоданные](scripts/seed-demo-catalog.py) · [Инструментирование API](apps/api/src/http_metrics.py) · [Контракт REST API](contracts/openapi.yaml)

## Чек-лист и доказательства

| № | Требование | Что проверено и где смотреть |
|---:|---|---|
| 1 | Публичный Git-репозиторий | [Учебный репозиторий](https://github.com/Povasin/ELTON-DECOR-DEVOPS) открывается без доступа к рабочему репозиторию магазина. |
| 2 | Секреты исключены | Исходники и история учебной копии проверены Gitleaks 8.30.1. Учебному стенду нужны только демонстрационные значения. [.gitignore](.gitignore) · [.dockerignore](.dockerignore) · [Настройки демо](.env.demo.example) · [Проверка GitHub Secrets](evidence/github-secrets.json) |
| 3 | README с инструкцией | Из корня проекта доступны команды запуска, проверки и остановки. [README](README.md#учебный-запуск-rest-api) |
| 4 | Два HTTP-эндпоинта | `/health` проверяет PostgreSQL. `/api/products` возвращает два демотовара. Команды и ожидаемые ответы приведены выше. |
| 5 | CI при push и PR | [Успешный прогон на main](https://github.com/Povasin/ELTON-DECOR-DEVOPS/actions/runs/47797994285) · [Проверка с намеренно падающим тестом](https://github.com/Povasin/ELTON-DECOR-DEVOPS/actions/runs/47798070088) · [Скриншоты и шаги CI](evidence/README.md#github-actions) · [Workflow CI](.github/workflows/ci.yml) |
| 6 | Статический анализ | CI запускает Ruff, ESLint и проверку типов TypeScript. [Ruff](apps/api/pyproject.toml) · [ESLint](apps/web/eslint.config.mjs) · [Шаги CI](https://github.com/Povasin/ELTON-DECOR-DEVOPS/actions/workflows/ci.yml) |
| 7 | Compose одной командой | Compose запускает API, базу и мониторинг. Миграции и демоданные применяются автоматически. [Compose](compose.demo.yaml) |
| 8 | Версионированный образ | Образ API elton-decor-demo-api:v0.10.0 доступен в архиве. Docker load и запуск на новой базе проверены. [Релиз](https://github.com/Povasin/ELTON-DECOR-DEVOPS/releases/tag/v0.10.0) · [Архив образа](https://github.com/Povasin/ELTON-DECOR-DEVOPS/releases/download/v0.10.0/elton-api-v0.10.0.tar.gz) · [Команды запуска](evidence/docker-image.md) · [Скриншот релиза](evidence/github-release.png) |
| 9 | Prometheus и Grafana | Дашборд показывает нагрузку, p95, 5xx и доступность. Скриншот сделан во время нагрузочной проверки. [Prometheus](monitoring/prometheus.yml) · [Дашборд](monitoring/grafana/dashboards/elton-api.json) · [Скриншот](docs/other/devops/grafana-load-2026-12-07.png) · [Живая Grafana после запуска](http://127.0.0.1:13000/d/elton-api) |
| 10 | Нагрузочный тест с отчётом | Два прогона JMeter на локальном каталоге: 5,02 и 20,04 запроса/с, всего 1 500 ответов, 0 ошибок, p95 — 9 и 7 мс. [Сценарий](tests/load/catalog.jmx) · [Команда](tests/load/README.md) · [Отчёт](docs/other/devops/LOAD_TEST_2026-12-07.md) · [Исходные измерения](docs/other/devops/load-results-2026-12-07.zip) |

Исторические прогоны доступны участникам рабочего репозитория. [Сводка шагов, результаты и проверка секретов](docs/other/devops/SUBMISSION_EVIDENCE.md) · [Выгрузка статусов GitHub Actions](evidence/github-actions.json).

## Порядок защиты

1. Показать изменение в Git, зелёный CI и пример ошибки Playwright в красном прогоне.
2. Открыть результаты релиза, показать версию и связь образа с коммитом.
3. Поднять учебный стенд одной командой и проверить два HTTP-эндпоинта.
4. Открыть Grafana и показать частоту запросов, p95, ошибки 5xx и результат проверки `/health`.
5. Показать сценарий JMeter, таблицу двух прогонов и графики за тот же интервал.

## Границы проверки

Нагрузочный тест покрывает чтение каталога при частоте до 20 запросов в секунду на одном учебном компьютере. На стенде нет боевых данных и ключей внешних сервисов. Производительность рабочего магазина, заказы и оплата выходят за границы этой проверки.
