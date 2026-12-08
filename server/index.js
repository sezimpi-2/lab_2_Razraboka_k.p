const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = 5000;

// Адрес AI-сервиса (FastAPI + Gemini), см. репозиторий flight-ai-service
const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';

// ==================== НАСТРОЙКИ ====================

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'client')));

// ==================== НАЧАЛЬНЫЕ ДАННЫЕ ====================

// Рейсы с прогнозом задержки (в минутах)
let flights = [
    {
        id: 'f1',
        flightNumber: 'KR501',
        airline: 'Ала-Тоо Эйр',
        origin: 'FRU',
        destination: 'IST',
        departureTime: '2026-12-10T08:15',
        predictedDelayMin: 5,
        delayRisk: 'LOW',
        comment: 'Ясная погода, вероятность задержки 10%'
    },
    {
        id: 'f2',
        flightNumber: 'KR503',
        airline: 'Ала-Тоо Эйр',
        origin: 'FRU',
        destination: 'SVO',
        departureTime: '2026-12-10T07:40',
        predictedDelayMin: 50,
        delayRisk: 'HIGH',
        comment: 'Туман в Оше, поздний прилёт самолёта'
    },
    {
        id: 'f3',
        flightNumber: 'KR505',
        airline: 'Ала-Тоо Эйр',
        origin: 'OSS',
        destination: 'FRU',
        departureTime: '2026-12-10T12:30',
        predictedDelayMin: 0,
        delayRisk: 'LOW',
        comment: ''
    },
    {
        id: 'f4',
        flightNumber: 'KR507',
        airline: 'Ала-Тоо Эйр',
        origin: 'FRU',
        destination: 'DXB',
        departureTime: '2026-12-10T22:10',
        predictedDelayMin: 20,
        delayRisk: 'MEDIUM',
        comment: 'Вечерний вылет, вероятность задержки 25%'
    },
    {
        id: 'f5',
        flightNumber: 'TK345',
        airline: 'Turkish Airlines',
        origin: 'FRU',
        destination: 'IST',
        departureTime: '2026-12-10T04:15',
        predictedDelayMin: 35,
        delayRisk: 'MEDIUM',
        comment: 'Ночной вылет, высокая загруженность аэропорта прибытия'
    }
];

// Направления с прогнозом загрузки (в процентах)
let routes = [
    { id: 'r1', routeCode: 'FRU-IST', origin: 'FRU', destination: 'IST', seatsPerWeek: 1323, forecastLoadPercent: 92 },
    { id: 'r2', routeCode: 'FRU-SVO', origin: 'FRU', destination: 'SVO', seatsPerWeek: 1540, forecastLoadPercent: 98 },
    { id: 'r3', routeCode: 'OSS-FRU', origin: 'OSS', destination: 'FRU', seatsPerWeek: 532, forecastLoadPercent: 58 },
    { id: 'r4', routeCode: 'FRU-DXB', origin: 'FRU', destination: 'DXB', seatsPerWeek: 945, forecastLoadPercent: 85 },
    { id: 'r5', routeCode: 'FRU-ALA', origin: 'FRU', destination: 'ALA', seatsPerWeek: 1064, forecastLoadPercent: 71 },
    { id: 'r6', routeCode: 'FRU-TAS', origin: 'FRU', destination: 'TAS', seatsPerWeek: 840, forecastLoadPercent: 66 }
];

// История фактической загрузки направлений за последние 4 недели, %
// (используется AI-сервисом для прогноза загрузки на следующую неделю)
const routeLoadHistory = {
    r1: [85, 89, 93, 96],
    r2: [93, 96, 99, 102],
    r3: [68, 64, 59, 54],
    r4: [63, 74, 79, 90],
    r5: [70, 72, 69, 71],
    r6: [61, 64, 66, 68]
};

// ==================== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ====================

function createId(prefix) {
    return `${prefix}${Date.now()}${Math.floor(Math.random() * 1000)}`;
}

function hasFields(object, fields) {
    return fields.every(field =>
        object[field] !== undefined &&
        object[field] !== null &&
        String(object[field]).trim() !== ''
    );
}

