import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useMatch } from "react-router-dom";
import { Copy, Minus, Square, X } from "lucide-react";
import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { windowBridge } from "@workbench/lib/desktop-bridge";

const dragRegion = { WebkitAppRegion: "drag" } as unknown as CSSProperties;
const noDragRegion = { WebkitAppRegion: "no-drag" } as unknown as CSSProperties;
/** 指针离开顶部后等这么久再淡出，避免一划过就消失。 */
const HIDE_DELAY = 1200;
/** 指针进入窗口顶部这么多像素就唤出标题栏。 */
const REVEAL_BAND = 6;
const BAR_HEIGHT = 28;

/**
 * 桌面版自绘标题栏：浮在界面顶部，不占布局高度。
 * 左边是当前画布名（不在画布页时显示应用名），右边是最小化、最大化、关闭；
 * 指针不在顶部时整条（名称与按钮一起）淡出，鼠标回到顶部再出现。
 */
export function DesktopTitleBar() {
    const bridge = windowBridge();
    const match = useMatch("/canvas/:projectId");
    const projectId = match?.params.projectId;
    const projectTitle = useCanvasStore((state) => (projectId ? state.projects.find((project) => project.id === projectId)?.title : undefined));
    const [revealed, setRevealed] = useState(false);
    const [maximized, setMaximized] = useState(false);
    const hideTimer = useRef<number | undefined>(undefined);

    useEffect(() => {
        if (!bridge) return;
        void bridge.isMaximized().then(setMaximized, () => undefined);
    }, [bridge]);

    // 系统级最大化/还原（双击标题区、Win+↑、任务栏还原）不走 toggle，用窗口尺寸变化兜底同步图标。
    useEffect(() => {
        if (!bridge) return;
        const sync = () => { void bridge.isMaximized().then(setMaximized, () => undefined); };
        window.addEventListener("resize", sync);
        return () => window.removeEventListener("resize", sync);
    }, [bridge]);

    useEffect(() => {
        if (!bridge) return;
        const keep = () => {
            window.clearTimeout(hideTimer.current);
            hideTimer.current = undefined;
            setRevealed(true);
        };
        const schedule = () => {
            if (hideTimer.current) return;
            hideTimer.current = window.setTimeout(() => {
                hideTimer.current = undefined;
                setRevealed(false);
            }, HIDE_DELAY);
        };
        const onMove = (event: PointerEvent) => {
            // 贴着顶边、或者指针已经落在标题条上时保持显示，点按钮不会被收起打断。
            if (event.clientY <= BAR_HEIGHT) keep();
            else if (event.clientY > BAR_HEIGHT + 24) schedule();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("blur", schedule);
        return () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("blur", schedule);
            window.clearTimeout(hideTimer.current);
        };
    }, [bridge]);

    if (!bridge) return null;
    const title = projectTitle?.trim() || "无限画布";
    const toggle = () => {
        void bridge.toggleMaximize().then(setMaximized, () => undefined);
    };

    return (
        <div
            data-slot="desktop-title-bar"
            data-revealed={revealed ? "true" : undefined}
            className={`fixed inset-x-0 top-0 z-[120] flex select-none items-center justify-between bg-background/85 pl-3 pr-1 text-muted-foreground backdrop-blur-sm transition-opacity duration-150 ${revealed ? "opacity-100" : "pointer-events-none opacity-0"}`}
            style={{ height: BAR_HEIGHT, ...dragRegion }}
            onPointerMove={() => {
                window.clearTimeout(hideTimer.current);
                hideTimer.current = undefined;
            }}
        >
            <div className="flex min-w-0 flex-1 items-center gap-2 text-[11px] tracking-wide" onDoubleClick={toggle}>
                <span data-slot="desktop-title" className="truncate">{title}</span>
            </div>
            <div className="flex shrink-0 items-center" style={noDragRegion}>
                <button type="button" aria-label="最小化" title="最小化" className="flex h-6 w-9 items-center justify-center rounded transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" onClick={() => void bridge.minimize()}>
                    <Minus className="size-3.5" aria-hidden />
                </button>
                <button type="button" aria-label={maximized ? "还原" : "最大化"} title={maximized ? "还原" : "最大化"} className="flex h-6 w-9 items-center justify-center rounded transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" onClick={toggle}>
                    {maximized ? <Copy className="size-3" aria-hidden /> : <Square className="size-3" aria-hidden />}
                </button>
                <button type="button" aria-label="关闭" title="关闭" className="flex h-6 w-9 items-center justify-center rounded transition-colors hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" onClick={() => void bridge.close()}>
                    <X className="size-3.5" aria-hidden />
                </button>
            </div>
        </div>
    );
}
