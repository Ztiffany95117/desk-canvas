import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canvasWidgets } from "@infinite-canvas/plugin-sdk/builtin";
import type { CanvasSession, CanvasTheme, CanvasWidgetRect, PluginCanvasWidget, PluginContext } from "@infinite-canvas/plugin-sdk";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { patchWidgetState, useWidgetStates, type CanvasWidgetState, type WidgetMode } from "@workbench/lib/canvas/widget-state";
import { canvasBinding, getPluginContributions } from "@workbench/lib/plugins/runtime";
import { PluginBoundary } from "@workbench/components/plugins/plugin-contributions";
import { usePluginStore } from "@workbench/stores/use-plugin-store";
import { useThemeStore } from "@workbench/stores/use-theme-store";

type WidgetItem = {
    ctx: PluginContext;
    item: PluginCanvasWidget;
    entry: { id: string };
};

type Presentation = WidgetMode;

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

/** 靠近右边停留这么久，浮窗收回抽屉；留出时间让用户改主意（移开就取消）。 */
const DRAWER_HOLD_MS = 700;
const DRAG_OUT_THRESHOLD = 8;
/** 右侧图标列宽度；抽屉展开时图标列并进同一块面板，不再压在面板上。 */
const RAIL_WIDTH = 44;
/** 抽屉内容区宽度（不含图标列）。 */
const DRAWER_WIDTH = 392;

const openOf = (id: string, state: CanvasWidgetState | undefined) => !(state?.hidden ?? !DEFAULT_VISIBLE.has(id));

/** 抽屉/底层弹出是默认形态，浮窗只有从图标拖出来时才有。 */
function presentationOf(state: CanvasWidgetState | undefined, item: PluginCanvasWidget): Presentation {
    if (state?.mode) return state.mode;
    return item.dock === "bottom" ? "bottom" : "drawer";
}

/** 窗口变窄时把浮窗留在可视区内（只影响显示，不改存储的位置）。 */
function fitRect(rect: CanvasWidgetRect, size: { width: number; height: number }): CanvasWidgetRect {
    if (!size.width || !size.height) return rect;
    return {
        ...rect,
        x: Math.min(Math.max(rect.x, 0), Math.max(size.width - rect.width, 0)),
        y: Math.min(Math.max(rect.y, 0), Math.max(size.height - rect.height, 0)),
    };
}

function SlideIn({ from, children, className, style, mode, id }: {
    from: "right" | "bottom";
    children: React.ReactNode;
    className?: string;
    style?: React.CSSProperties;
    mode: WidgetMode;
    id?: string;
}) {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        const frame = requestAnimationFrame(() => setReady(true));
        return () => cancelAnimationFrame(frame);
    }, []);
    return <section data-widget-id={id} data-widget-mode={mode} data-canvas-no-zoom="" className={className} style={{
        ...style,
        transform: ready ? "none" : from === "right" ? "translateX(24px)" : "translateY(16px)",
        opacity: ready ? 1 : 0,
        transition: "transform .2s ease-out, opacity .2s ease-out",
    }}>{children}</section>;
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
    return <section data-widget-id={id} data-widget-mode="float" data-canvas-no-zoom="" className="group pointer-events-auto absolute flex flex-col overflow-hidden rounded-xl border shadow-2xl data-[snapped=true]:ring-1 data-[snapped=true]:ring-primary data-[drawer=true]:ring-1 data-[drawer=true]:ring-primary"
        style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
        <header className="flex cursor-move select-none items-center gap-2 border-b px-3 py-2 text-[12px] font-medium" style={{ borderColor: theme.toolbar.border }}
            onPointerDown={(event) => callbacks.onMove(id, rect, event)}
            onDoubleClick={() => callbacks.onReset(id, rect)}>
            {icon}
            <span className="truncate">{title}</span>
            <span className="flex-1" />
            <button type="button" className="cursor-pointer rounded px-1 text-[14px] leading-none opacity-60 hover:opacity-100" title="收起到图标"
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

