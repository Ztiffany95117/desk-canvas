import { useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { ChevronDown, ChevronUp, Eye, EyeOff, FolderInput, Lock, LockOpen, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { nanoid } from "nanoid";
import type { PluginCanvasSideTab } from "@infinite-canvas/plugin-sdk";
import { canvasApply } from "@infinite-canvas/plugin-sdk/builtin";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";
import type { CanvasDocumentOp } from "@infinite-canvas/shared/canvas/ops/apply";
import type { CanvasLayer } from "@infinite-canvas/shared/canvas/schema/canvas";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { canvasThemes, type CanvasTheme } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";

export function CanvasLayersTab({ ctx }: ComponentProps<PluginCanvasSideTab["Content"]>) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const canvas = useMemo(() => ctx.canvas(), [ctx]);
    const snapshot = useSyncExternalStore(canvas.subscribe, canvas.getSnapshot);
    const layers = snapshot.layers;
    const selectedNodeIds = snapshot.selection.nodeIds;
    const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
    const skipRenameRef = useRef(false);

    const counts = useMemo(() => {
        const value = new Map<string, number>();
        for (const node of snapshot.nodes) {
            const layerId = node.layerId && layers.some((layer) => layer.id === node.layerId) ? node.layerId : layers[0]?.id;
            if (layerId) value.set(layerId, (value.get(layerId) ?? 0) + 1);
        }
        return value;
    }, [layers, snapshot.nodes]);

    const activeLayerId = useMemo(() => {
        const node = snapshot.nodes.find((item) => item.id === selectedNodeIds[0]);
        return node?.layerId && layers.some((layer) => layer.id === node.layerId) ? node.layerId : layers[0]?.id;
    }, [layers, selectedNodeIds, snapshot.nodes]);

    const run = (ops: CanvasDocumentOp[]) => {
        if (ctx.signal.aborted) return;
        void ctx.commands.execute(canvasApply, { ops }, { scope: ctx.scope }).catch((error) => {
            if (!ctx.signal.aborted && !(error instanceof PluginError && ["PLUGIN_INACTIVE", "PLUGIN_SCOPE_CLOSED", "PLUGIN_PROJECT_CHANGED"].includes(error.code))) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
        });
    };

    const rename = (layer: CanvasLayer) => {
        if (skipRenameRef.current) { skipRenameRef.current = false; return; }
        const name = editing?.name.trim();
        setEditing(null);
        if (!name || name === layers.find((item) => item.id === layer.id)?.name) return;
        run([{ type: "update_layer", id: layer.id, patch: { name } }]);
    };

    const createLayer = () => {
        let index = layers.length + 1;
        while (layers.some((layer) => layer.name === `图层 ${index}`)) index += 1;
        run([{ type: "add_layer", layer: { id: nanoid(), name: `图层 ${index}`, visible: true, locked: false } }]);
    };

    const move = (layer: CanvasLayer, from: number, step: number) => {
        run([{ type: "move_layer", id: layer.id, index: from + step }]);
    };

    // 图层数组从下到上存储，面板按从上到下的视觉顺序展示。
    const rows = useMemo(() => layers.map((layer, index) => ({ layer, index })).reverse(), [layers]);

    return <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 px-3 pb-2.5 pt-1">
            <span className="min-w-0 truncate text-xs font-medium opacity-60">图层</span>
            <span className="shrink-0 text-xs opacity-35">{layers.length}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {rows.map(({ layer, index }, rowIndex) => {
                const isEditing = editing?.id === layer.id;
                const count = counts.get(layer.id) ?? 0;
                return <div key={layer.id} className="group flex items-center gap-1 rounded-lg py-1 pl-1 pr-1.5 transition hover:bg-black/5 dark:hover:bg-white/5" style={layer.id === activeLayerId ? { background: theme.toolbar.activeBg } : undefined}>
                    <button type="button" className="min-w-0 flex-1 rounded-md px-1.5 py-1 text-left" title="双击重命名" onDoubleClick={() => setEditing({ id: layer.id, name: layer.name })}>
                        {isEditing ? <input autoFocus value={editing.name} onChange={(event) => setEditing({ id: layer.id, name: event.target.value })} onBlur={() => rename(layer)} onKeyDown={(event) => {
                            if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
                            else if (event.key === "Escape") { event.preventDefault(); skipRenameRef.current = true; setEditing(null); }
                        }} onClick={(event) => event.stopPropagation()} className="w-full rounded-md border-0 bg-transparent px-1 py-0.5 text-sm outline-none" style={{ color: theme.node.text }} /> : <span className="block truncate text-sm font-medium leading-snug">{layer.name}</span>}
                        <span className={cn("mt-0.5 block truncate text-xs leading-snug", layer.visible ? "opacity-45" : "opacity-30")}>{count ? `${count} 个元素` : "空白"}{layer.locked ? " · 已锁定" : ""}</span>
                    </button>
                    <IconButton active={!layer.visible} label={layer.visible ? "隐藏图层" : "显示图层"} onClick={() => run([{ type: "update_layer", id: layer.id, patch: { visible: !layer.visible } }])} theme={theme}>
                        {layer.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                    </IconButton>
                    <IconButton active={layer.locked} label={layer.locked ? "解锁图层" : "锁定图层"} onClick={() => run([{ type: "update_layer", id: layer.id, patch: { locked: !layer.locked } }])} theme={theme}>
                        {layer.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                    </IconButton>
                    <IconButton disabled={!selectedNodeIds.length} label="将选中元素移入此层" onClick={() => run([{ type: "set_node_layer", ids: [...selectedNodeIds], layerId: layer.id }])} theme={theme}>
                        <FolderInput className="size-3.5" />
                    </IconButton>
                    <div className="flex shrink-0 flex-col">
                        <IconButton disabled={rowIndex === 0} label="上移图层" onClick={() => move(layer, index, 1)} theme={theme} compact><ChevronUp className="size-3" /></IconButton>
                        <IconButton disabled={rowIndex === rows.length - 1} label="下移图层" onClick={() => move(layer, index, -1)} theme={theme} compact><ChevronDown className="size-3" /></IconButton>
                    </div>
                    <IconButton disabled={layers.length < 2} label="删除图层" danger onClick={() => run([{ type: "delete_layer", id: layer.id }])} theme={theme}>
                        <Trash2 className="size-3.5" />
                    </IconButton>
                </div>;
            })}
        </div>
        <div className="border-t px-3 py-2.5" style={{ borderColor: theme.toolbar.border }}>
            <button type="button" onClick={createLayer} className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition hover:bg-black/5 dark:hover:bg-white/10" style={{ color: theme.node.text }}><Plus className="size-3.5" />新建图层</button>
        </div>
    </div>;
}

function IconButton({ children, label, onClick, theme, disabled, danger, active, compact }: { children: React.ReactNode; label: string; onClick: () => void; theme: CanvasTheme; disabled?: boolean; danger?: boolean; active?: boolean; compact?: boolean }) {
    return <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={cn("grid shrink-0 place-items-center rounded-md transition hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-white/10", compact ? "size-4" : "size-6", active ? "opacity-100" : "opacity-55 hover:opacity-100")} style={active ? { color: theme.node.text } : danger ? { color: "#ef4444" } : undefined}>{children}</button>;
}
