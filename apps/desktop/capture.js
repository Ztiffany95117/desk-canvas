const shot = document.getElementById("shot");
const dim = document.getElementById("dim");
const selection = document.getElementById("selection");
const sizeLabel = document.getElementById("size");

let start = null;
let current = null;

window.capture.ready((payload) => {
    shot.style.backgroundImage = `url("${payload.dataUrl}")`;
});

function cancel() {
    window.capture.cancel();
}

function showRect(x1, y1, x2, y2) {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);
    current = { x: left, y: top, width, height };
    dim.hidden = true;
    selection.hidden = false;
    selection.style.left = `${left}px`;
    selection.style.top = `${top}px`;
    selection.style.width = `${width}px`;
    selection.style.height = `${height}px`;
    sizeLabel.hidden = false;
    sizeLabel.textContent = `${Math.round(width)} × ${Math.round(height)}`;
    const labelTop = height > 28 ? top + height + 6 : top + height + 6;
    sizeLabel.style.left = `${Math.min(left, window.innerWidth - 96)}px`;
    sizeLabel.style.top = `${Math.min(labelTop, window.innerHeight - 26)}px`;
}

window.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) {
        cancel();
        return;
    }
    start = { x: event.clientX, y: event.clientY };
    showRect(start.x, start.y, start.x, start.y);
    selection.setPointerCapture?.(event.pointerId);
});

window.addEventListener("pointermove", (event) => {
    if (!start) return;
    showRect(start.x, start.y, event.clientX, event.clientY);
});

window.addEventListener("pointerup", (event) => {
    if (!start) return;
    const rect = { x: current?.x ?? 0, y: current?.y ?? 0, width: current?.width ?? 0, height: current?.height ?? 0 };
    start = null;
    if (rect.width < 6 || rect.height < 6) {
        cancel();
        return;
    }
    window.capture.finish(rect);
});

window.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    cancel();
});

window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancel();
});