// Код аэропорта IATA: три латинские буквы
function isAirportCode(value) {
    return /^[A-Z]{3}$/.test(String(value).trim().toUpperCase());
}

// Уровень риска задержки по прогнозу в минутах
function getDelayRisk(minutes) {
    if (minutes < 15) return 'LOW';
    if (minutes < 45) return 'MEDIUM';
    return 'HIGH';
}

function sendError(res, status, code, message) {
    return res.status(status).json({
        success: false,
        error: { code, message }
    });
}

// Проверка данных рейса. Возвращает текст ошибки или null
function validateFlight(body) {
    if (!hasFields(body, ['flightNumber', 'airline', 'origin', 'destination'])) {
        return 'Поля flightNumber, airline, origin и destination обязательны';
    }

    if (!isAirportCode(body.origin) || !isAirportCode(body.destination)) {
        return 'Коды аэропортов должны состоять из трёх латинских букв, например FRU';
    }

    if (String(body.origin).trim().toUpperCase() ===
        String(body.destination).trim().toUpperCase()) {
        return 'Аэропорты вылета и прибытия должны различаться';
    }

    if (body.predictedDelayMin !== undefined) {
        const delay = Number(body.predictedDelayMin);

        if (!Number.isFinite(delay) || delay < 0 || delay > 600) {
            return 'Прогноз задержки должен быть числом от 0 до 600 минут';
        }
    }

    return null;
}

// Проверка данных направления. Возвращает текст ошибки или null
function validateRoute(body) {
    if (!hasFields(body, [
        'routeCode',
        'origin',
        'destination',
        'seatsPerWeek',
        'forecastLoadPercent'
    ])) {
        return 'Все поля обязательны: routeCode, origin, destination, seatsPerWeek, forecastLoadPercent';
    }

    if (!isAirportCode(body.origin) || !isAirportCode(body.destination)) {
        return 'Коды аэропортов должны состоять из трёх латинских букв, например FRU';
    }

    const seats = Number(body.seatsPerWeek);
    const load = Number(body.forecastLoadPercent);

    if (!Number.isInteger(seats) || seats <= 0) {
        return 'Количество мест в неделю должно быть положительным целым числом';
    }

    if (!Number.isFinite(load) || load < 0 || load > 100) {
        return 'Прогноз загрузки должен быть числом от 0 до 100 процентов';
    }

    return null;
}

function buildFlight(body) {
    const delay = body.predictedDelayMin === undefined
        ? 0
        : Number(body.predictedDelayMin);

    return {
        flightNumber: String(body.flightNumber).trim().toUpperCase(),
        airline: String(body.airline).trim(),
        origin: String(body.origin).trim().toUpperCase(),
        destination: String(body.destination).trim().toUpperCase(),
        departureTime: body.departureTime ? String(body.departureTime) : '',
        predictedDelayMin: delay,
        delayRisk: getDelayRisk(delay),
        comment: body.comment || ''
    };
}

function buildRoute(body) {
    return {
        routeCode: String(body.routeCode).trim().toUpperCase(),
        origin: String(body.origin).trim().toUpperCase(),
        destination: String(body.destination).trim().toUpperCase(),
        seatsPerWeek: Number(body.seatsPerWeek),
        forecastLoadPercent: Number(body.forecastLoadPercent)
    };
}

// ==================== МАРШРУТЫ РЕЙСОВ ====================

// GET: получить все рейсы
// Поддерживает фильтры airline, risk и search
app.get('/api/v1/flights', (req, res) => {
    let result = [...flights];

    if (req.query.airline) {
        result = result.filter(flight =>
            flight.airline.toLowerCase() ===
            String(req.query.airline).toLowerCase()
        );
    }

    if (req.query.risk) {
        result = result.filter(flight =>
            flight.delayRisk === String(req.query.risk).toUpperCase()
        );
    }

    if (req.query.search) {
        const search = String(req.query.search).toLowerCase();

        result = result.filter(flight =>
            flight.flightNumber.toLowerCase().includes(search) ||
            flight.airline.toLowerCase().includes(search) ||
            flight.origin.toLowerCase().includes(search) ||
            flight.destination.toLowerCase().includes(search)
        );
    }

    return res.status(200).json({
        success: true,
        count: result.length,
        data: result
    });
});

