import type { PluginContext } from "@infinite-canvas/plugin-sdk";

export type FileMeta = { storageKey: string; name: string; bytes: number; mimeType?: string };

export function isMediaFile(file: File): boolean {
    return file.type.startsWith("image/") || file.type.startsWith("video/") || file.type.startsWith("audio/");
}

export function fileMeta(metadata: Record<string, unknown> | undefined): FileMeta | null {
    if (!metadata) return null;
    const storageKey = metadata.storageKey;
    const name = metadata.name;
    if (typeof storageKey !== "string" || !storageKey || typeof name !== "string") return null;
    return {
        storageKey,
        name,
        bytes: typeof metadata.bytes === "number" ? metadata.bytes : 0,
        mimeType: typeof metadata.mimeType === "string" ? metadata.mimeType : undefined,
    };
}

export function formatSizeOf(bytes: number | undefined): string {
    if (!bytes || bytes <= 0) return "未知大小";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function safeKey(name: string): string {
    return name.replace(/[\\/:*?"<>|#%&{}$!'@+`=]+/g, "-").slice(-80) || "file";
}

// 文件本体存进插件私有存储（不进资产库），画布节点只记 storageKey。
export async function storeIncomingFile(plugin: PluginContext, file: File): Promise<FileMeta> {
    const key = `intake-${crypto.randomUUID()}-${safeKey(file.name)}`;
    await plugin.files.write(key, file);
    return { storageKey: key, name: file.name, bytes: file.size, mimeType: file.type || undefined };
}

// 双击用浏览器默认方式打开：blob URL 交给系统处理，60 秒后回收。
export async function openStoredFile(plugin: PluginContext, meta: FileMeta | null | undefined): Promise<boolean> {
    if (!meta) return false;
    const blob = await plugin.files.read(meta.storageKey);
    if (!blob) return false;
    const url = URL.createObjectURL(blob);
    const opened = window.open(url, "_blank");
    if (!opened) {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = meta.name;
        anchor.click();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return true;
}
