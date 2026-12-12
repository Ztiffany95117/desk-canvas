// 桌面版通过 preload 暴露的本机目录桥读取文件夹，跳过浏览器目录授权。
import type { WriteFailure, WriteResult, WrittenFile } from "./receipt";

export type PathEntry = {
    name: string;
    kind: "folder" | "image" | "video" | "audio" | "other";
    path: string;
    size?: number;
    modified?: number;
    mimeType?: string;
    url?: string;
    // 显示用的缩略图地址；原图走 url，只在打开与写出时读取。
    thumbUrl?: string;
};

type FolderBridge = {
    pick(): Promise<{ path: string; name: string } | null>;
    pathOf?(file: File): string;
    list(path: string): Promise<PathEntry[] | { entries: PathEntry[]; truncated?: boolean }>;
    read(path: string): Promise<{ name: string; mimeType: string; bytes: Uint8Array } | null>;
    write(path: string, files: { name: string; data: Uint8Array }[]): Promise<{ written?: WrittenFile[]; names?: string[]; failed?: WriteFailure[] }>;
    copy(source: string, parent: string, name: string): Promise<{ name: string }>;
};

export function folderBridge(): FolderBridge | undefined {
    return (window as unknown as { desktopFolders?: FolderBridge }).desktopFolders;
}

export function hasFolderBridge(): boolean {
    return typeof folderBridge()?.pick === "function";
}

export async function pickFolderPath(): Promise<{ path: string; name: string } | null> {
    return (await folderBridge()?.pick()) ?? null;
}

/** 拖入的目录能从桌面端拿到本机路径时，直接按路径读取，跳过目录授权。 */
export function pathOfFile(file: File | null): string {
    if (!file) return "";
    try {
        return folderBridge()?.pathOf?.(file) || "";
    } catch {
        return "";
    }
}

/** 列本机目录：新版桌面端会回 truncated，旧版只回数组。 */
export async function listPathInfo(path: string): Promise<{ entries: PathEntry[]; truncated: boolean }> {
    const raw = await folderBridge()?.list(path);
    if (Array.isArray(raw)) return { entries: raw, truncated: false };
    return { entries: raw?.entries ?? [], truncated: !!raw?.truncated };
}

export async function listPath(path: string): Promise<PathEntry[]> {
    return (await listPathInfo(path)).entries;
}

export async function readPathFile(path: string): Promise<File | null> {
    const file = await folderBridge()?.read(path);
    if (!file) return null;
    const buffer = file.bytes.buffer.slice(file.bytes.byteOffset, file.bytes.byteOffset + file.bytes.byteLength) as ArrayBuffer;
    return new File([buffer], file.name, { type: file.mimeType });
}

export function pathFileUrl(path: string): string {
    return `ic-folder://local/${encodeURIComponent(path)}`;
}

/** 缩略图地址；桌面端按 320 px 生成，卡片与置物架用它代替原图。 */
export function pathThumbUrl(path: string): string {
    return `ic-folder://local/${encodeURIComponent(path)}?thumb=1`;
}

/** 把文件写进本机目录（重名自动加序号）；部分失败不抛错，交给回执逐条展示。 */
export async function writePathFiles(path: string, files: readonly File[]): Promise<WriteResult> {
    const bridge = folderBridge();
    if (!bridge) throw new Error("当前环境不支持写入本机目录");
    const payload = [];
    for (const file of files) {
        payload.push({ name: file.name, data: new Uint8Array(await file.arrayBuffer()) });
    }
    const raw = await bridge.write(path, payload);
    const failed = raw?.failed ?? [];
    if (Array.isArray(raw?.written)) return { written: raw.written, failed };
    // 旧版桌面端只回最终文件名：没有成对数据时按最终名记录。
    return { written: (raw?.names ?? []).map((finalName) => ({ name: finalName, finalName })), failed };
}

/** 在本机目录里新建同名子文件夹并复制源目录内容。 */
export async function copyPathFolderInto(source: string, parent: string, name: string) {
    const bridge = folderBridge();
    if (!bridge) throw new Error("当前环境不支持复制本机目录");
    return bridge.copy(source, parent, name);
}
