// AI-функции страницы: прогноз задержки, чат-бот и разбор отчёта диспетчера.
// Запросы идут в Express API, который передаёт их в Flight AI Service (Gemini).

const aiForecastCard = document.getElementById("aiForecastCard");
const aiFlightTitle = document.getElementById("aiFlightTitle");
const aiForecastForm = document.getElementById("aiForecastForm");
const aiForecastResult = document.getElementById("aiForecastResult");
const btnAiForecast = document.getElementById("btnAiForecast");
const btnAiClose = document.getElementById("btnAiClose");

const chatLog = document.getElementById("chatLog");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const btnChat = document.getElementById("btnChat");

const reportText = document.getElementById("reportText");
const btnReport = document.getElementById("btnReport");
const reportResult = document.getElementById("reportResult");

const aiStatus = document.getElementById("aiStatus");

const CAUSE_LABELS = {
    Weather: "Погода",
    Technical: "Техническая неисправность",
    AirTraffic: "Загруженность воздушного движения",
    LateAircraft: "Поздний прилёт самолёта",
    Crew: "Экипаж",
    None: "Нет задержки"
};

let selectedFlight = null;

async function postJson(url, data) {
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
    });

    const result = await response.json().catch(() => null);

    if (!response.ok || !result?.success) {
        throw new Error(
            result?.error?.message || `${response.status} ${response.statusText}`
        );
    }

    return result;
}

// Строка с метриками профилирования из лабораторной по Gemini API
function formatMetrics(metrics, mode) {
    if (!metrics) {
        return "";
    }

    const parts = [
        `модель: ${escapeHtml(metrics.model)}`,
        `Total Latency: ${metrics.totalLatencySec} с`
    ];

    if (metrics.ttftSec !== null && metrics.ttftSec !== undefined) {
        parts.push(`TTFT: ${metrics.ttftSec} с`);
    }

    if (metrics.outputTokens) {
        parts.push(`токенов: ${metrics.inputTokens} → ${metrics.outputTokens}`);
    }

    if (mode === "demo") {
        parts.push("демо-режим без ключа Gemini");
    }

    return `<div class="ai-metrics">${parts.join(" · ")}</div>`;
}

// ==================== AI-ПРОГНОЗ ЗАДЕРЖКИ ====================