// GET: получить рейс по ID
app.get('/api/v1/flights/:id', (req, res) => {
    const flight = flights.find(item => item.id === req.params.id);

    if (!flight) {
        return sendError(res, 404, 'FLIGHT_NOT_FOUND', 'Рейс не найден');
    }

    return res.status(200).json({
        success: true,
        data: flight
    });
});

// POST: создать рейс
app.post('/api/v1/flights', (req, res) => {
    const validationError = validateFlight(req.body);

    if (validationError) {
        return sendError(res, 400, 'VALIDATION_ERROR', validationError);
    }

    const duplicate = flights.some(
        flight => flight.flightNumber ===
        String(req.body.flightNumber).trim().toUpperCase()
    );

    if (duplicate) {
        return sendError(res, 400, 'DUPLICATE_FLIGHT', 'Рейс с таким номером уже существует');
    }

    const newFlight = {
        id: createId('f'),
        ...buildFlight(req.body)
    };

    flights.push(newFlight);

    return res.status(201).json({
        success: true,
        data: newFlight
    });
});

// PUT: обновить рейс
app.put('/api/v1/flights/:id', (req, res) => {
    const index = flights.findIndex(flight => flight.id === req.params.id);

    if (index === -1) {
        return sendError(res, 404, 'FLIGHT_NOT_FOUND', 'Рейс не найден');
    }

    const validationError = validateFlight(req.body);

    if (validationError) {
        return sendError(res, 400, 'VALIDATION_ERROR', validationError);
    }

    const duplicate = flights.some(
        (flight, i) =>
            i !== index &&
            flight.flightNumber ===
            String(req.body.flightNumber).trim().toUpperCase()
    );

    if (duplicate) {
        return sendError(res, 400, 'DUPLICATE_FLIGHT', 'Рейс с таким номером уже существует');
    }

    flights[index] = {
        ...flights[index],
        ...buildFlight(req.body)
    };

    return res.status(200).json({
        success: true,
        data: flights[index]
    });
});

// DELETE: удалить рейс
app.delete('/api/v1/flights/:id', (req, res) => {
    const index = flights.findIndex(flight => flight.id === req.params.id);

    if (index === -1) {
        return sendError(res, 404, 'FLIGHT_NOT_FOUND', 'Рейс не найден');
    }

    flights.splice(index, 1);

    return res.status(204).send();
});

// ==================== МАРШРУТЫ НАПРАВЛЕНИЙ ====================

// GET: получить все направления
// Поддерживает фильтр origin и пагинацию page/limit
app.get('/api/v1/routes', (req, res) => {
    let result = [...routes];

    if (req.query.origin) {
        result = result.filter(route =>
            route.origin === String(req.query.origin).toUpperCase()
        );
    }

    const count = result.length;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit, 10) || count || 1);
    const start = (page - 1) * limit;

    return res.status(200).json({
        success: true,
        count,
        page,
        limit,
        data: result.slice(start, start + limit)
    });
});

// GET: получить направление по ID
app.get('/api/v1/routes/:id', (req, res) => {
    const route = routes.find(item => item.id === req.params.id);

    if (!route) {
        return sendError(res, 404, 'ROUTE_NOT_FOUND', 'Направление не найдено');
    }

    return res.status(200).json({
        success: true,
        data: route
    });
});

// POST: создать направление
app.post('/api/v1/routes', (req, res) => {
    const validationError = validateRoute(req.body);

    if (validationError) {
        return sendError(res, 400, 'VALIDATION_ERROR', validationError);
    }

    const duplicate = routes.some(
        route => route.routeCode ===
        String(req.body.routeCode).trim().toUpperCase()
    );

    if (duplicate) {
        return sendError(res, 400, 'DUPLICATE_ROUTE', 'Направление с таким кодом уже существует');
    }

    const newRoute = {
        id: createId('r'),
        ...buildRoute(req.body)
    };

    routes.push(newRoute);

    return res.status(201).json({
        success: true,
        data: newRoute
    });
});

