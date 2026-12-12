import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
    onResize: (id: string, rect: CanvasWidgetRect, event: React.PointerEvent, dir: ResizeDir) => void;
    onHide: (id: string) => void;
    onReset: (id: string, rect: CanvasWidgetRect) => void;
};

type ResizeDir = "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

/** 八向缩放手柄：四条边 + 四个角，贴着浮窗内沿摆放，颜色跟随主题边框。 */
const RESIZE_HANDLES: [ResizeDir, string][] = [
    ["n", "left-2 right-2 top-0 h-2 cursor-ns-resize"],
    ["s", "left-2 right-2 bottom-0 h-2 cursor-ns-resize"],
    ["w", "top-2 bottom-2 left-0 w-2 cursor-ew-resize"],
    ["e", "top-2 bottom-2 right-0 w-2 cursor-ew-resize"],
    ["nw", "left-0 top-0 h-3 w-3 cursor-nwse-resize"],
    ["ne", "right-0 top-0 h-3 w-3 cursor-nesw-resize"],
    ["sw", "left-0 bottom-0 h-3 w-3 cursor-nesw-resize"],
    ["se", "right-0 bottom-0 h-3 w-3 cursor-nwse-resize"],
];

const MIN_WIDGET_WIDTH = 180;
const MIN_WIDGET_HEIGHT = 140;

/** 没有收拾过浮窗的项目只默认展开置物架，其余留在右侧图标条里，避免一打开画布就铺满浮窗。 */
const DEFAULT_VISIBLE = new Set(["workdesk:shelf-widget"]);

/** 窗口变窄时把浮窗留在可视区内（只影响显示，不改存储的位置）。 */
function fitRect(rect: CanvasWidgetRect, size: { width: number; height: number }): CanvasWidgetRect {
    if (!size.width || !size.height) return rect;
    return {
        ...rect,
        x: Math.min(Math.max(rect.x, 0), Math.max(size.width - rect.width, 0)),
        y: Math.min(Math.max(rect.y, 0), Math.max(size.height - rect.height, 0)),
    };
}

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
    return <section data-widget-id={id} className="group pointer-events-auto absolute flex flex-col overflow-hidden rounded-xl border shadow-2xl data-[snapped=true]:ring-1 data-[snapped=true]:ring-primary"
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
        {RESIZE_HANDLES.map(([dir, className]) => <span key={dir} title="拖动缩放" className={`pointer-events-none absolute rounded-full opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 ${className}`}
            style={{ background: theme.toolbar.border }} onPointerDown={(event) => callbacks.onResize(id, rect, event, dir)} />)}
    </section>;
});

