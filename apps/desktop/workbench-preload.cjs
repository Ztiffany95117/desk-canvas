const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("desktopShell", { titleBar: true });

contextBridge.exposeInMainWorld("desktopWindow", {
    minimize() {
        return ipcRenderer.invoke("window:minimize");
    },
    toggleMaximize() {
        return ipcRenderer.invoke("window:toggle-maximize");
    },
    close() {
        return ipcRenderer.invoke("window:close");
    },
    isMaximized() {
        return ipcRenderer.invoke("window:maximized");
    },
});

contextBridge.exposeInMainWorld("desktopFolders", {
    pick() {
        return ipcRenderer.invoke("folder:pick");
    },
    pathOf(file) {
        try {
            return webUtils.getPathForFile(file) || "";
        } catch {
            return "";
        }
    },
    list(path) {
        return ipcRenderer.invoke("folder:list", path);
    },
    async read(path) {
        const file = await ipcRenderer.invoke("folder:read", path);
        if (!file) return null;
        return { name: file.name, mimeType: file.mimeType, bytes: file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data ?? []) };
    },
    write(path, files) {
        return ipcRenderer.invoke("folder:write", path, files);
    },
    copy(source, parent, name) {
        return ipcRenderer.invoke("folder:copy", source, parent, name);
    },
});

contextBridge.exposeInMainWorld("desktopClipboard", {
    list(query, kind) {
        return ipcRenderer.invoke("clipboard:list", query, kind);
    },
    state() {
        return ipcRenderer.invoke("clipboard:state");
    },
    read(id) {
        return ipcRenderer.invoke("clipboard:read", id);
    },
    thumb(id) {
        return ipcRenderer.invoke("clipboard:thumb", id);
    },
    copy(id) {
        return ipcRenderer.invoke("clipboard:copy", id);
    },
    remove(id) {
        return ipcRenderer.invoke("clipboard:remove", id);
    },
    pin(id, pinned) {
        return ipcRenderer.invoke("clipboard:pin", id, pinned);
    },
    clear() {
        return ipcRenderer.invoke("clipboard:clear");
    },
    pause(paused) {
        return ipcRenderer.invoke("clipboard:pause", paused);
    },
    onChanged(callback) {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on("clipboard:changed", listener);
        return () => ipcRenderer.removeListener("clipboard:changed", listener);
    },
});

contextBridge.exposeInMainWorld("desktopScreenshot", {
    start() {
        return ipcRenderer.invoke("capture:start");
    },
    onDone(callback) {
        const listener = (_event, result) => callback(result);
        ipcRenderer.on("screenshot:done", listener);
        return () => ipcRenderer.removeListener("screenshot:done", listener);
    },
    onShortcut(callback) {
        const listener = () => callback("unavailable");
        ipcRenderer.on("screenshot:hotkey-unavailable", listener);
        return () => ipcRenderer.removeListener("screenshot:hotkey-unavailable", listener);
    },
    info() {
        return ipcRenderer.invoke("capture:info");
    },
});

contextBridge.exposeInMainWorld("desktopInsert", {
    take() {
        return ipcRenderer.invoke("insert:take");
    },
    onReady(callback) {
        const listener = () => callback();
        ipcRenderer.on("canvas:insert-ready", listener);
        return () => ipcRenderer.removeListener("canvas:insert-ready", listener);
    },
});

