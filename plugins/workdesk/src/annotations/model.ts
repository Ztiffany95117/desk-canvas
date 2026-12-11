import type { PluginContext } from "@infinite-canvas/plugin-sdk";

export type AnnotationType = "line" | "arrow" | "rect" | "ellipse" | "text" | "pin" | "pen";
export type AnnotationTool = "select" | AnnotationType;

/** 世界坐标下的批注；x/y 为起点（矩形为左上角），w/h 为尺寸。 */
export type Annotation = {
    id: string;
    type: AnnotationType;
    color: string;
    width: number;
    x: number;
    y: number;
    w: number;
    h: number;
    text?: string;
    index?: number;
    /** 画笔轨迹：相对 (x, y) 的偏移点，最多保存 MAX_POINTS 个。 */
    points?: { x: number; y: number }[];
};

/** 一笔最多保存的点数，避免画布 JSON 膨胀。 */
export const MAX_POINTS = 2000;

export type AnnotationState = {
    projectId: string;
    items: Annotation[];
    tool: AnnotationTool;
    color: string;
    width: number;
    selectedId: string | null;
    status: "idle" | "saving" | "saved";
};

const DOMAIN = "annotations";
const COLORS = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#f8fafc"];

export const annotationColors = COLORS;
export const annotationWidths = [2, 3, 5, 8];
/** 画笔粗细档位（px）。 */
export const brushSizes = [1, 2, 4, 8, 16, 32];

let state: AnnotationState = { projectId: "", items: [], tool: "select", color: COLORS[0], width: 3, selectedId: null, status: "idle" };
const listeners = new Set<() => void>();

export function annotationState() {
    return state;
}

export function setAnnotationState(patch: Partial<AnnotationState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
}

export function subscribeAnnotations(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function newAnnotation(type: AnnotationType, start: { x: number; y: number }): Annotation {
    return { id: crypto.randomUUID(), type, color: state.color, width: state.width, x: start.x, y: start.y, w: 0, h: 0 };
}

export function addAnnotation(annotation: Annotation) {
    setAnnotationState({ items: [...state.items, annotation], selectedId: annotation.id });
}

export function updateAnnotation(id: string, patch: Partial<Annotation>) {
    setAnnotationState({ items: state.items.map((item) => item.id === id ? { ...item, ...patch } : item) });
}

export function removeAnnotation(id: string) {
    setAnnotationState({ items: state.items.filter((item) => item.id !== id), selectedId: null });
}

export function clearAnnotations() {
    setAnnotationState({ items: [], selectedId: null });
}

export async function loadAnnotations(ctx: PluginContext, projectId: string) {
    const stored = await ctx.projectData.read<{ items: Annotation[] }>(DOMAIN);
    const items = stored?.value?.items ?? [];
    // 写入后宿主会刷新上下文并重挂覆盖层，选中状态要跟着解析结果保留，否则刚选中的箭头手柄会立刻消失。
    const keep = items.some((item) => item.id === state.selectedId);
    setAnnotationState({ projectId, items, selectedId: keep ? state.selectedId : null, status: "idle" });
}

let saving = false;
let dirty = false;
let savedItems: Annotation[] | null = null;

// 串行写入：改动立即入队，正在写的请求结束后再补写一次，避免防抖带来的可见延迟。
export function saveAnnotations(ctx: PluginContext) {
    if (saving) {
        dirty = true;
        return;
    }
    const items = state.items;
    if (savedItems === items) return;
    saving = true;
    setAnnotationState({ status: "saving" });
    void ctx.projectData.save(DOMAIN, { items }, [], []).then(() => {
        savedItems = items;
        saving = false;
        if (dirty) {
            dirty = false;
            saveAnnotations(ctx);
            return;
        }
        if (state.items === items) setAnnotationState({ status: "saved" });
    }, (error) => {
        saving = false;
        dirty = false;
        console.error("[workdesk] 保存批注失败", error);
    });
}
