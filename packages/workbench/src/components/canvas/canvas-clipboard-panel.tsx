import { useCallback, useEffect, useState } from "react";
import { Clipboard, ClipboardPlus, Pin, PinOff, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import { insertClipboardEntry } from "@workbench/lib/canvas/canvas-screenshot";
import { clipboardBridge, type DesktopClipboardEntry } from "@workbench/lib/desktop-bridge";
import { useThemeStore } from "@workbench/stores/use-theme-store";

export function CanvasClipboardPanel({ session, view, onClose }: { session: CanvasSession; view: CanvasViewController; onClose: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [entries, setEntries] = useState<DesktopClipboardEntry[]>([]);
    const [paused, setPaused] = useState(false);
    const [thumbs, setThumbs] = useState<Record<string, string>>({});

    const refresh = useCallback(async () => {
        const api = clipboardBridge();
        if (!api) return;
        const [list, state] = await Promise.all([api.list("", "all"), api.state()]);
        setEntries(list);
        setPaused(state.paused);
        const images = list.filter((entry) => entry.kind === "image").slice(0, 12);
        const next: Record<string, string> = {};
        for (const entry of images) {
            const thumb = await api.thumb(entry.id).catch(() => "");
            if (thumb) next[entry.id] = thumb;
        }
        setThumbs(next);
    }, []);

    useEffect(() => {
        void refresh();
        return clipboardBridge()?.onChanged(() => { void refresh(); });
    }, [refresh]);

    const copy = async (entry: DesktopClipboardEntry) => {
        try {
            await clipboardBridge()?.copy(entry.id);
            toast.success("已复制到剪贴板", workbenchMessageOptions.success);
        } catch {
            toast.error("复制失败", workbenchMessageOptions.error);
        }
    };

    const insert = async (entry: DesktopClipboardEntry) => {
        const data = await clipboardBridge()?.read(entry.id).catch(() => null);
        if (!data) return;
        try {
            await insertClipboardEntry(session, view, data);
            toast.success("已插入画布", workbenchMessageOptions.success);
            onClose();
        } catch {
            toast.error("插入画布失败", workbenchMessageOptions.error);
        }
    };

    const remove = async (entry: DesktopClipboardEntry) => {
        await clipboardBridge()?.remove(entry.id);
        void refresh();
    };

    const clear = async () => {
        await clipboardBridge()?.clear();
        void refresh();
    };

    return (
        <div
            className="pointer-events-auto absolute bottom-[72px] z-30 flex max-h-[54vh] w-[320px] -translate-x-1/2 flex-col rounded-xl border p-2.5 shadow-xl backdrop-blur"
            style={{ left: "50%", background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.item }}
            data-canvas-screenshot-hidden
        >
            <div className="flex items-center justify-between px-1 pb-2 text-sm font-medium opacity-65">
                <span className="inline-flex items-center gap-1.5"><Clipboard className="size-3.5" />剪贴板</span>
                <span className="flex items-center gap-1">
                    <button type="button" className="rounded-md px-1.5 py-1 text-[11px] hover:bg-black/5 dark:hover:bg-white/10" onClick={async () => {
                        const next = await clipboardBridge()?.pause(!paused);
                        setPaused(Boolean(next));
                    }}>{paused ? "继续记录" : "暂停记录"}</button>
                    <button type="button" aria-label="清空剪贴板" className="rounded-md p-1 hover:bg-black/5 dark:hover:bg-white/10" onClick={() => { void clear(); }}><Trash2 className="size-3.5" /></button>
                </span>
            </div>
            <div className="thin-scrollbar flex-1 space-y-1 overflow-y-auto">
                {entries.length === 0 ? <p className="px-2 py-6 text-center text-[11px] opacity-50">还没有记录，复制一段文字或截一张图试试。</p> : null}
                {entries.map((entry) => (
                    <div key={entry.id} className="group flex items-start gap-2 rounded-lg px-2 py-1.5 transition hover:bg-black/5 dark:hover:bg-white/10">
                        {entry.kind === "image" ? (
                            thumbs[entry.id]
                                ? <img src={thumbs[entry.id]} alt="" className="size-9 shrink-0 rounded-md object-cover" />
                                : <span className="flex size-9 shrink-0 items-center justify-center rounded-md border text-[10px] opacity-50" style={{ borderColor: theme.toolbar.border }}>图</span>
                        ) : <ClipboardPlus className="mt-0.5 size-3.5 shrink-0 opacity-60" />}
                        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { void copy(entry); }} title={entry.kind === "text" ? entry.text : `${entry.width}×${entry.height}`}>
                            <span className="line-clamp-2 text-[11px] leading-4">{entry.kind === "text" ? entry.text : `${entry.width}×${entry.height}`}</span>
                            <span className="mt-0.5 block text-[10px] opacity-45">{formatTime(entry.createdAt)}{entry.pinned ? " · 已置顶" : ""}</span>
                        </button>
                        <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition group-hover:opacity-100">
                            <button type="button" aria-label={entry.pinned ? "取消置顶" : "置顶"} className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/15" onClick={async () => { await clipboardBridge()?.pin(entry.id, !entry.pinned); void refresh(); }}>{entry.pinned ? <PinOff className="size-3" /> : <Pin className="size-3" />}</button>
                            <button type="button" aria-label="插入画布" className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/15" onClick={() => { void insert(entry); }}><Plus className="size-3" /></button>
                            <button type="button" aria-label="删除" className="rounded p-1 hover:bg-black/10 dark:hover:bg-white/15" onClick={() => { void remove(entry); }}><Trash2 className="size-3" /></button>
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
    return sameDay ? `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}` : `${date.getMonth() + 1}/${date.getDate()}`;
}


