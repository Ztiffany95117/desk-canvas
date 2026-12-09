const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("island", {
    onUpdate(callback) {
        const listener = (_event, payload) => callback(payload);
        ipcRenderer.on("island:update", listener);
        return () => ipcRenderer.removeListener("island:update", listener);
    },
    expand() {
        ipcRenderer.send("island:expand");
    },
    resize(width) {
        ipcRenderer.send("island:resize", width);
    },
});
