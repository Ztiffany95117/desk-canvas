import type { PluginStorage } from "@infinite-canvas/plugin-sdk";
import { loadHandle, permission, readFolders, saveHandle, writeFolders, type ShelfFolder } from "../shelf/model";
import type { WriteResult, WrittenFile } from "../file/receipt";

export type FolderMeta = { folderId: string; name: string; mode: "read" | "readwrite"; path?: string };

export const FOLDER_NODE = "workdesk:folder";
export const FILE_NODE = "workdesk:file";
export const FOLDER_SIZE = { width: 250, height: 230 };

export function folderMeta(metadata: Record<string, unknown> | undefined): FolderMeta | null {
    if (!metadata) return null;
    const folderId = metadata.folderId;
    const name = metadata.name;
    // 路径文件夹：path 存在即视为链接目录，空字符串表示「还没填路径」，卡片会显示输入框。
    if (typeof metadata.path === "string") return { folderId: typeof folderId === "string" ? folderId : "", name: typeof name === "string" && name ? name : "链接文件夹", mode: "read", path: metadata.path };
    if (typeof folderId !== "string" || !folderId || typeof name !== "string") return null;
    return { folderId, name, mode: metadata.mode === "readwrite" ? "readwrite" : "read" };
}

export function splitName(name: string): { stem: string; extension: string } {
    const index = name.lastIndexOf(".");
    return index > 0 ? { stem: name.slice(0, index), extension: name.slice(index) } : { stem: name, extension: "" };
}

// 同名文件不覆盖：按「名称 (2).扩展名」依次找空位，和桌面端保持同一套规则。
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
    if (!taken.has(name)) return name;
    const { stem, extension } = splitName(name);
    for (let index = 2; index < 500; index += 1) {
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

export async function writeFiles(handle: FileSystemDirectoryHandle, files: readonly File[]): Promise<WriteResult> {
    const taken = await folderFileNames(handle);
    const written: WrittenFile[] = [];
    const failed: WriteResult["failed"] = [];
    for (const file of files) {
        try {
            const name = uniqueName(file.name, taken);
            const target = handle as FileSystemDirectoryHandle & { getFileHandle(name: string, options: { create: boolean }): Promise<FileSystemFileHandle> };
            const writable = await (await target.getFileHandle(name, { create: true })).createWritable();
            await writable.write(file);
            await writable.close();
            taken.add(name);
            written.push({ name: file.name, finalName: name });
        } catch (error) {
            failed.push({ name: file.name, error: error instanceof Error ? error.message : String(error) });
        }
    }
    return { written, failed };
}

type CopySource = FileSystemDirectoryHandle & {
    values(): AsyncIterableIterator<FileSystemDirectoryHandle | FileSystemFileHandle>;
};

type CopyTarget = FileSystemDirectoryHandle & {
    getDirectoryHandle(name: string, options: { create: boolean }): Promise<FileSystemDirectoryHandle>;
    getFileHandle(name: string, options: { create: boolean }): Promise<FileSystemFileHandle>;
};

export type CopyResult = { files: number; failed: { name: string; error: string }[] };

type Resolvable = FileSystemDirectoryHandle & { resolve?(handle: FileSystemHandle): Promise<string[] | null> };

// 导出与拖入共用：目标目录里新建同名子目录（重名加序号），再把源目录内容复制进去。
export async function copyFolderInto(source: FileSystemDirectoryHandle, parent: FileSystemDirectoryHandle, name: string, signal?: AbortSignal): Promise<CopyResult & { name: string }> {
    // 先判目标位置再建目录，避免拒绝后留下一个空壳文件夹。
    const resolve = (source as Resolvable).resolve;
    if (typeof resolve === "function") {
        const path = await resolve.call(source, parent);
        if (path) throw new Error(path.length === 0 ? "不能把文件夹复制到它自己里" : "不能把文件夹复制到它自己的子目录里");
    }
    const taken = new Set<string>();
    for await (const entry of (parent as CopySource).values()) taken.add(entry.name);
    const targetName = uniqueName(name || "文件夹", taken);
    const target = await (parent as CopyTarget).getDirectoryHandle(targetName, { create: true });
    const result = await copyDirectory(source, target, signal);
    return { ...result, name: targetName };
}

// 复制目录内容到目标目录：同名文件按 uniqueName 另存，同名子目录直接合并。
export async function copyDirectory(source: FileSystemDirectoryHandle, target: FileSystemDirectoryHandle, signal?: AbortSignal): Promise<CopyResult> {
    const taken = await folderFileNames(target);
    const failed: CopyResult["failed"] = [];
    let files = 0;
    for await (const entry of (source as CopySource).values()) {
        signal?.throwIfAborted();
        if (entry.kind === "directory") {
            try {
                const child = await (target as CopyTarget).getDirectoryHandle(entry.name, { create: true });
                const nested = await copyDirectory(entry as FileSystemDirectoryHandle, child, signal);
                files += nested.files;
                failed.push(...nested.failed);
            } catch (error) {
                if (signal?.aborted) throw error;
                failed.push({ name: entry.name, error: error instanceof Error ? error.message : String(error) });
            }
            continue;
        }
        try {
            const file = await (entry as FileSystemFileHandle).getFile();
            const name = uniqueName(file.name, taken);
            const writable = await (await (target as CopyTarget).getFileHandle(name, { create: true })).createWritable();
            await writable.write(file);
            await writable.close();
            taken.add(name);
            files += 1;
        } catch (error) {
            failed.push({ name: entry.name, error: error instanceof Error ? error.message : String(error) });
        }
    }
    return { files, failed };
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

// 同一个目录可以被多次选中：按 handle 身份复用已有 id，避免置物架里堆出重复条目。
export async function findFolderId(storage: PluginStorage, handle: FileSystemDirectoryHandle): Promise<string | null> {
    for (const record of await readFolders(storage)) {
        try {
            const existing = await loadHandle(record.id);
            if (existing && await existing.isSameEntry(handle)) return record.id;
        } catch {
            // 失效的旧句柄直接跳过。
        }
    }
    return null;
}
