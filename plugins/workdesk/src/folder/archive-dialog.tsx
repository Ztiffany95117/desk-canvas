import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FolderPlus, X } from "lucide-react";
import type { PluginCanvasOverlay, PluginContext } from "@infinite-canvas/plugin-sdk";
import { directoryPicker } from "../shelf/model";
import { archiveTo, closeArchive, createFolder, folderChoices, readArchiveRequest, resolveFolder, subscribeArchive } from "./archive";

const SPAN = 20000;

function ArchiveDialogBody({ ctx }: { ctx: PluginContext }) {
    const request = useSyncExternalStore(subscribeArchive, readArchiveRequest, readArchiveRequest);
    const canvas = useMemo(() => ctx.canvas(), [ctx]);
    const anchor = useRef<HTMLDivElement | null>(null);
    const [center, setCenter] = useState({ x: 0, y: 0 });
    const [folders, setFolders] = useState<{ id: string; name: string }[]>([]);
    const [busy, setBusy] = useState("");
    const [note, setNote] = useState("");

    useEffect(() => {
        if (!request) return;
        setNote("");
        void folderChoices(ctx).then(setFolders).catch(() => setFolders([]));
    }, [ctx, request]);

    // 把对话框钉在屏幕正中间：量出世界原点在屏幕上的位置，再反算世界坐标（1/k 反向缩放保持屏幕尺寸）。
    useLayoutEffect(() => {
        if (!request) return;
        const measure = () => {
            const rect = anchor.current?.getBoundingClientRect();
            if (!rect) return;
            const k = canvas.getSnapshot().viewport.k || 1;
            const x = (window.innerWidth / 2 - rect.left) / k;
            const y = (window.innerHeight / 2 - rect.top) / k;
            setCenter((old) => (Math.abs(old.x - x) < 0.5 && Math.abs(old.y - y) < 0.5 ? old : { x, y }));
        };
        measure();
        window.addEventListener("resize", measure);
        const stop = canvas.subscribe(measure);
        return () => {
            window.removeEventListener("resize", measure);
            stop();
        };
    }, [canvas, request]);

    useEffect(() => {
        if (!request) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            closeArchive();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [request]);

    if (!request) return null;
    const ids = request.ids;
    const k = canvas.getSnapshot().viewport.k || 1;

    const run = async (label: string, pick: () => Promise<FileSystemDirectoryHandle | null>) => {
        if (busy) return;
        setBusy(label);
        setNote("");
        try {
            const handle = await pick();
            if (!handle) {
                setBusy("");
                return;
            }
            const result = await archiveTo(ctx, canvas, ids, handle);
            if (result.written === 0) {
                setNote(result.error ?? "没有写入任何文件");
                setBusy("");
                return;
            }
            setNote(`已写入 ${result.written} 个文件${result.skipped > 0 ? `，跳过 ${result.skipped} 个无素材的节点` : ""}`);
            closeArchive();
        } catch (error) {
            setNote(error instanceof Error ? error.message : "归档失败");
            setBusy("");
        }
    };

    return <div className="wd-modal-backdrop" style={{ left: -SPAN, top: -SPAN, width: SPAN * 2, height: SPAN * 2 }}
        onPointerDown={() => { if (!busy) closeArchive(); }}>
        <div ref={anchor} style={{ position: "absolute", left: SPAN, top: SPAN, width: 0, height: 0 }} />
        <div className="wd-modal" style={{ left: center.x + SPAN, top: center.y + SPAN, transform: `translate(-50%, -50%) scale(${1 / k})` }}
            onPointerDown={(event) => event.stopPropagation()}>
            <header className="wd-modal-head">
                <span>移入文件夹</span>
                <button type="button" className="wd-icon-btn" title="关闭" onClick={() => closeArchive()}><X size={14} /></button>
            </header>
            <p className="wd-modal-note">选中的 {ids.length} 个内容会复制到文件夹，写入成功后从画布移除。</p>
            <div className="wd-modal-list">
                {folders.map((folder) => <button key={folder.id} type="button" className="wd-modal-row" disabled={!!busy}
                    onClick={() => void run(folder.name, () => resolveFolder(folder.id, true))}>
                    <span className="wd-modal-name">{folder.name}</span>
                    {busy === folder.name ? <span className="wd-dim">写入中…</span> : null}
                </button>)}
                <button type="button" className="wd-modal-row" disabled={!!busy}
                    onClick={() => void run("新建文件夹", async () => {
                        const picker = directoryPicker();
                        if (!picker) throw new Error("当前浏览器不支持选择文件夹，请用 Chrome 打开");
                        const handle = await picker({ mode: "readwrite", id: "workdesk-archive" });
                        await createFolder(ctx, handle);
                        return handle;
                    })}>
                    <FolderPlus size={14} />
                    <span className="wd-modal-name">选择文件夹并移入</span>
                </button>
            </div>
            {note ? <p className="wd-modal-note wd-error">{note}</p> : null}
        </div>
    </div>;
}

/** 归档对话框：渲染在画布世界坐标里，用 1/k 反向缩放保持屏幕尺寸，遮罩覆盖整个可视区。 */
export const archiveDialogOverlay: PluginCanvasOverlay = {
    Content: ({ ctx }) => <ArchiveDialogBody ctx={ctx} />,
};
