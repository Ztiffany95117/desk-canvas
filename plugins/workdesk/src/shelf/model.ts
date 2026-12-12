import type { PluginStorage } from "@infinite-canvas/plugin-sdk";

export type ShelfKind = "image" | "video" | "audio" | "text" | "pdf" | "file";

export type ShelfFolder = {
    id: string;
    name: string;
    engine: "fsa" | "session" | "path";
    path?: string;
    collapsed?: boolean;
    addedAt: number;
};

export type ShelfEntry = {
    key: string;
    name: string;
    kind: ShelfKind;
    size: number;
    modified: number;
    file?: File;
    path?: string;
    url?: string;
    // 缩略图地址：列表只显示它，原图仍然走 url。
    thumbUrl?: string;
    handle?: FileSystemFileHandle;
};

export type FolderStatus = "loading" | "ready" | "auth" | "missing" | "error";

const FOLDERS_KEY = "shelf/folders";
/** 单个目录一次最多列 800 项；超过时列表会标记 truncated，界面上要说明没有列全。 */
export const MAX_ENTRIES = 800;

// 目录句柄只能放 IndexedDB，插件 storage 只存文件夹清单。
const DB_NAME = "workdesk-handles";
const STORE_NAME = "handles";

export type PermissionMode = "read" | "readwrite";

type DirectoryHandle = FileSystemDirectoryHandle & {
    values(): AsyncIterableIterator<FileSystemDirectoryHandle | FileSystemFileHandle>;
    queryPermission?(descriptor: { mode: PermissionMode }): Promise<PermissionState>;
    requestPermission?(descriptor: { mode: PermissionMode }): Promise<PermissionState>;
};

type DirectoryPicker = (options?: { mode?: PermissionMode; id?: string }) => Promise<FileSystemDirectoryHandle>;

