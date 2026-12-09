import { app, BrowserWindow, dialog, ipcMain, Menu, screen, shell } from "electron";
import { fork } from "node:child_process";
import { createServer } from "node:net";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const asset = (name) => fileURLToPath(new URL(name, import.meta.url));
const WIDGETS = [
    { id: "time", label: "时间" },
    { id: "date", label: "日期" },
    { id: "weather", label: "天气" },
    { id: "todo", label: "待办" },
    { id: "shelf", label: "置物架" },
    { id: "canvas", label: "当前画布" },
];
const CITIES = [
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
const ISLAND_HEIGHT = 64;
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

let host;
let window;
let island;
let settingsWindow;
let stopping = false;
let quitting = false;
let startupError;
let origin;
let state = { bounds: null, widgets: ["time", "weather"], city: "上海" };
let feedTimer;
let islandWidth = 320;
let weather;
let weatherAt = 0;
let weatherRetryAt = 0;
let saveTimer;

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
    if (!host) return;
    event.preventDefault();
    stopping = true;
    if (host.connected) host.disconnect();
});

function stateFile() {
    return join(app.getPath("userData"), "desktop-state.json");
}

async function loadState() {
    try {
        const saved = JSON.parse(await readFile(stateFile(), "utf8"));
        const widgets = Array.isArray(saved?.widgets) ? saved.widgets.filter((id) => WIDGETS.some((item) => item.id === id)) : [];
        state = {
            bounds: saved?.bounds ?? null,
            widgets: widgets.length ? [...new Set(widgets)] : ["time", "weather"],
            city: CITIES.some((item) => item.name === saved?.city) ? saved.city : "上海",
        };
    } catch {
        // 首次启动或文件损坏时使用默认值。
    }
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
        ...(bounds ?? { width: 1280, height: 840 }),
        show: false,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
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
    return window.loadURL(origin);
}

function collapseToIsland() {
    if (!window || window.isDestroyed()) return;
    saveBounds();
    window.hide();
    showIsland();
}

function displayForIsland() {
    if (!window || window.isDestroyed()) return screen.getPrimaryDisplay();
    const bounds = window.getBounds();
    return screen.getDisplayNearestPoint({ x: bounds.x + Math.round(bounds.width / 2), y: bounds.y + Math.round(bounds.height / 2) });
}

function placeIsland(width = islandWidth) {
    if (!island || island.isDestroyed()) return;
    islandWidth = Math.max(160, Math.min(760, Math.round(width)));
    const area = displayForIsland().workArea;
    island.setBounds({
        x: Math.round(area.x + (area.width - islandWidth) / 2),
        y: area.y + 12,
        width: islandWidth,
        height: ISLAND_HEIGHT,
    });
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
    island.webContents.on("did-finish-load", () => { void refreshFeed(); });
    island.on("closed", () => { island = undefined; });
    island.webContents.on("context-menu", (event) => { event.preventDefault(); showIslandMenu(); });
    void island.loadFile(asset("island.html"));
}

function showIsland() {
    if (!island) createIsland();
    placeIsland();
    void refreshFeed();
    startFeed();
    island?.showInactive();
}

function hideIsland() {
    stopFeed();
    if (island && !island.isDestroyed()) island.hide();
}

function expandFromIsland() {
    hideIsland();
    if (!window || window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
}

function showIslandMenu() {
    if (!island) return;
    Menu.buildFromTemplate([
        { label: "打开画布", click: () => { expandFromIsland(); } },
        { type: "separator" },
        { label: "编辑灵动岛…", click: () => { openSettings(); } },
        {
            label: "天气城市",
            submenu: CITIES.map((city) => ({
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
    const city = CITIES.find((item) => item.name === state.city) ?? CITIES[0];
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
    };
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
    ipcMain.handle("settings:get", () => ({ widgets: state.widgets, city: state.city, catalog: WIDGETS, cities: CITIES.map((city) => city.name) }));
    ipcMain.on("island:expand", () => { expandFromIsland(); });
    ipcMain.on("island:resize", (_event, width) => { if (Number.isFinite(width)) placeIsland(width); });
    ipcMain.handle("settings:save", (_event, config) => {
        const widgets = Array.isArray(config?.widgets) ? config.widgets.filter((id) => WIDGETS.some((item) => item.id === id)) : [];
        state.widgets = widgets.length ? [...new Set(widgets)] : ["time"];
        if (CITIES.some((city) => city.name === config?.city) && state.city !== config.city) {
            state.city = config.city;
            weatherAt = 0;
        }
        writeState();
        setImmediate(() => { if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close(); });
        void refreshFeed();
        return true;
    });
    ipcMain.handle("settings:close", () => { settingsWindow?.close(); });
}

void app.whenReady().then(async () => {
    if (!primary) return;
    await loadState();
    registerIpc();
    Menu.setApplicationMenu(null);
    const { values } = parseArgs({
        args: process.argv.slice(process.defaultApp ? 2 : 1), strict: false, allowPositionals: true,
        options: { "data-dir": { type: "string" }, port: { type: "string" }, "skip-plugins": { type: "boolean" } },
    });
    const args = ["serve"];
    if (values["data-dir"] !== undefined) args.push("--data-dir", values["data-dir"]);
    const port = values.port ?? ((await probePort(DEFAULT_PORT)) || (await probePort(0)));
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
