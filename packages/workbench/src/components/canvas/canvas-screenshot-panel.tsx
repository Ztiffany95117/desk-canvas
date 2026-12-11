import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Download, ImageDown, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import type { CanvasSession } from "@workbench/lib/canvas/canvas-session";
import type { CanvasViewController } from "@workbench/lib/canvas/canvas-view";
import {
    captureCanvasScreenshot, copyScreenshot, insertScreenshot, saveScreenshot,
    SCREENSHOT_BACKGROUNDS, SCREENSHOT_RANGES,
    type ScreenshotOptions, type ScreenshotResult,
} from "@workbench/lib/canvas/canvas-screenshot";
import { useThemeStore } from "@workbench/stores/use-theme-store";

const ROW = "flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] transition data-[active=true]:bg-black/10 dark:data-[active=true]:bg-white/15";

export function CanvasScreenshotPanel({ session, view, onClose }: { session: CanvasSession; view: CanvasViewController; onClose: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const [options, setOptions] = useState<ScreenshotOptions>({ range: "view", background: "theme", annotations: true, scale: 1 });
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<ScreenshotResult | null>(null);
    const [preview, setPreview] = useState("");
    const [error, setError] = useState("");
    const runRef = useRef(0);
    const resultRef = useRef<ScreenshotResult | null>(null);

    const run = useCallback(async (next: ScreenshotOptions) => {
        const token = ++runRef.current;
        setBusy(true);
        setError("");
        try {
            const shot = await captureCanvasScreenshot(session, next);
            if (token !== runRef.current) return;
            resultRef.current = shot;
            setResult(shot);
            setPreview((old) => {
                if (old) URL.revokeObjectURL(old);
                return URL.createObjectURL(shot.blob);
            });
        } catch (cause) {
            if (token === runRef.current) {
                setResult(null);
                setError(cause instanceof Error ? cause.message : "截图失败");
            }
        } finally {
            if (token === runRef.current) setBusy(false);
        }
    }, [session]);

    useEffect(() => {
        void run(options);
        // 选项变化时重新截取，保证预览和最终导出一致。
    }, [options, run]);

    useEffect(() => () => {
        if (preview) URL.revokeObjectURL(preview);
    }, [preview]);

    const copy = async () => {
        const shot = resultRef.current;
        if (!shot) return;
        try {
            const target = await copyScreenshot(shot);
            toast.success(target === "desktop" ? "已复制到剪贴板" : "已复制到剪贴板", workbenchMessageOptions.success);
        } catch (cause) {
            console.error("[canvas] screenshot copy", cause);
            toast.error("复制截图失败，请改用保存。", workbenchMessageOptions.error);
        }
    };

    const save = () => {
        const shot = resultRef.current;
        if (!shot) return;
        saveScreenshot(shot);
        toast.success("截图已保存", workbenchMessageOptions.success);
    };

    const insert = async () => {
        const shot = resultRef.current;
        if (!shot) return;
        try {
            await insertScreenshot(session, view, shot);
            toast.success("已插入画布", workbenchMessageOptions.success);
            onClose();
        } catch (cause) {
            console.error("[canvas] screenshot insert", cause);
            toast.error("插入画布失败", workbenchMessageOptions.error);
        }
    };

    return (
        <div
            className="pointer-events-auto absolute bottom-[72px] z-30 w-[300px] -translate-x-1/2 rounded-xl border p-2.5 shadow-xl backdrop-blur"
            style={{ left: "50%", background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.toolbar.item }}
            data-canvas-screenshot-hidden
        >
            <div className="flex items-center justify-between px-1 pb-2 text-sm font-medium opacity-65">
                <span>截图</span>
                <span className="text-[11px] opacity-60">Ctrl+Shift+S</span>
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-lg p-1" style={{ background: theme.toolbar.itemHover }}>
                {SCREENSHOT_RANGES.map(({ value, label }) => (
                    <button key={value} type="button" className={ROW} data-active={options.range === value} onClick={() => setOptions((old) => ({ ...old, range: value }))}>{label}</button>
                ))}
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1 rounded-lg p-1" style={{ background: theme.toolbar.itemHover }}>
                {SCREENSHOT_BACKGROUNDS.map(({ value, label }) => (
                    <button key={value} type="button" className={ROW} data-active={options.background === value} onClick={() => setOptions((old) => ({ ...old, background: value }))}>{label}</button>
                ))}
            </div>
            <div className="mt-2 flex items-center gap-3 px-1">
                <button type="button" className={ROW} data-active={options.scale === 2} onClick={() => setOptions((old) => ({ ...old, scale: old.scale === 2 ? 1 : 2 }))}>{options.scale}x</button>
                <button type="button" className={ROW} data-active={options.annotations} onClick={() => setOptions((old) => ({ ...old, annotations: !old.annotations }))}>含批注</button>
            </div>
            <div className="mt-2 flex h-36 items-center justify-center overflow-hidden rounded-lg border" style={{ borderColor: theme.toolbar.border, background: theme.toolbar.itemHover }}>
                {busy ? <Loader2 className="size-5 animate-spin opacity-50" /> : preview ? <img src={preview} alt="截图预览" className="max-h-full max-w-full object-contain" /> : <span className="text-[11px] opacity-50">{error || "暂无画面"}</span>}
            </div>
            <div className="mt-2 flex items-center gap-1">
                <PanelAction disabled={busy || !result} onClick={() => { void copy(); }} label="复制"><ImageDown className="size-3.5" /></PanelAction>
                <PanelAction disabled={busy || !result} onClick={save} label="保存"><Download className="size-3.5" /></PanelAction>
                <PanelAction disabled={busy || !result} onClick={() => { void insert(); }} label="插入画布"><Plus className="size-3.5" /></PanelAction>
            </div>
        </div>
    );
}

function PanelAction({ disabled, onClick, label, children }: { disabled: boolean; onClick: () => void; label: string; children: ReactNode }) {
    return (
        <button type="button" disabled={disabled} onClick={onClick} className="inline-flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-[11px] transition hover:bg-black/5 disabled:opacity-40 dark:hover:bg-white/10">
            {children}{label}
        </button>
    );
}
