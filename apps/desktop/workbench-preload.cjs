const { contextBridge, ipcRenderer, webUtils } = require("electron");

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
