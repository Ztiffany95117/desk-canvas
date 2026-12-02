import { toast } from "sonner";
import type { ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { canvasNodeFileGroups, type CanvasNodeFileTarget } from "./canvas-export";

const ACTIVE_ATTRIBUTE = "data-canvas-file-drop-active";
/** 插件写完（或失败）后回执，宿主据此决定复原还是让节点消失。 */
const RESULT_EVENT = "canvas:files-drop-result";
const FLIGHT_MS = 320;
const SETTLE_DELAY_MS = 200;
const RESULT_FALLBACK_MS = 8000;

type Flight = { element: HTMLElement; ghost: HTMLElement };

const flights = new Map<string, Flight>();
let activeZone: HTMLElement | null = null;
let settleTimer: number | undefined;
let listening = false;

/** 拖动画布节点时，命中落点最上层节点里的 `[data-canvas-file-drop]` 区域。 */
export function findFileDropZone(clientX: number, clientY: number, ignoredNodeIds: ReadonlySet<string>) {
    for (const element of document.elementsFromPoint(clientX, clientY)) {
        const owner = element.closest<HTMLElement>("[data-node-id]");
        if (!owner) continue;
        const nodeId = owner.getAttribute("data-node-id");
        // 被拖动的节点就在指针下方，跳过它再看下面一层。
        if (nodeId && ignoredNodeIds.has(nodeId)) continue;
        return owner.querySelector<HTMLElement>("[data-canvas-file-drop]");
    }
    return null;
}

/** 悬停高亮：同一时刻只标记一个落点。 */
export function setFileDropActive(zone: HTMLElement | null) {
    if (zone === activeZone) return;
    activeZone?.removeAttribute(ACTIVE_ATTRIBUTE);
    activeZone = zone;
    zone?.setAttribute(ACTIVE_ATTRIBUTE, "true");
}

function nodeElement(nodeId: string) {
    return document.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(nodeId)}"]`);
}

/** 节点缩成幽灵飞向落点；原节点先隐藏，等插件回执后再消失或复原。 */
export function playNodeDropFlight(nodeIds: readonly string[], zone: HTMLElement) {
    const target = zone.getBoundingClientRect();
    const centerX = target.left + target.width / 2;
    const centerY = target.top + target.height / 2;
    for (const nodeId of nodeIds) {
        if (flights.has(nodeId)) continue;
        const element = nodeElement(nodeId);
        if (!element) continue;
        const rect = element.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) continue;
        const ghost = document.createElement("div");
        ghost.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;pointer-events:none;z-index:80;transform-origin:center center;`;
        const clone = element.cloneNode(true) as HTMLElement;
        clone.style.transform = "none";
        clone.style.position = "absolute";
        clone.style.left = "0";
        clone.style.top = "0";
        clone.style.width = "100%";
        clone.style.height = "100%";
        for (const marked of [clone, ...clone.querySelectorAll<HTMLElement>("[data-node-id]")]) marked.removeAttribute("data-node-id");
        ghost.appendChild(clone);
        document.body.appendChild(ghost);
        element.style.visibility = "hidden";
        flights.set(nodeId, { element, ghost });
        const offsetX = centerX - (rect.left + rect.width / 2);
        const offsetY = centerY - (rect.top + rect.height / 2);
        ghost.animate([
            { transform: "translate(0, 0) scale(1)", opacity: 1 },
            { transform: `translate(${offsetX}px, ${offsetY}px) scale(0.12)`, opacity: 0 },
        ], { duration: FLIGHT_MS, easing: "cubic-bezier(.32,.72,0,1)", fill: "forwards" })
            .finished.catch(() => undefined)
            .finally(() => ghost.remove());
    }
    if (!flights.size) return;
    startListening();
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => settleAll(true), RESULT_FALLBACK_MS);
}

function settle(nodeId: string, keep: boolean) {
    const flight = flights.get(nodeId);
    if (!flight) return;
    flights.delete(nodeId);
    flight.ghost.remove();
    if (keep && flight.element.isConnected) flight.element.style.visibility = "";
}

function settleAll(keep: boolean) {
    for (const nodeId of [...flights.keys()]) settle(nodeId, keep);
}

function onDropResult(event: Event) {
    const detail = (event as CustomEvent<{ ok?: boolean; error?: string }>).detail;
    window.clearTimeout(settleTimer);
    settleTimer = undefined;
    if (detail?.ok !== true) {
        settleAll(true);
        if (detail?.error) toast.error(detail.error, workbenchMessageOptions.error);
        return;
    }
    // 插件删掉的节点已经从 DOM 移除；留下的（例如分组节点）复原，避免永久隐身。
    window.setTimeout(() => {
        for (const nodeId of [...flights.keys()]) settle(nodeId, nodeElement(nodeId) !== null);
    }, SETTLE_DELAY_MS);
}

function startListening() {
    if (listening) return;
    listening = true;
    window.addEventListener(RESULT_EVENT, onDropResult);
}

/** 把节点转成 File[]，以 DOM 事件交给目标插件节点处理（插件负责写盘、删除源节点与回执）。 */
export async function dropCanvasNodesAsFiles(zone: HTMLElement, targets: readonly CanvasNodeFileTarget[], nodes: readonly ReadonlyCanvasNode[], signal: AbortSignal) {
    if (!nodes.length) return;
    signal.throwIfAborted();
    // 插件自有节点（例如工作台的文件节点）没有画布资源，把节点信息一并交给插件自己取文件。
    const payload = nodes.map(({ id, type, title, metadata }) => ({ id, type, title, metadata }));
    playNodeDropFlight(payload.map((node) => node.id), zone);
    let groups: Awaited<ReturnType<typeof canvasNodeFileGroups>>;
    try {
        groups = await canvasNodeFileGroups(targets, signal);
    } catch (error) {
        settleAll(true);
        throw error;
    }
    const counts = new Map<string, number>();
    for (const { nodeId } of groups) counts.set(nodeId, (counts.get(nodeId) ?? 0) + 1);
    const detailNodes = payload.map((node) => ({ ...node, fileCount: counts.get(node.id) ?? 0 }));
    zone.dispatchEvent(new CustomEvent("canvas:files-drop", { bubbles: true, cancelable: true, detail: { files: groups.map(({ file }) => file), nodes: detailNodes } }));
}
