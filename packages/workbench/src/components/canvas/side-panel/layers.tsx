import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import { ChevronDown, ChevronUp, Eye, EyeOff, FolderInput, GripVertical, Lock, LockOpen, MousePointer2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { nanoid } from "nanoid";
import type { PluginCanvasSideTab } from "@infinite-canvas/plugin-sdk";
import { canvasApply, canvasSelect } from "@infinite-canvas/plugin-sdk/builtin";
import { getPluginErrorMessage, PluginError } from "@infinite-canvas/shared/plugins";
import type { CanvasDocumentOp } from "@infinite-canvas/shared/canvas/ops/apply";
import { isNodeLocked, isNodeVisible, nodeLayer } from "@infinite-canvas/shared/canvas/ops/layers";
import type { CanvasLayer } from "@infinite-canvas/shared/canvas/schema/canvas";
import { cn } from "@infinite-canvas/plugin-sdk/ui/utils";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { canvasThemes, type CanvasTheme } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";

type LayerDrag = {
    id: string;
    startY: number;
    active: boolean;
    overId: string | null;
    after: boolean;
};

export function CanvasLayersTab({ ctx }: ComponentProps<PluginCanvasSideTab["Content"]>) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const canvas = useMemo(() => ctx.canvas(), [ctx]);
    const snapshot = useSyncExternalStore(canvas.subscribe, canvas.getSnapshot);
    const layers = snapshot.layers;
    const selectedNodeIds = snapshot.selection.nodeIds;
    const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
    const [menu, setMenu] = useState<{ layer: CanvasLayer; x: number; y: number } | null>(null);
    const [drag, setDrag] = useState<LayerDrag | null>(null);
    const layersRef = useRef(layers);
    layersRef.current = layers;
    const dragRef = useRef<LayerDrag | null>(null);
    const skipRenameRef = useRef(false);
    const suppressClickRef = useRef(false);
    const scrollRef = useRef<HTMLDivElement | null>(null);

    const updateDrag = (next: LayerDrag | null) => {
        dragRef.current = next;
        setDrag(next);
    };

    // 拖动排序：按住行首的把手拖动，超过 4px 才算拖动，松手按视觉顺序换算成 move_layer 的数组下标。
    useEffect(() => {
        if (!drag) return;
        const moveHandler = (event: PointerEvent) => {
            const current = dragRef.current;
            if (!current) return;
            if (!current.active && Math.abs(event.clientY - current.startY) < 4) return;
            const container = scrollRef.current;
            if (container) {
                const rect = container.getBoundingClientRect();
                if (event.clientY < rect.top + 28) container.scrollTop -= 12;
                else if (event.clientY > rect.bottom - 28) container.scrollTop += 12;
            }
            const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-layer-row]");
            const overId = row?.dataset.layerRow ?? null;
            const rect = row?.getBoundingClientRect();
            updateDrag({ ...current, active: true, overId, after: overId && rect ? event.clientY > rect.top + rect.height / 2 : false });
        };
        const finish = (cancel: boolean) => {
            const current = dragRef.current;
            updateDrag(null);
            if (!current?.active) return;
            suppressClickRef.current = true;
            if (cancel || !current.overId || current.overId === current.id) return;
            const ordered = [...layersRef.current].reverse().map((layer) => layer.id);
            const order = ordered.filter((id) => id !== current.id);
            const overIndex = order.indexOf(current.overId);
            if (overIndex < 0) return;
            order.splice(overIndex + (current.after ? 1 : 0), 0, current.id);
            const arrayIndex = ordered.length - 1 - order.indexOf(current.id);
            if (arrayIndex === layersRef.current.findIndex((layer) => layer.id === current.id)) return;
            run([{ type: "move_layer", id: current.id, index: arrayIndex }]);
        };
        const up = () => finish(false);
        const cancel = () => finish(true);
        const key = (event: KeyboardEvent) => {
            if (event.key === "Escape") finish(true);
        };
        window.addEventListener("pointermove", moveHandler);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", cancel);
        window.addEventListener("keydown", key);
        return () => {
            window.removeEventListener("pointermove", moveHandler);
            window.removeEventListener("pointerup", up);
            window.removeEventListener("pointercancel", cancel);
            window.removeEventListener("keydown", key);
        };
    }, [drag?.id]);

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

    // 右键菜单：点外部、滚动或 Esc 关闭；菜单自身阻止 pointerdown 冒泡。
    useEffect(() => {
        if (!menu) return;
        const close = () => setMenu(null);
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") setMenu(null);
        };
        window.addEventListener("pointerdown", close);
        window.addEventListener("keydown", onKey);
        window.addEventListener("scroll", close, true);
        return () => {
            window.removeEventListener("pointerdown", close);
            window.removeEventListener("keydown", onKey);
            window.removeEventListener("scroll", close, true);
        };
    }, [menu]);

    const report = (error: unknown) => {
        if (!ctx.signal.aborted && !(error instanceof PluginError && ["PLUGIN_INACTIVE", "PLUGIN_SCOPE_CLOSED", "PLUGIN_PROJECT_CHANGED"].includes(error.code))) toast.error(getPluginErrorMessage(error), workbenchMessageOptions.error);
    };

    const run = (ops: CanvasDocumentOp[]) => {
        if (ctx.signal.aborted) return;
        void ctx.commands.execute(canvasApply, { ops }, { scope: ctx.scope }).catch(report);
    };

    // 点图层行：选中该层里可见且未锁定的元素。
    const selectLayer = (layer: CanvasLayer) => {
        if (ctx.signal.aborted) return;
        const nodeIds = snapshot.nodes.filter((node) => nodeLayer(node, layers)?.id === layer.id && isNodeVisible(node, layers) && !isNodeLocked(node, layers)).map((node) => node.id);
        if (!nodeIds.length) return;
        void ctx.commands.execute(canvasSelect, { nodeIds, connectionId: null }, { scope: ctx.scope }).catch(report);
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

    const menuIndex = menu ? layers.findIndex((item) => item.id === menu.layer.id) : -1;

    return <div className="flex h-full flex-col">
        <div className="flex items-center gap-2 px-3 pb-2.5 pt-1">
            <span className="min-w-0 truncate text-xs font-medium opacity-60">图层</span>
            <span className="shrink-0 text-xs opacity-35">{layers.length}</span>
        </div>
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {rows.map(({ layer, index }, rowIndex) => {
                const isEditing = editing?.id === layer.id;
                const count = counts.get(layer.id) ?? 0;
                const dropTarget = Boolean(drag?.active && drag.overId === layer.id);
                const dragging = Boolean(drag?.active && drag.id === layer.id);
                return <div key={layer.id} data-layer-row={layer.id} data-drop={dropTarget ? (drag?.after ? "after" : "before") : undefined} onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    const target = event.target as HTMLElement;
                    if (target.closest("input") || target.closest('[aria-label="拖动排序图层"]')) return;
                    updateDrag({ id: layer.id, startY: event.clientY, active: false, overId: null, after: false });
                }} onClick={() => {
                    if (suppressClickRef.current) { suppressClickRef.current = false; return; }
                    selectLayer(layer);
                }} onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setMenu({ layer, x: event.clientX, y: event.clientY });
                }} className="group flex cursor-default items-center gap-1 rounded-lg py-1 pl-1 pr-1.5 transition hover:bg-black/5 dark:hover:bg-white/5" style={{
                    ...(layer.id === activeLayerId ? { background: theme.toolbar.activeBg } : undefined),
                    ...(dropTarget ? { boxShadow: drag?.after ? `inset 0 -2px 0 ${theme.toolbar.activeText}` : `inset 0 2px 0 ${theme.toolbar.activeText}` } : undefined),
                    ...(dragging ? { opacity: 0.45 } : undefined),
                }}>
                    <button type="button" aria-label="拖动排序图层" title="拖动排序图层" onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.preventDefault();
                        event.stopPropagation();
                        event.currentTarget.setPointerCapture(event.pointerId);
                        updateDrag({ id: layer.id, startY: event.clientY, active: false, overId: null, after: false });
                    }} className="grid size-5 shrink-0 cursor-grab place-items-center rounded-md opacity-35 transition hover:bg-black/10 hover:opacity-100 active:cursor-grabbing dark:hover:bg-white/10">
                        <GripVertical className="size-3.5" />
                    </button>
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
        {menu ? <div
            className="fixed z-[80] w-44 overflow-hidden rounded-xl border p-1 shadow-xl"
            style={{ left: Math.min(menu.x, window.innerWidth - 192), top: Math.min(menu.y, window.innerHeight - 250), background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onPointerDown={(event) => event.stopPropagation()}
            onContextMenu={(event) => event.preventDefault()}
        >
            <MenuItem icon={<Pencil className="size-3.5" />} label="重命名" onClick={() => { setEditing({ id: menu.layer.id, name: menu.layer.name }); setMenu(null); }} theme={theme} />
            <MenuItem icon={menu.layer.visible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} label={menu.layer.visible ? "隐藏图层" : "显示图层"} onClick={() => { run([{ type: "update_layer", id: menu.layer.id, patch: { visible: !menu.layer.visible } }]); setMenu(null); }} theme={theme} />
            <MenuItem icon={menu.layer.locked ? <LockOpen className="size-3.5" /> : <Lock className="size-3.5" />} label={menu.layer.locked ? "解锁图层" : "锁定图层"} onClick={() => { run([{ type: "update_layer", id: menu.layer.id, patch: { locked: !menu.layer.locked } }]); setMenu(null); }} theme={theme} />
            <MenuItem icon={<MousePointer2 className="size-3.5" />} label="选中本层全部元素" onClick={() => { selectLayer(menu.layer); setMenu(null); }} theme={theme} />
            <MenuItem icon={<ChevronUp className="size-3.5" />} label="上移一层" disabled={menuIndex === layers.length - 1} onClick={() => { move(menu.layer, menuIndex, 1); setMenu(null); }} theme={theme} />
            <MenuItem icon={<ChevronDown className="size-3.5" />} label="下移一层" disabled={menuIndex <= 0} onClick={() => { move(menu.layer, menuIndex, -1); setMenu(null); }} theme={theme} />
            <div className="my-1 h-px" style={{ background: theme.toolbar.border }} />
            <MenuItem icon={<Trash2 className="size-3.5" />} label="删除图层" disabled={layers.length < 2} danger onClick={() => { run([{ type: "delete_layer", id: menu.layer.id }]); setMenu(null); }} theme={theme} />
        </div> : null}
    </div>;
}

function MenuItem({ icon, label, onClick, theme, disabled, danger }: { icon: React.ReactNode; label: string; onClick: () => void; theme: CanvasTheme; disabled?: boolean; danger?: boolean }) {
    return <button type="button" onClick={onClick} disabled={disabled} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition hover:bg-black/5 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-white/10", danger && "hover:bg-red-500/10")} style={{ color: danger ? "#ef4444" : theme.node.text }}>{icon}<span className="min-w-0 flex-1 truncate">{label}</span></button>;
}

function IconButton({ children, label, onClick, theme, disabled, danger, active, compact }: { children: React.ReactNode; label: string; onClick: () => void; theme: CanvasTheme; disabled?: boolean; danger?: boolean; active?: boolean; compact?: boolean }) {
    return <button type="button" onClick={(event) => { event.stopPropagation(); onClick(); }} disabled={disabled} aria-label={label} title={label} className={cn("grid shrink-0 place-items-center rounded-md transition hover:bg-black/10 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-white/10", compact ? "size-4" : "size-6", active ? "opacity-100" : "opacity-55 hover:opacity-100")} style={active ? { color: theme.node.text } : danger ? { color: "#ef4444" } : undefined}>{children}</button>;
}
