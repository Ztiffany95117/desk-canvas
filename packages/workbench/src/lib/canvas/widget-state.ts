import { useSyncExternalStore } from "react";
import type { CanvasWidgetRect } from "@infinite-canvas/plugin-sdk";

export type CanvasWidgetState = { rect?: CanvasWidgetRect; hidden?: boolean };
export type CanvasWidgetStates = Record<string, CanvasWidgetState>;

const keyOf = (projectId: string) => `canvas-widgets:${projectId}`;
const EMPTY: CanvasWidgetStates = Object.freeze({});
const NO_TABS: readonly string[] = Object.freeze([]);
const listeners = new Map<string, Set<() => void>>();
const cache = new Map<string, CanvasWidgetStates>();
const replaced = new Map<string, readonly string[]>();
const replacedListeners = new Map<string, Set<() => void>>();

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

/** 浮窗的位置/尺寸/收起状态，按项目存 localStorage；侧栏与浮窗层共用同一份。 */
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

/** 当前可见、且声明了 replacesTab 的浮窗所替换掉的侧栏标签 id。 */
export function readReplacedTabs(projectId: string): readonly string[] {
    return replaced.get(projectId) ?? NO_TABS;
}

export function setReplacedTabs(projectId: string, ids: readonly string[]) {
    const current = readReplacedTabs(projectId);
    if (current.length === ids.length && current.every((id, index) => id === ids[index])) return;
    replaced.set(projectId, Object.freeze([...ids]));
    emit(replacedListeners, projectId);
}

export function useReplacedTabs(projectId: string): readonly string[] {
    return useSyncExternalStore(
        (listener) => track(replacedListeners, projectId, listener),
        () => readReplacedTabs(projectId),
        () => NO_TABS,
    );
}

if (typeof window !== "undefined") {
    window.addEventListener("storage", (event) => {
        if (!event.key || !event.key.startsWith("canvas-widgets:")) return;
        const projectId = event.key.slice("canvas-widgets:".length);
        cache.delete(projectId);
        emit(listeners, projectId);
    });
}
