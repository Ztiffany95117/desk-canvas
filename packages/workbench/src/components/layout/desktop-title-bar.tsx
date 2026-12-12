import { useEffect, useState, type CSSProperties } from "react";
import { Copy, Minus, Square, X } from "lucide-react";
import { windowBridge } from "@workbench/lib/desktop-bridge";

const dragRegion = { WebkitAppRegion: "drag" } as unknown as CSSProperties;
const noDragRegion = { WebkitAppRegion: "no-drag" } as unknown as CSSProperties;

const buttonClass = "flex h-6 w-9 items-center justify-center rounded transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

/** 打包版自绘标题栏：一行可拖动条，窗口按钮平时隐藏，指针移到顶部才出现。 */
export function DesktopTitleBar() {
    const bridge = windowBridge();
    const [maximized, setMaximized] = useState(false);

    useEffect(() => {
        if (!bridge) return;
        void bridge.isMaximized().then(setMaximized).catch(() => undefined);
    }, [bridge]);

    if (!bridge) return null;

    const toggle = () => { void bridge.toggleMaximize().then(setMaximized).catch(() => undefined); };

    return <div data-slot="desktop-title-bar" className="group relative z-[80] flex h-7 shrink-0 select-none items-center justify-between bg-background pl-3 pr-1 text-[11px] text-muted-foreground"
        style={dragRegion} onDoubleClick={toggle}>
        <span className="pointer-events-none truncate tracking-wide">无限画布</span>
        <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100" style={noDragRegion}>
            <button type="button" title="最小化" aria-label="最小化" className={buttonClass} onClick={() => { void bridge.minimize().catch(() => undefined); }}><Minus className="size-3.5" /></button>
            <button type="button" title={maximized ? "还原" : "最大化"} aria-label={maximized ? "还原" : "最大化"} className={buttonClass} onClick={toggle}>{maximized ? <Copy className="size-3" /> : <Square className="size-3" />}</button>
            <button type="button" title="关闭" aria-label="关闭" className={`${buttonClass} hover:bg-destructive hover:text-destructive-foreground`} onClick={() => { void bridge.close().catch(() => undefined); }}><X className="size-3.5" /></button>
        </div>
    </div>;
}
