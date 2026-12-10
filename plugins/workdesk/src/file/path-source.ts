// 桌面版通过 preload 暴露的本机目录桥读取文件夹，跳过浏览器目录授权。
export type PathEntry = {
    name: string;
    kind: "folder" | "image" | "video" | "audio" | "other";
    path: string;
    size?: number;
    modified?: number;
    mimeType?: string;
    url?: string;
};

type FolderBridge = {
    pick(): Promise<{ path: string; name: string } | null>;
    list(path: string): Promise<PathEntry[]>;
    read(path: string): Promise<{ name: string; mimeType: string; bytes: Uint8Array } | null>;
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

export async function listPath(path: string): Promise<PathEntry[]> {
    return (await folderBridge()?.list(path)) ?? [];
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
