import { useEffect, useMemo, useRef } from "react";
import type { CanvasOverlayView, PluginContext } from "@infinite-canvas/plugin-sdk";
import { FILE_NODE } from "../folder/model";
import { isMediaFile, storeIncomingFile } from "./model";

type AddNodeOp = { type: "add_node"; node: { id: string; type: string; title: string; position: { x: number; y: number }; width: number; height: number; metadata: Record<string, unknown> } };

// 画布空白处接收任意类型文件：媒体交给宿主，其他类型存进插件存储并生成文件节点。
export function FileIntakeOverlay({ ctx, view }: { ctx: PluginContext; view: CanvasOverlayView }) {
    const canvas = useMemo(() => ctx.canvas(), [ctx]);
    const anchor = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const worldOf = (clientX: number, clientY: number) => {
            const rect = anchor.current?.parentElement?.getBoundingClientRect();
            const zoom = view.getZoom() || 1;
            if (!rect) return { x: 0, y: 0 };
            return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom };
        };
        const insideNode = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest("[data-node-id]"));

        const onDragOver = (event: DragEvent) => {
            if (!event.dataTransfer || insideNode(event.target)) return;
            if (![...event.dataTransfer.types].includes("Files")) return;
            event.preventDefault();
        };

        const onDrop = (event: DragEvent) => {
            const files = [...(event.dataTransfer?.files ?? [])];
            if (files.length === 0 || insideNode(event.target)) return;
            const rest = files.filter((file) => !isMediaFile(file));
            if (rest.length === 0) return;
            event.preventDefault();
            event.stopPropagation();
            const origin = worldOf(event.clientX, event.clientY);
            void (async () => {
                const ops: AddNodeOp[] = [];
                for (let index = 0; index < rest.length; index += 1) {
                    const file = rest[index];
                    const meta = await storeIncomingFile(ctx, file);
                    ops.push({
                        type: "add_node",
                        node: {
                            id: crypto.randomUUID(),
                            type: FILE_NODE,
                            title: file.name,
                            position: { x: origin.x + index * 36, y: origin.y + index * 36 },
                            width: 260,
                            height: 116,
                            metadata: { ...meta },
                        },
                    });
                }
                await canvas.transact(ops);
            })().catch((error) => {
                const cause = (error as { cause?: { issues?: unknown } }).cause;
                console.error("[workdesk] 接收文件失败", JSON.stringify(cause?.issues ?? cause ?? String(error)).slice(0, 1200));
            });
        };

        window.addEventListener("dragover", onDragOver, true);
        window.addEventListener("drop", onDrop, true);
        return () => {
            window.removeEventListener("dragover", onDragOver, true);
            window.removeEventListener("drop", onDrop, true);
        };
    }, [canvas, ctx, view]);

    return <div ref={anchor} style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }} />;
}
