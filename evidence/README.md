# Доказательства для защиты

## ELTON & DECOR

Основной продукт — интернет-магазин декора ELTON & DECOR. Учебный репозиторий демонстрирует DevOps-процесс для REST API каталога. [Рабочая витрина](https://elton-decor.ru/).

![Витрина магазина ELTON & DECOR](elton-decor-storefront.png)

## GitHub Actions

[Успешный CI на main](https://github.com/Povasin/ELTON-DECOR-DEVOPS/actions/runs/47797994285) показывает, что статический анализ, компонентные тесты, интеграция с PostgreSQL, сборка фронтенда, Playwright и аудит зависимостей прошли.

![Зелёный прогон CI на основной ветке](github-actions-success.png)

[Неуспешный CI на отдельном PR](https://github.com/Povasin/ELTON-DECOR-DEVOPS/actions/runs/47798070088) показывает, что намеренно неверное ожидание Vitest останавливает прогон на шаге Frontend component tests. [Демонстрационный PR №1](https://github.com/Povasin/ELTON-DECOR-DEVOPS/pull/1).

![Красный прогон CI в демонстрационной ветке](github-actions-failure.png)

[Выгрузка статусов и шагов двух публичных прогонов](github-actions-public.json).

## Docker-образ

[Релиз v0.10.0](https://github.com/Povasin/ELTON-DECOR-DEVOPS/releases/tag/v0.10.0) содержит экспорт образа API и контрольную сумму SHA-256. [Команды запуска](docker-image.md).

![Релиз с экспортом Docker-образа](github-release.png)

## Мониторинг и нагрузка

[Рабочий график Grafana за оба прогона JMeter](../docs/other/devops/grafana-load-2026-12-07.png) · [Отчёт о нагрузке и исходные измерения](../docs/other/devops/LOAD_TEST_2026-12-07.md).

## GitHub Secrets

Для учебной копии GitHub API подтвердил отсутствие секретов репозитория и окружений. Выгрузка содержит только счётчики. [Результат проверки](github-secrets.json) · [Проверка Git на секреты](../docs/other/devops/SUBMISSION_EVIDENCE.md).
