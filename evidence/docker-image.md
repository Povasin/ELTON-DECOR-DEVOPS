# Запуск из архива образа

Скачайте архив образа и SHA256SUMS.txt из релиза v0.10.0 в корень учебной копии. Образ рассчитан на Linux amd64. Docker Desktop должен работать в режиме Linux containers.

```sh
docker load -i elton-api-v0.10.0.tar.gz
docker image inspect elton-decor-demo-api:v0.10.0
docker tag elton-decor-demo-api:v0.10.0 elton-decor-demo-api:latest
docker compose --env-file .env.demo.example -f compose.demo.yaml up -d --no-build --wait --wait-timeout 120
```

Проверки каталога, базы и Grafana описаны в REPORT.md. Образ содержит исходники приложения из коммита d372994461f18633b9e4cd9bbb0fc7d0df1445b9. Остальные образы Compose скачивает из общедоступных реестров, если их ещё нет локально.