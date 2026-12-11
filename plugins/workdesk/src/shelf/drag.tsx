import { useCallback, useEffect, useRef, useState } from "react";
import type { ShelfEntry } from "./model";
import { readPathFile } from "../file/path-source";

type Ghost = { name: string; x: number; y: number };
type Payload =
    | { kind: "file"; entry: ShelfEntry; resolve?: () => Promise<File | undefined> }
    | { kind: "folder"; name: string; path?: string; resolve: () => Promise<FileSystemDirectoryHandle | null> };
type Pending = { payload: Payload; x: number; y: number; moved: boolean };

/** 文件夹拖到画布时用 CustomEvent 传递句柄：DataTransfer 塞不进 FileSystemHandle。 */
export const FOLDER_DROP_EVENT = "workdesk:folder-drop";

/**
 * 指针拖拽：置物架条目按住拖动，松手时在落点补一个 drop 事件。
 * 文件交给 file/intake 的窗口级 drop 处理器分流（画布 / 文件夹卡片 / 置物架），
 * 文件夹则派发 workdesk:folder-drop，由 intake 建文件夹卡片节点。
 * 不依赖 HTML5 draggable，避免原生拖拽在部分环境里拿不到文件。
 */
export function useShelfDrag() {
    const [ghost, setGhost] = useState<Ghost | null>(null);
    const pending = useRef<Pending | null>(null);
    const label = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const move = (event: PointerEvent) => {
            const current = pending.current;
            if (!current) return;
            const name = current.payload.kind === "file" ? current.payload.entry.name : current.payload.name;
            if (!current.moved && Math.hypot(event.clientX - current.x, event.clientY - current.y) < 6) return;
            current.moved = true;
            current.x = event.clientX;
            current.y = event.clientY;
            setGhost({ name, x: event.clientX, y: event.clientY });
        };
        const finish = (event: PointerEvent) => {
            const current = pending.current;
            pending.current = null;
            setGhost(null);
            if (!current || !current.moved) return;
            const payload = current.payload;
            if (payload.kind === "folder") {
                const { clientX, clientY } = event;
                if (payload.path) {
                    window.dispatchEvent(new CustomEvent(FOLDER_DROP_EVENT, { detail: { path: payload.path, name: payload.name, clientX, clientY } }));
                    return;
                }
                void payload.resolve().then((handle) => {
                    if (!handle) return;
                    window.dispatchEvent(new CustomEvent(FOLDER_DROP_EVENT, { detail: { handle, name: payload.name, clientX, clientY } }));
                });
                return;
            }
            // 原生拖拽开始时可能只给到坐标归零的 pointercancel，用最后一次指针位置兜底。
            const clientX = event.clientX || current.x;
            const clientY = event.clientY || current.y;
            const target = document.elementFromPoint(clientX, clientY);
            if (!target) return;
            const entry = payload.entry;
            void (async () => {
                let file = entry.file ?? (await payload.resolve?.());
                if (!file && entry.path) {
                    try {
                        file = (await readPathFile(entry.path)) ?? undefined;
                    } catch {
                        file = undefined;
                    }
                }
                if (!file && entry.handle) {
                    try {
                        file = await entry.handle.getFile();
                    } catch {
                        file = undefined;
                    }
                }
                if (!file && entry.url) {
                    try {
                        file = new File([await (await fetch(entry.url)).blob()], entry.name);
                    } catch {
                        return;
                    }
                }
                if (!file) return;
                const transfer = new DataTransfer();
                transfer.items.add(file);
                target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX, clientY, dataTransfer: transfer }));
            })();
        };
        window.addEventListener("pointermove", move, true);
        window.addEventListener("pointerup", finish, true);
        window.addEventListener("pointercancel", finish, true);
        return () => {
            window.removeEventListener("pointermove", move, true);
            window.removeEventListener("pointerup", finish, true);
            window.removeEventListener("pointercancel", finish, true);
        };
    }, []);

    // 拖动时在 body 上挂一个跟随指针的标签：插件拿不到 react-dom，直接操作 DOM 更省事。
    useEffect(() => {
        if (!ghost) {
            label.current?.remove();
            label.current = null;
            return;
        }
        if (!label.current) {
            const node = document.createElement("div");
            node.className = "wd-ghost";
            document.body.appendChild(node);
            label.current = node;
        }
        label.current.textContent = ghost.name;
        label.current.style.left = `${ghost.x + 12}px`;
        label.current.style.top = `${ghost.y + 12}px`;
    }, [ghost]);

    useEffect(() => () => { label.current?.remove(); label.current = null; }, []);

    const remember = useCallback((payload: Payload, event: React.PointerEvent) => {
        if (event.button !== 0) return;
        pending.current = { payload, x: event.clientX, y: event.clientY, moved: false };
    }, []);

    const start = useCallback((event: React.PointerEvent, entry: ShelfEntry, resolve?: () => Promise<File | undefined>) => {
        remember({ kind: "file", entry, resolve }, event);
    }, [remember]);

    const startFolder = useCallback((event: React.PointerEvent, name: string, resolve: () => Promise<FileSystemDirectoryHandle | null>, path?: string) => {
        remember({ kind: "folder", name, path, resolve }, event);
    }, [remember]);

    return { start, startFolder };
}