export function directoryPicker(): DirectoryPicker | undefined {
    return (window as Window & { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
}

export async function readFolders(storage: PluginStorage): Promise<ShelfFolder[]> {
    const value = await storage.get<ShelfFolder[]>(FOLDERS_KEY);
    return Array.isArray(value) ? value.filter((folder) => folder && typeof folder.id === "string") : [];
}

export async function writeFolders(storage: PluginStorage, folders: ShelfFolder[]): Promise<void> {
    await storage.set(FOLDERS_KEY, folders);
}

export function kindOf(name: string): ShelfKind {
    const extension = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
    if (["png", "jpg", "jpeg", "webp", "gif", "avif", "bmp", "svg"].includes(extension)) return "image";
    if (["mp4", "webm", "mov", "mkv", "avi", "m4v"].includes(extension)) return "video";
    if (["mp3", "wav", "ogg", "flac", "m4a", "aac"].includes(extension)) return "audio";
    if (["pdf"].includes(extension)) return "pdf";
    if (["txt", "md", "json", "csv", "tsv", "yaml", "yml", "html", "xml", "doc", "docx", "xls", "xlsx", "ppt", "pptx"].includes(extension)) return "text";
    return "file";
}

export function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const database = await openDatabase();
    try {
        return await new Promise<T>((resolve, reject) => {
            const request = action(database.transaction(STORE_NAME, mode).objectStore(STORE_NAME));
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    } finally {
        database.close();
    }
}

export function saveHandle(id: string, handle: FileSystemDirectoryHandle): Promise<unknown> {
    return run("readwrite", (store) => store.put(handle, id));
}

// 句柄可能已被用户删除或浏览器清空，取不到时按「需要重新添加」处理。
export async function loadHandle(id: string): Promise<FileSystemDirectoryHandle | null> {
    return (await run<FileSystemDirectoryHandle | undefined>("readonly", (store) => store.get(id))) ?? null;
}

export function dropHandle(id: string): Promise<undefined> {
    return run("readwrite", (store) => store.delete(id)) as Promise<undefined>;
}

// 授权状态只能查询，弹出授权框必须由用户点击触发。
export async function permission(handle: FileSystemDirectoryHandle, request: boolean, mode: PermissionMode = "read"): Promise<boolean> {
    const target = handle as DirectoryHandle;
    if (!target.queryPermission) return true;
    if ((await target.queryPermission({ mode })) === "granted") return true;
    if (!request) return false;
    return (await target.requestPermission?.({ mode })) === "granted";
}

export function entriesOf(files: Iterable<File>, prefix = ""): ShelfEntry[] {
    return [...files].map((file) => ({
        key: `${prefix}${file.webkitRelativePath || file.name}`,
        name: file.name,
        kind: kindOf(file.name),
        size: file.size,
        modified: file.lastModified,
        file,
    }));
}

// 只列一层文件句柄；不读字节，供需要按需取内容的场景（文件夹卡片缩略图）。
export async function listFileHandles(handle: FileSystemDirectoryHandle, limit = MAX_ENTRIES): Promise<FileSystemFileHandle[]> {
    const handles: FileSystemFileHandle[] = [];
    for await (const entry of (handle as DirectoryHandle).values()) {
        if (entry.kind !== "file" || entry.name.startsWith(".")) continue;
        handles.push(entry as FileSystemFileHandle);
        if (handles.length >= limit) break;
    }
    return handles;
}

export type PreviewItem = { name: string; kind: ShelfKind | "folder"; file?: File };

// 收起态要能看出子文件夹和非图片文件：只读名字，不为图片以外的东西 getFile。
export async function listPreview(handle: FileSystemDirectoryHandle, limit = 9): Promise<{ count: number; items: PreviewItem[] }> {
    const folders: PreviewItem[] = [];
    const files: PreviewItem[] = [];
    for await (const entry of (handle as DirectoryHandle).values()) {
        if (entry.name.startsWith(".")) continue;
        if (entry.kind === "directory") folders.push({ name: entry.name, kind: "folder" });
        else files.push({ name: entry.name, kind: kindOf(entry.name) });
    }
    folders.sort((a, b) => a.name.localeCompare(b.name, "zh"));
    files.sort((a, b) => a.name.localeCompare(b.name, "zh"));
    const items = [...folders, ...files].slice(0, limit);
    for (const item of items) {
        if (item.kind !== "image") continue;
        try {
            item.file = await handle.getFileHandle(item.name).then((fileHandle) => fileHandle.getFile());
        } catch {
            item.file = undefined;
        }
    }
    return { count: folders.length + files.length, items };
}

// 只列一层，拖拽需要真实 File；getFile 只拿句柄不读字节，可以并发预取。
export async function listDirectory(handle: FileSystemDirectoryHandle): Promise<ShelfEntry[]> {
    const handles = await listFileHandles(handle);
    const entries = await Promise.all(handles.map(async (fileHandle): Promise<ShelfEntry | null> => {
        try {
            const file = await fileHandle.getFile();
            return { key: `${handle.name}/${file.name}`, name: file.name, kind: kindOf(file.name), size: file.size, modified: file.lastModified, file };
        } catch {
            return null;
        }
    }));
    return entries.filter((entry): entry is ShelfEntry => entry !== null);
}

export type ShelfSubfolder = { name: string; path: string; handle?: FileSystemDirectoryHandle; osPath?: string };

// 列一层：子文件夹 + 文件，供置物架按层展开、文件夹面板导航。
export async function listChildren(handle: FileSystemDirectoryHandle, limit = MAX_ENTRIES): Promise<{ folders: ShelfSubfolder[]; files: ShelfEntry[]; truncated: boolean }> {
    const folders: ShelfSubfolder[] = [];
    const handles: FileSystemFileHandle[] = [];
    let truncated = false;
    for await (const entry of (handle as DirectoryHandle).values()) {
        if (entry.name.startsWith(".")) continue;
        if (entry.kind === "directory") folders.push({ name: entry.name, path: entry.name, handle: entry as FileSystemDirectoryHandle });
        else handles.push(entry as FileSystemFileHandle);
        if (folders.length + handles.length >= limit) { truncated = true; break; }
    }
    folders.sort((a, b) => a.name.localeCompare(b.name, "zh"));
    const files = await Promise.all(handles.map(async (fileHandle): Promise<ShelfEntry | null> => {
        try {
            const file = await fileHandle.getFile();
            return { key: `${handle.name}/${file.name}`, name: file.name, kind: kindOf(file.name), size: file.size, modified: file.lastModified, file };
        } catch {
            return null;
        }
    }));
    return { folders, files: files.filter((entry): entry is ShelfEntry => entry !== null).sort((a, b) => a.name.localeCompare(b.name, "zh")), truncated };
}

// 递归列全部文件（带相对路径），供「显示全部文件」；深度与总量都有上限，避免大目录卡死。
export async function listTree(handle: FileSystemDirectoryHandle, limit = 400, maxDepth = 3): Promise<ShelfEntry[]> {
    const out: ShelfEntry[] = [];
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string, depth: number): Promise<void> => {
        if (out.length >= limit || depth > maxDepth) return;
        const { folders, files } = await listChildren(dir, limit - out.length);
        for (const file of files) {
            if (out.length >= limit) break;
            out.push({ ...file, key: `${prefix}${file.name}`, name: `${prefix}${file.name}` });
        }
        for (const folder of folders) {
            if (out.length >= limit) break;
            if (!folder.handle) continue;
            await walk(folder.handle, `${prefix}${folder.name}/`, depth + 1);
        }
    };
    await walk(handle, "", 0);
    return out;
}

export function isTextEntry(entry: ShelfEntry): boolean {
    const extension = entry.name.slice(entry.name.lastIndexOf(".") + 1).toLowerCase();
    return ["txt", "md", "json", "csv", "tsv", "yaml", "yml", "html", "xml"].includes(extension);
}
