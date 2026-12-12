import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, protocol, screen, shell } from "electron";
import { fork } from "node:child_process";
import { createServer } from "node:net";
import { access, cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { appendFileSync, constants as fsConstants, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { createClipboardHistory } from "./clipboard.js";
import { evaluate, formatResult } from "./calc.js";

const asset = (name) => fileURLToPath(new URL(name, import.meta.url));
// 主进程的定时器/动画里一旦抛出未捕获异常，Electron 会弹“A JavaScript error occurred”对话框；
// 这里落一份日志并继续运行，避免打断正在使用的工作台。
function logMainError(label, error) {
    console.error(label, error);
    try {
        const file = join(app.getPath("userData"), "desktop-error.log");
        appendFileSync(file, `${new Date().toISOString()} ${label} ${error?.stack ?? String(error)}\n`);
    } catch {
        // 日志失败不影响运行。
    }
}
process.on("uncaughtException", (error) => logMainError("uncaughtException", error));
process.on("unhandledRejection", (error) => logMainError("unhandledRejection", error));
// electron 的 CJS 导出在 ESM 下拿不全命名成员，剪贴板统一走 require。
const clipboardApi = () => createRequire(import.meta.url)("electron").clipboard;
const clipboardItem = () => createRequire(import.meta.url)("electron").ClipboardItem;
const desktopCapturerApi = () => createRequire(import.meta.url)("electron").desktopCapturer;

// 让渲染进程能用 ic-folder://local/<encoded path> 直接显示与打开本机文件，跳过目录授权。
protocol.registerSchemesAsPrivileged([{ scheme: "ic-folder", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true } }]);

const MIME_BY_EXT = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".bmp": "image/bmp", ".svg": "image/svg+xml",
    ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".mkv": "video/x-matroska",
    ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4", ".flac": "audio/flac",
    ".pdf": "application/pdf", ".txt": "text/plain", ".md": "text/markdown", ".json": "application/json",
};
const WIDGETS = [
    { id: "time", label: "时间" },
    { id: "date", label: "日期" },
    { id: "weather", label: "天气" },
    { id: "todo", label: "待办" },
    { id: "shelf", label: "置物架" },
    { id: "canvas", label: "当前画布" },
    { id: "clipboard", label: "剪贴板" },
    { id: "calc", label: "计算器" },
];
const BUILTIN_CITIES = [
    { name: "上海", latitude: 31.2304, longitude: 121.4737 },
    { name: "北京", latitude: 39.9042, longitude: 116.4074 },
    { name: "广州", latitude: 23.1291, longitude: 113.2644 },
    { name: "深圳", latitude: 22.5431, longitude: 114.0579 },
    { name: "杭州", latitude: 30.2741, longitude: 120.1551 },
    { name: "成都", latitude: 30.5728, longitude: 104.0668 },
    { name: "武汉", latitude: 30.5928, longitude: 114.3055 },
    { name: "西安", latitude: 34.3416, longitude: 108.9398 },
    { name: "南京", latitude: 32.0603, longitude: 118.7969 },
    { name: "重庆", latitude: 29.563, longitude: 106.5516 },
];
const MAX_CITIES = 20;
const ISLAND_HEIGHT = 64;
const ISLAND_PANEL = { width: 360, height: 520 };
const FEED_INTERVAL = 20_000;
const WEATHER_INTERVAL = 10 * 60_000;
const DEFAULT_PORT = 17371;

// 端口被占用时让 CLI 换一个空闲端口，避免双击启动时因为本机已有工作台而直接失败。
function probePort(port) {
    return new Promise((resolve) => {
        const server = createServer();
        server.unref();
        server.once("error", () => resolve(0));
        server.listen(port, "127.0.0.1", () => {
            const actual = server.address().port;
            server.close(() => resolve(actual));
        });
    });
}

// 刚关闭的实例会把端口留在 TIME_WAIT，立刻重启时 bind 会失败；多试几次能保住原来的端口，
// 渲染进程的 IndexedDB / localStorage 按 origin 隔离，端口一变这些本地状态就全丢了。
async function reusePort(port) {
    if (!port) return 0;
    for (let attempt = 0; attempt < 4; attempt += 1) {
        const actual = await probePort(port);
        if (actual) return actual;
        await new Promise((resolve) => setTimeout(resolve, 400));
    }
    return 0;
}

let host;
let window;
let island;
let settingsWindow;
let stopping = false;
let quitting = false;
let startupError;
let origin;
let state = { bounds: null, widgets: ["time", "weather", "shelf", "clipboard", "calc"], city: "上海", clipboardPaused: false, workspacePath: null, serverPort: 0 };
let launchDataDir;
let history;
let islandPanel = null;
let pendingInsert;
let screenshotAccelerator = null;
let captureWindow;
let captureState;
let captureIslandVisible = false;
let feedTimer;
let islandWidth = 320;
let weather;
let weatherAt = 0;
let weatherRetryAt = 0;
let saveTimer;
let animationToken = 0;

const primary = app.requestSingleInstanceLock();
if (!primary) {
    app.quit();
} else {
    app.on("second-instance", () => {
        if (window && !window.isDestroyed()) {
            if (window.isMinimized()) window.restore();
            window.show();
            window.focus();
        } else {
            expandFromIsland();
        }
    });
}

app.on("window-all-closed", () => app.quit());
app.on("before-quit", () => {
    quitting = true;
    if (window && !window.isDestroyed() && !window.isVisible()) window.show();
});
app.on("will-quit", (event) => {
    globalShortcut.unregisterAll();
    history?.dispose();
    if (!host) return;
    event.preventDefault();
    stopping = true;
    if (host.connected) host.disconnect();
});

function stateFile() {
    return join(app.getPath("userData"), "desktop-state.json");
}

