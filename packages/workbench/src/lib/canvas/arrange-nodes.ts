import { CanvasNodeType } from "@infinite-canvas/shared/canvas/schema/canvas";

const GAP = 24;
const BAND_GAP = 48;
const CLUSTER = 60;
const BAND_COLUMNS = 4;
const FOLDER_WIDTH = 250;
const FOLDER_HEIGHT = 230;
const IMAGE_WIDTH = 140;
const IMAGE_MAX_HEIGHT = 220;

export type ArrangeMode = "grid" | "type" | "column" | "row";

export type ArrangeItem = {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly width?: number;
    readonly height?: number;
    /** 文件夹卡片要顺带恢复成收起状态。 */
    readonly folder?: boolean;
};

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
 * 整理选中的顶层单元，并顺带把卡片恢复成统一尺寸。
 *
 * - grid：按 y/x 排序后铺成等宽格网（列数随数量自适应）。
 * - type：按文件夹 → 图片 → 视频 → 音频 → 文本 → 组 → 其他分带，每带最多 4 列。
 * - column：把“大致成列”的卡片按列对齐，列宽取该列最宽卡片，列内从上往下排。
 * - row：把“大致成行”的卡片按行对齐，行高取该行最高卡片，行内从左往右排。
 *
 * 文件夹卡片恢复成默认 250×230（并收起），图片等比缩到 160 宽、最高 220，其它类型保持原尺寸。
 * 组节点在选区内时只移动组节点（成员会跟随），整体以原选区左上角为锚点。
 */
export function arrangeNodes(nodes: readonly ArrangeNode[], mode: ArrangeMode = "grid"): ArrangeItem[] {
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
    const cellWidth = Math.max(...sorted.map((node) => sizeOf(node).width));
    const cellHeight = Math.max(...sorted.map((node) => sizeOf(node).height));
    const columns = Math.min(6, Math.max(1, Math.ceil(Math.sqrt(sorted.length))));

    return sorted.map((node, index) => ({
        id: node.id,
        x: left + (index % columns) * (cellWidth + GAP),
        y: top + Math.floor(index / columns) * (cellHeight + GAP),
        ...targetSize(node),
    }));
}

/**
 * 整理后的目标尺寸：文件夹卡片恢复默认大小，图片等比缩小到统一宽度，其它类型不动。
 */
function targetSize(node: ArrangeNode): { width?: number; height?: number; folder?: boolean } {
    if (node.type === "workdesk:folder") return { width: FOLDER_WIDTH, height: FOLDER_HEIGHT, folder: true };
    if (node.type !== CanvasNodeType.Image) return {};
    const ratio = node.width > 0 && node.height > 0 ? node.height / node.width : 0.75;
    let width = IMAGE_WIDTH;
    let height = Math.round(width * ratio);
    if (height > IMAGE_MAX_HEIGHT) {
        height = IMAGE_MAX_HEIGHT;
        width = Math.round(height / ratio);
    }
    return { width, height };
}

/** 排布时用整理后的尺寸计算位置，避免先摆好再缩放导致重叠。 */
function sizeOf(node: ArrangeNode) {
    const target = targetSize(node);
    return { width: target.width ?? node.width, height: target.height ?? node.height };
}

function bandOf(node: ArrangeNode): number {
    for (let index = 0; index < BANDS.length; index += 1) {
        if (BANDS[index].includes(node.type)) return index;
    }
    return BANDS.length;
}

function arrangeByType(units: readonly ArrangeNode[], left: number, top: number): ArrangeItem[] {
    const bands = new Map<number, ArrangeNode[]>();
    for (const node of units) {
        const band = bandOf(node);
        const list = bands.get(band) ?? [];
        list.push(node);
        bands.set(band, list);
    }
    const items: ArrangeItem[] = [];
    let cursorY = top;
    for (const band of [...bands.keys()].sort((a, b) => a - b)) {
        const group = [...bands.get(band)!].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
        const columns = Math.min(BAND_COLUMNS, group.length);
        const cellWidth = Math.max(...group.map((node) => sizeOf(node).width));
        const cellHeight = Math.max(...group.map((node) => sizeOf(node).height));
        group.forEach((node, index) => {
            items.push({
                id: node.id,
                x: left + (index % columns) * (cellWidth + GAP),
                y: cursorY + Math.floor(index / columns) * (cellHeight + GAP),
                ...targetSize(node),
            });
        });
        const rows = Math.ceil(group.length / columns);
        cursorY += rows * cellHeight + (rows - 1) * GAP + BAND_GAP;
    }
    return items;
}

function arrangeByColumn(units: readonly ArrangeNode[], left: number, top: number): ArrangeItem[] {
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
    const items: ArrangeItem[] = [];
    let cursorX = left;
    for (const column of columns) {
        const width = Math.max(...column.nodes.map((node) => sizeOf(node).width));
        let cursorY = top;
        for (const node of [...column.nodes].sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)) {
            const size = sizeOf(node);
            items.push({ id: node.id, x: cursorX + (width - size.width) / 2, y: cursorY, ...targetSize(node) });
            cursorY += size.height + GAP;
        }
        cursorX += width + GAP;
    }
    return items;
}

function arrangeByRow(units: readonly ArrangeNode[], left: number, top: number): ArrangeItem[] {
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
    const items: ArrangeItem[] = [];
    let cursorY = top;
    for (const row of rows) {
        const height = Math.max(...row.nodes.map((node) => sizeOf(node).height));
        let cursorX = left;
        for (const node of [...row.nodes].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)) {
            const size = sizeOf(node);
            items.push({ id: node.id, x: cursorX, y: cursorY + (height - size.height) / 2, ...targetSize(node) });
            cursorX += size.width + GAP;
        }
        cursorY += height + GAP;
    }
    return items;
}
