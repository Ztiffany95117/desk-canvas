import { useEffect, useMemo, useRef } from "react";
import { canvasImportMedia } from "@infinite-canvas/plugin-sdk/builtin";
import type { CanvasOverlayView, PluginContext } from "@infinite-canvas/plugin-sdk";
import { FILE_NODE, FOLDER_NODE, FOLDER_SIZE, copyFolderInto, folderMeta, registerFolder, rememberFolder, resolveHandle, writeFiles } from "../folder/model";
import { copyPathFolderInto, pathOfFile, writePathFiles } from "./path-source";
import { reportWrite, type WriteFailure, type WriteResult, type WrittenFile } from "./receipt";
import { FOLDER_DROP_EVENT } from "../shelf/drag";
import { fileMeta, isMediaFile, storeIncomingFile } from "./model";

type AddNodeOp = { type: "add_node"; node: { id: string; type: string; title: string; position: { x: number; y: number }; width: number; height: number; metadata: Record<string, unknown> } };
type HandleItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>; webkitGetAsEntry?: () => FileSystemEntry | null };
/** 拖入的目录：桌面版能拿到本机路径，浏览器只有句柄。 */
type DroppedDir = { name: string; path: string; handle?: FileSystemDirectoryHandle };

/** 置物架拖入事件名：置物架自己监听，负责把文件/目录收进分区。 */
export const SHELF_DROP_EVENT = "workdesk:shelf-drop";
/** 文件夹内容变化：卡片据此刷新预览与列表。 */
const FOLDER_CHANGED_EVENT = "workdesk:folder-changed";
/** 宿主在节点拖放结束时派发，detail.files 由画布节点内容转换而来。 */
const CANVAS_FILES_EVENT = "canvas:files-drop";
/** 写完（或失败）后回执：宿主据此复原或让被拖动的节点消失。 */
const CANVAS_FILES_RESULT_EVENT = "canvas:files-drop-result";

type CanvasDropNode = { id: string; type: string; metadata?: Record<string, unknown>; fileCount?: number };

async function writeIntoFolder(folderId: string, files: readonly File[]): Promise<WriteResult> {
    const resolved = await resolveHandle(folderId, "readwrite", true);
    if (!resolved.ok) throw new Error(resolved.reason === "missing" ? "文件夹已失效，请重新添加文件夹卡片" : "文件夹授权已失效，请重新授权");
    if (files.length === 0) throw new Error("没有可写入的文件");
    const result = await writeFiles(resolved.handle, files);
    // 有文件写成也要刷新卡片；全部失败时把错误写进卡片页脚。
    window.dispatchEvent(new CustomEvent(FOLDER_CHANGED_EVENT, {
        detail: result.written.length ? { folderId } : { folderId, error: result.failed[0]?.error || "写入失败" },
    }));
    return result;
}

/** 回执上的目标名：卡片标题优先，路径卡片退回目录名。 */
function folderLabel(name: string, path: string): string {
    return name || path.split(/[\\/]/).filter(Boolean).pop() || "文件夹";
}

async function directoryOf(item: DataTransferItem): Promise<FileSystemDirectoryHandle | null> {
    const read = (item as HandleItem).getAsFileSystemHandle;
    if (typeof read !== "function") return null;
    try {
        const handle = await read.call(item);
        return handle && handle.kind === "directory" ? handle as FileSystemDirectoryHandle : null;
    } catch {
        return null;
    }
}

