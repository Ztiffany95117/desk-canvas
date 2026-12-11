import type { ReactNode } from "react";
import { PluginError } from "@infinite-canvas/shared/plugins";
import { CanvasMenuContent } from "./canvas-menu-content";
import { CanvasToolbarContent } from "./canvas-toolbar-content";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RadioGroup } from "radix-ui";
import { Switch } from "@infinite-canvas/plugin-sdk/ui/switch";
import { canvasWidgets } from "@infinite-canvas/plugin-sdk/builtin";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { Camera, CircleDot, ClipboardList, Grid2x2, Info, Moon, PenLine, Square, Sun } from "lucide-react";

import { canvasThemes, type CanvasBackgroundMode, type CanvasColorTheme } from "@workbench/lib/canvas-theme";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import { setCanvasPreferences } from "@workbench/lib/canvas/canvas-view-commands";
import { patchWidgetState, useWidgetStates } from "@workbench/lib/canvas/widget-state";
import { canvasBinding, getPluginContributions } from "@workbench/lib/plugins/runtime";
import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { usePluginStore } from "@workbench/stores/use-plugin-store";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { AnimatedThemeToggler } from "@workbench/components/ui/animated-theme-toggler";
import { useCanvasToolbar, type CanvasToolbarPanel } from "@workbench/components/canvas/use-canvas-toolbar";
import { clipboardBridge, screenshotBridge } from "@workbench/lib/desktop-bridge";

const backgroundOptions = [
    { value: "dots", label: "点", Icon: CircleDot },
    { value: "lines", label: "线", Icon: Grid2x2 },
    { value: "blank", label: "空白", Icon: Square },
] as const;

