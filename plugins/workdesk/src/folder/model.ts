import type { PluginStorage } from "@infinite-canvas/plugin-sdk";
import { loadHandle, permission, readFolders, saveHandle, writeFolders, type ShelfFolder } from "../shelf/model";

export type FolderMeta = { folderId: string; name: string; mode: "read" | "readwrite" };

export const FOLDER_NODE = "workdesk:folder";
export const FILE_NODE = "workdesk:file";
export const FOLDER_SIZE = { width: 250, height: 230 };

export function folderMeta(metadata: Record<string, unknown> | undefined): FolderMeta | null {
    if (!metadata) return null;
    const folderId = metadata.folderId;
    const name = metadata.name;
    if (typeof folderId !== "string" || !folderId || typeof name !== "string") return null;
    return { folderId, name, mode: metadata.mode === "readwrite" ? "readwrite" : "read" };
}

export function splitName(name: string): { stem: string; extension: string } {
    const index = name.lastIndexOf(".");
    return index > 0 ? { stem: name.slice(0, index), extension: name.slice(index) } : { stem: name, extension: "" };
}

// 同名文件不覆盖：按「名称 (1).扩展名」依次找空位。
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
    if (!taken.has(name)) return name;
    const { stem, extension } = splitName(name);
    for (let index = 1; index < 500; index += 1) {
        const candidate = `${stem} (${index})${extension}`;
        if (!taken.has(candidate)) return candidate;
    }
    return `${stem}-${Date.now()}${extension}`;
}

export type HandleState =
    | { ok: true; handle: FileSystemDirectoryHandle }
    | { ok: false; reason: "missing" | "auth" };

export async function resolveHandle(folderId: string, mode: "read" | "readwrite", request: boolean): Promise<HandleState> {
    const handle = await loadHandle(folderId);
    if (!handle) return { ok: false, reason: "missing" };
    if (!(await permission(handle, request, mode))) return { ok: false, reason: "auth" };
    return { ok: true, handle };
}

export async function folderFileNames(handle: FileSystemDirectoryHandle): Promise<Set<string>> {
    const names = new Set<string>();
    for await (const entry of (handle as FileSystemDirectoryHandle & { values(): AsyncIterableIterator<{ kind: string; name: string }> }).values()) {
        if (entry.kind === "file") names.add(entry.name);
    }
    return names;
}

export type WriteResult = { names: string[]; failed: { name: string; error: string }[] };

export async function writeFiles(handle: FileSystemDirectoryHandle, files: readonly File[]): Promise<WriteResult> {
    const taken = await folderFileNames(handle);
    const names: string[] = [];
    const failed: { name: string; error: string }[] = [];
    for (const file of files) {
        try {
            const name = uniqueName(file.name, taken);
            const target = handle as FileSystemDirectoryHandle & { getFileHandle(name: string, options: { create: boolean }): Promise<FileSystemFileHandle> };
            const writable = await (await target.getFileHandle(name, { create: true })).createWritable();
            await writable.write(file);
            await writable.close();
            taken.add(name);
            names.push(name);
        } catch (error) {
            failed.push({ name: file.name, error: error instanceof Error ? error.message : String(error) });
        }
    }
    return { names, failed };
}

// 文件夹卡片和置物架共用同一份文件夹清单，卡片新建后置物架里也能看到。
export async function rememberFolder(storage: PluginStorage, handle: FileSystemDirectoryHandle, folderId: string): Promise<void> {
    const folders = await readFolders(storage);
    if (folders.some((folder) => folder.id === folderId)) return;
    const record: ShelfFolder = { id: folderId, name: handle.name, engine: "fsa", addedAt: Date.now() };
    await writeFolders(storage, [...folders, record]);
}

export async function registerFolder(handle: FileSystemDirectoryHandle): Promise<string> {
    const folderId = crypto.randomUUID();
    await saveHandle(folderId, handle);
    return folderId;
}
