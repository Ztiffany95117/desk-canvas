import { canvasImportMedia, canvasInsertAsset } from "@infinite-canvas/plugin-sdk/builtin";
import { executeCommand } from "@workbench/lib/plugins/commands";
import { workspaceBinding } from "@workbench/lib/plugins/registry";
import type { DesktopClipboardData } from "@workbench/lib/desktop-bridge";
import type { CanvasSession } from "./canvas-session";
import type { CanvasViewController } from "./canvas-view";

export function dataUrlToBlob(dataUrl: string) {
    const comma = dataUrl.indexOf(",");
    const header = dataUrl.slice(0, comma);
    const payload = dataUrl.slice(comma + 1);
    const mime = /data:([^;]+)/.exec(header)?.[1] ?? "image/png";
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return new Blob([bytes], { type: mime });
}

export function canvasCommandOptions(session: CanvasSession) {
    return {
        session,
        scope: Object.freeze({ ...workspaceBinding, kind: "project" as const, projectId: session.projectId, signal: session.signal }),
        source: { kind: "ui" as const },
    };
}

export async function insertText(session: CanvasSession, view: CanvasViewController, text: string) {
    const content = text.trim();
    if (!content) throw new Error("没有可插入的文本");
    await executeCommand(canvasInsertAsset, { asset: { kind: "text", title: content.slice(0, 32), content }, position: view.getCenter() }, canvasCommandOptions(session));
}

// 剪贴板条目可能是文本，也可能是截图；图片按媒体导入落到画布中心。
export async function insertClipboardEntry(session: CanvasSession, view: CanvasViewController, entry: DesktopClipboardData) {
    if (entry.kind === "text") {
        await insertText(session, view, entry.text);
        return;
    }
    const file = new File([dataUrlToBlob(entry.dataUrl)], "剪贴板图片.png", { type: "image/png" });
    await executeCommand(canvasImportMedia, { files: [file], position: view.getCenter() }, canvasCommandOptions(session));
}