function defaultWorkspacePath() {
    return join(homedir(), ".infinite-canvas", "workspace");
}

// 选择存储位置时直接创建目录并确认可写，避免下次启动才报错。
async function ensureWorkspace(target) {
    const path = target || defaultWorkspacePath();
    await mkdir(path, { recursive: true });
    await access(path, fsConstants.W_OK);
    return path;
}

async function loadState() {
    try {
        const saved = JSON.parse(await readFile(stateFile(), "utf8"));
        const widgets = Array.isArray(saved?.widgets) ? saved.widgets.filter((id) => WIDGETS.some((item) => item.id === id)) : [];
        const cities = normalizeCities(saved?.cities);
        state = {
            bounds: saved?.bounds ?? null,
            widgets: widgets.length ? [...new Set(widgets)] : ["time", "weather", "shelf", "clipboard", "calc"],
            city: cities.some((item) => item.name === saved?.city) ? saved.city : "上海",
            cities,
            clipboardPaused: saved?.clipboardPaused === true,
            workspacePath: typeof saved?.workspacePath === "string" && saved.workspacePath.trim() ? saved.workspacePath.trim() : null,
        };
    } catch {
        // 首次启动或文件损坏时使用默认值。
    }
}

/** 只保留合法的自定义城市：内置城市始终存在，名称去重，最多 20 个。 */
function normalizeCities(value) {
    const result = BUILTIN_CITIES.map((city) => ({ ...city }));
    if (!Array.isArray(value)) return result;
    const seen = new Set(result.map((city) => city.name));
    for (const item of value) {
        if (result.length >= MAX_CITIES) break;
        const name = typeof item?.name === "string" ? item.name.trim().slice(0, 40) : "";
        const latitude = Number(item?.latitude);
        const longitude = Number(item?.longitude);
        if (!name || seen.has(name) || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
        if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue;
        seen.add(name);
        result.push({ name, latitude, longitude });
    }
    return result;
}

function cityByName(name) {
    return state.cities.find((city) => city.name === name) ?? state.cities[0];
}

async function geocodeCity(query) {
    const name = String(query ?? "").trim().slice(0, 40);
    if (!name) throw new Error("请输入城市名");
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=zh&format=json`;
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`天气服务返回 ${response.status}`);
    const result = (await response.json())?.results?.[0];
    if (!result) throw new Error("没有找到这个城市");
    return { name: result.name, latitude: result.latitude, longitude: result.longitude, admin1: result.admin1 ?? "" };
}

function folderPath(value) {
    const target = String(value ?? "");
    if (!target || target.includes("\0") || !isAbsolute(target)) throw new Error("无效的文件夹路径");
    return resolve(target);
}

function fileKind(name) {
    const mime = MIME_BY_EXT[extname(name).toLowerCase()] ?? "";
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
    return "other";
}

function folderUrl(target, thumb = false) {
    return `ic-folder://local/${encodeURIComponent(target)}${thumb ? "?thumb=1" : ""}`;
}

// 卡片与置物架只显示缩略图：原图动辄 6 MP / 几 MB，直接在 100 px 格子里解码会把渲染进程拖卡。
const thumbCache = new Map();
async function folderThumb(target) {
    const info = await stat(target);
    const key = `${target}|${info.mtimeMs}|${info.size}`;
    const hit = thumbCache.get(key);
    if (hit) return hit;
    const image = await nativeImage.createThumbnailFromPath(target, { width: 320, height: 320 });
    if (image.isEmpty()) return null;
    const data = image.toJPEG(82);
    if (thumbCache.size >= 400) thumbCache.delete(thumbCache.keys().next().value);
    thumbCache.set(key, data);
    return data;
}

async function listFolder(value) {
    const dir = folderPath(value);
    const entries = await readdir(dir, { withFileTypes: true });
    const visible = entries.filter((entry) => !entry.name.startsWith("."));
    const rows = [];
    for (const entry of visible.slice(0, 800)) {
        const full = join(dir, entry.name);
        try {
            const info = await stat(full);
            if (info.isDirectory()) {
                rows.push({ name: entry.name, kind: "folder", path: full, modified: info.mtimeMs });
            } else if (info.isFile()) {
                rows.push({
                    name: entry.name, kind: fileKind(entry.name), path: full, size: info.size, modified: info.mtimeMs,
                    mimeType: MIME_BY_EXT[extname(entry.name).toLowerCase()] ?? "application/octet-stream",
                    url: folderUrl(full),
                    thumbUrl: fileKind(entry.name) === "image" ? folderUrl(full, true) : undefined,
                });
            }
        } catch {
            // 单个条目读取失败时跳过。
        }
    }
    return { entries: rows, truncated: visible.length > 800 };
}

async function readFolderFile(value) {
    const target = folderPath(value);
    const info = await stat(target);
    if (!info.isFile()) throw new Error("只能读取文件");
    if (info.size > 256 * 1024 * 1024) throw new Error("文件太大");
    return { name: target.split(/[\\/]/).pop() ?? "file", mimeType: MIME_BY_EXT[extname(target).toLowerCase()] ?? "application/octet-stream", data: await readFile(target) };
}

function safeName(value) {
    const base = basename(String(value ?? "")).replace(/[<>:"|?*\0]/g, "_").trim();
    return base && base !== "." && base !== ".." ? base : "file";
}

function uniqueName(directory, name, taken) {
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const extension = dot > 0 ? name.slice(dot) : "";
    let candidate = name;
    for (let index = 2; taken.has(candidate.toLowerCase()) || existsSync(join(directory, candidate)); index += 1) {
        candidate = `${stem} (${index})${extension}`;
    }
    taken.add(candidate.toLowerCase());
    return candidate;
}

async function writeFolderFiles(value, items) {
    const directory = folderPath(value);
    const info = await stat(directory);
    if (!info.isDirectory()) throw new Error("目标不是文件夹");
    const taken = new Set();
    const names = [];
    const written = [];
    const failed = [];
    for (const item of Array.isArray(items) ? items : []) {
        const name = safeName(item?.name);
        const data = item?.data;
        if (!(data instanceof Uint8Array)) { failed.push({ name, error: "内容无效" }); continue; }
        if (data.byteLength > 256 * 1024 * 1024) { failed.push({ name, error: "文件太大" }); continue; }
        try {
            const target = uniqueName(directory, name, taken);
            await writeFile(join(directory, target), data);
            names.push(target);
            written.push({ name, finalName: target });
        } catch (error) {
            failed.push({ name, error: error instanceof Error ? error.message : String(error) });
        }
    }
    return { written, names, failed };
}

async function copyFolderIntoFolder(sourceValue, parentValue, name) {
    const source = folderPath(sourceValue);
    const parent = folderPath(parentValue);
    const sourceInfo = await stat(source);
    const parentInfo = await stat(parent);
    if (!sourceInfo.isDirectory()) throw new Error("源不是文件夹");
    if (!parentInfo.isDirectory()) throw new Error("目标不是文件夹");
    if (source === parent) throw new Error("不能把文件夹复制到它自己里");
    if (parent.startsWith(source.endsWith(sep) ? source : source + sep)) throw new Error("不能把文件夹复制到它自己的子目录里");
    const taken = new Set((await readdir(parent)).map((entry) => entry.toLowerCase()));
    const targetName = uniqueName(parent, safeName(name || basename(source)), taken);
    await cp(source, join(parent, targetName), { recursive: true, force: false });
    return { name: targetName };
}

function writeState() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
        void writeFile(stateFile(), JSON.stringify(state)).catch(() => undefined);
    }, 300);
}

