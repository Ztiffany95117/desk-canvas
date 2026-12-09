const listEl = document.getElementById("list");
const citySelect = document.getElementById("city");
const saveButton = document.getElementById("save");
const cancelButton = document.getElementById("cancel");

let catalog = [];
let dragging = null;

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

function render(widgets, cities, city) {
    listEl.textContent = "";
    const known = new Set(widgets);
    const order = [...widgets, ...catalog.map((entry) => entry.id).filter((id) => !known.has(id))];
    const labels = new Map(catalog.map((entry) => [entry.id, entry.label]));
    for (const id of order) {
        listEl.append(makeRow(id, labels.get(id) ?? id, known.has(id)));
    }
    citySelect.textContent = "";
    for (const name of cities) {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        citySelect.append(option);
    }
    citySelect.value = cities.includes(city) ? city : cities[0] ?? "";
}

async function init() {
    const data = await window.settings.get();
    catalog = data.catalog ?? [];
    render(data.widgets ?? ["time"], data.cities ?? [], data.city ?? "");
}

saveButton.addEventListener("click", async () => {
    const widgets = [...listEl.querySelectorAll(".row")]
        .filter((row) => row.querySelector("input").checked)
        .map((row) => row.dataset.widget);
    if (!widgets.length) widgets.push("time");
    saveButton.disabled = true;
    try {
        const saved = await window.settings.save({ widgets, city: citySelect.value });
        if (!saved) saveButton.disabled = false;
    } catch {
        saveButton.disabled = false;
    }
});

cancelButton.addEventListener("click", () => void window.settings.close());

void init();
