import type { CanvasConnection, CanvasLayer, CanvasNodeData } from "../schema/canvas.js";

type LayerNode = { layerId?: string };

/** 未标层的历史节点归入第一层，图层数组本身按从下到上排列。 */
export function nodeLayer(node: LayerNode, layers: readonly CanvasLayer[]): CanvasLayer | undefined {
    return layers.find((layer) => layer.id === node.layerId) ?? layers[0];
}

export function isNodeVisible(node: LayerNode, layers: readonly CanvasLayer[]): boolean {
    return nodeLayer(node, layers)?.visible !== false;
}

export function isNodeLocked(node: LayerNode, layers: readonly CanvasLayer[]): boolean {
    return nodeLayer(node, layers)?.locked === true;
}

export function sortNodesByLayer<T extends LayerNode>(nodes: readonly T[], layers: readonly CanvasLayer[]): T[] {
    if (!layers.length) return [...nodes];
    const order = new Map(layers.map((layer, index) => [layer.id, index]));
    return [...nodes].sort((left, right) => (order.get(nodeLayer(left, layers)?.id ?? "") ?? 0) - (order.get(nodeLayer(right, layers)?.id ?? "") ?? 0));
}

export function visibleCanvasContent(nodes: CanvasNodeData[], connections: CanvasConnection[], layers: readonly CanvasLayer[]) {
    if (!layers.some((layer) => !layer.visible)) return { nodes, connections };
    const visible = new Set(nodes.filter((node) => isNodeVisible(node, layers)).map((node) => node.id));
    return { nodes: nodes.filter((node) => visible.has(node.id)), connections: connections.filter((edge) => visible.has(edge.fromNodeId) && visible.has(edge.toNodeId)) };
}