function normalizeBounds(bounds) {
    if (!bounds) return null;
    const width = Math.max(900, Math.round(bounds.width));
    const height = Math.max(600, Math.round(bounds.height));
    const visible = screen.getAllDisplays().some(({ workArea }) =>
        bounds.x + width > workArea.x + 80 && bounds.x < workArea.x + workArea.width - 80 && bounds.y >= workArea.y - 30 && bounds.y < workArea.y + workArea.height - 120);
    return visible ? { x: Math.round(bounds.x), y: Math.round(bounds.y), width, height } : null;
}

const COLLAPSED_TITLEBAR = { color: "#00000000", symbolColor: "#71717a", height: 1 };
const OPEN_TITLEBAR = { color: "#00000000", symbolColor: "#71717a", height: 32 };
/** 指针离开顶边后等这么久再收起，避免一划过就消失。 */
const TITLEBAR_HIDE_DELAY_MS = 600;

// 窗口按钮只在指针靠近顶部时出现：贴住顶边 8px 内展开，离开约 600ms 后收起；中途回来就取消。
function watchTitleBar(win) {
    let shown = true;
    let hideAt = 0;
    const apply = (next) => {
        if (next === shown || win.isDestroyed()) return;
        shown = next;
        try {
            win.setTitleBarOverlay(next ? OPEN_TITLEBAR : COLLAPSED_TITLEBAR);
        } catch (error) {
            logMainError("[desktop] titlebar overlay", error);
        }
    };
    const timer = setInterval(() => {
        if (win.isDestroyed()) {
            clearInterval(timer);
            return;
        }
        if (!win.isFocused() || win.isMinimized()) {
            hideAt = 0;
            apply(false);
            return;
        }
        const point = screen.getCursorScreenPoint();
        const bounds = win.getBounds();
        const inside = point.x >= bounds.x && point.x <= bounds.x + bounds.width;
        const offset = point.y - bounds.y;
        if (inside && offset >= 0 && offset <= 8) {
            hideAt = 0;
            apply(true);
            return;
        }
        // 8–48px 之间算「还在顶上」，保持现状，免得按钮在鼠标下闪。
        if (inside && offset <= 48) {
            hideAt = 0;
            return;
        }
        if (!hideAt) hideAt = Date.now() + TITLEBAR_HIDE_DELAY_MS;
        if (shown && Date.now() >= hideAt) {
            apply(false);
            hideAt = 0;
        }
    }, 60);
    win.once("closed", () => clearInterval(timer));
}

function saveBounds() {
    if (!window || window.isDestroyed() || window.isMinimized() || window.isMaximized()) return;
    state.bounds = window.getBounds();
    writeState();
}

function openWorkbench(url) {
    origin = url;
    const bounds = normalizeBounds(state.bounds);
    window = new BrowserWindow({
        title: "无限画布",
        titleBarStyle: "hidden",
        titleBarOverlay: { color: "#00000000", symbolColor: "#71717a", height: 32 },
        ...(bounds ?? { width: 1280, height: 840 }),
        show: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: asset("workbench-preload.cjs") },
    });
    watchTitleBar(window);
    const contents = window.webContents;
    const local = (candidate) => URL.canParse(candidate) && new URL(candidate).origin === origin;
    for (const event of ["will-navigate", "will-redirect"]) {
        contents.on(event, (details) => { if (details.isMainFrame && !local(details.url)) details.preventDefault(); });
    }
    contents.setWindowOpenHandler(({ url }) => {
        if (URL.canParse(url) && ["https:", "http:"].includes(new URL(url).protocol) && !local(url)) {
            void shell.openExternal(url).catch(() => dialog.showErrorBox("无法打开链接", "请在浏览器中打开此链接。"));
        }
        return { action: "deny" };
    });
    contents.session.setPermissionRequestHandler((sender, permission, callback, details) => {
        callback(sender === contents && details.isMainFrame && local(details.requestingUrl) && window.isFocused() && ["clipboard-read", "clipboard-sanitized-write", "fullscreen"].includes(permission));
    });
    contents.on("will-prevent-unload", (event) => {
        const choice = dialog.showMessageBoxSync(window, {
            type: "warning", message: "工作台还有修改尚未保存。", detail: "可以返回工作台等待保存，或放弃未保存的修改。",
            buttons: ["返回工作台", "放弃修改并离开"], defaultId: 0, cancelId: 0,
        });
        if (choice === 1) event.preventDefault();
    });
    window.once("ready-to-show", () => window.show());
    window.on("moved", () => { saveBounds(); });
    window.on("resized", () => { saveBounds(); });
    window.on("minimize", () => collapseToIsland());
    window.on("close", (event) => {
        if (quitting) return;
        event.preventDefault();
        collapseToIsland();
    });
    window.once("closed", () => { window = undefined; });
    contents.on("did-finish-load", () => {
        if (pendingInsert) window?.webContents.send("canvas:insert-ready");
        if (!screenshotAccelerator) window?.webContents.send("screenshot:hotkey-unavailable");
    });
    return window.loadURL(origin);
}