export function CanvasToolbar({ session, view }: { session: CanvasSession; view: CanvasViewController }) {
    const rootRef = useRef<HTMLDivElement>(null);
    const project = useCanvasStore((state) => state.projects.find((item) => item.id === session.projectId));
    const colorTheme = useThemeStore((state) => state.theme);
    const theme = canvasThemes[colorTheme];
    const [panel, setPanel] = useState<CanvasToolbarPanel>(null);
    const panelRef = useRef<CanvasToolbarPanel>(null);
    const [panelX, setPanelX] = useState(0);
    const setToolbarPanel = useCallback((next: CanvasToolbarPanel) => {
        if (next && view.scope.signal.aborted) return;
        panelRef.current = next;
        if (next) setPanelX(getPanelX(rootRef.current, `builtin:${next}`));
        setPanel(next);
    }, [view]);
    useCanvasToolbar(session, view, () => panelRef.current, setToolbarPanel);
    const dockStyle = { background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.item, boxShadow: colorTheme === "dark" ? "0 18px 45px rgba(0,0,0,.32)" : "0 16px 40px rgba(28,25,23,.12)" };
    const failed = (error: unknown) => {
        console.error("[canvas] preferences", error);
        if (!view.scope.signal.aborted && !(error instanceof PluginError && ["PLUGIN_INACTIVE", "PLUGIN_SCOPE_CLOSED", "PLUGIN_PROJECT_CHANGED"].includes(error.code))) toast.error("暂时无法保存画布外观，请重试。", workbenchMessageOptions.error);
    };

    // 批注入口：开合提供「批注」面板的插件浮窗（贡献 id 以 :annotations 结尾）。
    const widgetRevision = usePluginStore((state) => state.revision);
    const widgetStates = useWidgetStates(session.projectId);
    const widgetBinding = useMemo(() => ({ ...canvasBinding(session), kind: "view" as const, viewId: `canvas-widgets:${session.projectId}` }), [session]);
    const annotationWidgetId = useMemo(
        () => getPluginContributions(canvasWidgets, widgetBinding).find(({ entry }) => entry.id.includes("annotations"))?.entry.id,
        [widgetBinding, widgetRevision],
    );
    const clipboardWidgetId = useMemo(
        () => getPluginContributions(canvasWidgets, widgetBinding).find(({ entry }) => entry.id.includes("clipboard"))?.entry.id,
        [widgetBinding, widgetRevision],
    );
    const annotationsOpen = annotationWidgetId ? !widgetStates[annotationWidgetId]?.hidden : false;
    const clipboardOpen = clipboardWidgetId ? !widgetStates[clipboardWidgetId]?.hidden : false;
    const toggleAnnotations = () => {
        if (!annotationWidgetId) return;
        patchWidgetState(session.projectId, annotationWidgetId, { hidden: annotationsOpen });
    };
    const toggleClipboard = () => {
        if (!clipboardWidgetId) return;
        patchWidgetState(session.projectId, clipboardWidgetId, { hidden: clipboardOpen });
    };

    // Close extension-node and canvas-appearance popovers when clicking outside the toolbar and its panels.
    useEffect(() => {
        if (!panel) return;
        const handlePointerDown = (event: PointerEvent) => {
            if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
                setToolbarPanel(null);
            }
        };
        document.addEventListener("pointerdown", handlePointerDown, true);
        return () => document.removeEventListener("pointerdown", handlePointerDown, true);
    }, [panel, setToolbarPanel]);

    // 截图走主进程的系统级框选，截完直接进系统剪贴板。
    const startCapture = useCallback(async () => {
        const desktop = screenshotBridge();
        if (!desktop) {
            toast.error("截图仅在桌面版可用。", workbenchMessageOptions.error);
            return;
        }
        if (view.scope.signal.aborted) return;
        try {
            await desktop.start();
        } catch (error) {
            console.error("[canvas] screenshot", error);
            toast.error("截图失败，请重试。", workbenchMessageOptions.error);
        }
    }, [view]);

    // 截完由主进程回报尺寸；快捷键被占用时提示一次。
    useEffect(() => {
        const desktop = screenshotBridge();
        if (!desktop) return;
        const offDone = desktop.onDone(({ width, height }) => {
            toast.success(`已复制到剪贴板 ${width}×${height}`, workbenchMessageOptions.success);
        });
        const offShortcut = desktop.onShortcut(() => {
            toast.error("截图快捷键被其他程序占用，可在底部工具栏点击「截图」。", workbenchMessageOptions.error);
        });
        return () => {
            offDone();
            offShortcut();
        };
    }, []);

    if (!project) return null;

    return (
        <div ref={rootRef} className="pointer-events-none absolute bottom-5 z-50 flex justify-center" style={{ left: 300, right: 16 }} data-canvas-bottom-toolbar>
            <div className="thin-scrollbar pointer-events-auto flex h-14 max-w-full items-center gap-1 overflow-x-auto rounded-xl border px-2 shadow-lg backdrop-blur [&>*]:shrink-0" style={dockStyle}>
                <CanvasToolbarContent target={{ location: "canvas.toolbar" }} items={[]} showLabels={false} />
                <div role="separator" className="mx-1 h-6 w-px shrink-0" style={{ background: theme.toolbar.border }} />
                <button
                    type="button"
                    data-canvas-action="builtin:screenshot"
                    aria-label="截图"
                    title="截图（Ctrl+Shift+A）"
                    onClick={() => { void startCapture(); }}
                    className="inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs transition hover:bg-black/5 dark:hover:bg-white/10 [&_svg]:size-4"
                    style={{ color: theme.toolbar.item }}
                >
                    <Camera />
                    <span>截图</span>
                </button>
                {clipboardBridge() && clipboardWidgetId ? (
                    <button
                        type="button"
                        data-canvas-action="builtin:clipboard"
                        data-active={clipboardOpen}
                        aria-label="剪贴板"
                        title="剪贴板历史"
                        onClick={toggleClipboard}
                        className="inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs transition hover:bg-black/5 data-[active=true]:bg-black/10 dark:hover:bg-white/10 dark:data-[active=true]:bg-white/15 [&_svg]:size-4"
                        style={{ color: theme.toolbar.item }}
                    >
                        <ClipboardList />
                        <span>剪贴板</span>
                    </button>
                ) : null}
                <button
                    type="button"
                    data-canvas-action="builtin:annotations"
                    data-active={annotationsOpen}
                    aria-label="批注"
                    title="批注"
                    onClick={toggleAnnotations}
                    className="inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs transition hover:bg-black/5 data-[active=true]:bg-black/10 dark:hover:bg-white/10 dark:data-[active=true]:bg-white/15 [&_svg]:size-4"
                    style={{ color: theme.toolbar.item }}
                >
                    <PenLine />
                    <span>批注</span>
                </button>
            </div>

            {panel === "extensions" ? (
                <div
                    className="thin-scrollbar pointer-events-auto absolute bottom-[72px] z-30 max-h-[50vh] w-[240px] -translate-x-1/2 overflow-y-auto rounded-xl border p-2 shadow-xl backdrop-blur"
                    style={{ left: panelX || "50%", background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.item }}
                >
                    <CanvasMenuContent
                        title="扩展节点与工具"
                        target={{ location: "canvas.extensions" }}
                        items={[]}
                        onClose={() => setToolbarPanel(null)}
                    />
                </div>
            ) : null}

            {panel === "appearance" ? (
                <div
                    className="pointer-events-auto absolute bottom-[72px] z-30 w-[248px] -translate-x-1/2 rounded-xl border p-2.5 shadow-xl backdrop-blur"
                    style={{ left: panelX || "50%", background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.item }}
                >
                    <div className="px-1 pb-2 text-sm font-medium opacity-65">画布外观</div>
                    <div className="px-1 pb-1.5 text-[11px] font-medium opacity-50">主题模式</div>
                    <div className="grid grid-cols-2 gap-1 rounded-lg p-1" style={{ background: theme.toolbar.itemHover }}>
                        <CanvasThemeButton targetTheme="light" signal={view.scope.signal}>
                            <Sun className="size-4" />
                            浅色
                        </CanvasThemeButton>
                        <CanvasThemeButton targetTheme="dark" signal={view.scope.signal}>
                            <Moon className="size-4" />
                            深色
                        </CanvasThemeButton>
                    </div>
                    <div className="mt-3 px-1 pb-1.5 text-[11px] font-medium opacity-50">网格样式</div>
                    <RadioGroup.Root aria-label="网格样式" orientation="horizontal" value={project.backgroundMode} className="grid grid-cols-3 rounded-lg p-1" style={{ background: theme.toolbar.itemHover }}
                        onValueChange={(value) => { void setCanvasPreferences(session, { backgroundMode: value as CanvasBackgroundMode }).catch(failed); }}>
                        {backgroundOptions.map(({ value, label, Icon }) => <RadioGroup.Item key={value} value={value}
                            className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm data-[state=checked]:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-current"
                            style={project.backgroundMode === value ? { background: theme.toolbar.panel, color: theme.node.text } : { color: theme.toolbar.item }}>
                            <Icon className="size-4" />{label}
                        </RadioGroup.Item>)}
                    </RadioGroup.Root>
                    <div className="mt-3 flex items-center justify-between gap-3 rounded-lg px-1.5 py-1">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium opacity-65">
                            <Info className="size-3.5" />
                            图片信息
                        </span>
                        <Switch aria-label="图片信息" size="sm" checked={project.showImageInfo} onCheckedChange={(showImageInfo) => { void setCanvasPreferences(session, { showImageInfo }).catch(failed); }} />
                    </div>
                </div>
            ) : null}

        </div>
    );
}

