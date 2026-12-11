const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("settings", {
    get() {
        return ipcRenderer.invoke("settings:get");
    },
    save(config) {
        return ipcRenderer.invoke("settings:save", config);
    },
    geocode(name) {
        return ipcRenderer.invoke("settings:geocode", name);
    },
    close() {
        return ipcRenderer.invoke("settings:close");
    },
    clearClipboard() {
        return ipcRenderer.invoke("clipboard:clear");
    },
    pickWorkspace() {
        return ipcRenderer.invoke("settings:pick-workspace");
    },
    relaunch() {
        return ipcRenderer.invoke("settings:relaunch");
    },
});
