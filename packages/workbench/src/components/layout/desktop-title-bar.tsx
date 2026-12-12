import type { CSSProperties } from "react";
import { shellBridge } from "@workbench/lib/desktop-bridge";

const dragRegion = { WebkitAppRegion: "drag" } as unknown as CSSProperties;

/**
 * 桌面版的窗口拖动条：最小化/最大化/关闭由主进程的原生标题栏覆盖层绘制，
 * 指针靠近顶部才出现，所以这里只留一条可拖动的空白。
 */
export function DesktopTitleBar() {
    if (!shellBridge()?.titleBar) return null;
    return <div data-slot="desktop-title-bar" className="h-8 shrink-0 select-none" style={dragRegion} />;
}
