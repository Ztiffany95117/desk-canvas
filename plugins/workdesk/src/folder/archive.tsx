import { FolderInput } from "lucide-react";
import type { PluginCanvas, PluginContext, PluginMenu } from "@infinite-canvas/plugin-sdk";
import { loadHandle, permission, readFolders } from "../shelf/model";
import { writePathFiles } from "../file/path-source";
import { reportWrite, type WriteFailure, type WrittenFile } from "../file/receipt";
import { registerFolder, rememberFolder, writeFiles, FILE_NODE } from "./model";

type NodeLike = {
    id: string;
    type: string;
    title: string;
    metadata?: Record<string, unknown>;
};

const MIME_EXTENSION: Record<string, string> = {
    "image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif",
    "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov",
    "audio/mpeg": ".mp3", "audio/wav": ".wav", "audio/ogg": ".ogg", "text/plain": ".txt",
};

function extensionOf(mimeType: string | undefined, fallback: string) {
    return (mimeType && MIME_EXTENSION[mimeType]) || fallback;
}

function safeName(name: string) {
    return name.replace(/[\\/:*?"<>|]+/g, "-").trim() || "未命名";
}

type Source = { name: string; blob: Blob };

// 画布节点的素材分两处存：图片在 images（键形如 image:xxx），视频音频在 media。
async function readAsset(ctx: PluginContext, key: string): Promise<Blob | null> {
    const read = key.startsWith("image:") ? ctx.images.read(key, undefined, ctx.signal) : ctx.media.read(key, undefined, ctx.signal);
    return read.catch(() => null);
}

// 画布节点的素材都在存储层：按 storageKey 取回原始字节，再写到用户选的磁盘目录。
async function sourcesOf(ctx: PluginContext, node: NodeLike): Promise<Source[]> {
    const metadata = node.metadata ?? {};
    const title = safeName(node.title || "画布文件");
    const sources: Source[] = [];
    if (node.type === FILE_NODE) {
        const key = typeof metadata.storageKey === "string" ? metadata.storageKey : "";
        if (!key) return sources;
        const blob = await ctx.files.read(key).catch(() => null);
        if (blob) sources.push({ name: safeName(typeof metadata.name === "string" ? metadata.name : title), blob });
        return sources;
    }
    const images = Array.isArray(metadata.images) ? (metadata.images as { id?: string; storageKey?: string; mimeType?: string }[]) : [];
    const primary = typeof metadata.primaryImageId === "string" ? metadata.primaryImageId : undefined;
    const ordered = [...images].sort((a, b) => Number(b.id === primary) - Number(a.id === primary));
    let index = 0;
    for (const image of ordered) {
        if (!image.storageKey) continue;
        index += 1;
        const blob = await readAsset(ctx, image.storageKey);
        if (!blob) continue;
        sources.push({ name: `${title}${index > 1 ? `-${index}` : ""}${extensionOf(image.mimeType, ".png")}`, blob });
    }
    if (sources.length === 0 && typeof metadata.storageKey === "string") {
        const blob = await readAsset(ctx, metadata.storageKey);
        if (blob) {
            const mimeType = typeof metadata.mimeType === "string" ? metadata.mimeType : undefined;
            sources.push({ name: `${title}${extensionOf(mimeType, ".bin")}`, blob });
        }
    }
    if (sources.length === 0) {
        const texts = Array.isArray(metadata.texts) ? (metadata.texts as { content?: string }[]) : [];
        const content = typeof metadata.content === "string" ? metadata.content : texts.map((text) => text.content ?? "").join("\n\n");
        if (content.trim()) sources.push({ name: `${title}.txt`, blob: new Blob([content], { type: "text/plain" }) });
    }
    return sources;
}

export type ArchiveResult = { written: number; kept: number; skipped: number; failed: WriteFailure[]; target: string; error?: string };

/** 归档目标：浏览器目录句柄，或桌面版的本机路径。 */
export type ArchiveTarget = { name: string; handle?: FileSystemDirectoryHandle; path?: string };

export async function archiveTo(ctx: PluginContext, canvas: PluginCanvas, nodeIds: readonly string[], target: ArchiveTarget): Promise<ArchiveResult> {
    const nodes = canvas.getSnapshot().nodes.filter((node) => nodeIds.includes(node.id)) as unknown as NodeLike[];
    const label = target.name || "文件夹";
    const archived: string[] = [];
    const written: WrittenFile[] = [];
    const failed: WriteFailure[] = [];
    let skipped = 0;
    let kept = 0;
    for (const node of nodes) {
        const sources = await sourcesOf(ctx, node);
        if (sources.length === 0) {
            skipped += 1;
            continue;
        }
        const files = sources.map((source) => new File([source.blob], source.name, { type: source.blob.type || "application/octet-stream" }));
        try {
            const result = target.path ? await writePathFiles(target.path, files) : await writeFiles(target.handle as FileSystemDirectoryHandle, files);
            written.push(...result.written);
            failed.push(...result.failed);
            // 整个节点的文件都写成，才把这个节点从画布删掉；否则它的素材会跟着失败的文件一起消失。
            if (result.failed.length === 0 && result.written.length > 0) archived.push(node.id);
            else kept += 1;
        } catch (error) {
            failed.push({ name: node.title || "节点", error: error instanceof Error ? error.message : String(error) });
            kept += 1;
        }
    }
    if (written.length === 0 && failed.length === 0) {
        const names = nodes.slice(0, 2).map((node) => node.title || "未命名节点").join("、");
        return { written: 0, kept: 0, skipped, failed, target: label, error: `${names || "选中的内容"}在存储里找不到素材（可能被清理过），换一个试试` };
    }
    if (archived.length > 0) {
        await canvas.transact([{ type: "delete_node", ids: archived }]).catch(() => undefined);
    }
    reportWrite({ target: label, written, failed, note: kept > 0 ? `${kept} 个节点写入失败，已保留在画布上` : undefined });
    return { written: written.length, kept, skipped, failed, target: label, error: failed[0]?.error };
}

/** 当前待归档的节点；由「移入文件夹…」菜单项打开，由对话框浮层消费。 */
export type ArchiveRequest = { ids: readonly string[] } | null;
let request: ArchiveRequest = null;
const listeners = new Set<() => void>();

export function readArchiveRequest(): ArchiveRequest {
    return request;
}

export function openArchive(ids: readonly string[]) {
    request = { ids: [...ids] };
    for (const listener of [...listeners]) listener();
}

export function closeArchive() {
    request = null;
    for (const listener of [...listeners]) listener();
}

export function subscribeArchive(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export async function folderChoices(ctx: PluginContext) {
    const records = await readFolders(ctx.storage);
    return records.map((record) => ({ id: record.id, name: record.name, path: record.engine === "path" ? record.path : undefined }));
}

export async function resolveFolder(folderId: string, request: boolean) {
    const handle = await loadHandle(folderId);
    if (!handle) return null;
    const allowed = await permission(handle, request, "readwrite");
    return allowed ? handle : null;
}

export async function createFolder(ctx: PluginContext, handle: FileSystemDirectoryHandle) {
    const folderId = await registerFolder(handle);
    await rememberFolder(ctx.storage, handle, folderId);
    return { id: folderId, name: handle.name };
}

export const archiveMenu: PluginMenu = {
    id: "workdesk:archive-menu",
    locations: ["canvas.selectionToolbar", "canvas.nodeContext"],
    transform: ({ target, items }) => {
        const ids = "nodeIds" in target && Array.isArray(target.nodeIds) ? target.nodeIds : "nodeId" in target ? [target.nodeId] : [];
        if (ids.length === 0) return items;
        return [...items, {
            id: "workdesk:archive",
            type: "action",
            title: "移入文件夹…",
            icon: <FolderInput size={14} />,
            run: () => openArchive(ids),
        }];
    },
};
