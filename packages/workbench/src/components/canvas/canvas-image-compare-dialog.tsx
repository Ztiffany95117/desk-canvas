import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ArrowLeftRight, Images } from "lucide-react";

import { CanvasNodeType, type CanvasNodeData } from "@infinite-canvas/shared/canvas/schema/canvas";
import { readNodeResource } from "@workbench/lib/canvas/node-registry";
import { getImagePreviewRevision, loadImagePreview, previewUrlFor, subscribeImagePreviews } from "@workbench/services/image-storage";
import { canvasThemes } from "@workbench/lib/canvas-theme";
import { useThemeStore } from "@workbench/stores/use-theme-store";
import { CanvasDialog } from "./canvas-dialog";
import { CanvasSegments } from "./canvas-segments";

type CompareMode = "overlay" | "side";
type OverlayMode = "slide" | "opacity";

function imageResource(node: CanvasNodeData) {
    const resource = readNodeResource(node, "render");
    return resource?.kind === "image" ? resource : null;
}

export function CanvasImageCompareDialog({ nodes, open, onClose }: { nodes: CanvasNodeData[]; open: boolean; onClose: () => void }) {
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const images = useMemo(() => nodes.filter((node) => node.type === CanvasNodeType.Image).slice(0, 2), [nodes]);
    const [mode, setMode] = useState<CompareMode>("overlay");
    const [overlayMode, setOverlayMode] = useState<OverlayMode>("slide");
    const [position, setPosition] = useState(50);
    const [opacity, setOpacity] = useState(50);
    const [swapped, setSwapped] = useState(false);
    useSyncExternalStore(subscribeImagePreviews, getImagePreviewRevision, getImagePreviewRevision);

    const storageKeys = images.map((node) => imageResource(node)?.storageKey).filter((key): key is string => Boolean(key));
    useEffect(() => { for (const key of storageKeys) void loadImagePreview(key); }, [storageKeys.join("|")]);

    if (!open || images.length < 2) return null;

    const [first, second] = swapped ? [images[1], images[0]] : images;
    const firstUrl = previewUrlFor(imageResource(first)?.storageKey);
    const secondUrl = previewUrlFor(imageResource(second)?.storageKey);
    const label = (node: CanvasNodeData) => `${node.title || "未命名图片"} · ${Math.round(node.width)}×${Math.round(node.height)}`;

    return <CanvasDialog title="图片对比" description="对比选中的两张图片，支持叠图与并排查看。" width={960} top open={open} onClose={onClose}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
            <CanvasSegments<CompareMode> label="对比模式" compact value={mode} onChange={setMode} options={[{ label: "叠图", value: "overlay" }, { label: "并排", value: "side" }]} />
            {mode === "overlay" ? <CanvasSegments<OverlayMode> label="叠图方式" compact value={overlayMode} onChange={setOverlayMode} options={[{ label: "滑动", value: "slide" }, { label: "透明度", value: "opacity" }]} /> : null}
            <button type="button" onClick={() => setSwapped((value) => !value)} className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition hover:bg-black/5 dark:hover:bg-white/10" style={{ color: theme.node.text }}>
                <ArrowLeftRight className="size-3.5" />交换
            </button>
            <span className="ml-auto text-xs opacity-55">{label(first)}</span>
            <span className="text-xs opacity-35">对比</span>
            <span className="text-xs opacity-55">{label(second)}</span>
        </div>
        <div className="overflow-hidden rounded-lg border" style={{ borderColor: theme.toolbar.border, background: theme.node.fill, height: "58vh" }}>
            {mode === "side" ? <div className="grid h-full grid-cols-2 gap-3 p-3">
                {[first, second].map((node, index) => {
                    const url = index === 0 ? firstUrl : secondUrl;
                    return <figure key={node.id} className="flex min-h-0 min-w-0 flex-col gap-2">
                        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
                            {url ? <img src={url} alt={node.title || "对比图片"} className="max-h-full max-w-full object-contain" draggable={false} /> : <span className="flex items-center gap-2 text-sm opacity-50"><Images className="size-4" />图片不可用</span>}
                        </div>
                        <figcaption className="truncate text-center text-xs opacity-55">{label(node)}</figcaption>
                    </figure>;
                })}
            </div> : <div className="relative h-full">
                <div className="absolute inset-0 grid place-items-center p-3">
                    {firstUrl ? <img src={firstUrl} alt={first.title || "对比图片"} className="max-h-full max-w-full object-contain" draggable={false} /> : <span className="text-sm opacity-50">图片不可用</span>}
                </div>
                {secondUrl ? <div className="absolute inset-0 grid place-items-center p-3" style={overlayMode === "slide" ? { clipPath: `inset(0 ${100 - position}% 0 0)` } : { opacity: opacity / 100 }}>
                    <img src={secondUrl} alt={second.title || "对比图片"} className="max-h-full max-w-full object-contain" draggable={false} />
                </div> : null}
                {overlayMode === "slide" ? <div className="pointer-events-none absolute inset-y-0 w-px bg-white/70 shadow-[0_0_0_1px_rgba(0,0,0,.15)]" style={{ left: `${position}%` }} /> : null}
            </div>}
        </div>
        {mode === "overlay" ? <label className="mt-3 flex items-center gap-3 text-xs">
            <span className="w-12 shrink-0 opacity-55">{overlayMode === "slide" ? "分界" : "不透明度"}</span>
            <input aria-label={overlayMode === "slide" ? "分割位置" : "不透明度"} type="range" min={0} max={100} value={overlayMode === "slide" ? position : opacity} onChange={(event) => (overlayMode === "slide" ? setPosition(Number(event.target.value)) : setOpacity(Number(event.target.value)))} className="min-w-0 flex-1 accent-(--workbench-accent)" />
            <span className="w-10 shrink-0 text-right tabular-nums opacity-55">{overlayMode === "slide" ? position : opacity}%</span>
        </label> : null}
    </CanvasDialog>;
}
