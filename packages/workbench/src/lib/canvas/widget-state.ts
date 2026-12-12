import { useSyncExternalStore } from "react";
import type { CanvasWidgetRect } from "@infinite-canvas/plugin-sdk";

/** drawer：右侧抽屉；bottom：底部面板；float：拖出来的浮窗。不写就按默认形态。 */
export type WidgetMode = "drawer" | "bottom" | "float";

export type CanvasWidgetState = { rect?: CanvasWidgetRect; hidden?: boolean; mode?: WidgetMode };
export type CanvasWidgetStates = Record<string, CanvasWidgetState>;

const PREFIX = "canvas-widgets:v2:";
const keyOf = (projectId: string) => `${PREFIX}${projectId}`;
const EMPTY: CanvasWidgetStates = Object.freeze({});
const listeners = new Map<string, Set<() => void>>();
const cache = new Map<string, CanvasWidgetStates>();

function emit(map: Map<string, Set<() => void>>, projectId: string) {
    const group = map.get(projectId);
    if (!group) return;
    for (const listener of [...group]) {
        try { listener(); }
        catch (error) { console.error("[canvas] widget state subscriber", error); }
    }
}

function track(map: Map<string, Set<() => void>>, projectId: string, listener: () => void) {
    let group = map.get(projectId);
    if (!group) {
        group = new Set();
        map.set(projectId, group);
    }
    group.add(listener);
    return () => {
        group!.delete(listener);
        if (group!.size === 0) map.delete(projectId);
    };
}

/** 浮窗的位置/尺寸/收起状态，按项目存 localStorage。 */
export function readWidgetStates(projectId: string): CanvasWidgetStates {
    const cached = cache.get(projectId);
    if (cached) return cached;
    let next: CanvasWidgetStates = EMPTY;
    try {
        const raw = localStorage.getItem(keyOf(projectId));
        next = raw ? JSON.parse(raw) as CanvasWidgetStates : EMPTY;
    } catch {
        next = EMPTY;
    }
    cache.set(projectId, next);
    return next;
}

export function writeWidgetStates(projectId: string, next: CanvasWidgetStates) {
    cache.set(projectId, next);
    try {
        localStorage.setItem(keyOf(projectId), JSON.stringify(next));
    } catch {
        // 存不下就只用当前会话内的状态，不影响使用。
    }
    emit(listeners, projectId);
}

export function patchWidgetState(projectId: string, id: string, patch: CanvasWidgetState) {
    const current = readWidgetStates(projectId);
    writeWidgetStates(projectId, { ...current, [id]: { ...current[id], ...patch } });
}

export function subscribeWidgetStates(projectId: string, listener: () => void) {
    return track(listeners, projectId, listener);
}

export function useWidgetStates(projectId: string): CanvasWidgetStates {
    return useSyncExternalStore(
        (listener) => subscribeWidgetStates(projectId, listener),
        () => readWidgetStates(projectId),
        () => EMPTY,
    );
}

if (typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
        if (!event.key || !event.key.startsWith(PREFIX)) return;
        const projectId = event.key.slice(PREFIX.length);
        cache.delete(projectId);
        emit(listeners, projectId);
    });
}