function collapseToIsland() {
    if (!window || window.isDestroyed()) return;
    saveBounds();
    const token = ++animationToken;
    if (!window.isVisible()) {
        window.hide();
        showIsland();
        return;
    }
    window.setOpacity(1);
    void tweenOpacity(window, 1, 0, 120, token).then(() => {
        if (!window || window.isDestroyed() || token !== animationToken) return;
        window.hide();
        window.setOpacity(1);
        showIsland();
    });
}

const easeOutCubic = (value) => 1 - (1 - value) ** 3;

function tween(duration, apply, token) {
    return new Promise((resolve) => {
        const started = Date.now();
        const timer = setInterval(() => {
            if (token !== animationToken) {
                clearInterval(timer);
                resolve();
                return;
            }
            const progress = Math.min(1, (Date.now() - started) / duration);
            apply(easeOutCubic(progress));
            if (progress >= 1) {
                clearInterval(timer);
                resolve();
            }
        }, 16);
    });
}

function tweenOpacity(win, from, to, duration, token) {
    if (![from, to].every(Number.isFinite)) return Promise.resolve();
    return tween(duration, (value) => {
        if (win.isDestroyed()) return;
        win.setOpacity(from + (to - from) * value);
    }, token);
}

function tweenBounds(win, from, to, duration, token) {
    if (![from?.x, from?.y, from?.width, from?.height, to?.x, to?.y, to?.width, to?.height].every(Number.isFinite)) return Promise.resolve();
    return tween(duration, (value) => {
        if (win.isDestroyed()) return;
        win.setBounds({
            x: Math.round(from.x + (to.x - from.x) * value),
            y: Math.round(from.y + (to.y - from.y) * value),
            width: Math.round(from.width + (to.width - from.width) * value),
            height: Math.round(from.height + (to.height - from.height) * value),
        });
    }, token);
}

function displayForIsland() {
    if (!window || window.isDestroyed()) return screen.getPrimaryDisplay();
    const bounds = window.getBounds();
    return screen.getDisplayNearestPoint({ x: bounds.x + Math.round(bounds.width / 2), y: bounds.y + Math.round(bounds.height / 2) });
}

function placeIsland(width = islandWidth) {
    if (!island || island.isDestroyed()) return;
    islandWidth = Math.max(160, Math.min(760, Math.round(width)));
    island.setBounds(islandBounds(islandPanel ? ISLAND_PANEL.width : islandWidth, islandPanel ? ISLAND_PANEL.height : ISLAND_HEIGHT));
}

function islandBounds(width, height) {
    const area = displayForIsland().workArea;
    return {
        x: Math.round(area.x + (area.width - width) / 2),
        y: area.y + 12,
        width,
        height,
    };
}

// 灵动岛面板：把 64px 的小条在原地展开成剪贴板/计算器面板，关闭后收回。
function setIslandPanel(kind) {
    if (!island || island.isDestroyed()) return;
    const next = kind === "clipboard" || kind === "calc" ? kind : null;
    if (next === islandPanel) return;
    islandPanel = next;
    const token = ++animationToken;
    const from = island.getBounds();
    const to = next ? islandBounds(ISLAND_PANEL.width, ISLAND_PANEL.height) : islandBounds(islandWidth);
    island.webContents.send("island:panel", next);
    void tweenBounds(island, from, to, 200, token);
    if (next) island.focus();
}

function deliverInsert(payload) {
    if (!payload) return;
    if (!window || window.isDestroyed()) {
        pendingInsert = payload;
        expandFromIsland();
        return;
    }
    try {
        if (islandPanel) setIslandPanel(null);
        hideIsland();
        if (window.isMinimized()) window.restore();
        window.setOpacity(1);
        window.show();
        window.focus();
        // 窗口被其它窗口遮挡时渲染进程会停在 hidden，图片解码也会被推迟；短暂置顶把可见性拉回来。
        window.setAlwaysOnTop(true);
        window.moveTop();
        setTimeout(() => { if (window && !window.isDestroyed()) window.setAlwaysOnTop(false); }, 900);
    } catch (error) {
        console.error("插入内容时显示窗口失败", error);
    }
    pendingInsert = payload;
    const send = () => { if (window && !window.isDestroyed()) window.webContents.send("canvas:insert-ready"); };
    if (window.webContents.isLoading()) window.webContents.once("did-finish-load", send);
    else setTimeout(send, 600);
}

