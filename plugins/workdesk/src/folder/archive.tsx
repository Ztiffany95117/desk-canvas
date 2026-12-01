import { useCallback, useEffect, useMemo, useState } from "react";
import type { PluginCanvas, PluginContext, PluginMenu, PluginMenuItemContentProps } from "@infinite-canvas/plugin-sdk";
import { FolderInput, FolderPlus, Loader2 } from "lucide-react";
import { directoryPicker, loadHandle, permission, readFolders } from "../shelf/model";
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

// 画布节点的素材都在存储层：按 storageKey 取回原始字节，再写到用户选的磁盘目录。
async function sourcesOf(ctx: PluginContext, node: NodeLike): Promise<Source[]> {
    const metadata = node.metadata ?? {};
    const title = safeName(node.title || "画布文件");
    const sources: Source[] = [];
    if (node.type === FILE_NODE) {
        const key = typeof metadata.storageKey === "string" ? metadata.storageKey : "";
        if (!key) return sources;
        const blob = await ctx.files.read(key);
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
        const blob = await ctx.media.read(image.storageKey, undefined, ctx.signal);
        sources.push({ name: `${title}${index > 1 ? `-${index}` : ""}${extensionOf(image.mimeType, ".png")}`, blob });
    }
    if (sources.length === 0 && typeof metadata.storageKey === "string") {
        const blob = await ctx.media.read(metadata.storageKey, undefined, ctx.signal);
        const mimeType = typeof metadata.mimeType === "string" ? metadata.mimeType : undefined;
        sources.push({ name: `${title}${extensionOf(mimeType, ".bin")}`, blob });
    }
    if (sources.length === 0) {
        const texts = Array.isArray(metadata.texts) ? (metadata.texts as { content?: string }[]) : [];
        const content = typeof metadata.content === "string" ? metadata.content : texts.map((text) => text.content ?? "").join("\n\n");
        if (content.trim()) sources.push({ name: `${title}.txt`, blob: new Blob([content], { type: "text/plain" }) });
    }
    return sources;
}

type ArchiveResult = { written: number; removed: number; skipped: number; error?: string };

async function archiveTo(ctx: PluginContext, canvas: PluginCanvas, nodeIds: readonly string[], handle: FileSystemDirectoryHandle): Promise<ArchiveResult> {
    const nodes = canvas.getSnapshot().nodes.filter((node) => nodeIds.includes(node.id)) as unknown as NodeLike[];
    const files: File[] = [];
    const archived: string[] = [];
    let skipped = 0;
    for (const node of nodes) {
        const sources = await sourcesOf(ctx, node);
        if (sources.length === 0) {
            skipped += 1;
            continue;
        }
        for (const source of sources) files.push(new File([source.blob], source.name, { type: source.blob.type || "application/octet-stream" }));
        archived.push(node.id);
    }
    if (files.length === 0) return { written: 0, removed: 0, skipped, error: "选中的内容没有可归档的素材" };
    const result = await writeFiles(handle, files);
    if (result.names.length > 0 && archived.length > 0) {
        await canvas.transact([{ type: "delete_node", ids: archived }]).catch(() => undefined);
    }
    return { written: result.names.length, removed: archived.length, skipped, error: result.failed[0]?.error };
}

function ArchivePicker({ ctx, canvas, target }: PluginMenuItemContentProps) {
    const [folders, setFolders] = useState<{ id: string; name: string }[]>([]);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState<string | null>(null);
    const nodeIds = useMemo(() => {
        if ("nodeIds" in target && Array.isArray(target.nodeIds)) return target.nodeIds;
        if ("nodeId" in target && typeof target.nodeId === "string") return [target.nodeId];
        return [];
    }, [target]);

    useEffect(() => {
        let alive = true;
        readFolders(ctx.storage).then((records) => {
            if (alive) setFolders(records.map((record) => ({ id: record.id, name: record.name })));
        }).catch(() => undefined);
        return () => { alive = false; };
    }, [ctx]);

    const run = useCallback(async (handle: FileSystemDirectoryHandle) => {
        setBusy(true);
        try {
            const allowed = await permission(handle, true, "readwrite");
            if (!allowed) {
                setNote("没有写入权限，请在弹窗里允许修改文件。");
                return;
            }
            const result = await archiveTo(ctx, canvas, nodeIds, handle);
            if (result.error) setNote(result.error);
            else setNote(`已归档 ${result.written} 个文件${result.skipped ? `，跳过 ${result.skipped} 个内容` : ""}`);
        } catch (error) {
            setNote(error instanceof Error ? error.message : String(error));
        } finally {
            setBusy(false);
        }
    }, [canvas, ctx, nodeIds]);

    const pickExisting = useCallback(async (folderId: string) => {
        const handle = await loadHandle(folderId);
        if (!handle) {
            setNote("这个文件夹句柄已失效，请重新选择目录。");
            return;
        }
        await run(handle);
    }, [run]);

    const pickNew = useCallback(async () => {
        const picker = directoryPicker();
        if (!picker) {
            setNote("当前浏览器不支持选择目录，请用 Chrome 打开。");
            return;
        }
        const handle = await picker({ id: "workdesk-archive", mode: "readwrite" });
        const folderId = await registerFolder(handle);
        await rememberFolder(ctx.storage, handle, folderId);
        setFolders((prev) => [...prev, { id: folderId, name: handle.name }]);
        await run(handle);
    }, [ctx, run]);

    return (
        <div className="wd-archive">
            <p className="wd-archive-hint">把选中的 {nodeIds.length} 个内容复制到文件夹，成功后从画布移除。</p>
            {folders.length > 0 ? (
                <div className="wd-archive-list">
                    {folders.map((folder) => (
                        <button key={folder.id} type="button" className="wd-archive-row" disabled={busy} onClick={() => void pickExisting(folder.id)}>
                            <FolderInput size={14} />
                            <span className="wd-row-name">{folder.name}</span>
                        </button>
                    ))}
                </div>
            ) : null}
            <button type="button" className="wd-btn" disabled={busy} onClick={() => void pickNew()}>
                {busy ? <Loader2 size={14} className="wd-spin" /> : <FolderPlus size={14} />}
                选择文件夹并移入
            </button>
            {note ? <p className="wd-archive-note">{note}</p> : null}
        </div>
    );
}

export const archiveMenu: PluginMenu = {
    id: "workdesk:archive-menu",
    locations: ["canvas.selectionToolbar", "canvas.nodeContext"],
    transform: ({ target }) => {
        const ids = "nodeIds" in target && Array.isArray(target.nodeIds) ? target.nodeIds : "nodeId" in target ? [target.nodeId] : [];
        if (ids.length === 0) return [];
        return [
            {
                id: "workdesk:archive",
                type: "content",
                title: "移入文件夹",
                Content: ArchivePicker,
            },
        ];
    },
};
