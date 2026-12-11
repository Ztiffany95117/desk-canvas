const dim = document.getElementById("dim");
const selection = document.getElementById("selection");
const sizeLabel = document.getElementById("size");

let start = null;
let current = null;

window.capture.ready(() => {
    dim.hidden = false;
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
    selection.hidden = false;
    selection.style.left = `${left}px`;
    selection.style.top = `${top}px`;
    selection.style.width = `${width}px`;
    selection.style.height = `${height}px`;
    sizeLabel.hidden = false;
    sizeLabel.textContent = `${Math.round(width)} × ${Math.round(height)}`;
    sizeLabel.style.left = `${Math.min(left, window.innerWidth - 96)}px`;
    sizeLabel.style.top = `${Math.min(top + height + 6, window.innerHeight - 26)}px`;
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

window.addEventListener("pointerup", () => {
    if (!start) return;
    const rect = current;
    start = null;
    if (!rect || rect.width < 4 || rect.height < 4) {
        cancel();
        return;
    }
    // 关掉遮罩后主进程再截屏裁剪，避免把变暗层截进去。
    window.capture.finish(rect);
});

window.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    cancel();
});

window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancel();
});
