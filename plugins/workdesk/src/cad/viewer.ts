import { AcApDocManager, AcEdOpenMode } from "@mlightcad/cad-simple-viewer";
import workerSource from "virtual:mtext-worker";

let manager: AcApDocManager | undefined;
let workerUrl: string | undefined;

function mtextWorkerUrl(): string {
    if (!workerUrl) workerUrl = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
    return workerUrl;
}

export async function mountCadViewer(container: HTMLElement, name: string, bytes: Uint8Array): Promise<void> {
    await disposeCadViewer();
    const created = AcApDocManager.createInstance({
        container,
        autoResize: true,
        simpleUi: false,
        useMainThreadDraw: true,
        webworkerFileUrls: { mtextRender: mtextWorkerUrl() },
    });
    if (!created) throw new Error("查看器初始化失败");
    manager = created;
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const ok = await created.openDocument(name, buffer, { mode: AcEdOpenMode.Read, progressiveRendering: true });
    if (!ok) throw new Error("图纸打开失败");
}

export async function disposeCadViewer(): Promise<void> {
    const current = manager;
    manager = undefined;
    if (current) await current.destroy().catch(() => undefined);
}
