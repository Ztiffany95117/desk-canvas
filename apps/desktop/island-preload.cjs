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
    panel(kind) {
        ipcRenderer.send("island:panel", kind);
    },
    onPanel(callback) {
        const listener = (_event, kind) => callback(kind);
        ipcRenderer.on("island:panel", listener);
        return () => ipcRenderer.removeListener("island:panel", listener);
    },
    clipboard: {
        list(query, kind) {
            return ipcRenderer.invoke("clipboard:list", query, kind);
        },
        state() {
            return ipcRenderer.invoke("clipboard:state");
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
        writeText(text) {
            return ipcRenderer.invoke("clipboard:writeText", text);
        },
        insert(id) {
            ipcRenderer.send("island:insert", { kind: "clipboard", id });
        },
        onChanged(callback) {
            const listener = (_event, payload) => callback(payload);
            ipcRenderer.on("clipboard:changed", listener);
            return () => ipcRenderer.removeListener("clipboard:changed", listener);
        },
    },
    calc(expression) {
        return ipcRenderer.invoke("calc:evaluate", expression);
    },
    insertText(text) {
        ipcRenderer.send("island:insert", { kind: "text", text });
    },
});
