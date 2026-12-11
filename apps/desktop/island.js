const islandEl = document.getElementById("island");
const chipsRoot = document.getElementById("chips");
const panelEl = document.getElementById("panel");

const ICONS = {
    sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.1 5.1l1.6 1.6M17.3 17.3l1.6 1.6M18.9 5.1l-1.6 1.6M6.7 17.3l-1.6 1.6"/></svg>',
    partly: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="8.4" cy="8" r="3"/><path d="M8.4 2.6v1.6M3 8h1.6M4.6 4.2l1.1 1.1"/><path d="M10.5 18.4h8.2a3.1 3.1 0 0 0 .3-6.2 4.3 4.3 0 0 0-8.2-1.2 3.7 3.7 0 0 0-.3 7.4Z"/></svg>',
    cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M7.5 18.5h9.2a3.6 3.6 0 0 0 .4-7.2 5 5 0 0 0-9.5-1.4 4.3 4.3 0 0 0-.1 8.6Z"/></svg>',
    fog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M7.5 14.5h9.2a3.6 3.6 0 0 0 .4-7.2 5 5 0 0 0-9.5-1.4 4.3 4.3 0 0 0-.1 8.6Z"/><path d="M5 18.5h14M7 21h10"/></svg>',
    rain: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M7.5 14.5h9.2a3.6 3.6 0 0 0 .4-7.2 5 5 0 0 0-9.5-1.4 4.3 4.3 0 0 0-.1 8.6Z"/><path d="M8.5 17.5 7.6 20M12 17.5 11.1 20M15.5 17.5 14.6 20"/></svg>',
    snow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M7.5 13.5h9.2a3.6 3.6 0 0 0 .4-7.2 5 5 0 0 0-9.5-1.4 4.3 4.3 0 0 0-.1 8.6Z"/><path d="M8.5 17v3M15.5 17v3M12 16.5v4"/></svg>',
    storm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M7.5 13.5h9.2a3.6 3.6 0 0 0 .4-7.2 5 5 0 0 0-9.5-1.4 4.3 4.3 0 0 0-.1 8.6Z"/><path d="m12.4 13.8-2.2 4h3l-1.6 3.4"/></svg>',
    todo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m4 7 1.8 1.8L9 5.6"/><path d="m4 16 1.8 1.8L9 14.6"/><path d="M12.5 7H20M12.5 16H20"/></svg>',
    shelf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 5.5h6.2l1.6 2h8.2a1.2 1.2 0 0 1 1.2 1.2v9.1a2 2 0 0 1-2 2H4.6a1.1 1.1 0 0 1-1.1-1.1V5.5Z"/></svg>',
    canvas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="14" rx="2.4"/><path d="M3.8 15.6 8.6 11l3.4 3.2 2.6-2.4 5.6 5"/><circle cx="16.4" cy="9.6" r="1.5"/></svg>',
    clipboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="6.4" y="4.6" width="11.2" height="16" rx="2.2"/><path d="M9.4 4.6V3.8a1.8 1.8 0 0 1 1.8-1.8h1.6a1.8 1.8 0 0 1 1.8 1.8v.8"/><path d="M9.6 9.8h4.8M9.6 13.2h4.8M9.6 16.6h2.8"/></svg>',
    calc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="4.6" y="2.8" width="14.8" height="18.4" rx="2.4"/><path d="M8 7h8"/><path d="M8.4 12h.1M12 12h.1M15.6 12h.1M8.4 15.6h.1M12 15.6h.1M15.6 15.6h.1M8.4 18.6h.1M12 18.6h.1M15.6 18.6h.1"/></svg>',
};

let config = { widgets: ["time", "date", "weather", "clipboard"], city: "深圳" };
let data = { weather: null, todo: null, shelf: null, canvas: null, clipboard: null };
const refs = {};
let panelKind = null;
let clipboardPaused = false;
let clipboardItems = [];
let calcExpression = "";
let calcHistory = [];
let thumbCache = new Map();

function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function button(className, text, onClick, title) {
    const element = make("button", className, text);
    element.type = "button";
    if (title) element.title = title;
    element.addEventListener("click", (event) => {
        event.stopPropagation();
        onClick(event);
    });
    return element;
}

