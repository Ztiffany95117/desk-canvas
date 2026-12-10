const icon = (path) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

const ICONS = {
    sun: icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'),
    partly: icon('<path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41"/><path d="M15.95 12.65A4 4 0 0 0 10.02 8.52"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/>'),
    cloud: icon('<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>'),
    fog: icon('<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M16 17H7"/><path d="M17 21H9"/>'),
    rain: icon('<path d="M17.5 15H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/><path d="M8 18v3"/><path d="M12 19v3"/><path d="M16 18v3"/>'),
    snow: icon('<path d="M17.5 15H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/><path d="m8 17 2 2"/><path d="m10 17-2 2"/><path d="m14 18 2 2"/><path d="m16 18-2 2"/>'),
    storm: icon('<path d="M17.5 15H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/><path d="m13 17-3 5h4l-3 5"/>'),
    todo: icon('<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 3 3 5-6"/>'),
    shelf: icon('<rect x="2" y="4" width="20" height="5" rx="1"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>'),
    canvas: icon('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/>'),
};

const chipsRoot = document.getElementById("chips");
const islandEl = document.getElementById("island");
const refs = {};
let config = { widgets: ["time", "weather"], city: "上海" };
let data = { weather: null, todo: null, shelf: null, canvas: null };

function make(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function chip(id, className) {
    const element = make("div", `chip ${className ?? ""}`.trim());
    element.dataset.widget = id;
    chipsRoot.append(element);
    return element;
}

function iconNode(kind) {
    const holder = make("span", "icon");
    holder.innerHTML = ICONS[kind] ?? ICONS.cloud;
    return holder;
}

function updateClock() {
    if (!refs.time && !refs.date) return;
    const now = new Date();
    if (refs.time) refs.time.textContent = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    if (refs.date) refs.date.textContent = `周${"日一二三四五六"[now.getDay()]} ${String(now.getMonth() + 1).padStart(2, "0")}/${String(now.getDate()).padStart(2, "0")}`;
}

function render() {
    chipsRoot.textContent = "";
    refs.time = undefined;
    refs.date = undefined;
    for (const id of config.widgets) {
        if (id === "time") {
            const element = chip("time");
            refs.time = make("span", "time", "00:00");
            element.append(refs.time);
        } else if (id === "date") {
            const element = chip("date");
            refs.date = make("span", "date");
            element.append(refs.date);
        } else if (id === "weather") {
            const element = chip("weather");
            element.title = data.weather ? `${config.city} · ${data.weather.label}` : `${config.city} · 天气暂不可用`;
            const weather = data.weather;
            element.append(iconNode(weather?.kind ?? "cloud"));
            if (weather) {
                element.append(make("span", "temperature", `${weather.temperature}°`));
                element.append(make("span", "city", config.city));
            } else {
                element.append(make("span", "temperature placeholder", "--°"));
            }
        } else if (id === "todo") {
            const element = chip("todo");
            const todo = data.todo;
            element.title = todo?.next ? `待办：${todo.next}` : "暂无待办";
            element.append(iconNode("todo"));
            element.append(make("span", "", todo ? `${todo.count} 项` : "--"));
        } else if (id === "shelf") {
            const element = chip("shelf");
            const shelf = data.shelf;
            element.title = shelf ? `置物架：${shelf.count} 个文件夹` : "置物架暂不可用";
            element.append(iconNode("shelf"));
            element.append(make("span", "", shelf ? `${shelf.count}` : "--"));
        } else if (id === "canvas") {
            const element = chip("canvas");
            const canvas = data.canvas;
            element.title = canvas ? canvas.title : "当前没有打开的画布";
            element.append(iconNode("canvas"));
            element.append(canvas ? make("span", "canvas-title", `${canvas.title} · ${canvas.nodes}`) : make("span", "placeholder", "--"));
        }
    }
    updateClock();
    requestAnimationFrame(() => {
        document.body.dataset.ready = "true";
        window.island.resize(Math.ceil(islandEl.getBoundingClientRect().width) + 8);
    });
}

islandEl.addEventListener("click", () => window.island.expand());
islandEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        window.island.expand();
    }
});
window.island.onUpdate((payload) => {
    if (!payload) return;
    if (Array.isArray(payload.widgets) && payload.widgets.length) config = { widgets: payload.widgets, city: payload.city ?? config.city };
    data = { weather: payload.weather ?? null, todo: payload.todo ?? null, shelf: payload.shelf ?? null, canvas: payload.canvas ?? null };
    render();
});

setInterval(updateClock, 1000);
render();