function CanvasThemeButton({ targetTheme, signal, children }: { targetTheme: CanvasColorTheme; signal: AbortSignal; children: ReactNode }) {
    const colorTheme = useThemeStore((state) => state.theme);
    const setTheme = useThemeStore((state) => state.setTheme);
    const theme = canvasThemes[colorTheme];
    const active = colorTheme === targetTheme;
    const activeStyle = colorTheme === "light" ? { background: "#111111", color: "#ffffff" } : { background: theme.toolbar.activeBg, color: theme.toolbar.activeText };

    const label = targetTheme === "dark" ? "切换到深色主题" : "切换到浅色主题";

    return (
        <AnimatedThemeToggler
            theme={colorTheme}
            signal={signal}
            targetTheme={targetTheme}
            onThemeChange={(value) => { signal.throwIfAborted(); setTheme(value); }}
            className="inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-md px-2 text-sm transition"
            style={active ? activeStyle : { color: theme.toolbar.item }}
            aria-label={label}
            title={label}
        >
            {children}
        </AnimatedThemeToggler>
    );
}

function getPanelX(root: HTMLDivElement | null, id: string) {
    const target = root?.querySelector<HTMLElement>(`[data-canvas-action="${id}"]`);
    if (!root || !target) return 0;
    const box = target.getBoundingClientRect();
    return box.left - root.getBoundingClientRect().left + box.width / 2;
}
