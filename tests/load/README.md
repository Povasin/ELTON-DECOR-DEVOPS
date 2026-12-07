# Нагрузочная проверка каталога

Сценарий [catalog.jmx](catalog.jmx) обращается к `GET http://127.0.0.1:18180/api/products`. Для каждого запроса JMeter проверяет HTTP 200 и наличие двух учебных артикулов, `demo-vase` и `demo-bouquet`.

Запустите [учебный Compose](../../README.md#учебный-запуск-rest-api). Установите [Apache JMeter 5.6.3](https://jmeter.apache.org/download_jmeter.cgi) и Java. Пример для PowerShell, выполните из корня репозитория и укажите полный путь к JAR:

```powershell
$jmeterJar = 'C:\tools\apache-jmeter-5.6.3\bin\ApacheJMeter.jar'
$results = 'test-results/load-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
New-Item -ItemType Directory -Force $results | Out-Null

java -jar $jmeterJar -n -t tests/load/catalog.jmx -Jthreads=10 -Jduration=60 -Jsamples_per_minute=300 -l "$results/catalog-5rps.jtl" -j "$results/catalog-5rps.log" -e -o "$results/jmeter-5rps"
if ($LASTEXITCODE -ne 0) { throw 'JMeter завершился с ошибкой' }
Start-Sleep -Seconds 30
java -jar $jmeterJar -n -t tests/load/catalog.jmx -Jthreads=10 -Jduration=60 -Jsamples_per_minute=1200 -l "$results/catalog-20rps.jtl" -j "$results/catalog-20rps.log" -e -o "$results/jmeter-20rps"
if ($LASTEXITCODE -ne 0) { throw 'JMeter завершился с ошибкой' }
```

Частота задаётся на всю группу потоков. 300 и 1200 запросов в минуту соответствуют целевым 5 и 20 запросам в секунду. Проверьте долю ошибок и фактическую частоту в `statistics.json` или `index.html` каждого отчёта. Если для учебного Compose выбран другой локальный порт, передайте его через `-Jport`.

На [дашборде учебной Grafana](http://127.0.0.1:13000/d/elton-api) выберите интервал обоих прогонов. Сопоставьте частоту, p95 и ошибки 5xx с результатами JMeter. Prometheus собирает данные учебного API каждые 5 секунд. Grafana показывает оценку p95 по серверной гистограмме.

[Отчёт прогона от 7 декабря 2026 года](../../docs/other/devops/LOAD_TEST_2026-12-07.md).