async function islandInsert(payload) {
    if (!payload) return;
    if (payload.kind === "clipboard" && payload.id) {
        try {
            const item = await history.read(String(payload.id));
            if (item) deliverInsert(item);
        } catch (error) {
            console.error("读取剪贴板记录失败", error);
        }
        return;
    }
    if (payload.kind === "text" && payload.text) deliverInsert({ kind: "text", text: String(payload.text) });
}

async function writeClipboardImage(png) {
    const image = nativeImage.createFromBuffer(png);
    if (image.isEmpty()) throw new Error("截图内容无效");
    await clipboardApi().write([new (clipboardItem())({ "image/png": new Blob([png], { type: "image/png" }) })]);
    const size = image.getSize();
    await history.addImage(png, size.width, size.height, "截图");
    return size;
}

function closeCaptureWindow() {
    const state = captureState;
    captureState = undefined;
    if (captureWindow && !captureWindow.isDestroyed()) captureWindow.destroy();
    captureWindow = undefined;
    if (state && captureIslandVisible && island && !island.isDestroyed()) island.showInactive();
    captureIslandVisible = false;
}

// 系统级框选截图：先铺一层可拖选区的遮罩，松手后再截屏按选区裁剪，避免先冻结屏幕。
async function startCapture() {
    if (captureWindow && !captureWindow.isDestroyed()) {
        captureWindow.focus();
        return;
    }
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const scaleFactor = display.scaleFactor || 1;
    captureState = {
        display,
        scaleFactor,
        pixel: { width: Math.round(display.size.width * scaleFactor), height: Math.round(display.size.height * scaleFactor) },
    };
    captureIslandVisible = Boolean(island && !island.isDestroyed() && island.isVisible());
    if (captureIslandVisible) island.hide();
    if (islandPanel) setIslandPanel(null);
    captureWindow = new BrowserWindow({
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height,
        frame: false,
        transparent: true,
        hasShadow: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: asset("capture-preload.cjs") },
    });
    captureWindow.setAlwaysOnTop(true, "screen-saver");
    captureWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    captureWindow.once("closed", () => {
        captureWindow = undefined;
        captureState = undefined;
        if (captureIslandVisible && island && !island.isDestroyed()) island.showInactive();
        captureIslandVisible = false;
    });
    await captureWindow.loadFile(asset("capture.html"));
    if (!captureWindow) return;
    captureWindow.webContents.send("capture:show");
    captureWindow.show();
    captureWindow.focus();
}

async function finishCapture(rect) {
    const state = captureState;
    if (!state) return;
    const scale = state.scaleFactor;
    const x = Math.max(0, Math.round(Number(rect?.x ?? 0) * scale));
    const y = Math.max(0, Math.round(Number(rect?.y ?? 0) * scale));
    const width = Math.min(state.pixel.width - x, Math.round(Number(rect?.width ?? 0) * scale));
    const height = Math.min(state.pixel.height - y, Math.round(Number(rect?.height ?? 0) * scale));
    // 先撤掉遮罩让桌面恢复原样，再截屏裁剪。
    if (captureWindow && !captureWindow.isDestroyed()) captureWindow.hide();
    await new Promise((resolve) => setTimeout(resolve, 120));
    try {
        if (width < 1 || height < 1) return;
        const sources = await desktopCapturerApi().getSources({ types: ["screen"], thumbnailSize: state.pixel });
        const source = sources.find((item) => String(item.display_id) === String(state.display.id)) ?? sources[0];
        if (!source || source.thumbnail.isEmpty()) throw new Error("系统不允许截屏");
        const size = await writeClipboardImage(source.thumbnail.crop({ x, y, width, height }).toPNG());
        if (window && !window.isDestroyed()) window.webContents.send("screenshot:done", { width: size.width, height: size.height });
    } finally {
        closeCaptureWindow();
    }
}

function registerScreenshotShortcut() {
    for (const accelerator of ["CommandOrControl+Shift+A", "Alt+Shift+A", "Control+Alt+A"]) {
        if (!globalShortcut.register(accelerator, () => { void startCapture().catch((error) => logMainError("screenshot", error)); })) continue;
        screenshotAccelerator = accelerator;
        return;
    }
    logMainError("screenshot", new Error("全局快捷键都被占用"));
}

function createIsland() {
    island = new BrowserWindow({
        width: islandWidth,
        height: ISLAND_HEIGHT,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        hasShadow: false,
        show: false,
        backgroundColor: "#00000000",
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: asset("island-preload.cjs") },
    });
    island.setAlwaysOnTop(true, "floating");
    island.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    island.once("ready-to-show", () => { island?.showInactive(); });
    island.on("blur", () => { if (islandPanel) setIslandPanel(null); });
    island.webContents.on("did-finish-load", () => { void refreshFeed(); });
    island.on("closed", () => { island = undefined; });
    island.webContents.on("context-menu", (event) => { event.preventDefault(); showIslandMenu(); });
    void island.loadFile(asset("island.html"));
}

function showIsland() {
    if (!island) createIsland();
    placeIsland();
    const token = ++animationToken;
    const target = island.getBounds();
    const start = { ...target, x: target.x + Math.round((target.width - 24) / 2), width: 24 };
    island.setOpacity(0);
    island.setBounds(start);
    island.webContents.send("island:panel", null);
    void refreshFeed();
    startFeed();
    island.showInactive();
    void tweenBounds(island, start, target, 220, token);
    void tweenOpacity(island, 0, 1, 180, token);
}

function hideIsland() {
    stopFeed();
    animationToken += 1;
    islandPanel = null;
    if (!island || island.isDestroyed()) return;
    island.hide();
    island.setOpacity(1);
}

