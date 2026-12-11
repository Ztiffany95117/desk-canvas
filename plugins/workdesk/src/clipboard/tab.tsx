import { useCallback, useEffect, useRef, useState } from "react";
import { Clipboard, Pin, PinOff, Plus, Trash2 } from "lucide-react";
import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import { canvasImportMedia, canvasInsertAsset } from "@infinite-canvas/plugin-sdk/builtin";
import { clipboardApi, type ClipboardData, type ClipboardEntry } from "./bridge";

const DRAG_TYPE = "application/x-workdesk-clipboard";

export function ClipboardTab({ ctx }: { ctx: PluginContext }) {
    const [entries, setEntries] = useState<ClipboardEntry[]>([]);
    const [paused, setPaused] = useState(false);
    const [thumbs, setThumbs] = useState<Record<string, string>>({});
    const [confirmClear, setConfirmClear] = useState(false);
    const [busy, setBusy] = useState<string>();
    const clearTimer = useRef<number>();
    const entriesRef = useRef<ClipboardEntry[]>([]);
    // 缩略图只生成一次：列表变化时复用已有结果，避免每次轮询都重新请求大图。
    const thumbCache = useRef<Record<string, string>>({});
    entriesRef.current = entries;

    const refresh = useCallback(async () => {
        const api = clipboardApi();
        if (!api) return;
        const [list, state] = await Promise.all([api.list("", "all"), api.state()]).catch(() => [[], { paused: false, count: 0, limit: 0 }]);
        setEntries(list);
        setPaused(state.paused);
        const images = list.filter((entry) => entry.kind === "image").slice(0, 12);
        const next: Record<string, string> = {};
        for (const entry of images) {
            const cached = thumbCache.current[entry.id];
            if (cached) {
                next[entry.id] = cached;
                continue;
            }
            const thumb = await api.thumb(entry.id).catch(() => "");
            if (thumb) next[entry.id] = thumb;
        }
        thumbCache.current = next;
        setThumbs(next);
    }, []);

    useEffect(() => {
        void refresh();
        return clipboardApi()?.onChanged(() => { void refresh(); });
    }, [refresh]);

    const insertAt = useCallback(async (entry: ClipboardEntry, position?: { x: number; y: number }) => {
        const api = clipboardApi();
        if (!api) return;
        setBusy(entry.id);
        try {
            const data: ClipboardData | null = await api.read(entry.id);
            if (!data) throw new Error("empty");
            const canvas = ctx.canvas();
            const at = position ?? canvas.getCenter();
            if (data.kind === "text") {
                await ctx.commands.execute(canvasInsertAsset, { asset: { kind: "text", title: data.text.slice(0, 32), content: data.text }, position: at }, { scope: ctx.scope, signal: ctx.signal });
            } else {
                const file = new File([dataUrlToBlob(data.dataUrl)], "剪贴板图片.png", { type: "image/png" });
                await ctx.commands.execute(canvasImportMedia, { files: [file], position: at }, { scope: ctx.scope, signal: ctx.signal });
            }
        } catch (error) {
            console.error("[workdesk] 插入剪贴板", error);
        } finally {
            setBusy(undefined);
        }
    }, [ctx]);

    // 从浮窗把记录拖到画布：拖拽带自定义类型，松手时按落点换算世界坐标再插入。
    useEffect(() => {
        const positionAt = (event: DragEvent) => {
            const root = document.querySelector("[data-canvas-root]");
            if (!root) return null;
            const rect = root.getBoundingClientRect();
            const { x, y, k } = ctx.canvas().getSnapshot().viewport;
            return { x: (event.clientX - rect.left - x) / k, y: (event.clientY - rect.top - y) / k };
        };
        const over = (event: DragEvent) => {
            if (!event.dataTransfer?.types.includes(DRAG_TYPE)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
        };
        const drop = (event: DragEvent) => {
            if (!event.dataTransfer?.types.includes(DRAG_TYPE)) return;
            event.preventDefault();
            event.stopPropagation();
            const entry = entriesRef.current.find((item) => item.id === event.dataTransfer?.getData(DRAG_TYPE));
            const position = positionAt(event);
            if (!entry || !position) return;
            void insertAt(entry, position);
        };
        window.addEventListener("dragover", over, true);
        window.addEventListener("drop", drop, true);
        return () => {
            window.removeEventListener("dragover", over, true);
            window.removeEventListener("drop", drop, true);
        };
    }, [ctx, insertAt]);

    const togglePin = async (entry: ClipboardEntry) => {
        await clipboardApi()?.pin(entry.id, !entry.pinned);
        void refresh();
    };

    const copy = async (entry: ClipboardEntry) => {
        await clipboardApi()?.copy(entry.id);
    };

    const remove = async (entry: ClipboardEntry) => {
        await clipboardApi()?.remove(entry.id);
        void refresh();
    };

    const clear = async () => {
        if (!confirmClear) {
            setConfirmClear(true);
            window.clearTimeout(clearTimer.current);
            clearTimer.current = window.setTimeout(() => setConfirmClear(false), 3000);
            return;
        }
        setConfirmClear(false);
        await clipboardApi()?.clear();
        void refresh();
    };

    if (!clipboardApi()) return <p className="wd-empty">剪贴板历史需要桌面版。</p>;

    return (
        <div className="wd">
            <div className="wd-bar">
                <span className="wd-dim"><Clipboard className="wd-inline-icon" />剪贴板</span>
                <span className="wd-grow" />
                <button type="button" className="wd-link" onClick={async () => { const next = await clipboardApi()?.pause(!paused); setPaused(Boolean(next)); }}>{paused ? "继续记录" : "暂停记录"}</button>
                <button type="button" className="wd-link wd-link-danger" onClick={() => { void clear(); }}>{confirmClear ? "确认清空" : "清空"}</button>
            </div>
            {paused ? <p className="wd-notice">已暂停记录，截图和复制不会进入历史。</p> : null}
            <div className="wd-scroll">
                {entries.length === 0 ? <p className="wd-empty">还没有记录，复制一段文字或按 Ctrl+Shift+A 截一张图。</p> : null}
                {entries.map((entry) => (
                    <div
                        key={entry.id}
                        className="wd-clip-line"
                        draggable
                        data-kind={entry.kind}
                        title={entry.kind === "text" ? "点击复制" : "点击复制，拖到画布可插入"}
                        onClick={() => { void copy(entry); }}
                        onDragStart={(event) => {
                            event.dataTransfer.setData(DRAG_TYPE, entry.id);
                            event.dataTransfer.effectAllowed = "copy";
                        }}
                    >
                        {entry.kind === "image" ? (
                            thumbs[entry.id]
                                ? <img className="wd-clip-thumb-full" src={thumbs[entry.id]} alt="" draggable={false} />
                                : <span className="wd-clip-thumb-full wd-clip-thumb-empty">图片</span>
                        ) : <span className="wd-clip-text">{entry.text}</span>}
                        {entry.kind === "image" ? null : <span className="wd-clip-meta">{formatTime(entry.createdAt)}{entry.pinned ? " · 已置顶" : ""}</span>}
                        <span className="wd-clip-actions" onClick={(event) => event.stopPropagation()}>
                            <button type="button" className="wd-clip-action" aria-label={entry.pinned ? "取消置顶" : "置顶"} onClick={() => { void togglePin(entry); }}>{entry.pinned ? <PinOff size={13} /> : <Pin size={13} />}</button>
                            <button type="button" className="wd-clip-action" aria-label="插入画布" disabled={busy === entry.id} onClick={() => { void insertAt(entry); }}><Plus size={13} /></button>
                            <button type="button" className="wd-clip-action" aria-label="删除" onClick={() => { void remove(entry); }}><Trash2 size={13} /></button>
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}

function formatTime(value: number) {
    const date = new Date(value);
    const now = new Date();
    const sameDay = date.toDateString() === now.toDateString();
    const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
    return sameDay ? time : `${date.getMonth() + 1}/${date.getDate()} ${time}`;
}

// dataURL 按 base64 解码，避免受页面 CSP 的 connect-src 限制。
function dataUrlToBlob(dataUrl: string) {
    const comma = dataUrl.indexOf(",");
    const header = dataUrl.slice(0, comma);
    const payload = dataUrl.slice(comma + 1);
    const mime = /data:([^;]+)/.exec(header)?.[1] ?? "image/png";
    const binary = atob(payload);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return new Blob([bytes], { type: mime });
}
