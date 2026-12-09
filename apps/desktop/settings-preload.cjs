const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("settings", {
    get() {
        return ipcRenderer.invoke("settings:get");
    },
    save(config) {
        return ipcRenderer.invoke("settings:save", config);
    },
    close() {
        return ipcRenderer.invoke("settings:close");
    },
});
