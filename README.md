# Flight Forecast API и веб-клиент

Лабораторные работы №2 и №3 по дисциплине «Разработка клиент-серверных приложений».

Тема: **прогнозирование задержек авиарейсов и загрузки направлений**.

- **Лабораторная №2** — REST API на Express (`server/index.js`): рейсы с прогнозом задержки и направления с прогнозом загрузки.
- **Лабораторная №3** — веб-клиент на HTML/CSS/JavaScript (`client/`): реестр рейсов, добавление, поиск и удаление. Отчёт — `docs/отчет`.
- **AI-функции** — прогноз задержки рейса, прогноз загрузки направления, чат-бот авиакомпании с защитой Guardrails и разбор отчёта диспетчера. Их выполняет отдельный сервис [flight-ai-service](../flight-ai-service), построенный на лабораторных работах по нейросетевым технологиям (Gemini API, Pydantic, Guardrails, профилирование).

## Запуск

```bash
npm install
node server/index.js
```

Сервер и страница: http://localhost:5000

Для AI-функций во втором терминале запустите AI-сервис (см. его README):

```bash
cd ../flight-ai-service
pip install -r requirements.txt
uvicorn app.main:app --port 8000
```

Без AI-сервиса реестр рейсов работает, а AI-кнопки показывают сообщение «AI-сервис недоступен». Адрес AI-сервиса можно изменить переменной окружения `AI_SERVICE_URL`.

## REST API

Базовый адрес: `http://localhost:5000/api/v1`

### Рейсы

| Метод | Маршрут | Описание |
|---|---|---|
| GET | /flights | Список рейсов. Фильтры: `airline`, `risk` (LOW/MEDIUM/HIGH), `search` |
| GET | /flights/:id | Рейс по ID |
| POST | /flights | Создание рейса |
| PUT | /flights/:id | Изменение рейса |
| DELETE | /flights/:id | Удаление рейса (204) |
| POST | /flights/:id/ai-forecast | AI-прогноз задержки. Тело: `weather`, `airportCongestion`, `turnaroundMin`, `apply` |

Поля рейса: `flightNumber` (KR503), `airline`, `origin`, `destination` (коды IATA), `departureTime`, `predictedDelayMin` (0–600), `comment`. Поле `delayRisk` вычисляет сервер: до 15 минут — LOW, до 45 — MEDIUM, дальше — HIGH.

### Направления

| Метод | Маршрут | Описание |
|---|---|---|
| GET | /routes | Список направлений. Фильтр `origin`, пагинация `page`, `limit` |
| GET | /routes/:id | Направление по ID |
| POST | /routes | Создание направления |
| PUT | /routes/:id | Изменение направления |
| DELETE | /routes/:id | Удаление направления (204) |
| POST | /routes/:id/ai-forecast | AI-прогноз загрузки на следующую неделю. Тело: `apply` |

Поля направления: `routeCode` (FRU-IST), `origin`, `destination`, `seatsPerWeek`, `forecastLoadPercent` (0–100).

### AI

| Метод | Маршрут | Описание |
|---|---|---|
| POST | /ai/chat | Чат-бот «Ала-Тоо Эйр» с защитой Guardrails. Тело: `message` |
| POST | /ai/extract-report | Извлечение данных из отчёта диспетчера. Тело: `text` |
| GET | /ai/status | Режим AI-сервиса (gemini/demo) и метрики производительности |

### Формат ошибок

```json
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "..." } }
```

Коды: `VALIDATION_ERROR`, `DUPLICATE_FLIGHT`, `DUPLICATE_ROUTE`, `FLIGHT_NOT_FOUND`, `ROUTE_NOT_FOUND`, `NOT_FOUND`, `AI_UNAVAILABLE`, `MODEL_OUTPUT_INVALID`.

## Тестирование API (Postman)

Коллекция `postman/Flight_Forecast_API.postman_collection.json` содержит 18 запросов с тестами (34 проверки): CRUD рейсов и направлений, ошибки валидации, AI-прогнозы и блокировку Prompt Injection. Импортируйте её в Postman (Import → File) и запустите через Run collection.

Результат прогона коллекции через Newman — `postman/newman-report.txt`.

## Скриншоты

- `docs/img.png` — главная страница
- `docs/screenshots/01-flights-page.png` — страница целиком
- `docs/screenshots/02-ai-delay-forecast.png` — AI-прогноз задержки рейса
- `docs/screenshots/03-chatbot-guardrails.png` — чат-бот и блокировка атаки
- `docs/screenshots/04-dispatcher-report.png` — разбор отчёта диспетчера
