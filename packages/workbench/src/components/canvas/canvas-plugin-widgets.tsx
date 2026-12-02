import { memo, useCallback, useMemo } from "react";
import { canvasWidgets } from "@infinite-canvas/plugin-sdk/builtin";
import type { CanvasSession, CanvasTheme, CanvasWidgetRect, PluginCanvasWidget, PluginContext } from "@infinite-canvas/plugin-sdk";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { patchWidgetState, useWidgetStates } from "@workbench/lib/canvas/widget-state";
import { canvasBinding, getPluginContributions } from "@workbench/lib/plugins/runtime";
import { PluginBoundary } from "@workbench/components/plugins/plugin-contributions";
import { usePluginStore } from "@workbench/stores/use-plugin-store";
import { useThemeStore } from "@workbench/stores/use-theme-store";

type WidgetItem = {
    ctx: PluginContext;
    item: PluginCanvasWidget;
    entry: { id: string };
};

type WidgetCallbacks = {
    onMove: (id: string, rect: CanvasWidgetRect, event: React.PointerEvent) => void;
    onResize: (id: string, rect: CanvasWidgetRect, event: React.PointerEvent) => void;
    onHide: (id: string) => void;
    onReset: (id: string, rect: CanvasWidgetRect) => void;
};

/** 单个浮窗。memo 隔离父级重渲染（例如平移画布逐帧刷新快照），避免插件内容闪烁。 */
const WidgetFrame = memo(function WidgetFrame({ id, title, icon, rect, theme, ctx, Content, callbacks }: {
    id: string;
    title: string;
    icon?: React.ReactNode;
    rect: CanvasWidgetRect;
    theme: CanvasTheme;
    ctx: PluginContext;
    Content: PluginCanvasWidget["Content"];
    callbacks: WidgetCallbacks;
}) {
    return <section className="pointer-events-auto absolute flex flex-col overflow-hidden rounded-xl border shadow-2xl"
        style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
        <header className="flex cursor-move select-none items-center gap-2 border-b px-3 py-2 text-[12px] font-medium" style={{ borderColor: theme.toolbar.border }}
            onPointerDown={(event) => callbacks.onMove(id, rect, event)}
            onDoubleClick={() => callbacks.onReset(id, rect)}>
            {icon}
            <span className="truncate">{title}</span>
            <span className="flex-1" />
            <button type="button" className="cursor-pointer rounded px-1 text-[14px] leading-none opacity-60 hover:opacity-100" title="收起浮窗"
                onClick={() => callbacks.onHide(id)}>×</button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto p-2">
            <PluginBoundary pluginId={ctx.id} contributionId={`builtin:canvas-widgets/${id}`} callbackName="Content" resetKey={`${ctx.id}:${id}`}>
                <Content ctx={ctx} />
            </PluginBoundary>
        </div>
        <span className="absolute bottom-0 right-0 h-3 w-3 cursor-nwse-resize" title="拖动缩放" onPointerDown={(event) => callbacks.onResize(id, rect, event)} />
    </section>;
});

/** 画布页浮动窗口：拖动标题栏移动、右下角缩放，位置与尺寸按项目记住。 */
export const CanvasPluginWidgets = memo(function CanvasPluginWidgets({ session }: { session: CanvasSession }) {
    const revision = usePluginStore((state) => state.revision);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const stored = useWidgetStates(session.projectId);
    const binding = useMemo(() => ({ ...canvasBinding(session), kind: "view" as const, viewId: `canvas-widgets:${session.projectId}` }), [session]);
    const items = useMemo<WidgetItem[]>(() => getPluginContributions(canvasWidgets, binding), [binding, revision]);

    const patch = useCallback((id: string, next: { rect?: CanvasWidgetRect; hidden?: boolean }) => {
        patchWidgetState(session.projectId, id, next);
    }, [session.projectId]);

    const drag = useCallback((id: string, rect: CanvasWidgetRect, event: React.PointerEvent, mode: "move" | "resize") => {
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

    const callbacks = useMemo<WidgetCallbacks>(() => ({
        onMove: (id, rect, event) => drag(id, rect, event, "move"),
        onResize: (id, rect, event) => drag(id, rect, event, "resize"),
        onHide: (id) => patch(id, { hidden: true }),
        onReset: (id, rect) => patch(id, { rect }),
    }), [drag, patch]);

    if (items.length === 0) return null;
    const hidden = items.filter(({ entry }) => stored[entry.id]?.hidden);

    return <div className="pointer-events-none absolute inset-0 z-[60]">
        {items.map(({ ctx, item, entry }) => {
            const state = stored[entry.id];
            if (state?.hidden) return null;
            return <WidgetFrame key={entry.id} id={entry.id} title={item.title} icon={item.icon} rect={state?.rect ?? item.defaultRect}
                theme={theme} ctx={ctx} Content={item.Content} callbacks={callbacks} />;
        })}
        {hidden.length > 0 ? <div className="pointer-events-auto absolute right-3 top-16 flex flex-col gap-1">
            {hidden.map(({ item, entry }) => <button key={entry.id} type="button" className="rounded-full border px-3 py-1 text-[12px] shadow" style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border }} onClick={() => patch(entry.id, { hidden: false })}>显示「{item.title}」</button>)}
        </div> : null}
    </div>;
});
