const API_BASE_URL = "http://localhost:5000/api/v1";

const flightForm = document.getElementById("flightForm");
const flightNumber = document.getElementById("flightNumber");
const flightAirline = document.getElementById("flightAirline");
const flightOrigin = document.getElementById("flightOrigin");
const flightDestination = document.getElementById("flightDestination");
const flightDeparture = document.getElementById("flightDeparture");
const flightDelay = document.getElementById("flightDelay");
const flightComment = document.getElementById("flightComment");

const flightsTbody = document.getElementById("flightsTbody");
const formAlert = document.getElementById("formAlert");
const loadingSpinner = document.getElementById("loadingSpinner");
const btnSubmit = document.getElementById("btnSubmit");
const btnRefresh = document.getElementById("btnRefresh");
const searchInput = document.getElementById("searchInput");

const RISK_LABELS = {
    LOW: "Низкий",
    MEDIUM: "Средний",
    HIGH: "Высокий"
};

let flights = [];

function showSpinner(show) {
    loadingSpinner.classList.toggle("hidden", !show);
    btnRefresh.disabled = show;
}

function showAlert(message, type = "success") {
    formAlert.textContent = message;
    formAlert.className = `alert alert-${type}`;
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

// Дата и время вылета в формате «10.12.2026 08:30»
function formatDeparture(value) {
    if (!value) {
        return "—";
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return escapeHtml(value);
    }

    return date.toLocaleString("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

async function requestFlights(url, options = {}) {
    const response = await fetch(url, options);

    // DELETE возвращает статус 204 без тела ответа.
    if (response.status === 204) {
        return null;
    }

    const result = await response.json().catch(() => null);

    if (!response.ok) {
        const message =
            result?.error?.message ||
            result?.message ||
            `${response.status} ${response.statusText}`;

        throw new Error(message);
    }

    return result;
}

async function fetchAndRenderFlights() {
    showSpinner(true);

    try {
        const result = await requestFlights(`${API_BASE_URL}/flights`);

        if (!result || !Array.isArray(result.data)) {
            throw new Error("Сервер вернул данные в неожиданном формате.");
        }

        flights = result.data;
        renderFlightsTable();
    } catch (error) {
        showAlert(
            `Не удалось загрузить рейсы: ${error.message}. Проверь, запущен ли сервер.`,
            "error"
        );
    } finally {
        showSpinner(false);
    }
}

function renderFlightsTable() {
    const query = searchInput.value.trim().toLowerCase();

    const filteredFlights = flights.filter(flight => {
        const searchableText = [
            flight.flightNumber,
            flight.airline,
            flight.origin,
            flight.destination
        ].join(" ").toLowerCase();

        return searchableText.includes(query);
    });

    flightsTbody.innerHTML = "";

    if (filteredFlights.length === 0) {
        flightsTbody.innerHTML = `
            <tr>
                <td colspan="6" class="empty-message">
                    Рейсы не найдены
                </td>
            </tr>
        `;
        return;
    }

    filteredFlights.forEach(flight => {
        const tr = document.createElement("tr");

        const id = flight.id;
        const number = escapeHtml(flight.flightNumber);
        const airline = escapeHtml(flight.airline);
        const route = `${escapeHtml(flight.origin)} → ${escapeHtml(flight.destination)}`;
        const delay = escapeHtml(flight.predictedDelayMin);
        const risk = RISK_LABELS[flight.delayRisk] ? flight.delayRisk : "LOW";

        tr.innerHTML = `
            <td><strong>${number}</strong></td>
            <td>${airline}</td>
            <td class="route-cell">${route}</td>
            <td>${formatDeparture(flight.departureTime)}</td>
            <td>
                ${delay} мин
                <span class="risk risk-${risk.toLowerCase()}">
                    ${RISK_LABELS[risk]}
                </span>
            </td>
            <td>
                <button class="btn ai-btn" type="button">AI-прогноз</button>
                <button
                    class="btn delete-btn"
                    type="button"
                    ${id == null ? "disabled" : ""}
                >
                    Удалить
                </button>
            </td>
        `;

        tr.querySelector(".ai-btn").addEventListener("click", () => {
            openAiForecast(flight);
        });

        const deleteButton = tr.querySelector(".delete-btn");

        deleteButton.addEventListener("click", () => {
            if (id == null) {
                showAlert("У рейса отсутствует идентификатор.", "error");
                return;
            }

            deleteFlight(id);
        });

        flightsTbody.appendChild(tr);
    });
}

flightForm.addEventListener("submit", async event => {
    event.preventDefault();

    const number = flightNumber.value.trim().toUpperCase();
    const airline = flightAirline.value;
    const origin = flightOrigin.value.trim().toUpperCase();
    const destination = flightDestination.value.trim().toUpperCase();
    const departureTime = flightDeparture.value;
    const predictedDelayMin = Number(flightDelay.value);
    const comment = flightComment.value.trim();

    if (!/^[A-Z0-9]{2}\d{3,4}$/.test(number)) {
        showAlert(
            "Номер рейса: код авиакомпании из 2 символов и 3–4 цифры, например KR509.",
            "error"
        );
        return;
    }

    if (!airline) {
        showAlert("Выбери авиакомпанию.", "error");
        return;
    }

    if (!/^[A-Z]{3}$/.test(origin) || !/^[A-Z]{3}$/.test(destination)) {
        showAlert("Коды аэропортов — три латинские буквы, например FRU.", "error");
        return;
    }

    if (origin === destination) {
        showAlert("Аэропорты вылета и прибытия должны различаться.", "error");
        return;
    }

    if (!departureTime) {
        showAlert("Укажи дату и время вылета.", "error");
        return;
    }

    if (
        !Number.isInteger(predictedDelayMin) ||
        predictedDelayMin < 0 ||
        predictedDelayMin > 600
    ) {
        showAlert("Прогноз задержки должен быть от 0 до 600 минут.", "error");
        return;
    }

    btnSubmit.disabled = true;

    try {
        await requestFlights(`${API_BASE_URL}/flights`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                flightNumber: number,
                airline,
                origin,
                destination,
                departureTime,
                predictedDelayMin,
                comment
            })
        });

        flightForm.reset();
        flightDelay.value = 0;

        await fetchAndRenderFlights();
        showAlert("Рейс успешно добавлен!", "success");
    } catch (error) {
        showAlert(`Не удалось добавить рейс: ${error.message}`, "error");
    } finally {
        btnSubmit.disabled = false;
    }
});

async function deleteFlight(flightId) {
    if (!confirm("Ты действительно хочешь удалить этот рейс?")) {
        return;
    }

    try {
        await requestFlights(
            `${API_BASE_URL}/flights/${encodeURIComponent(flightId)}`,
            { method: "DELETE" }
        );

        flights = flights.filter(
            flight => String(flight.id) !== String(flightId)
        );

        renderFlightsTable();
        showAlert("Рейс успешно удалён!", "success");
    } catch (error) {
        showAlert(`Не удалось удалить рейс: ${error.message}`, "error");
    }
}

btnRefresh.addEventListener("click", fetchAndRenderFlights);
searchInput.addEventListener("input", renderFlightsTable);

fetchAndRenderFlights();
