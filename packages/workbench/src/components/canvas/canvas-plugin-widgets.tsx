import { useCallback, useEffect, useRef, useState } from "react";
import { canvasWidgets } from "@infinite-canvas/plugin-sdk/builtin";
import type { CanvasSession, CanvasWidgetRect } from "@infinite-canvas/plugin-sdk";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { PluginBoundary } from "@workbench/components/plugins/plugin-contributions";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { canvasBinding, getPluginContributions } from "@workbench/lib/plugins/runtime";
import { usePluginStore } from "@workbench/stores/use-plugin-store";
import { useThemeStore } from "@workbench/stores/use-theme-store";

type WidgetState = { rect?: CanvasWidgetRect; hidden?: boolean };
type StoredState = Record<string, WidgetState>;

const keyOf = (projectId: string) => `canvas-widgets:${projectId}`;

function readState(projectId: string): StoredState {
    try {
        const raw = localStorage.getItem(keyOf(projectId));
        return raw ? JSON.parse(raw) as StoredState : {};
    } catch {
        return {};
    }
}

/** 画布页浮动窗口：拖动标题栏移动、右下角缩放，位置与尺寸按项目记住。 */
export function CanvasPluginWidgets({ session }: { session: CanvasSession }) {
    usePluginStore((state) => state.revision);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const binding: ScopeBinding = { ...canvasBinding(session), kind: "view", viewId: `canvas-widgets:${session.projectId}` };
    const items = getPluginContributions(canvasWidgets, binding);
    const [stored, setStored] = useState<StoredState>(() => readState(session.projectId));
    const layer = useRef<HTMLDivElement>(null);

    useEffect(() => setStored(readState(session.projectId)), [session.projectId]);
    useEffect(() => {
        try {
            localStorage.setItem(keyOf(session.projectId), JSON.stringify(stored));
        } catch {
            // 存不下就只用当前会话内的状态，不影响使用。
        }
    }, [session.projectId, stored]);

    const patch = useCallback((id: string, next: WidgetState) => {
        setStored((current) => ({ ...current, [id]: { ...current[id], ...next } }));
    }, []);

    const drag = useCallback((event: React.PointerEvent, id: string, rect: CanvasWidgetRect, mode: "move" | "resize") => {
        event.preventDefault();
        event.stopPropagation();
        const start = { x: event.clientX, y: event.clientY };
        const origin = { ...rect };
        const move = (moveEvent: PointerEvent) => {
            const dx = moveEvent.clientX - start.x;
            const dy = moveEvent.clientY - start.y;
            if (mode === "move") {
                patch(id, { rect: { ...origin, x: Math.max(-origin.width + 80, origin.x + dx), y: Math.max(0, origin.y + dy) } });
                return;
            }
            patch(id, { rect: { ...origin, width: Math.max(180, origin.width + dx), height: Math.max(140, origin.height + dy) } });
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }, [patch]);

    if (items.length === 0) return null;
    const hidden = items.filter(({ entry }) => stored[entry.id]?.hidden);

    return <div ref={layer} className="pointer-events-none absolute inset-0 z-[60]">
        {items.map(({ ctx, item, entry }) => {
            const state = stored[entry.id];
            if (state?.hidden) return null;
            const rect = state?.rect ?? item.defaultRect;
            const Content = item.Content;
            return <section key={entry.id} className="pointer-events-auto absolute flex flex-col overflow-hidden rounded-xl border shadow-2xl backdrop-blur"
                style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
                <header className="flex cursor-move select-none items-center gap-2 border-b px-3 py-2 text-[12px] font-medium" style={{ borderColor: theme.toolbar.border }}
                    onPointerDown={(event) => drag(event, entry.id, rect, "move")}
                    onDoubleClick={() => patch(entry.id, { rect: item.defaultRect })}>
                    {item.icon}
                    <span className="truncate">{item.title}</span>
                    <span className="flex-1" />
                    <button type="button" className="cursor-pointer rounded px-1 text-[14px] leading-none opacity-60 hover:opacity-100" title="收起浮窗（回到左侧面板）"
                        onClick={() => patch(entry.id, { hidden: true })}>×</button>
                </header>
                <div className="min-h-0 flex-1 overflow-auto p-2">
                    <PluginBoundary pluginId={ctx.id} contributionId={`${entry.point}/${entry.id}`} callbackName="Content" resetKey={ctx}>
                        <Content ctx={ctx} />
                    </PluginBoundary>
                </div>
                <span className="absolute bottom-0 right-0 h-3 w-3 cursor-nwse-resize" title="拖动缩放" onPointerDown={(event) => drag(event, entry.id, rect, "resize")} />
            </section>;
        })}
        {hidden.length > 0 ? <div className="pointer-events-auto absolute right-3 top-16 flex flex-col gap-1">
            {hidden.map(({ item, entry }) => <button key={entry.id} type="button" className="rounded-full border px-3 py-1 text-[12px] shadow" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border }} onClick={() => patch(entry.id, { hidden: false })}>显示「{item.title}」</button>)}
        </div> : null}
    </div>;
}