// PUT: обновить направление
app.put('/api/v1/routes/:id', (req, res) => {
    const index = routes.findIndex(route => route.id === req.params.id);

    if (index === -1) {
        return sendError(res, 404, 'ROUTE_NOT_FOUND', 'Направление не найдено');
    }

    const validationError = validateRoute(req.body);

    if (validationError) {
        return sendError(res, 400, 'VALIDATION_ERROR', validationError);
    }

    const duplicate = routes.some(
        (route, i) =>
            i !== index &&
            route.routeCode ===
            String(req.body.routeCode).trim().toUpperCase()
    );

    if (duplicate) {
        return sendError(res, 400, 'DUPLICATE_ROUTE', 'Направление с таким кодом уже существует');
    }

    routes[index] = {
        ...routes[index],
        ...buildRoute(req.body)
    };

    return res.status(200).json({
        success: true,
        data: routes[index]
    });
});

// DELETE: удалить направление
app.delete('/api/v1/routes/:id', (req, res) => {
    const index = routes.findIndex(route => route.id === req.params.id);

    if (index === -1) {
        return sendError(res, 404, 'ROUTE_NOT_FOUND', 'Направление не найдено');
    }

    routes.splice(index, 1);

    return res.status(204).send();
});

// ==================== AI-ПРОГНОЗЫ (FLIGHT AI SERVICE) ====================

// Запрос к AI-сервису. Возвращает { status, body }
async function callAiService(pathname, options = {}) {
    let response;

    try {
        response = await fetch(`${AI_SERVICE_URL}${pathname}`, {
            ...options,
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(60000)
        });
    } catch {
        return {
            status: 503,
            body: {
                success: false,
                error: {
                    code: 'AI_UNAVAILABLE',
                    message: 'AI-сервис недоступен. Запустите flight-ai-service на порту 8000'
                }
            }
        };
    }

    const body = await response.json().catch(() => null);

    if (!response.ok) {
        const detail = body && body.detail;

        return {
            status: response.status,
            body: {
                success: false,
                error: {
                    code: (detail && detail.code) || 'AI_ERROR',
                    message: (detail && detail.message) ||
                        (Array.isArray(detail) ? 'Некорректные данные для AI-прогноза' : 'Ошибка AI-сервиса')
                }
            }
        };
    }

    return { status: 200, body };
}

const WEATHER_VALUES = ['Ясно', 'Облачно', 'Дождь', 'Снег', 'Туман', 'Сильный ветер'];
const CONGESTION_VALUES = ['низкая', 'средняя', 'высокая'];

// POST: AI-прогноз задержки рейса
// Тело: weather, airportCongestion, turnaroundMin, apply (сохранить прогноз в рейсе)
app.post('/api/v1/flights/:id/ai-forecast', async (req, res) => {
    const flight = flights.find(item => item.id === req.params.id);

    if (!flight) {
        return sendError(res, 404, 'FLIGHT_NOT_FOUND', 'Рейс не найден');
    }

    const weather = req.body.weather || 'Ясно';
    const congestion = req.body.airportCongestion || 'средняя';
    const turnaround = req.body.turnaroundMin === undefined ? 50 : Number(req.body.turnaroundMin);

    if (!WEATHER_VALUES.includes(weather) || !CONGESTION_VALUES.includes(congestion)) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Недопустимое значение погоды или загруженности аэропорта');
    }

    if (!Number.isInteger(turnaround) || turnaround < 10 || turnaround > 300) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Время оборота самолёта должно быть от 10 до 300 минут');
    }

    const { status, body } = await callAiService('/forecast/flight', {
        method: 'POST',
        body: JSON.stringify({
            flight_number: flight.flightNumber,
            origin: flight.origin,
            destination: flight.destination,
            departure_time: flight.departureTime || null,
            airline: flight.airline,
            weather,
            airport_congestion: congestion,
            turnaround_min: turnaround
        })
    });

    if (status !== 200) {
        return res.status(status).json(body);
    }

    const forecast = body.forecast;

    // Сохранить прогноз модели в рейсе
    if (req.body.apply === true) {
        flight.predictedDelayMin = Math.min(600, forecast.expected_delay_min);
        flight.delayRisk = getDelayRisk(flight.predictedDelayMin);
        flight.comment = `AI-прогноз: ${forecast.main_cause}`;
    }

    return res.status(200).json({
        success: true,
        mode: body.mode,
        data: {
            flightId: flight.id,
            flightNumber: forecast.flight_number,
            delayProbability: forecast.delay_probability,
            expectedDelayMin: forecast.expected_delay_min,
            delayRisk: forecast.delay_risk,
            mainCause: forecast.main_cause,
            applied: req.body.apply === true
        },
        metrics: body.metrics
    });
});

