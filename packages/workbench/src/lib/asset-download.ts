import { saveAs } from "file-saver";
import { readMediaBlob } from "@workbench/services/file-storage";
import { readImageBlob } from "@workbench/services/image-storage";
import type { Asset } from "@workbench/stores/use-asset-store";

/** 下载资产原文件；文本资产由调用方直接复制内容。 */
export async function downloadAssetFile(asset: Asset, signal?: AbortSignal) {
    if (asset.kind === "text") return;
    const blob = asset.kind === "image"
        ? await readImageBlob(asset.data.storageKey, asset.data.dataUrl, { signal })
        : await readMediaBlob(asset.data.storageKey, asset.data.url, { signal });
    signal?.throwIfAborted();
    const ext = asset.data.mimeType?.split("/")[1]?.split("+")[0] || (asset.kind === "video" ? "mp4" : asset.kind === "audio" ? "mp3" : "png");
    saveAs(blob, `${asset.title || "asset"}.${ext}`);
}