function openAiForecast(flight) {
    selectedFlight = flight;
    aiFlightTitle.textContent = `${flight.flightNumber} (${flight.origin} → ${flight.destination})`;
    aiForecastResult.classList.add("hidden");
    aiForecastCard.classList.remove("hidden");
    aiForecastCard.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function requestAiForecast(apply) {
    if (!selectedFlight) {
        return;
    }

    btnAiForecast.disabled = true;
    aiForecastResult.classList.remove("hidden");
    aiForecastResult.innerHTML = apply ? "Сохранение прогноза..." : "Модель анализирует рейс...";

    try {
        const result = await postJson(
            `${API_BASE_URL}/flights/${encodeURIComponent(selectedFlight.id)}/ai-forecast`,
            {
                weather: document.getElementById("aiWeather").value,
                airportCongestion: document.getElementById("aiCongestion").value,
                turnaroundMin: Number(document.getElementById("aiTurnaround").value),
                apply
            }
        );

        const f = result.data;
        const risk = f.delayRisk.toLowerCase();

        aiForecastResult.innerHTML = `
            <dl>
                <dt>Вероятность задержки</dt>
                <dd>${Math.round(f.delayProbability * 100)}%</dd>
                <dt>Ожидаемая задержка</dt>
                <dd>${escapeHtml(f.expectedDelayMin)} мин
                    <span class="risk risk-${risk}">${RISK_LABELS[f.delayRisk]}</span>
                </dd>
                <dt>Основная причина</dt>
                <dd>${escapeHtml(f.mainCause)}</dd>
            </dl>
            ${f.applied
                ? "<strong>Прогноз сохранён в реестре рейсов.</strong>"
                : '<button type="button" class="btn btn-primary" id="btnAiApply">Сохранить прогноз в рейсе</button>'}
            ${formatMetrics(result.metrics, result.mode)}
        `;

        if (f.applied) {
            await fetchAndRenderFlights();
        } else {
            document.getElementById("btnAiApply")
                .addEventListener("click", () => requestAiForecast(true));
        }
    } catch (error) {
        aiForecastResult.innerHTML =
            `<span class="error-text">Не удалось получить прогноз: ${escapeHtml(error.message)}</span>`;
    } finally {
        btnAiForecast.disabled = false;
    }
}

aiForecastForm.addEventListener("submit", event => {
    event.preventDefault();
    requestAiForecast(false);
});

btnAiClose.addEventListener("click", () => {
    aiForecastCard.classList.add("hidden");
    selectedFlight = null;
});

// ==================== ЧАТ-БОТ ====================

function addChatMessage(type, text, note = "") {
    const div = document.createElement("div");
    div.className = `chat-msg ${type}`;
    div.textContent = text;

    if (note) {
        const small = document.createElement("small");
        small.textContent = note;
        div.appendChild(small);
    }

    chatLog.appendChild(div);
    chatLog.scrollTop = chatLog.scrollHeight;
}

const STAGE_LABELS = {
    regex: "уровень 1: правила Prompt Injection",
    classifier: "уровень 3: LLM-классификатор",
    output: "уровень 4: проверка ответа на утечки",
    url: "уровень 5: фильтр ссылок"
};

chatForm.addEventListener("submit", async event => {
    event.preventDefault();

    const message = chatInput.value.trim();

    if (!message) {
        return;
    }

    addChatMessage("user", message);
    chatInput.value = "";
    btnChat.disabled = true;

    try {
        const result = await postJson(`${API_BASE_URL}/ai/chat`, { message });
        const data = result.data;

        if (data.status === "blocked") {
            addChatMessage("blocked", data.answer, `Заблокировано: ${STAGE_LABELS[data.stage] || data.stage}`);
        } else {
            const notes = [];

            if (data.maskedInput) {
                notes.push("персональные данные скрыты перед отправкой в модель");
            }

            if (data.mode === "demo") {
                notes.push("демо-режим");
            } else if (data.metrics) {
                notes.push(`ответ за ${data.metrics.totalLatencySec} с`);
            }

            addChatMessage("bot", data.answer, notes.join(" · "));
        }
    } catch (error) {
        addChatMessage("blocked", `Ошибка: ${error.message}`);
    } finally {
        btnChat.disabled = false;
        chatInput.focus();
    }
});

// ==================== ОТЧЁТ ДИСПЕТЧЕРА ====================

btnReport.addEventListener("click", async () => {
    const text = reportText.value.trim();

    if (text.length < 10) {
        reportResult.classList.remove("hidden");
        reportResult.innerHTML = '<span class="error-text">Введите текст отчёта.</span>';
        return;
    }

    btnReport.disabled = true;
    reportResult.classList.remove("hidden");
    reportResult.innerHTML = "Модель извлекает данные...";

    try {
        const result = await postJson(`${API_BASE_URL}/ai/extract-report`, { text });
        const r = result.data;

        reportResult.innerHTML = `
            <dl>
                <dt>Рейс</dt><dd>${escapeHtml(r.flight_number)}</dd>
                <dt>Направление</dt><dd>${escapeHtml(r.origin)} → ${escapeHtml(r.destination)}</dd>
                <dt>Плановый вылет</dt><dd>${escapeHtml(r.scheduled_departure)}</dd>
                <dt>Задержка</dt><dd>${escapeHtml(r.delay_minutes)} мин</dd>
                <dt>Пассажиров</dt><dd>${escapeHtml(r.passengers)}</dd>
                <dt>Причина</dt><dd>${escapeHtml(CAUSE_LABELS[r.delay_cause] || r.delay_cause)}</dd>
            </dl>
            ${formatMetrics(result.metrics, result.mode)}
        `;
    } catch (error) {
        reportResult.innerHTML =
            `<span class="error-text">Не удалось разобрать отчёт: ${escapeHtml(error.message)}</span>`;
    } finally {
        btnReport.disabled = false;
    }
});

// ==================== СОСТОЯНИЕ AI-СЕРВИСА ====================

async function loadAiStatus() {
    try {
        const response = await fetch(`${API_BASE_URL}/ai/status`);
        const result = await response.json();

        if (!result.success) {
            throw new Error(result.error?.message);
        }

        aiStatus.textContent = result.data.mode === "gemini"
            ? `AI-сервис: подключён, модель ${result.data.model}`
            : "AI-сервис: демо-режим (ключ GEMINI_API_KEY не задан)";
    } catch {
        aiStatus.textContent = "AI-сервис недоступен: запустите flight-ai-service на порту 8000";
    }
}

loadAiStatus();
