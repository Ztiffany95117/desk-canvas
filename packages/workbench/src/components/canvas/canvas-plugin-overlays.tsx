import { canvasOverlays } from "@infinite-canvas/plugin-sdk/builtin";
import type { CanvasOverlayView, CanvasSession } from "@infinite-canvas/plugin-sdk";
import type { ScopeBinding } from "@infinite-canvas/plugin-sdk/runtime";
import { PluginBoundary } from "@workbench/components/plugins/plugin-contributions";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { canvasBinding, getPluginContributions } from "@workbench/lib/plugins/runtime";
import { usePluginStore } from "@workbench/stores/use-plugin-store";
import { useThemeStore } from "@workbench/stores/use-theme-store";

/** 插件批注等世界坐标浮层；容器不接收指针事件，交互由各浮层自己开启。 */
export function CanvasPluginOverlays({ session }: { session: CanvasSession }) {
    usePluginStore((state) => state.revision);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const binding: ScopeBinding = { ...canvasBinding(session), kind: "view", viewId: `canvas-overlays:${session.projectId}` };
    const items = getPluginContributions(canvasOverlays, binding);
    if (items.length === 0) return null;
    const view: CanvasOverlayView = { theme, getZoom: () => session.getSnapshot().viewport.k };
    // z-index 让批注等浮层盖在节点之上；框选层（z-100）仍在它上面。
    return <div className="absolute left-0 top-0" style={{ width: 0, height: 0, pointerEvents: "none", zIndex: 60 }}>
        {items.map(({ ctx, item, entry }) => {
            const Content = item.Content;
            return <PluginBoundary key={entry.id} pluginId={ctx.id} contributionId={`${entry.point}/${entry.id}`} callbackName="Content" resetKey={ctx}>
                <Content ctx={ctx} view={view} />
            </PluginBoundary>;
        })}
    </div>;
}
