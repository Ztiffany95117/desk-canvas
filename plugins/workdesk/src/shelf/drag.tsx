import { useCallback, useEffect, useRef, useState } from "react";
import type { ShelfEntry } from "./model";

type Ghost = { name: string; x: number; y: number };
type Pending = { entry: ShelfEntry; x: number; y: number; moved: boolean };

/**
 * 指针拖拽：置物架条目按住拖动，松手时在落点补一个 drop 事件。
 * 统一交给 file/intake 的窗口级 drop 处理器分流（画布 / 文件夹卡片 / 置物架），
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
            if (!current.moved && Math.hypot(event.clientX - current.x, event.clientY - current.y) < 6) return;
            current.moved = true;
            setGhost({ name: current.entry.name, x: event.clientX, y: event.clientY });
        };
        const finish = (event: PointerEvent) => {
            const current = pending.current;
            pending.current = null;
            setGhost(null);
            if (!current || !current.moved) return;
            const target = document.elementFromPoint(event.clientX, event.clientY);
            if (!target) return;
            const transfer = new DataTransfer();
            transfer.items.add(current.entry.file);
            target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY, dataTransfer: transfer }));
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

    const start = useCallback((event: React.PointerEvent, entry: ShelfEntry) => {
        if (event.button !== 0) return;
        pending.current = { entry, x: event.clientX, y: event.clientY, moved: false };
    }, []);

    return { start };
}