function expandFromIsland() {
    hideIsland();
    if (!window || window.isDestroyed()) return;
    // 从岛展开时窗口可能仍处于最小化状态，仅 show() 在 Windows 上不会还原。
    window.restore();
    const token = ++animationToken;
    window.setOpacity(0);
    window.show();
    window.focus();
    void tweenOpacity(window, 0, 1, 180, token);
    // 动画可能被后续操作打断，兜底把不透明度恢复到 1，避免窗口“显示了但看不见”。
    setTimeout(() => { if (window && !window.isDestroyed()) window.setOpacity(1); }, 260);
}

function showIslandMenu() {
    if (!island) return;
    Menu.buildFromTemplate([
        { label: "打开画布", click: () => { expandFromIsland(); } },
        { type: "separator" },
        { label: "编辑灵动岛…", click: () => { openSettings(); } },
        {
            label: "天气城市",
            submenu: state.cities.map((city) => ({
                label: city.name, type: "radio", checked: state.city === city.name,
                click: () => {
                    state.city = city.name;
                    weatherAt = 0;
                    writeState();
                    void refreshFeed();
                },
            })),
        },
        { type: "separator" },
        { label: "退出无限画布", click: () => { quitting = true; app.quit(); } },
    ]).popup({ window: island });
}

function openSettings() {
    if (settingsWindow) {
        settingsWindow.show();
        settingsWindow.focus();
        return;
    }
    settingsWindow = new BrowserWindow({
        width: 420, height: 520, resizable: false, minimizable: false, maximizable: false,
        title: "灵动岛设置", autoHideMenuBar: true, show: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, preload: asset("settings-preload.cjs") },
    });
    settingsWindow.once("ready-to-show", () => { settingsWindow?.show(); });
    settingsWindow.on("closed", () => { settingsWindow = undefined; });
    void settingsWindow.loadFile(asset("settings.html"));
}

