import { Copy, Download, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { toast } from "sonner";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { assetKindLabels } from "@workbench/constant/labels";
import { MediaPlayer } from "@workbench/components/media-player";
import { workbenchMessageOptions } from "@workbench/components/ui/sonner";
import { useCopyText } from "@workbench/hooks/use-copy-text";
import { downloadAssetFile } from "@workbench/lib/asset-download";
import { formatBytes } from "@workbench/lib/image-utils";
import { readImageBlob } from "@workbench/services/image-storage";
import type { Asset } from "@workbench/stores/use-asset-store";

/** 资产详情：资产页和画布侧栏共用。 */
export function AssetDetailDialog({ asset, onClose }: { asset: Asset | null; onClose: () => void }) {
    const copyText = useCopyText();
    const [originalUrl, setOriginalUrl] = useState<string>();
    const [originalError, setOriginalError] = useState(false);
    const [downloading, setDownloading] = useState(false);
    useEffect(() => {
        if (!asset || asset.kind !== "image") {
            setOriginalUrl(undefined);
            setOriginalError(false);
            return;
        }
        const controller = new AbortController();
        let active = true, url: string | undefined;
        setOriginalUrl(undefined);
        setOriginalError(false);
        readImageBlob(asset.data.storageKey, asset.data.dataUrl, { signal: controller.signal }).then((blob) => {
            if (!active) return;
            url = URL.createObjectURL(blob);
            setOriginalUrl(url);
        }).catch((error) => {
            if (active && !controller.signal.aborted) {
                console.error("[assets] read original", error);
                setOriginalError(true);
            }
        });
        return () => {
            active = false;
            controller.abort();
            if (url) URL.revokeObjectURL(url);
        };
    }, [asset]);
    const download = async () => {
        if (!asset || asset.kind === "text" || downloading) return;
        setDownloading(true);
        try { await downloadAssetFile(asset); }
        catch (error) {
            console.error("[assets] download", error);
            toast.error("下载失败，请稍后重试", workbenchMessageOptions.error);
        } finally { setDownloading(false); }
    };
    const meta = !asset ? "" : asset.kind === "text"
        ? `${asset.data.content.length} 字`
        : asset.kind === "audio"
            ? `${formatBytes(asset.data.bytes)} · ${asset.data.mimeType}`
            : `${asset.data.width} × ${asset.data.height} · ${formatBytes(asset.data.bytes)} · ${asset.data.mimeType}`;
    return <Dialog.Root open={Boolean(asset)} onOpenChange={(open) => { if (!open) onClose(); }}>
        <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[1000] bg-black/45" />
            <Dialog.Content aria-describedby={undefined}
                className="asset-detail workbench-dialog fixed top-1/2 left-1/2 z-[1000] w-[calc(100%-24px)] max-w-[760px] -translate-x-1/2 -translate-y-1/2 rounded-lg bg-(--workbench-elevated-panel) p-5 text-(--workbench-elevated-text) outline-none">
                <Dialog.Close aria-label="关闭" className="absolute right-3 top-3 grid size-8 place-items-center rounded text-current/50 hover:bg-muted hover:text-current"><X aria-hidden className="size-5" /></Dialog.Close>
                {asset ? <div className="flex h-[min(520px,68vh)] flex-col gap-3">
                    <Dialog.Title className="shrink-0 pr-8 text-base font-semibold">{asset.title}</Dialog.Title>
                    <div className={`flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-stone-200 dark:border-stone-800 ${asset.kind === "text" ? "bg-background" : "bg-stone-950"}`}>
                        {asset.kind === "image" ? (
                            originalUrl ? <img src={originalUrl} alt={asset.title} className="mx-auto block max-h-full max-w-full object-contain" />
                                : originalError ? <div className="grid min-h-48 place-items-center text-sm text-stone-400">暂时无法读取原图</div>
                                    : <div className="grid min-h-48 place-items-center text-sm text-stone-400">正在读取原图…</div>
                        ) : asset.kind === "video" ? (
                            <MediaPlayer key={asset.id} source={{ kind: "video", storageKey: asset.data.storageKey, url: asset.data.url }} className="max-h-full w-full" />
                        ) : asset.kind === "audio" ? (
                            <MediaPlayer key={asset.id} source={{ kind: "audio", storageKey: asset.data.storageKey, url: asset.data.url }} className="w-full p-3" />
                        ) : (
                            <div className="h-full w-full overflow-y-auto whitespace-pre-wrap p-4 text-sm leading-6">{asset.data.content}</div>
                        )}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <span className="asset-tag">{assetKindLabels[asset.kind]}</span>
                        <span className="text-xs text-(--asset-secondary)">{meta}</span>
                        {asset.kind === "text"
                            ? <Button type="button" size="sm" variant="outline" onClick={() => void copyText(asset.data.content, "文本已复制")}><Copy className="size-4" />复制文本</Button>
                            : <Button type="button" size="sm" variant="outline" aria-busy={downloading} disabled={downloading} onClick={() => void download()}><Download className="size-4" />下载</Button>}
                    </div>
                </div> : null}
            </Dialog.Content>
        </Dialog.Portal>
    </Dialog.Root>;
}