function chip(id, className) {
    const element = make("button", `chip ${className ?? ""}`.trim());
    element.type = "button";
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

function renderChips() {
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
        } else if (id === "clipboard") {
            const element = chip("clipboard");
            const count = data.clipboard?.count ?? 0;
            element.title = clipboardPaused ? "剪贴板已暂停记录" : `剪贴板：${count} 条`;
            element.append(iconNode("clipboard"));
            element.append(make("span", clipboardPaused ? "placeholder" : "", clipboardPaused ? "暂停" : `${count}`));
            element.addEventListener("click", (event) => {
                event.stopPropagation();
                window.island.panel("clipboard");
            });
        } else if (id === "calc") {
            const element = chip("calc");
            element.title = "计算器";
            element.append(iconNode("calc"));
            element.append(make("span", "", "="));
            element.addEventListener("click", (event) => {
                event.stopPropagation();
                window.island.panel("calc");
            });
        }
    }
    updateClock();
    requestAnimationFrame(() => {
        document.body.dataset.ready = "true";
        if (panelKind) return;
        window.island.resize(Math.ceil(islandEl.getBoundingClientRect().width) + 8);
    });
}

function setPanel(kind) {
    panelKind = kind;
    if (!kind) {
        panelEl.hidden = true;
        panelEl.textContent = "";
        islandEl.hidden = false;
        document.body.dataset.panel = "";
        window.island.resize(Math.ceil(islandEl.getBoundingClientRect().width) + 8);
        return;
    }
    islandEl.hidden = true;
    panelEl.hidden = false;
    document.body.dataset.panel = kind;
    if (kind === "clipboard") renderClipboard();
    else if (kind === "calc") renderCalc();
}

function panelHeader(title, onClose) {
    const header = make("div", "panel-head");
    header.append(make("span", "panel-title", title));
    header.append(button("panel-close", "✕", onClose, "关闭"));
    return header;
}

function previewText(text) {
    return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
}

function formatTime(timestamp) {
    const date = new Date(timestamp);
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    const clock = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
    return sameDay ? clock : `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")} ${clock}`;
}

async function loadThumb(item, image) {
    if (thumbCache.has(item.id)) {
        image.src = thumbCache.get(item.id);
        return;
    }
    const url = await window.island.clipboard.thumb(item.id);
    if (!url) return;
    thumbCache.set(item.id, url);
    image.src = url;
}

async function renderClipboard() {
    panelEl.textContent = "";
    panelEl.append(panelHeader("剪贴板", () => window.island.panel(null)));
    const actions = make("div", "panel-actions");
    actions.append(button("panel-action", clipboardPaused ? "恢复记录" : "暂停记录", async () => {
        clipboardPaused = await window.island.clipboard.pause(!clipboardPaused);
        renderClipboard();
    }, clipboardPaused ? "恢复记录剪贴板内容" : "暂停记录剪贴板内容"));
    actions.append(button("panel-action", "清空", async () => {
        await window.island.clipboard.clear();
        clipboardItems = [];
        renderClipboard();
    }, "清空剪贴板历史"));
    panelEl.append(actions);

    const list = make("div", "panel-list");
    panelEl.append(list);
    clipboardItems = await window.island.clipboard.list("", "all");
    if (!clipboardItems.length) {
        list.append(make("div", "panel-empty", "还没有记录。复制文字或截图后会出现在这里。"));
        return;
    }
    for (const item of clipboardItems.slice(0, 12)) {
        const row = make("div", "clip-item");
        row.dataset.id = item.id;
        row.dataset.kind = item.kind;
        const preview = make("div", "clip-preview");
        if (item.kind === "image") {
            const image = make("img", "clip-thumb");
            image.alt = "";
            image.draggable = false;
            preview.append(image);
            void loadThumb(item, image);
            preview.append(make("span", "clip-size", item.width ? `${item.width}×${item.height}` : "图片"));
        } else {
            preview.append(make("span", "clip-text", previewText(item.text)));
        }
        row.append(preview);
        row.append(make("span", "clip-time", formatTime(item.createdAt)));

        const tools = make("div", "clip-tools");
        tools.append(button("clip-tool", "复制", async () => {
            await window.island.clipboard.copy(item.id);
            window.island.panel(null);
        }, "复制到剪贴板"));
        tools.append(button("clip-tool", "插入", () => {
            window.island.clipboard.insert(item.id);
            window.island.panel(null);
        }, "插入当前画布"));
        tools.append(button("clip-tool", item.pinned ? "取消置顶" : "置顶", async () => {
            await window.island.clipboard.pin(item.id, !item.pinned);
            renderClipboard();
        }, item.pinned ? "取消置顶" : "置顶"));
        tools.append(button("clip-tool", "删除", async () => {
            await window.island.clipboard.remove(item.id);
            renderClipboard();
        }, "从历史中删除"));
        row.append(tools);
        list.append(row);
    }
}