async function getJson(path) {
    if (!origin) throw new Error("origin missing");
    const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

function currentProjectId() {
    try {
        const match = new URL(window?.webContents.getURL() ?? "").pathname.match(/^\/canvas\/([^/]+)$/);
        return match ? decodeURIComponent(match[1]) : null;
    } catch {
        return null;
    }
}

function describeWeather(code) {
    if (code === 0) return ["晴", "sun"];
    if (code <= 2) return ["多云", "partly"];
    if (code === 3) return ["阴", "cloud"];
    if (code === 45 || code === 48) return ["雾", "fog"];
    if (code >= 51 && code <= 57) return ["毛毛雨", "rain"];
    if (code >= 61 && code <= 67) return ["雨", "rain"];
    if (code >= 71 && code <= 77) return ["雪", "snow"];
    if (code >= 80 && code <= 82) return ["阵雨", "rain"];
    if (code >= 85 && code <= 86) return ["阵雪", "snow"];
    if (code >= 95) return ["雷雨", "storm"];
    return ["多云", "cloud"];
}

async function ensureWeather() {
    const now = Date.now();
    if (weather && now - weatherAt < WEATHER_INTERVAL) return weather;
    if (now < weatherRetryAt) return weather;
    const city = cityByName(state.city);
    try {
        const response = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${city.latitude}&longitude=${city.longitude}&current=temperature_2m,weather_code&timezone=auto`, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const payload = await response.json();
        const temperature = payload?.current?.temperature_2m;
        const code = payload?.current?.weather_code;
        if (!Number.isFinite(temperature) || !Number.isFinite(code)) throw new Error("weather payload invalid");
        const [label, kind] = describeWeather(code);
        weather = { temperature, label, kind };
        weatherAt = now;
        return weather;
    } catch {
        weatherRetryAt = now + 60_000;
        return weather;
    }
}

async function refreshFeed() {
    if (!island || island.isDestroyed()) return;
    const enabled = new Set(state.widgets);
    const projectId = currentProjectId();
    const feed = {
        widgets: state.widgets,
        city: state.city,
        weather: null,
        todo: null,
        shelf: null,
        canvas: null,
        clipboard: null,
    };
    if (enabled.has("clipboard") && history) feed.clipboard = { ...history.state() };
    if (enabled.has("weather")) {
        const current = await ensureWeather();
        if (current) feed.weather = { temperature: Math.round(current.temperature), label: current.label, kind: current.kind };
    }
    if (enabled.has("todo") || enabled.has("shelf")) {
        try {
            const records = await getJson(`/api/storage/${encodeURIComponent("plugin:workdesk")}`);
            if (Array.isArray(records)) {
                if (enabled.has("todo") && projectId) {
                    const record = records.find((item) => item?.key === `todo/${projectId}`);
                    const todos = Array.isArray(record?.value) ? record.value.filter((todo) => !todo.done) : [];
                    feed.todo = { count: todos.length, next: typeof todos[0]?.title === "string" ? todos[0].title : null };
                }
                if (enabled.has("shelf")) {
                    const record = records.find((item) => item?.key === "shelf/folders");
                    feed.shelf = { count: Array.isArray(record?.value) ? record.value.length : 0 };
                }
            }
        } catch {
            // 本地服务不可用时对应内容显示占位。
        }
    }
    if (enabled.has("canvas")) {
        try {
            const records = await getJson("/api/storage/projects");
            const list = Array.isArray(records) ? records : [];
            const record = list.find((item) => item?.key === projectId) ?? [...list].sort((a, b) => String(b?.value?.updatedAt ?? "").localeCompare(String(a?.value?.updatedAt ?? "")))[0];
            if (record?.value?.title) feed.canvas = { title: String(record.value.title), nodes: Array.isArray(record.value.nodes) ? record.value.nodes.length : 0 };
        } catch {
            // 没有可读的画布时隐藏该内容。
        }
    }
    if (island && !island.isDestroyed()) island.webContents.send("island:update", feed);
}

function startFeed() {
    if (feedTimer) return;
    feedTimer = setInterval(() => { void refreshFeed(); }, FEED_INTERVAL);
}

function stopFeed() {
    clearInterval(feedTimer);
    feedTimer = undefined;
}

function registerIpc() {
    ipcMain.handle("settings:get", () => ({
        widgets: state.widgets,
        city: state.city,
        catalog: WIDGETS,
        cities: state.cities,
        clipboard: { paused: state.clipboardPaused, limit: 300, count: history?.state().count ?? 0 },
        workspace: { path: state.workspacePath ?? defaultWorkspacePath(), custom: Boolean(state.workspacePath), defaultPath: defaultWorkspacePath(), locked: launchDataDir !== undefined },
    }));
    ipcMain.handle("settings:pick-workspace", async () => {
        const parent = settingsWindow && !settingsWindow.isDestroyed() ? settingsWindow : window;
        if (!parent) throw new Error("无效的窗口");
        const result = await dialog.showOpenDialog(parent, { properties: ["openDirectory", "createDirectory"], title: "选择本地存储位置" });
        const picked = result.canceled ? undefined : result.filePaths[0];
        if (!picked) return null;
        try {
            await ensureWorkspace(picked);
        } catch {
            throw new Error("这个目录不可写，请换一个");
        }
        return { path: picked };
    });
    ipcMain.handle("settings:relaunch", () => {
        app.relaunch();
        app.exit(0);
    });
    ipcMain.handle("settings:geocode", (_event, name) => geocodeCity(name));
    ipcMain.handle("folder:pick", async (event) => {
        if (!window || event.sender !== window.webContents) throw new Error("无效的窗口");
        const result = await dialog.showOpenDialog(window, { properties: ["openDirectory"], title: "选择文件夹" });
        const picked = result.canceled ? undefined : result.filePaths[0];
        return picked ? { path: picked, name: picked.split(/[\\/]/).pop() ?? picked } : null;
    });
    ipcMain.handle("folder:list", (event, value) => {
        if (!window || event.sender !== window.webContents) throw new Error("无效的窗口");
        return listFolder(value);
    });
    ipcMain.handle("folder:read", (event, value) => {
        if (!window || event.sender !== window.webContents) throw new Error("无效的窗口");
        return readFolderFile(value);
    });
    ipcMain.handle("folder:write", (event, value, items) => {
        if (!window || event.sender !== window.webContents) throw new Error("无效的窗口");
        return writeFolderFiles(value, items);
    });
    ipcMain.handle("folder:copy", (event, source, parent, name) => {
        if (!window || event.sender !== window.webContents) throw new Error("无效的窗口");
        return copyFolderIntoFolder(source, parent, name);
    });
    ipcMain.on("island:expand", () => { expandFromIsland(); });
    ipcMain.on("island:resize", (_event, width) => { if (!islandPanel && Number.isFinite(width)) placeIsland(width); });
    ipcMain.on("island:panel", (_event, kind) => { setIslandPanel(kind); });
    ipcMain.on("island:insert", (_event, payload) => { void islandInsert(payload); });
    ipcMain.handle("clipboard:list", (_event, query, kind) => history.list(String(query ?? ""), kind === "text" || kind === "image" ? kind : "all"));
    ipcMain.handle("insert:take", () => {
        const payload = pendingInsert;
        pendingInsert = undefined;
        return payload ?? null;
    });
    ipcMain.handle("clipboard:state", () => ({ ...history.state(), limit: 300 }));
    ipcMain.handle("clipboard:read", (_event, id) => history.read(String(id ?? "")));
    ipcMain.handle("clipboard:thumb", (_event, id) => history.thumb(String(id ?? "")));
    ipcMain.handle("clipboard:copy", (_event, id) => history.copy(String(id ?? "")));
    ipcMain.handle("clipboard:remove", (_event, id) => history.remove(String(id ?? "")));
    ipcMain.handle("clipboard:pin", (_event, id, pinned) => history.pin(String(id ?? ""), pinned));
    ipcMain.handle("clipboard:clear", () => history.clear());
    ipcMain.handle("clipboard:writeText", async (_event, text) => { await clipboardApi().writeText(String(text ?? "")); return true; });
    ipcMain.handle("clipboard:pause", (_event, paused) => {
        state.clipboardPaused = Boolean(paused);
        writeState();
        history.setPaused(state.clipboardPaused);
        return state.clipboardPaused;
    });
    ipcMain.handle("capture:start", async () => {
        await startCapture();
        return true;
    });
    ipcMain.on("capture:finish", (_event, rect) => { void finishCapture(rect).catch((error) => logMainError("capture", error)); });
    ipcMain.on("capture:cancel", () => { closeCaptureWindow(); });
    ipcMain.handle("capture:info", () => ({
        accelerators: ["CommandOrControl+Shift+A", "Alt+Shift+A", "Control+Alt+A"],
        registered: screenshotAccelerator,
    }));
    ipcMain.handle("calc:evaluate", (_event, expression) => {
        const result = evaluate(String(expression ?? ""));
        return { ...result, text: result.ok ? formatResult(result.value) : result.error };
    });
    ipcMain.handle("settings:save", async (_event, config) => {
        const widgets = Array.isArray(config?.widgets) ? config.widgets.filter((id) => WIDGETS.some((item) => item.id === id)) : [];
        state.widgets = widgets.length ? [...new Set(widgets)] : ["time"];
        state.cities = normalizeCities(config?.cities);
        const city = state.cities.some((item) => item.name === config?.city) ? config.city : "上海";
        if (state.city !== city) {
            state.city = city;
            weatherAt = 0;
        }
        if (config?.clipboardPaused !== undefined) {
            state.clipboardPaused = Boolean(config.clipboardPaused);
            history?.setPaused(state.clipboardPaused);
        }
        const before = state.workspacePath;
        if (config && "workspacePath" in config) {
            const next = typeof config.workspacePath === "string" && config.workspacePath.trim() ? config.workspacePath.trim() : null;
            if (next) {
                try {
                    await ensureWorkspace(next);
                } catch {
                    return { saved: false, error: "这个目录不可写，请换一个" };
                }
            }
            state.workspacePath = next;
        }
        // 用 --data-dir 启动时，设置里的路径不会生效，避免用户以为切换成功。
        const restart = !launchDataDir && state.workspacePath !== before;
        writeState();
        setImmediate(() => { if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close(); });
        void refreshFeed();
        return { saved: true, restart };
    });
    ipcMain.handle("settings:close", () => { settingsWindow?.close(); });
}

void app.whenReady().then(async () => {
    if (!primary) return;
    protocol.handle("ic-folder", async (request) => {
        try {
            const url = new URL(request.url);
            const target = decodeURIComponent(url.pathname.replace(/^\//, ""));
            if (url.searchParams.get("thumb") === "1") {
                const thumb = await folderThumb(target).catch(() => null);
                if (thumb) return new Response(thumb, { headers: { "content-type": "image/jpeg", "cache-control": "no-store" } });
            }
            const info = await stat(target);
            if (!info.isFile()) return new Response("Not found", { status: 404 });
            return net.fetch(pathToFileURL(target).toString());
        } catch {
            return new Response("Not found", { status: 404 });
        }
    });
    await loadState();
    const { values } = parseArgs({
        args: process.argv.slice(process.defaultApp ? 2 : 1), strict: false, allowPositionals: true,
        options: { "data-dir": { type: "string" }, port: { type: "string" }, "skip-plugins": { type: "boolean" } },
    });
    // 启动参数优先于设置里的自定义目录，两者都没有时让 CLI 用默认位置。
    launchDataDir = values["data-dir"];
    history = createClipboardHistory({
        root: app.getPath("userData"),
        clipboard: clipboardApi(),
        nativeImage,
        onChange: (payload) => {
            if (island && !island.isDestroyed()) island.webContents.send("clipboard:changed", payload);
            if (window && !window.isDestroyed()) window.webContents.send("clipboard:changed", payload);
        },
    });
    await history.load();
    history.setPaused(state.clipboardPaused);
    setInterval(() => { void history.poll(); }, 700);
    registerIpc();
    Menu.setApplicationMenu(null);
    registerScreenshotShortcut();
    const args = ["serve"];
    const dataDir = launchDataDir ?? state.workspacePath ?? undefined;
    if (dataDir) {
        try {
            await ensureWorkspace(dataDir);
        } catch {
            dialog.showErrorBox("存储位置不可用", `无法写入 ${dataDir}，请在设置里换一个目录后重新启动。`);
            app.quit();
            return;
        }
        args.push("--data-dir", dataDir);
    }
    const preferred = values.port ? await reusePort(values.port) : state.serverPort ? await reusePort(state.serverPort) : 0;
    const port = preferred || (await reusePort(DEFAULT_PORT)) || (await probePort(0));
    args.push("--port", String(port));
    if (values["skip-plugins"]) args.push("--skip-plugins");
    const require = createRequire(import.meta.url);
    const cli = app.isPackaged ? join(app.getAppPath(), "cli") : dirname(require.resolve("@ztiffany95117/desk-canvas/package.json"));
    const diagnostics = [];
    host = fork(join(cli, app.isPackaged ? "dist/index.js" : "src/dev.ts"), args, {
        execPath: process.execPath,
        execArgv: app.isPackaged ? [] : ["--import", pathToFileURL(createRequire(join(cli, "package.json")).resolve("tsx")).href],
        env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", INFINITE_CANVAS_DESKTOP_HOST: "1" },
        stdio: ["ignore", "inherit", "pipe", "ipc"],
    });
    host.stderr?.on("data", (chunk) => {
        const text = String(chunk);
        diagnostics.push(text);
        while (diagnostics.join("").length > 4000) diagnostics.shift();
        process.stderr.write(text);
    });
    host.on("message", (message) => {
        if (stopping || !message) return;
        if (message.type === "failed") {
            startupError = {
                WORKSPACE_LOCKED: "这个工作区已被占用。请先退出正在使用它的 CLI 或桌面版，再重新打开。",
                EADDRINUSE: "启动端口已被占用。请先退出正在运行的工作台，或用 --port 选择其他端口。",
                INVALID_PORT: "端口必须是 1 到 65535 之间的整数。",
            }[message.code];
        } else if (!window && message.type === "ready" && /^http:\/\/127\.0\.0\.1:\d+$/.test(message.url)) {
            // 记住实际端口：渲染进程的 IndexedDB 按 origin 隔离，端口每次都变会让插件缓存、提示词缓存全部丢失。
            const actualPort = Number(new URL(message.url).port);
            if (actualPort && state.serverPort !== actualPort) {
                state.serverPort = actualPort;
                writeState();
            }
            void openWorkbench(message.url).catch(() => {
                if (!stopping) { dialog.showErrorBox("无法打开无限画布", "工作台页面未能加载，请重新启动。"); app.quit(); }
            });
        }
    });
    const hostExited = () => {
        host = undefined;
        if (!stopping) {
            const detail = startupError ?? (diagnostics.join("").trim().split(/\r?\n/).slice(-6).join("\n") || "请检查工作区是否可用，然后重新启动。");
            dialog.showErrorBox("本地工作台已停止", detail);
        }
        if (stopping || !window) app.quit();
    };
    host.once("exit", hostExited);
    host.on("error", () => {
        startupError = "无法启动本地工作台，请检查应用是否完整。";
        if (!host?.pid) hostExited();
    });
}).catch(() => {
    dialog.showErrorBox("无法启动无限画布", "请检查启动参数和应用文件后重试。");
    app.quit();
});