/** 画布页浮动窗口：拖动标题栏移动、右下角缩放，位置与尺寸按项目记住。 */
export const CanvasPluginWidgets = memo(function CanvasPluginWidgets({ session }: { session: CanvasSession }) {
    const revision = usePluginStore((state) => state.revision);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const stored = useWidgetStates(session.projectId);
    const binding = useMemo(() => ({ ...canvasBinding(session), kind: "view" as const, viewId: `canvas-widgets:${session.projectId}` }), [session]);
    const items = useMemo<WidgetItem[]>(() => getPluginContributions(canvasWidgets, binding), [binding, revision]);

    const containerRef = useRef<HTMLDivElement>(null);
    const [size, setSize] = useState({ width: 0, height: 0 });

    useEffect(() => {
        const element = containerRef.current;
        if (!element) return;
        const sync = () => setSize({ width: element.clientWidth, height: element.clientHeight });
        sync();
        const observer = new ResizeObserver(sync);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const patch = useCallback((id: string, next: { rect?: CanvasWidgetRect; hidden?: boolean }) => {
        patchWidgetState(session.projectId, id, next);
    }, [session.projectId]);

    const drag = useCallback((id: string, rect: CanvasWidgetRect, event: React.PointerEvent, mode: "move" | "resize", dir?: ResizeDir) => {
        event.preventDefault();
        event.stopPropagation();
        const start = { x: event.clientX, y: event.clientY };
        const origin = { ...rect };
        const bounds = containerRef.current;
        const width = bounds?.clientWidth ?? 0;
        const height = bounds?.clientHeight ?? 0;
        const element = bounds?.querySelector<HTMLElement>(`[data-widget-id="${CSS.escape(id)}"]`) ?? null;
        const move = (moveEvent: PointerEvent) => {
            const dx = moveEvent.clientX - start.x;
            const dy = moveEvent.clientY - start.y;
            if (mode === "move") {
                const maxX = Math.max(width - origin.width, 0);
                const maxY = Math.max(height - origin.height, 0);
                let x = Math.min(Math.max(origin.x + dx, 0), maxX);
                let y = Math.min(Math.max(origin.y + dy, 0), maxY);
                // 距四条边 12px 内吸附到边上，拖动时描边提示。
                let snapped = false;
                if (x <= 12) { x = 0; snapped = true; }
                else if (maxX - x <= 12) { x = maxX; snapped = true; }
                if (y <= 12) { y = 0; snapped = true; }
                else if (maxY - y <= 12) { y = maxY; snapped = true; }
                if (element) element.dataset.snapped = snapped ? "true" : "false";
                patch(id, { rect: { ...origin, x, y } });
                return;
            }
            const handle = dir ?? "se";
            let x = origin.x;
            let y = origin.y;
            let nextWidth = origin.width;
            let nextHeight = origin.height;
            if (handle.includes("e")) nextWidth = Math.max(MIN_WIDGET_WIDTH, origin.width + dx);
            if (handle.includes("s")) nextHeight = Math.max(MIN_WIDGET_HEIGHT, origin.height + dy);
            if (handle.includes("w")) { nextWidth = Math.max(MIN_WIDGET_WIDTH, origin.width - dx); x = origin.x + origin.width - nextWidth; }
            if (handle.includes("n")) { nextHeight = Math.max(MIN_WIDGET_HEIGHT, origin.height - dy); y = origin.y + origin.height - nextHeight; }
            // 拖到容器外时收回到可视区，避免浮窗缩到看不见。
            x = Math.min(Math.max(x, 0), Math.max(width - nextWidth, 0));
            y = Math.min(Math.max(y, 0), Math.max(height - nextHeight, 0));
            if (width) nextWidth = Math.min(nextWidth, Math.max(width - x, MIN_WIDGET_WIDTH));
            if (height) nextHeight = Math.min(nextHeight, Math.max(height - y, MIN_WIDGET_HEIGHT));
            patch(id, { rect: { x, y, width: nextWidth, height: nextHeight } });
        };
        const up = () => {
            if (element?.dataset.snapped) delete element.dataset.snapped;
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }, [patch]);

    const callbacks = useMemo<WidgetCallbacks>(() => ({
        onMove: (id, rect, event) => drag(id, rect, event, "move"),
        onResize: (id, rect, event, dir) => drag(id, rect, event, "resize", dir),
        onHide: (id) => patch(id, { hidden: true }),
        onReset: (id, rect) => patch(id, { rect }),
    }), [drag, patch]);

    if (items.length === 0) return null;
    const foldedOf = (id: string) => stored[id]?.hidden ?? !DEFAULT_VISIBLE.has(id);
    const folded = items.filter(({ entry }) => foldedOf(entry.id));

    return <div ref={containerRef} className="pointer-events-none absolute inset-0 z-[60]">
        {items.map(({ ctx, item, entry }) => {
            const state = stored[entry.id];
            if (foldedOf(entry.id)) return null;
            if (item.dock === "bottom") {
                return <section key={entry.id} data-widget-id={entry.id} data-widget-dock="bottom"
                    className="pointer-events-auto absolute bottom-[92px] w-fit max-w-[min(720px,calc(100%-40px))] overflow-hidden rounded-xl border px-2.5 py-1.5 shadow-xl"
                    style={{ left: 300, right: 16, marginInline: "auto", background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
                    <PluginBoundary pluginId={ctx.id} contributionId={`builtin:canvas-widgets/${entry.id}`} callbackName="Content" resetKey={`${ctx.id}:${entry.id}`}>
                        <item.Content ctx={ctx} />
                    </PluginBoundary>
                </section>;
            }
            return <WidgetFrame key={entry.id} id={entry.id} title={item.title} icon={item.icon} rect={fitRect(state?.rect ?? item.defaultRect, size)}
                theme={theme} ctx={ctx} Content={item.Content} callbacks={callbacks} />;
        })}
        {folded.length > 0 ? <div className="pointer-events-auto absolute right-3 top-16 flex flex-col gap-1">
            {folded.map(({ item, entry }) => <button key={entry.id} type="button" title={`显示「${item.title}」`} aria-label={`显示「${item.title}」`}
                className="flex size-8 items-center justify-center rounded-lg border opacity-70 shadow transition hover:opacity-100"
                style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
                onClick={() => patch(entry.id, { hidden: false })}>{item.icon}</button>)}
        </div> : null}
    </div>;
});
