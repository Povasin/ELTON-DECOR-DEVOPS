# Подтверждения сборки и проверок

Состояния прогонов получены из API GitHub Actions 7 декабря 2026 года. Ссылки на рабочие прогоны открываются у участников приватного репозитория ELTON & DECOR.

| Проверка | Результат |
|---|---|
| [CI для PR с учебным стендом](https://github.com/Povasin/ELTON-DECOR---ONLINE-STORE/actions/runs/47788306593) | Успех. Ruff, ESLint, TypeScript, тесты фронтенда, интеграционные тесты API с PostgreSQL, сборка, Playwright и аудит зависимостей прошли. |
| [Пример обнаруженной ошибки](https://github.com/Povasin/ELTON-DECOR---ONLINE-STORE/actions/runs/47641152492) | Ошибка Playwright в проверке согласия на Яндекс Метрику. На шаге Browser end-to-end tests прошли 13 тестов, один завершился ошибкой `route.fulfill: Fetch response has been disposed`. CI вернул ошибку. |
| [Релиз v0.10.0](https://github.com/Povasin/ELTON-DECOR---ONLINE-STORE/actions/runs/47789290585) | Успех. Проверены тег и исходники, собраны и просканированы образы, выполнены публикация в GHCR и развёртывание с проверкой HTTP. Исходный коммит `d372994461f18633b9e4cd9bbb0fc7d0df1445b9`. |
| Проверка Git на секреты | Gitleaks 8.30.1 проверил 97 коммитов истории доступных локально ссылок через `git --log-opts=--all`. Совпадений нет. Это проверка по правилам сканера. |
| GitHub Secrets рабочего репозитория | Запрос к API показал 0 секретов уровня репозитория и 2 в окружении `production`. Получены только метаданные. Учебному запуску эти секреты не нужны. |
| Локальный экспорт образа | В отдельном учебном проекте выполнены `docker load` и запуск Compose без сборки. На новой PostgreSQL применена миграция `0019_wildberries_reviews`, `/health` и каталог ответили, Grafana загрузила 31 панель, Prometheus подтвердил доступность `/health`. Версия образа `elton-decor-demo-api:v0.10.0`. |

Публичные прогоны учебной копии доступны в [GitHub Actions](https://github.com/Povasin/ELTON-DECOR-DEVOPS/actions). Метаданные исторических проверок приложены в [выгрузке](../../../evidence/github-actions.json).
