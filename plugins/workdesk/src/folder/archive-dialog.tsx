import { useEffect, useState, useSyncExternalStore } from "react";
import { FolderPlus, X } from "lucide-react";
import type { PluginCanvasOverlay, PluginContext } from "@infinite-canvas/plugin-sdk";
import { directoryPicker } from "../shelf/model";
import { hasFolderBridge, pickFolderPath } from "../file/path-source";
import { archiveTo, closeArchive, createFolder, folderChoices, readArchiveRequest, resolveFolder, subscribeArchive, type ArchiveTarget } from "./archive";

type Runtime = {
    reactDom?: { createPortal?: (node: React.ReactNode, container: Element) => React.ReactNode };
};

/** 对话框本体：挂在 body 上，屏幕坐标居中，不受画布缩放与浮窗层级影响。 */
function ArchiveDialog({ ctx, ids }: { ctx: PluginContext; ids: readonly string[] }) {
    const [folders, setFolders] = useState<{ id: string; name: string; path?: string }[]>([]);
    const [busy, setBusy] = useState("");
    const [note, setNote] = useState("");

    useEffect(() => {
        void folderChoices(ctx).then(setFolders).catch(() => setFolders([]));
    }, [ctx]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            closeArchive();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, []);

    const run = async (label: string, target: () => Promise<ArchiveTarget>) => {
        if (busy) return;
        setBusy(label);
        setNote("");
        try {
            const chosen = await target();
            const canvas = ctx.canvas();
            const result = await archiveTo(ctx, canvas, ids, chosen);
            if (result.kept > 0) {
                setNote(`已写入 ${result.written} 个文件；${result.kept} 个节点写入失败，已保留在画布上`);
                setBusy("");
                return;
            }
            if (result.written === 0) {
                setNote(result.error ?? "没有写入任何文件");
                setBusy("");
                return;
            }
            closeArchive();
        } catch (error) {
            if (error instanceof Error && error.message === "已取消") setBusy("");
            else {
                setNote(error instanceof Error ? error.message : "归档失败");
                setBusy("");
            }
        }
    };

    return <div className="wd-modal-backdrop" onPointerDown={() => { if (!busy) closeArchive(); }}>
        <div className="wd-modal" onPointerDown={(event) => event.stopPropagation()}>
            <header className="wd-modal-head">
                <span>移入文件夹</span>
                <button type="button" className="wd-icon-btn" title="关闭" onClick={() => closeArchive()}><X size={14} /></button>
            </header>
            <p className="wd-modal-note">选中的 {ids.length} 个内容会复制到文件夹，写入成功后从画布移除；写入失败的内容会留在画布上。</p>
            <div className="wd-modal-list">
                {folders.map((folder) => <button key={folder.id} type="button" className="wd-modal-row" disabled={!!busy}
                    onClick={() => void run(folder.name, async (): Promise<ArchiveTarget> => {
                        if (folder.path) return { name: folder.name, path: folder.path };
                        const handle = await resolveFolder(folder.id, true);
                        if (!handle) throw new Error("这个文件夹打不开：到置物架里点「重新授权」，或选一个新目录");
                        return { name: folder.name, handle };
                    })}>
                    <span className="wd-modal-name">{folder.name}</span>
                    <span className="wd-dim">{folder.path ? "本机目录" : "浏览器目录"}</span>
                    {busy === folder.name ? <span className="wd-dim">写入中…</span> : null}
                </button>)}
                <button type="button" className="wd-modal-row" disabled={!!busy}
                    onClick={() => void run("选择文件夹并移入", async (): Promise<ArchiveTarget> => {
                        if (hasFolderBridge()) {
                            const picked = await pickFolderPath();
                            if (!picked) throw new Error("已取消");
                            return { name: picked.name, path: picked.path };
                        }
                        const picker = directoryPicker();
                        if (!picker) throw new Error("当前浏览器不支持选择文件夹，请用 Chrome 打开");
                        const handle = await picker({ mode: "readwrite", id: "workdesk-archive" });
                        await createFolder(ctx, handle);
                        return { name: handle.name, handle };
                    })}>
                    <FolderPlus size={14} />
                    <span className="wd-modal-name">选择文件夹并移入</span>
                </button>
            </div>
            {note ? <p className="wd-modal-note wd-error">{note}</p> : null}
        </div>
    </div>;
}

/** 用宿主导出的 react-dom 把对话框渲染到 body，保证盖在画布浮窗之上。 */
function ArchivePortal({ ctx }: { ctx: PluginContext }) {
    const request = useSyncExternalStore(subscribeArchive, readArchiveRequest, readArchiveRequest);
    const [host, setHost] = useState<HTMLDivElement | null>(null);

    useEffect(() => {
        const element = document.createElement("div");
        element.className = "wd-modal-host";
        document.body.appendChild(element);
        setHost(element);
        return () => {
            element.remove();
            setHost(null);
        };
    }, []);

    const portal = (globalThis as { InfiniteCanvasRuntime?: Runtime }).InfiniteCanvasRuntime?.reactDom?.createPortal;
    if (!host || !portal || !request) return null;
    return portal(<ArchiveDialog ctx={ctx} ids={request.ids} />, host);
}

export const archiveDialogOverlay: PluginCanvasOverlay = {
    Content: ({ ctx }) => <ArchivePortal ctx={ctx} />,
};
