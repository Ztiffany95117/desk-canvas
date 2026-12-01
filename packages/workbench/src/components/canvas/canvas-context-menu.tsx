import { useEffect } from "react";
import type { PluginMenuTarget } from "@infinite-canvas/plugin-sdk";

import { CanvasMenuContent } from "./canvas-menu-content";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { resolvePluginMenu } from "@workbench/lib/plugins/menus";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import type { ContextMenuState } from "@workbench/types/canvas";

function menuTarget(menu: ContextMenuState): PluginMenuTarget {
    if (menu.type === "node") return { location: "canvas.nodeContext", position: { x: menu.x, y: menu.y }, nodeId: menu.nodeId };
    if (menu.type === "connection") return { location: "canvas.connectionContext", position: { x: menu.x, y: menu.y }, connectionId: menu.connectionId };
    return { location: "canvas.emptyContext", position: { x: menu.worldX, y: menu.worldY } };
}

export function CanvasNodeContextMenu({ menu, onClose }: { menu: ContextMenuState; onClose: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const target = menuTarget(menu);

    useEffect(() => {
        // 菜单及其 React Portal 的 pointerdown 在下方容器停止传播，其余点击关闭菜单。
        window.addEventListener("pointerdown", onClose);
        return () => window.removeEventListener("pointerdown", onClose);
    }, [onClose]);

    // 空白画布右键：没有插件贡献时不弹空菜单，保持原本的「右键无反应」。
    if (menu.type === "canvas" && resolvePluginMenu(target, []).items.length === 0) return null;

    return (
        <div
            className="fixed z-[80] min-w-44 overflow-hidden rounded-xl border p-1 shadow-2xl"
            data-canvas-no-zoom
            style={{ left: menu.x, top: menu.y, background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onPointerDown={(event) => event.stopPropagation()}
        >
            <CanvasMenuContent target={target} items={[]} onClose={onClose} />
        </div>
    );
}