// 统一拖入管线：先按落点分流（文件夹卡片 / 置物架 / 画布），再决定写盘或建节点。
export function FileIntakeOverlay({ ctx, view }: { ctx: PluginContext; view: CanvasOverlayView }) {
    const canvas = useMemo(() => ctx.canvas(), [ctx]);
    const anchor = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const worldOf = (clientX: number, clientY: number) => {
            const rect = anchor.current?.parentElement?.getBoundingClientRect();
            const zoom = view.getZoom() || 1;
            if (!rect) return { x: 0, y: 0 };
            return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom };
        };
        const targetOf = (event: DragEvent) => event.target instanceof Element ? event.target : null;
        // 文件夹卡片有两种：句柄文件夹（FSA，需要授权）与本机路径文件夹（桌面版直读直写）。
        const folderTargetOf = (element: Element | null) => {
            if (!element) return null;
            return {
                name: element.getAttribute("data-workdesk-folder-name") ?? "",
                path: element.getAttribute("data-workdesk-folder-path") ?? "",
                folderId: element.getAttribute("data-workdesk-folder") ?? "",
                mode: element.getAttribute("data-workdesk-folder-mode") ?? "",
            };
        };

        const onDragOver = (event: DragEvent) => {
            const types = event.dataTransfer ? [...event.dataTransfer.types] : [];
            if (!types.includes("Files")) return;
            event.preventDefault();
            if (!event.dataTransfer) return;
            const folder = folderTargetOf(targetOf(event)?.closest("[data-workdesk-folder]") ?? null);
            // 读写不了的卡片在拖动阶段就给出禁止光标，不用等松手才报错。
            const blocked = !!folder && !folder.path && folder.mode !== "readwrite";
            event.dataTransfer.dropEffect = blocked ? "none" : "copy";
        };

        const onDrop = (event: DragEvent) => {
            const transfer = event.dataTransfer;
            if (!transfer) return;
            const types = [...transfer.types];
            const dropped = [...transfer.files];
            const items = [...transfer.items];
            if (!types.includes("Files") && dropped.length === 0) return;
            event.preventDefault();
            event.stopPropagation();

            const target = targetOf(event);
            const folderElement = target?.closest("[data-workdesk-folder]");
            const shelfElement = target?.closest("[data-workdesk-shelf]");

            // DataTransferItem 在事件返回后失效，这里同步取出条目与文件。
            const entries = items
                .filter((item) => item.kind === "file")
                .map((item) => {
                    const source = item as HandleItem;
                    return { item: source, entry: source.webkitGetAsEntry?.() ?? null, file: source.getAsFile() };
                });

            void (async () => {
                const dirs: DroppedDir[] = [];
                const files: File[] = [];
                for (const { item, entry, file } of entries) {
                    // 目录：桌面版按本机路径直读，浏览器退回句柄授权。
                    if (entry?.isDirectory) {
                        dirs.push({ name: entry.name, path: pathOfFile(file), handle: (await directoryOf(item)) ?? undefined });
                        continue;
                    }
                    if (file) files.push(file);
                }
                if (files.length === 0 && dirs.length === 0) files.push(...dropped);
                if (shelfElement) {
                    // 分区 id 写在分区 <section> 上，容器只有 data-workdesk-shelf；松手位置取不到分区就不猜目标。
                    const folderId = target?.closest("[data-shelf-folder]")?.getAttribute("data-shelf-folder") ?? null;
                    window.dispatchEvent(new CustomEvent(SHELF_DROP_EVENT, { detail: { files, dirs, folderId } }));
                    return;
                }
                if (folderElement) {
                    const folder = folderTargetOf(folderElement);
                    if (!folder) return;
                    const receiptTarget = folderLabel(folder.name, folder.path);
                    // 路径文件夹：直接写本机目录，不申请授权。
                    if (folder.path) {
                        try {
                            if (files.length === 0) throw new Error("没有可写入的文件");
                            const result = await writePathFiles(folder.path, files);
                            window.dispatchEvent(new CustomEvent(FOLDER_CHANGED_EVENT, { detail: { folderId: folder.folderId, path: folder.path } }));
                            reportWrite({ target: receiptTarget, ...result });
                        } catch (pathError) {
                            const message = pathError instanceof Error ? pathError.message : String(pathError);
                            window.dispatchEvent(new CustomEvent(FOLDER_CHANGED_EVENT, { detail: { folderId: folder.folderId, path: folder.path, error: message } }));
                            reportWrite({ target: receiptTarget, error: message });
                        }
                        return;
                    }
                    if (!folder.folderId) return;
                    // 只读卡片直接给提示，不去申请写入授权。
                    if (folder.mode !== "readwrite") {
                        const message = "这个文件夹是只读的，无法写入";
                        window.dispatchEvent(new CustomEvent(FOLDER_CHANGED_EVENT, { detail: { folderId: folder.folderId, error: message } }));
                        reportWrite({ target: receiptTarget, error: message });
                        return;
                    }
                    try {
                        reportWrite({ target: receiptTarget, ...(await writeIntoFolder(folder.folderId, files)) });
                    } catch (error) {
                        const message = error instanceof Error ? error.message : String(error);
                        window.dispatchEvent(new CustomEvent(FOLDER_CHANGED_EVENT, { detail: { folderId: folder.folderId, error: message } }));
                        reportWrite({ target: receiptTarget, error: message });
                    }
                    return;
                }

                const origin = worldOf(event.clientX, event.clientY);
                // 拖入的目录直接建链接文件夹卡片；拿不到本机路径的目录在画布上没有可读来源，忽略。
                const linked = dirs.filter((dir) => dir.path);
                if (linked.length > 0) {
                    await canvas.transact(linked.map((dir, index) => ({
                        type: "add_node" as const,
                        node: {
                            id: crypto.randomUUID(),
                            type: FOLDER_NODE,
                            title: dir.name,
                            position: { x: origin.x + index * 36, y: origin.y + index * 36 },
                            width: FOLDER_SIZE.width,
                            height: FOLDER_SIZE.height,
                            metadata: { folderId: "", name: dir.name, mode: "read", path: dir.path },
                        },
                    })));
                }
                const media = files.filter((file) => isMediaFile(file));
                const rest = files.filter((file) => !isMediaFile(file));
                if (media.length > 0) {
                    try {
                        await ctx.commands.execute(canvasImportMedia, { files: media, position: origin }, { scope: ctx.scope, signal: ctx.signal });
                    } catch (mediaError) {
                        // 媒体解码失败时退化成文件节点，至少不丢文件。
                        const info = mediaError as { code?: string; message?: string };
                        console.warn("[workdesk] 媒体导入失败，改为文件节点", info?.code ?? "", info?.message ?? "");
                        rest.push(...media);
                    }
                }
                const ops: AddNodeOp[] = [];
                for (let index = 0; index < rest.length; index += 1) {
                    const file = rest[index];
                    const meta = await storeIncomingFile(ctx, file);
                    ops.push({
                        type: "add_node",
                        node: {
                            id: crypto.randomUUID(),
                            type: FILE_NODE,
                            title: file.name,
                            position: { x: origin.x + index * 36, y: origin.y + index * 36 },
                            width: 260,
                            height: 116,
                            metadata: { ...meta },
                        },
                    });
                }
                if (ops.length > 0) await canvas.transact(ops);
            })().catch((error) => {
                const info = error as { code?: string; message?: string; cause?: { issues?: unknown } };
                console.error("[workdesk] 接收文件失败", info?.code ?? "", info?.message ?? String(error), JSON.stringify(info?.cause?.issues ?? "").slice(0, 400));
            });
        };

        // 画布里的节点拖到文件夹卡片上松手：宿主已把节点内容转成文件，写完后删掉源节点。
        const onCanvasFiles = (event: Event) => {
            const detail = (event as CustomEvent<{ files?: File[]; nodes?: CanvasDropNode[] }>).detail;
            const target = event.target instanceof Element ? event.target : null;
            const folderElement = target?.closest("[data-workdesk-folder]") ?? null;
            const folder = folderTargetOf(folderElement);
            if (!folder || (!folder.path && !folder.folderId)) return;
            event.preventDefault();
            if (!folder.path && folder.mode !== "readwrite") {
                window.dispatchEvent(new CustomEvent(CANVAS_FILES_RESULT_EVENT, { detail: { ok: false, error: "这个文件夹是只读的，无法写入" } }));
                return;
            }
            const receiptTarget = folderLabel(folder.name, folder.path);
            const changed = () => window.dispatchEvent(new CustomEvent(FOLDER_CHANGED_EVENT, { detail: { folderId: folder.folderId, path: folder.path } }));
            void (async () => {
                const nodes = detail?.nodes ?? [];
                const files = [...(detail?.files ?? [])];
                // 宿主按节点顺序产出文件；逐个节点写，整个节点的文件都写成才从画布删掉。
                const batches = nodes.map((node) => ({ node, files: files.splice(0, node.fileCount ?? 0) }));
                const consumed: string[] = [];
                const written: WrittenFile[] = [];
                const failed: WriteFailure[] = [];
                let kept = 0;
                for (const batch of batches) {
                    // 文件夹卡片拖进来：在目标目录里新建同名子文件夹，把源目录内容复制进去。
                    if (batch.node.type === FOLDER_NODE) {
                        const source = folderMeta(batch.node.metadata);
                        try {
                            if (!source) throw new Error("文件夹卡片缺少目录信息");
                            if (folder.path) {
                                if (!source.path) throw new Error("只能把链接文件夹复制到链接文件夹里");
                                await copyPathFolderInto(source.path, folder.path, source.name);
                            } else {
                                const from = await resolveHandle(source.folderId, "read", true);
                                if (!from.ok) throw new Error(from.reason === "missing" ? "源文件夹已失效，请重新添加文件夹卡片" : "需要源文件夹的读取授权");
                                const to = await resolveHandle(folder.folderId, "readwrite", true);
                                if (!to.ok) throw new Error(to.reason === "missing" ? "目标文件夹已失效，请重新添加文件夹卡片" : "目标文件夹需要写入授权");
                                const result = await copyFolderInto(from.handle, to.handle, source.name, ctx.signal);
                                if (result.failed.length > 0) throw new Error(`有 ${result.failed.length} 个条目复制失败`);
                            }
                            changed();
                            consumed.push(batch.node.id);
                        } catch (error) {
                            failed.push({ name: batch.node.title || source?.name || "文件夹", error: error instanceof Error ? error.message : String(error) });
                            kept += 1;
                        }
                        continue;
                    }
                    // 工作台的文件节点把本体存在插件存储里，按 metadata 取回。
                    if (batch.node.type === FILE_NODE) {
                        const meta = fileMeta(batch.node.metadata);
                        const blob = meta ? await ctx.files.read(meta.storageKey) : null;
                        if (meta && blob) batch.files.push(new File([blob], meta.name, { type: meta.mimeType || blob.type || "application/octet-stream" }));
                    }
                    if (batch.files.length === 0) continue;
                    try {
                        const result = folder.path ? await writePathFiles(folder.path, batch.files) : await writeIntoFolder(folder.folderId, batch.files);
                        written.push(...result.written);
                        failed.push(...result.failed);
                        if (result.failed.length === 0 && result.written.length > 0) consumed.push(batch.node.id);
                        else kept += 1;
                    } catch (error) {
                        failed.push({ name: batch.node.title || "文件", error: error instanceof Error ? error.message : String(error) });
                        kept += 1;
                    }
                }
                if (folder.path) changed();
                if (consumed.length > 0) await canvas.transact([{ type: "delete_node", ids: consumed }]);
                reportWrite({ target: receiptTarget, written, failed, note: kept > 0 ? `${kept} 个节点写入失败，已保留在画布上` : undefined });
                window.dispatchEvent(new CustomEvent(CANVAS_FILES_RESULT_EVENT, {
                    detail: consumed.length > 0 ? { ok: true } : { ok: false, error: failed[0]?.error ?? "没有可写入的文件" },
                }));
            })().catch((error) => console.error("[workdesk] 画布文件写入失败", error));
        };

        // 置物架里拖出的文件夹：句柄进不了 DataTransfer，改用自定义事件。
        const onFolderDrop = (event: Event) => {
            const detail = (event as CustomEvent<{ handle?: FileSystemDirectoryHandle; path?: string; name: string; clientX: number; clientY: number }>).detail;
            if (!detail || (!detail.handle && !detail.path)) return;
            void (async () => {
                const origin = worldOf(detail.clientX, detail.clientY);
                if (detail.path) {
                    await canvas.transact([{
                        type: "add_node",
                        node: {
                            id: crypto.randomUUID(),
                            type: FOLDER_NODE,
                            title: detail.name,
                            position: origin,
                            width: FOLDER_SIZE.width,
                            height: FOLDER_SIZE.height,
                            metadata: { folderId: "", name: detail.name, mode: "read", path: detail.path },
                        },
                    }]);
                    return;
                }
                const folderId = await registerFolder(detail.handle!);
                if (!folderId) return;
                await rememberFolder(ctx.storage, detail.handle!, folderId);
                await canvas.transact([{
                    type: "add_node",
                    node: {
                        id: crypto.randomUUID(),
                        type: FOLDER_NODE,
                        title: detail.name,
                        position: origin,
                        width: FOLDER_SIZE.width,
                        height: FOLDER_SIZE.height,
                        metadata: { folderId, name: detail.name, mode: "readwrite" },
                    },
                }]);
            })().catch((error) => console.error("[workdesk] 文件夹拖入失败", error));
        };

        window.addEventListener("dragover", onDragOver, true);
        window.addEventListener("drop", onDrop, true);
        window.addEventListener(FOLDER_DROP_EVENT, onFolderDrop as EventListener);
        window.addEventListener(CANVAS_FILES_EVENT, onCanvasFiles);
        return () => {
            window.removeEventListener("dragover", onDragOver, true);
            window.removeEventListener("drop", onDrop, true);
            window.removeEventListener(FOLDER_DROP_EVENT, onFolderDrop as EventListener);
            window.removeEventListener(CANVAS_FILES_EVENT, onCanvasFiles);
        };
    }, [canvas, ctx, view]);

    return <div ref={anchor} style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0 }} />;
}
