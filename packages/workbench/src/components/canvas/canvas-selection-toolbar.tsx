import { useLayoutEffect, useRef, useState } from "react";
import { Images, LayoutGrid, Puzzle } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import type { PluginMenuItem } from "@infinite-canvas/plugin-sdk";

import { nodeBounds } from "@infinite-canvas/shared/canvas/ops/groups";
import { usePluginMenu } from "@workbench/hooks/use-plugin-menu";
import { CanvasNodeType, type CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { ViewportTransform } from "@workbench/types/canvas";

const SELECTION_PAD = 14;

export function CanvasSelectionToolbar({ nodes, viewport, size, showToolbar, onCompare, onArrange }: { nodes: CanvasNodeData[]; viewport: ViewportTransform; size: { width: number; height: number }; showToolbar: boolean; onCompare?: (nodeIds: string[]) => void; onArrange?: (nodeIds: string[]) => void }) {
    const { items, theme, execute, renderItemContent } = usePluginMenu({ location: "canvas.selectionToolbar", nodeIds: nodes.map((node) => node.id) }, []);
    const toolbar = useRef<HTMLDivElement>(null);
    const [toolbarWidth, setToolbarWidth] = useState(0);
    const imageIds = nodes.filter((node) => node.type === CanvasNodeType.Image).map((node) => node.id);
    const showCompare = Boolean(onCompare) && imageIds.length >= 2;
    const showArrange = Boolean(onArrange) && nodes.length >= 2;
    const showActions = showToolbar && (items.length > 0 || showCompare || showArrange);

    // 量出工具条真实宽度：它随插件菜单项数量变化，硬编码会导致贴边时被裁掉。
    useLayoutEffect(() => {
        if (!showActions) return;
        const width = toolbar.current?.offsetWidth ?? 0;
        setToolbarWidth((current) => current === width ? current : width);
    }, [items, showActions, showCompare, showArrange]);

    if (nodes.length < 2) return null;

    const bounds = nodeBounds(nodes);
    const left = viewport.x + bounds.left * viewport.k - SELECTION_PAD;
    const top = viewport.y + bounds.top * viewport.k - SELECTION_PAD;
    const width = (bounds.right - bounds.left) * viewport.k + SELECTION_PAD * 2;
    const height = (bounds.bottom - bounds.top) * viewport.k + SELECTION_PAD * 2;
    // 选区贴顶时工具条改放下方，并夹在画布可视区域内，避免盖住被选中的内容或被裁掉。
    const half = Math.max(toolbarWidth, 120) / 2 + 12;
    const center = left + width / 2;
    const toolbarLeft = Math.min(Math.max(center, half), Math.max(size.width - half, half));
    const placeAbove = top > 96;
    const toolbarTop = placeAbove ? top - 10 : top + height + 10;

    return (
        <>
            <svg className="pointer-events-none absolute z-[65] overflow-visible" style={{ left, top, width, height }}>
                <rect
                    x={1}
                    y={1}
                    width={Math.max(width - 2, 0)}
                    height={Math.max(height - 2, 0)}
                    rx={16}
                    ry={16}
                    fill={theme.canvas.selectionFill}
                    stroke={theme.canvas.selectionStroke}
                    strokeOpacity={0.55}
                    strokeWidth={1.5}
                    strokeDasharray="7 5"
                    strokeLinecap="round"
                />
            </svg>
            {showActions ? (
                <div
                    ref={toolbar}
                    className="absolute z-[70] flex h-12 items-center overflow-visible rounded-[18px] border text-[15px] shadow-[0_8px_28px_rgba(15,23,42,.12)]"
                    style={{ left: toolbarLeft, top: toolbarTop, transform: placeAbove ? "translate(-50%, -100%)" : "translate(-50%, 0)", background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.item }}
                    onMouseDown={(event) => event.stopPropagation()}
                    onPointerDown={(event) => event.stopPropagation()}
                >
                    <TooltipProvider delayDuration={200} skipDelayDuration={0}>{showArrange ? <SelectionAction item={{ id: "builtin:arrange", type: "action", title: "整理", tooltip: "按网格整理选中的内容", icon: <LayoutGrid className="size-4" />, run: () => undefined }} onClick={() => onArrange?.(nodes.map((node) => node.id))} /> : null}{showCompare ? <SelectionAction item={{ id: "builtin:compare", type: "action", title: "对比", tooltip: "对比选中的图片", icon: <Images className="size-4" />, run: () => undefined }} onClick={() => onCompare?.(imageIds)} /> : null}{items.map((item) => item.type === "separator"
                        ? <div key={item.id} role="separator" className="mx-1 h-5 border-l" style={{ borderColor: theme.toolbar.border }} />
                        : item.type === "content" ? <div key={item.id} className="inline-flex min-w-0 items-center" data-canvas-content={item.id}>{renderItemContent(item)}</div>
                        : <SelectionAction key={item.id} item={item} onClick={() => execute(item)} />)}</TooltipProvider>
                </div>
            ) : null}
        </>
    );
}

function SelectionAction({ item, onClick }: { item: Extract<PluginMenuItem, { type: "action" }>; onClick: () => void }) {
    const label = item.tooltip ?? item.title;
    const button = <button type="button" className="group relative flex h-12 items-center whitespace-nowrap px-1.5 disabled:pointer-events-none disabled:opacity-40" onClick={onClick} disabled={item.disabled} aria-label={label} aria-pressed={item.active} data-canvas-action={item.id} style={{ color: item.danger ? "var(--destructive)" : undefined }}>
        <span className="flex h-9 items-center gap-2 rounded-lg px-2.5 transition group-hover:bg-black/5 group-aria-pressed:bg-black/5 dark:group-hover:bg-white/10 dark:group-aria-pressed:bg-white/10 [&>svg]:size-4">
            {item.icon ?? <Puzzle className="size-4" />}
            {item.showLabel !== false ? <span>{item.title}</span> : null}
        </span>
    </button>;
    return (
        <Tooltip>
            <TooltipTrigger asChild data-canvas-no-zoom>
                {item.disabled ? <span role="button" tabIndex={0} aria-disabled aria-label={label} aria-pressed={item.active} className="inline-flex cursor-not-allowed rounded-lg">{button}</span> : button}
            </TooltipTrigger>
            <TooltipContent side="top" className="z-[1100] text-[13px] font-medium" data-canvas-no-zoom>{label}</TooltipContent>
        </Tooltip>
    );
}