// POST: AI-прогноз загрузки направления на следующую неделю
// Тело: apply (сохранить прогноз в направлении)
app.post('/api/v1/routes/:id/ai-forecast', async (req, res) => {
    const route = routes.find(item => item.id === req.params.id);

    if (!route) {
        return sendError(res, 404, 'ROUTE_NOT_FOUND', 'Направление не найдено');
    }

    const history = routeLoadHistory[route.id] ||
        [route.forecastLoadPercent, route.forecastLoadPercent];

    const { status, body } = await callAiService('/forecast/routes', {
        method: 'POST',
        body: JSON.stringify({
            routes: [{
                route: route.routeCode,
                seats_capacity: route.seatsPerWeek,
                weekly_passengers: history.map(percent =>
                    Math.round(route.seatsPerWeek * percent / 100)
                )
            }]
        })
    });

    if (status !== 200) {
        return res.status(status).json(body);
    }

    const forecast = body.forecasts[0];

    if (!forecast) {
        return sendError(res, 502, 'AI_ERROR', 'AI-сервис не вернул прогноз');
    }

    if (req.body.apply === true) {
        route.forecastLoadPercent = Math.min(100, Math.round(forecast.forecast_load_factor));
    }

    return res.status(200).json({
        success: true,
        mode: body.mode,
        data: {
            routeId: route.id,
            routeCode: forecast.route,
            forecastPassengers: forecast.forecast_passengers,
            seatsCapacity: forecast.seats_capacity,
            forecastLoadPercent: forecast.forecast_load_factor,
            recommendation: forecast.recommendation,
            history,
            applied: req.body.apply === true
        },
        metrics: body.metrics
    });
});

// POST: чат-бот авиакомпании с защитой Guardrails
app.post('/api/v1/ai/chat', async (req, res) => {
    if (!hasFields(req.body, ['message'])) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Поле message обязательно');
    }

    const { status, body } = await callAiService('/chat', {
        method: 'POST',
        body: JSON.stringify({ message: String(req.body.message).slice(0, 2000) })
    });

    if (status !== 200) {
        return res.status(status).json(body);
    }

    return res.status(200).json({ success: true, data: body });
});

// POST: извлечение данных из текстового отчёта диспетчера
app.post('/api/v1/ai/extract-report', async (req, res) => {
    if (!hasFields(req.body, ['text'])) {
        return sendError(res, 400, 'VALIDATION_ERROR', 'Поле text обязательно');
    }

    const { status, body } = await callAiService('/extract/report', {
        method: 'POST',
        body: JSON.stringify({ text: String(req.body.text) })
    });

    if (status !== 200) {
        return res.status(status).json(body);
    }

    return res.status(200).json({ success: true, mode: body.mode, data: body.report, metrics: body.metrics });
});

// GET: состояние AI-сервиса и метрики производительности
app.get('/api/v1/ai/status', async (req, res) => {
    const health = await callAiService('/health');

    if (health.status !== 200) {
        return res.status(health.status).json(health.body);
    }

    const metrics = await callAiService('/metrics');

    return res.status(200).json({
        success: true,
        data: {
            mode: health.body.mode,
            model: health.body.model,
            endpoints: metrics.status === 200 ? metrics.body.endpoints : {}
        }
    });
});

// ==================== ОБРАБОТКА НЕИЗВЕСТНЫХ МАРШРУТОВ ====================

app.use((req, res) => {
    return sendError(
        res,
        404,
        'NOT_FOUND',
        `Маршрут ${req.method} ${req.originalUrl} не найден`
    );
});

// ==================== ЗАПУСК СЕРВЕРА ====================

app.listen(PORT, () => {
    console.log(`Flight Forecast API запущен на http://localhost:${PORT}`);
});
