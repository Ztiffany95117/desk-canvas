import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";

const GAP = 24;

type ArrangeNode = {
    readonly id: string;
    readonly type: string;
    readonly position: { readonly x: number; readonly y: number };
    readonly width: number;
    readonly height: number;
    readonly metadata?: unknown;
};

/**
 * 把选中的顶层单元排成网格：组节点在选区内时只移动组节点（成员会跟随），
 * 整体以原选区左上角为锚点，列数随数量自适应。
 */
export function arrangeNodes(nodes: readonly ArrangeNode[]): { id: string; x: number; y: number }[] {
    if (nodes.length < 2) return [];
    const selected = new Set(nodes.map((node) => node.id));
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const units = nodes.filter((node) => {
        const groupId = (node.metadata as { groupId?: string } | undefined)?.groupId;
        if (!groupId || !selected.has(groupId)) return true;
        const group = byId.get(groupId);
        return !group || group.type !== CanvasNodeType.Group;
    });
    if (units.length < 2) return [];

    const sorted = [...units].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    const left = Math.min(...sorted.map((node) => node.position.x));
    const top = Math.min(...sorted.map((node) => node.position.y));
    const cellWidth = Math.max(...sorted.map((node) => node.width));
    const cellHeight = Math.max(...sorted.map((node) => node.height));
    const columns = Math.min(6, Math.max(1, Math.ceil(Math.sqrt(sorted.length))));

    return sorted.map((node, index) => ({
        id: node.id,
        x: left + (index % columns) * (cellWidth + GAP),
        y: top + Math.floor(index / columns) * (cellHeight + GAP),
    }));
}