const CALC_KEYS = [
    ["C", "clear"], ["⌫", "back"], ["%", "%"], ["÷", "/"],
    ["7", "7"], ["8", "8"], ["9", "9"], ["×", "*"],
    ["4", "4"], ["5", "5"], ["6", "6"], ["−", "-"],
    ["1", "1"], ["2", "2"], ["3", "3"], ["+", "+"],
    ["(", "("], [")", ")"], ["0", "0"], [".", "."],
    ["=", "equals"],
];

function renderCalc() {
    panelEl.textContent = "";
    panelEl.append(panelHeader("计算器", () => window.island.panel(null)));
    const display = make("div", "calc-display");
    const expression = make("div", "calc-expression", calcExpression || " ");
    const result = make("div", "calc-result", "0");
    display.append(expression, result);
    panelEl.append(display);
    const keys = make("div", "calc-keys");
    for (const [label, value] of CALC_KEYS) {
        const key = button(`calc-key ${value === "equals" ? "calc-equals" : ""}`, label, () => pressCalc(value));
        if (value === "=") key.classList.add("calc-equals");
        keys.append(key);
    }
    panelEl.append(keys);
    const footer = make("div", "panel-actions");
    footer.append(button("panel-action", "复制", async () => {
        await window.island.clipboard.writeText(refs.calcResult?.textContent ?? "0");
        window.island.panel(null);
    }, "复制结果"));
    footer.append(button("panel-action", "插入画布", () => {
        window.island.insertText(refs.calcResult?.textContent ?? "0");
        window.island.panel(null);
    }, "把结果插入当前画布"));
    panelEl.append(footer);
    if (calcHistory.length) {
        const history = make("div", "calc-history");
        for (const entry of calcHistory.slice(0, 3)) {
            history.append(button("calc-history-item", `${entry.expression} = ${entry.text}`, () => {
                calcExpression = entry.text;
                renderCalc();
            }, "使用这个结果"));
        }
        panelEl.append(history);
    }
    refs.calcExpression = expression;
    refs.calcResult = result;
}

function pressCalc(value) {
    if (value === "clear") {
        calcExpression = "";
        renderCalc();
        return;
    }
    if (value === "back") {
        calcExpression = calcExpression.slice(0, -1);
        renderCalc();
        return;
    }
    if (value === "equals") {
        void calculate();
        return;
    }
    if (calcExpression.length >= 64) return;
    calcExpression += value;
    const expression = refs.calcExpression;
    const result = refs.calcResult;
    if (expression) expression.textContent = calcExpression;
    void window.island.calc(calcExpression).then((response) => {
        if (panelKind !== "calc" || !result) return;
        if (response?.ok) result.textContent = response.text;
    });
}

async function calculate() {
    if (!calcExpression.trim()) return;
    const response = await window.island.calc(calcExpression);
    if (!response) return;
    const result = refs.calcResult;
    if (!response.ok) {
        if (result) result.textContent = response.text;
        return;
    }
    const text = response.text;
    if (result) result.textContent = text;
    calcHistory = [{ expression: calcExpression, text }, ...calcHistory].slice(0, 5);
    calcExpression = text;
    const expression = refs.calcExpression;
    if (expression) expression.textContent = calcExpression;
    renderCalc();
    const updated = refs.calcResult;
    if (updated) updated.textContent = text;
}

islandEl.addEventListener("click", () => window.island.expand());
islandEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        window.island.expand();
    }
});

document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
        if (panelKind) window.island.panel(null);
        return;
    }
    if (panelKind !== "calc") return;
    if (/^[0-9.]$/.test(event.key) || ["+", "-", "*", "/", "%", "(", ")"].includes(event.key)) {
        event.preventDefault();
        pressCalc(event.key);
    } else if (event.key === "Enter" || event.key === "=") {
        event.preventDefault();
        void calculate();
    } else if (event.key === "Backspace") {
        event.preventDefault();
        pressCalc("back");
    }
});

window.island.onPanel((kind) => setPanel(kind || null));
window.island.onUpdate((payload) => {
    if (!payload) return;
    if (Array.isArray(payload.widgets) && payload.widgets.length) config = { widgets: payload.widgets, city: payload.city ?? config.city };
    data = { weather: payload.weather ?? null, todo: payload.todo ?? null, shelf: payload.shelf ?? null, canvas: payload.canvas ?? null, clipboard: payload.clipboard ?? null };
    renderChips();
});

setInterval(updateClock, 1000);
renderChips();
