const listEl = document.getElementById("list");
const citySelect = document.getElementById("city");
const cityInput = document.getElementById("city-input");
const cityAdd = document.getElementById("city-add");
const cityHint = document.getElementById("city-hint");
const saveButton = document.getElementById("save");
const cancelButton = document.getElementById("cancel");
const clipboardPaused = document.getElementById("clipboard-paused");
const clipboardHint = document.getElementById("clipboard-hint");
const clipboardClear = document.getElementById("clipboard-clear");
const workspacePathEl = document.getElementById("workspace-path");
const workspaceHint = document.getElementById("workspace-hint");
const workspacePick = document.getElementById("workspace-pick");
const workspaceReset = document.getElementById("workspace-reset");

let catalog = [];
let cities = [];
let dragging = null;
let workspacePath = null;
let workspaceDefault = "";
let workspaceLocked = false;

function makeRow(id, label, checked) {
    const row = document.createElement("li");
    row.className = "row";
    row.dataset.widget = id;
    row.draggable = true;

    const handle = document.createElement("span");
    handle.className = "handle";
    handle.textContent = "⋮⋮";
    handle.setAttribute("aria-hidden", "true");

    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = `widget-${id}`;
    input.checked = checked;

    const text = document.createElement("label");
    text.htmlFor = input.id;
    text.textContent = label;

    row.append(handle, input, text);
    row.addEventListener("dragstart", onDragStart);
    row.addEventListener("dragover", onDragOver);
    row.addEventListener("drop", (event) => event.preventDefault());
    row.addEventListener("dragend", onDragEnd);
    return row;
}

function onDragStart(event) {
    dragging = event.currentTarget;
    dragging.classList.add("dragging");
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", dragging.dataset.widget);
}

function onDragOver(event) {
    if (!dragging) return;
    event.preventDefault();
    const row = event.currentTarget;
    if (row === dragging) return;
    const rect = row.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    row.parentNode.insertBefore(dragging, after ? row.nextSibling : row);
}

function onDragEnd() {
    if (dragging) dragging.classList.remove("dragging");
    dragging = null;
}

function setHint(message, error = false) {
    cityHint.textContent = message;
    cityHint.dataset.error = String(error);
}

function renderCities(selected) {
    citySelect.textContent = "";
    for (const city of cities) {
        const option = document.createElement("option");
        option.value = city.name;
        option.textContent = city.name;
        citySelect.append(option);
    }
    citySelect.value = cities.some((city) => city.name === selected) ? selected : cities[0]?.name ?? "";
}

function render(widgets, savedCities, city) {
    listEl.textContent = "";
    const known = new Set(widgets);
    const order = [...widgets, ...catalog.map((entry) => entry.id).filter((id) => !known.has(id))];
    const labels = new Map(catalog.map((entry) => [entry.id, entry.label]));
    for (const id of order) {
        listEl.append(makeRow(id, labels.get(id) ?? id, known.has(id)));
    }
    cities = Array.isArray(savedCities) ? savedCities.filter((item) => typeof item?.name === "string") : [];
    renderCities(city);
}

async function addCity() {
    const query = cityInput.value.trim();
    if (!query) {
        setHint("请输入城市名", true);
        return;
    }
    cityAdd.disabled = true;
    setHint("正在查找…");
    try {
        const found = await window.settings.geocode(query);
        if (!found || !Number.isFinite(found.latitude)) throw new Error("没有找到这个城市");
        const existing = cities.find((city) => city.name === found.name);
        if (existing && Math.abs(existing.latitude - found.latitude) < 0.01 && Math.abs(existing.longitude - found.longitude) < 0.01) {
            citySelect.value = existing.name;
            setHint(`已经在列表里：${existing.name}`);
            return;
        }
        let name = found.name;
        if (cities.some((city) => city.name === name)) {
            const suffix = found.admin1 || "自定义";
            name = `${found.name} · ${suffix}`;
        }
        cities.push({ name, latitude: found.latitude, longitude: found.longitude });
        renderCities(name);
        cityInput.value = "";
        setHint(`已添加 ${name}`);
    } catch (error) {
        setHint(error instanceof Error && error.message ? error.message : "添加失败，请稍后重试", true);
    } finally {
        cityAdd.disabled = false;
    }
}

function renderWorkspace() {
    workspacePathEl.textContent = workspacePath ?? `默认：${workspaceDefault}`;
    workspacePick.disabled = workspaceLocked;
    workspaceReset.disabled = workspaceLocked || !workspacePath;
    if (workspaceLocked) workspaceHint.textContent = "本次启动使用了 --data-dir，设置里的位置要重启去掉该参数后才生效。";
}

async function init() {
    const data = await window.settings.get();
    catalog = data.catalog ?? [];
    render(data.widgets ?? ["time"], data.cities ?? [], data.city ?? "");
    clipboardPaused.checked = Boolean(data.clipboard?.paused);
    clipboardHint.textContent = `已记录 ${data.clipboard?.count ?? 0} 条，上限 ${data.clipboard?.limit ?? 300} 条。`;
    workspacePath = data.workspace?.custom ? data.workspace.path : null;
    workspaceDefault = data.workspace?.defaultPath ?? "";
    workspaceLocked = Boolean(data.workspace?.locked);
    renderWorkspace();
}

cityAdd.addEventListener("click", () => void addCity());
cityInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        void addCity();
    }
});

saveButton.addEventListener("click", async () => {
    const widgets = [...listEl.querySelectorAll(".row")]
        .filter((row) => row.querySelector("input").checked)
        .map((row) => row.dataset.widget);
    if (!widgets.length) widgets.push("time");
    saveButton.disabled = true;
    try {
        const result = await window.settings.save({ widgets, city: citySelect.value, cities, clipboardPaused: clipboardPaused.checked, workspacePath });
        if (!result?.saved) {
            saveButton.disabled = false;
            workspaceHint.textContent = result?.error ?? "保存失败，请重试。";
            return;
        }
        if (result.restart && window.confirm("存储位置已变更，需要重启后生效。现在重启吗？")) {
            await window.settings.relaunch();
            return;
        }
        void window.settings.close();
    } catch {
        saveButton.disabled = false;
    }
});

workspacePick.addEventListener("click", async () => {
    try {
        const picked = await window.settings.pickWorkspace();
        if (!picked) return;
        workspacePath = picked.path;
        renderWorkspace();
        workspaceHint.textContent = "保存后重启生效；新目录是空的。";
    } catch (error) {
        workspaceHint.textContent = error instanceof Error && error.message ? error.message : "选择目录失败";
    }
});

workspaceReset.addEventListener("click", () => {
    workspacePath = null;
    renderWorkspace();
    workspaceHint.textContent = "保存后回到默认位置，重启生效。";
});

clipboardClear.addEventListener("click", async () => {
    await window.settings.clearClipboard();
    clipboardHint.textContent = "已清空剪贴板历史。";
});

cancelButton.addEventListener("click", () => void window.settings.close());

void init();