/** 画布页浮动窗口：图标点开是抽屉/底部面板，按住图标拖出来才变浮窗，位置与尺寸按项目记住。 */
export const CanvasPluginWidgets = memo(function CanvasPluginWidgets({ session }: { session: CanvasSession }) {
    const revision = usePluginStore((state) => state.revision);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const stored = useWidgetStates(session.projectId);
    const binding = useMemo(() => ({ ...canvasBinding(session), kind: "view" as const, viewId: `canvas-widgets:${session.projectId}` }), [session]);
    const items = useMemo<WidgetItem[]>(() => getPluginContributions(canvasWidgets, binding), [binding, revision]);

    const containerRef = useRef<HTMLDivElement>(null);
    const dragMovedAt = useRef(0);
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

    const patch = useCallback((id: string, next: CanvasWidgetState) => {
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
        let hold: ReturnType<typeof setTimeout> | undefined;
        const cancelHold = () => {
            if (hold) clearTimeout(hold);
            hold = undefined;
            if (element?.dataset.drawer) delete element.dataset.drawer;
        };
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
                // 贴住右边且手停下来一会儿才收回抽屉；指针一动就重新计时，拖拽过程中不会突然收起。
                const atRight = maxX - x <= 1;
                if (hold) {
                    clearTimeout(hold);
                    hold = undefined;
                    if (element?.dataset.drawer) delete element.dataset.drawer;
                }
                if (atRight) {
                    hold = setTimeout(() => {
                        if (element) element.dataset.drawer = "true";
                    }, DRAWER_HOLD_MS);
                }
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
            const collapse = element?.dataset.drawer === "true";
            cancelHold();
            if (collapse) patch(id, { mode: "drawer" });
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }, [patch]);

    /** 按住图标拖出浮窗：超过阈值才脱离图标条，位置跟着指针走。 */
    const dragOut = useCallback(({ item, entry }: WidgetItem, event: React.PointerEvent) => {
        const start = { x: event.clientX, y: event.clientY };
        let moved = false;
        const move = (moveEvent: PointerEvent) => {
            if (!moved && Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < DRAG_OUT_THRESHOLD) return;
            const bounds = containerRef.current?.getBoundingClientRect();
            if (!bounds) return;
            moved = true;
            dragMovedAt.current = Date.now();
            const width = item.defaultRect.width;
            const height = item.defaultRect.height;
            const x = Math.min(Math.max(moveEvent.clientX - bounds.left - width / 2, 0), Math.max(bounds.width - width, 0));
            const y = Math.min(Math.max(moveEvent.clientY - bounds.top - 18, 0), Math.max(bounds.height - height, 0));
            patch(entry.id, { hidden: false, mode: "float", rect: { ...item.defaultRect, x, y } });
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        return () => moved;
    }, [patch]);

    const callbacks = useMemo<WidgetCallbacks>(() => ({
        onMove: (id, rect, event) => drag(id, rect, event, "move"),
        onResize: (id, rect, event, dir) => drag(id, rect, event, "resize", dir),
        onHide: (id) => patch(id, { hidden: true }),
        onReset: (id, rect) => patch(id, { rect }),
    }), [drag, patch]);

    const open = useCallback(({ item, entry }: WidgetItem) => {
        const state = stored[entry.id];
        const mode = state?.mode ?? (item.dock === "bottom" ? "bottom" : "drawer");
        // 抽屉只有一个位置：打开新的就把别的抽屉收起来，避免两块面板叠在一起。
        if (mode === "drawer") {
            for (const other of items) {
                if (other.entry.id === entry.id) continue;
                if (openOf(other.entry.id, stored[other.entry.id]) && presentationOf(stored[other.entry.id], other.item) === "drawer") {
                    patch(other.entry.id, { hidden: true });
                }
            }
        }
        patch(entry.id, { hidden: false, mode });
    }, [items, patch, stored]);

    if (items.length === 0) return null;

    const drawer = items.find((widget) => openOf(widget.entry.id, stored[widget.entry.id]) && presentationOf(stored[widget.entry.id], widget.item) === "drawer");
    const rail = <div className={`flex shrink-0 flex-col items-center gap-1 py-1.5 ${drawer ? "border-l px-1" : ""}`} style={{ width: RAIL_WIDTH, borderColor: theme.toolbar.border }}>
        {items.map((widget) => {
            const active = openOf(widget.entry.id, stored[widget.entry.id]);
            return <button key={widget.entry.id} type="button" title={`${widget.item.title}（按住可拖成浮窗）`} aria-label={widget.item.title} aria-pressed={active}
                data-widget-icon={widget.entry.id} data-active={active}
                className="flex size-8 cursor-grab items-center justify-center rounded-lg opacity-70 transition hover:bg-accent hover:opacity-100 data-[active=true]:opacity-100 data-[active=true]:bg-accent active:cursor-grabbing"
                style={{ color: active ? theme.toolbar.activeText : theme.node.text }}
                onPointerDown={(event) => { dragOut(widget, event); }}
                onClick={() => {
                    // 拖出浮窗后浏览器仍会补一次 click，别让它把刚展开的浮窗又收起来。
                    if (Date.now() - dragMovedAt.current < 300) return;
                    const state = stored[widget.entry.id];
                    if (openOf(widget.entry.id, state)) patch(widget.entry.id, { hidden: true });
                    else open(widget);
                }}>{widget.item.icon}</button>;
        })}
    </div>;

    return <div ref={containerRef} className="pointer-events-none absolute inset-0 z-[60]">
        {items.map((widget) => {
            const { ctx, item, entry } = widget;
            const state = stored[entry.id];
            if (!openOf(entry.id, state)) return null;
            const presentation = presentationOf(state, item);
            if (presentation === "float") {
                return <WidgetFrame key={entry.id} id={entry.id} title={item.title} icon={item.icon} rect={fitRect(state?.rect ?? item.defaultRect, size)}
                    theme={theme} ctx={ctx} Content={item.Content} callbacks={callbacks} />;
            }
            if (presentation === "bottom") {
                // 外层负责居中，内层只做滑入动画：SlideIn 用 inline transform，放在自身上会盖掉 -translate-x-1/2。
                return <div key={entry.id} className="pointer-events-none absolute inset-x-0 bottom-[88px] flex justify-center px-3">
                    <SlideIn from="bottom" mode="bottom" id={entry.id}
                        className="pointer-events-auto max-h-[46vh] w-fit max-w-[min(720px,calc(100%-360px))] overflow-hidden rounded-xl border px-2.5 py-1.5 shadow-xl"
                        style={{ background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
                        <PluginBoundary pluginId={ctx.id} contributionId={`builtin:canvas-widgets/${entry.id}`} callbackName="Content" resetKey={`${ctx.id}:${entry.id}`}>
                            <item.Content ctx={ctx} />
                        </PluginBoundary>
                    </SlideIn>
                </div>;
            }
            return null;
        })}
        {/* 抽屉与图标列是同一块面板：展开时从右边长出内容，图标列留在最右侧，不再互相遮挡。 */}
        <div data-widget-dock="true" data-canvas-no-zoom=""
            className={`pointer-events-auto absolute right-3 top-16 flex overflow-hidden rounded-xl border shadow-2xl transition-[width] duration-200 ${drawer ? "bottom-20" : "h-fit"}`}
            style={{ width: drawer ? RAIL_WIDTH + DRAWER_WIDTH + 1 : RAIL_WIDTH + 2, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}>
            {drawer ? <div className="flex min-w-0 flex-1 flex-col" style={{ width: DRAWER_WIDTH }}>
                <header className="flex select-none items-center gap-2 border-b px-3 py-2 text-[12px] font-medium" style={{ borderColor: theme.toolbar.border }}>
                    <span className="truncate">{drawer.item.title}</span>
                    <span className="flex-1" />
                    <button type="button" className="cursor-pointer rounded px-1 text-[14px] leading-none opacity-60 hover:opacity-100" title="收起到图标" onClick={() => patch(drawer.entry.id, { hidden: true })}>×</button>
                </header>
                <div className="thin-scrollbar flex min-h-0 flex-1 flex-col overflow-auto p-3">
                    <PluginBoundary pluginId={drawer.ctx.id} contributionId={`builtin:canvas-widgets/${drawer.entry.id}`} callbackName="Content" resetKey={`${drawer.ctx.id}:${drawer.entry.id}`}>
                        <drawer.item.Content ctx={drawer.ctx} />
                    </PluginBoundary>
                </div>
            </div> : null}
            {rail}
        </div>
    </div>;
});
