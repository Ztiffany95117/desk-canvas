import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";

const GAP = 24;
const BAND_GAP = 48;
const CLUSTER = 60;
const BAND_COLUMNS = 4;

export type ArrangeMode = "grid" | "type" | "column" | "row";

type ArrangeNode = {
    readonly id: string;
    readonly type: string;
    readonly position: { readonly x: number; readonly y: number };
    readonly width: number;
    readonly height: number;
    readonly metadata?: unknown;
};

const BANDS: readonly (readonly string[])[] = [
    ["workdesk:folder"],
    ["image"],
    ["video"],
    ["audio"],
    ["text"],
    [CanvasNodeType.Group],
];

/**
 * 整理选中的顶层单元。
 *
 * - grid：按 y/x 排序后铺成等宽格网（列数随数量自适应）。
 * - type：按文件夹 → 图片 → 视频 → 音频 → 文本 → 组 → 其他分带，每带最多 4 列。
 * - column：把“大致成列”的卡片按列对齐，列宽取该列最宽卡片，列内从上往下排。
 * - row：把“大致成行”的卡片按行对齐，行高取该行最高卡片，行内从左往右排。
 *
 * 组节点在选区内时只移动组节点（成员会跟随），整体以原选区左上角为锚点。
 */
export function arrangeNodes(nodes: readonly ArrangeNode[], mode: ArrangeMode = "grid"): { id: string; x: number; y: number }[] {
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

    const left = Math.min(...units.map((node) => node.position.x));
    const top = Math.min(...units.map((node) => node.position.y));

    if (mode === "type") return arrangeByType(units, left, top);
    if (mode === "column") return arrangeByColumn(units, left, top);
    if (mode === "row") return arrangeByRow(units, left, top);

    const sorted = [...units].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    const cellWidth = Math.max(...sorted.map((node) => node.width));
    const cellHeight = Math.max(...sorted.map((node) => node.height));
    const columns = Math.min(6, Math.max(1, Math.ceil(Math.sqrt(sorted.length))));

    return sorted.map((node, index) => ({
        id: node.id,
        x: left + (index % columns) * (cellWidth + GAP),
        y: top + Math.floor(index / columns) * (cellHeight + GAP),
    }));
}

function bandOf(node: ArrangeNode): number {
    for (let index = 0; index < BANDS.length; index += 1) {
        if (BANDS[index].includes(node.type)) return index;
    }
    return BANDS.length;
}

function arrangeByType(units: readonly ArrangeNode[], left: number, top: number) {
    const bands = new Map<number, ArrangeNode[]>();
    for (const node of units) {
        const band = bandOf(node);
        const list = bands.get(band) ?? [];
        list.push(node);
        bands.set(band, list);
    }
    const positions: { id: string; x: number; y: number }[] = [];
    let cursorY = top;
    for (const band of [...bands.keys()].sort((a, b) => a - b)) {
        const items = [...bands.get(band)!].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
        const columns = Math.min(BAND_COLUMNS, items.length);
        const cellWidth = Math.max(...items.map((node) => node.width));
        const cellHeight = Math.max(...items.map((node) => node.height));
        items.forEach((node, index) => {
            positions.push({
                id: node.id,
                x: left + (index % columns) * (cellWidth + GAP),
                y: cursorY + Math.floor(index / columns) * (cellHeight + GAP),
            });
        });
        cursorY += Math.ceil(items.length / columns) * cellHeight + (Math.ceil(items.length / columns) - 1) * GAP + BAND_GAP;
    }
    return positions;
}

function arrangeByColumn(units: readonly ArrangeNode[], left: number, top: number) {
    const sorted = [...units].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);
    const columns: { anchor: number; nodes: ArrangeNode[] }[] = [];
    for (const node of sorted) {
        const current = columns[columns.length - 1];
        if (current && node.position.x - current.anchor < CLUSTER) {
            current.nodes.push(node);
        } else {
            columns.push({ anchor: node.position.x, nodes: [node] });
        }
    }
    const positions: { id: string; x: number; y: number }[] = [];
    let cursorX = left;
    for (const column of columns) {
        const width = Math.max(...column.nodes.map((node) => node.width));
        let cursorY = top;
        for (const node of [...column.nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)) {
            positions.push({ id: node.id, x: cursorX + (width - node.width) / 2, y: cursorY });
            cursorY += node.height + GAP;
        }
        cursorX += width + GAP;
    }
    return positions;
}

function arrangeByRow(units: readonly ArrangeNode[], left: number, top: number) {
    const sorted = [...units].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    const rows: { anchor: number; nodes: ArrangeNode[] }[] = [];
    for (const node of sorted) {
        const current = rows[rows.length - 1];
        if (current && node.position.y - current.anchor < CLUSTER) {
            current.nodes.push(node);
        } else {
            rows.push({ anchor: node.position.y, nodes: [node] });
        }
    }
    const positions: { id: string; x: number; y: number }[] = [];
    let cursorY = top;
    for (const row of rows) {
        const height = Math.max(...row.nodes.map((node) => node.height));
        let cursorX = left;
        for (const node of [...row.nodes].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)) {
            positions.push({ id: node.id, x: cursorX, y: cursorY + (height - node.height) / 2 });
            cursorX += node.width + GAP;
        }
        cursorY += height + GAP;
    }
    return positions;
}
