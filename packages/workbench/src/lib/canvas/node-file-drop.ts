import type { ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import { canvasNodeFiles, type CanvasNodeFileTarget } from "./canvas-export";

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

/** 把节点转成 File[]，以 DOM 事件交给目标插件节点处理（插件负责写盘与刷新）。 */
export async function dropCanvasNodesAsFiles(zone: HTMLElement, targets: readonly CanvasNodeFileTarget[], nodes: readonly ReadonlyCanvasNode[], signal: AbortSignal) {
    const files = await canvasNodeFiles(targets, signal);
    // 插件自有节点（例如工作台的文件节点）没有画布资源，把节点信息一并交给插件自己取文件。
    const payload = nodes.map(({ id, type, title, metadata }) => ({ id, type, title, metadata }));
    if (!files.length && !payload.length) return;
    zone.dispatchEvent(new CustomEvent("canvas:files-drop", { bubbles: true, cancelable: true, detail: { files, nodes: payload } }));
}
