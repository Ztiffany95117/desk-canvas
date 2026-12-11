import { domToPng } from "modern-screenshot";
import { saveAs } from "file-saver";
import { canvasInsertAsset, canvasImportMedia } from "@infinite-canvas/plugin-sdk/builtin";
import { executeCommand } from "@workbench/lib/plugins/commands";
import { workspaceBinding } from "@workbench/lib/plugins/registry";
import { screenshotBridge, type DesktopClipboardData } from "@workbench/lib/desktop-bridge";
import type { CanvasSession } from "./canvas-session";
import type { CanvasViewController } from "./canvas-view";

export type ScreenshotRange = "view" | "content" | "selection";
export type ScreenshotBackground = "theme" | "white" | "transparent";
export type ScreenshotScale = 1 | 2;

export type ScreenshotOptions = {
    range: ScreenshotRange;
    background: ScreenshotBackground;
    annotations: boolean;
    scale: ScreenshotScale;
};

export type ScreenshotResult = { blob: Blob; width: number; height: number };

export const SCREENSHOT_RANGES: { value: ScreenshotRange; label: string }[] = [
    { value: "view", label: "当前视图" },
    { value: "content", label: "全部内容" },
    { value: "selection", label: "选中节点" },
];

export const SCREENSHOT_BACKGROUNDS: { value: ScreenshotBackground; label: string }[] = [
    { value: "theme", label: "跟随画布" },
    { value: "white", label: "白底" },
    { value: "transparent", label: "透明" },
];

// 截图时不该出现在画面里的浮层：底部工具栏、插件浮窗、面板自身。
const HIDDEN_SELECTOR = "[data-canvas-bottom-toolbar], [data-widget-id], [data-canvas-screenshot-hidden]";
const ANNOTATION_SELECTOR = "[data-workdesk-annotations]";
const PADDING = 24;

// dataURL 直接按 base64 解码，避免受页面 CSP 的 connect-src 限制。
function dataUrlToBlob(dataUrl: string) {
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

function canvasRoot(): HTMLElement {
    const root = document.querySelector<HTMLElement>("[data-canvas-root]");
    if (!root) throw new Error("找不到画布");
    return root;
}

function contentBounds(session: CanvasSession, options: ScreenshotOptions) {
    const snapshot = session.getSnapshot();
    const selected = new Set(snapshot.selection.nodeIds);
    const nodes = options.range === "selection" ? snapshot.nodes.filter((node) => selected.has(node.id)) : snapshot.nodes;
    if (!nodes.length) throw new Error(options.range === "selection" ? "还没有选中节点" : "画布还没有内容");
    const left = Math.min(...nodes.map((node) => node.position.x));
    const top = Math.min(...nodes.map((node) => node.position.y));
    const right = Math.max(...nodes.map((node) => node.position.x + node.width));
    const bottom = Math.max(...nodes.map((node) => node.position.y + node.height));
    return { x: left, y: top, width: Math.max(right - left, 1), height: Math.max(bottom - top, 1) };
}

function nextFrame() {
    return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

export async function captureCanvasScreenshot(session: CanvasSession, options: ScreenshotOptions): Promise<ScreenshotResult> {
    const root = canvasRoot();
    const width = root.clientWidth;
    const height = root.clientHeight;
    const restore = options.range === "view" ? null : session.getSnapshot().viewport;
    try {
        if (restore) {
            const bounds = contentBounds(session, options);
            const fit = Math.max(0.08, Math.min(2, (width - PADDING * 2) / bounds.width, (height - PADDING * 2) / bounds.height));
            session.setViewport(
                { x: (width - bounds.width * fit) / 2 - bounds.x * fit, y: (height - bounds.height * fit) / 2 - bounds.y * fit, k: fit },
                { kind: "ui" },
            );
            await nextFrame();
            await nextFrame();
        }
        const background = options.background === "white" ? "#ffffff"
            : options.background === "transparent" ? "transparent"
                : getComputedStyle(root).backgroundColor || "transparent";
        const dataUrl = await domToPng(root, {
            width,
            height,
            scale: options.scale,
            backgroundColor: background,
            filter: (node) => {
                if (!(node instanceof Element)) return true;
                if (node.matches(HIDDEN_SELECTOR)) return false;
                if (!options.annotations && node.matches(ANNOTATION_SELECTOR)) return false;
                return true;
            },
        });
        return { blob: dataUrlToBlob(dataUrl), width: width * options.scale, height: height * options.scale };
    } finally {
        if (restore) {
            session.setViewport(restore, { kind: "ui" });
            await nextFrame();
        }
    }
}

export function screenshotFileName() {
    const date = new Date();
    const stamp = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}-${String(date.getHours()).padStart(2, "0")}${String(date.getMinutes()).padStart(2, "0")}${String(date.getSeconds()).padStart(2, "0")}`;
    return `画布截图-${stamp}.png`;
}

export function saveScreenshot(result: ScreenshotResult) {
    saveAs(result.blob, screenshotFileName());
}

export async function copyScreenshot(result: ScreenshotResult): Promise<"desktop" | "browser"> {
    const desktop = screenshotBridge();
    if (desktop) {
        await desktop.copy(await result.blob.arrayBuffer(), { width: result.width, height: result.height });
        return "desktop";
    }
    await navigator.clipboard.write([new ClipboardItem({ "image/png": result.blob })]);
    return "browser";
}

export async function insertScreenshot(session: CanvasSession, view: CanvasViewController, result: ScreenshotResult) {
    const file = new File([result.blob], screenshotFileName(), { type: "image/png" });
    await executeCommand(canvasImportMedia, { files: [file], position: view.getCenter() }, canvasCommandOptions(session));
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
