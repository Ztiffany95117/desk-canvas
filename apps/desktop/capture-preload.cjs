const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("capture", {
    ready(callback) {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on("capture:show", listener);
        return () => ipcRenderer.removeListener("capture:show", listener);
    },
    finish(rect) {
        ipcRenderer.send("capture:finish", rect);
    },
    cancel() {
        ipcRenderer.send("capture:cancel");
    },
});
