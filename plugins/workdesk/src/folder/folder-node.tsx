import { useCallback, useEffect, useRef, useState } from "react";
import { FolderOpen, RefreshCw, ShieldCheck, Upload } from "lucide-react";
import type { CanvasNodeContext, CanvasNodeDefinition } from "@infinite-canvas/plugin-sdk";
import { formatSize, kindOf, listFileHandles, type ShelfKind } from "../shelf/model";
import { FOLDER_NODE, FOLDER_SIZE, folderMeta, resolveHandle, writeFiles, type FolderMeta } from "./model";

type Entry = { name: string; kind: ShelfKind; size: number };
type FolderState = { status: "loading" | "ready" | "auth" | "missing" | "error"; message?: string; entries: Entry[]; previews: string[] };

const EMPTY: FolderState = { status: "loading", entries: [], previews: [] };

function useFolder(meta: FolderMeta) {
    const [state, setState] = useState<FolderState>(EMPTY);
    const urls = useRef<string[]>([]);

    const revoke = useCallback(() => {
        for (const url of urls.current) URL.revokeObjectURL(url);
        urls.current = [];
    }, []);

    const load = useCallback(async (request: boolean) => {
        if (!meta.folderId) {
            setState({ status: "missing", entries: [], previews: [] });
            return;
        }
        setState((current) => ({ ...current, status: "loading" }));
        const resolved = await resolveHandle(meta.folderId, meta.mode, request);
        if (!resolved.ok) {
            revoke();
            setState({ status: resolved.reason, entries: [], previews: [] });
            return;
        }
        try {
            const handles = await listFileHandles(resolved.handle, 300);
            const entries: Entry[] = [];
            const previews: string[] = [];
            for (const fileHandle of handles) {
                const file = await fileHandle.getFile();
                const kind = kindOf(file.name);
                entries.push({ name: file.name, kind, size: file.size });
                if (kind === "image" && previews.length < 9) previews.push(URL.createObjectURL(file));
            }
            revoke();
            urls.current = previews;
            setState({ status: "ready", entries, previews });
        } catch (error) {
            revoke();
            setState({ status: "error", message: error instanceof Error ? error.message : String(error), entries: [], previews: [] });
        }
    }, [meta.folderId, meta.mode, revoke]);

    useEffect(() => {
        void load(false);
        return revoke;
    }, [load, revoke]);

    return { state, refresh: () => void load(false), authorize: () => void load(true) };
}

async function saveIntoFolder(meta: FolderMeta, files: readonly File[]) {
    const resolved = await resolveHandle(meta.folderId, meta.mode, true);
    if (!resolved.ok) throw new Error(resolved.reason === "missing" ? "文件夹已失效，请重新添加文件夹卡片" : "需要文件夹的写入授权");
    return writeFiles(resolved.handle, files);
}

function FolderStatus({ state, onAuthorize }: { state: FolderState; onAuthorize: () => void }) {
    if (state.status === "loading") return <p className="wd-folder-tip">正在读取…</p>;
    if (state.status === "auth") return <div className="wd-folder-tip">
        <span>需要访问授权</span>
        <button type="button" className="wd-link" onClick={onAuthorize}><ShieldCheck size={13} /> 授权</button>
    </div>;
    if (state.status === "missing") return <p className="wd-folder-tip">文件夹句柄已失效，请重新新建文件夹卡片。</p>;
    if (state.status === "error") return <p className="wd-folder-tip">{state.message || "读取失败"}</p>;
    return null;
}

function FolderContent({ ctx }: { ctx: CanvasNodeContext }) {
    const meta = folderMeta(ctx.node.metadata);
    const { state, authorize, refresh } = useFolder(meta ?? { folderId: "", name: "", mode: "read" });
    const [dragging, setDragging] = useState(false);
    const [busy, setBusy] = useState(false);

    const drop = async (files: File[]) => {
        if (!meta || meta.mode !== "readwrite") {
            ctx.updateMetadata({ lastError: "这个文件夹是只读的，需要在置物架里以读写方式添加" });
            return;
        }
        if (!files.length) return;
        setBusy(true);
        try {
            const result = await saveIntoFolder(meta, files);
            ctx.updateMetadata({ count: (ctx.node.metadata?.count as number ?? 0) + result.names.length, lastError: result.failed.length ? `有 ${result.failed.length} 个文件写入失败` : undefined });
            refresh();
        } catch (error) {
            ctx.updateMetadata({ lastError: error instanceof Error ? error.message : String(error) });
        } finally {
            setBusy(false);
        }
    };

    const count = state.entries.length;
    const error = typeof ctx.node.metadata?.lastError === "string" ? ctx.node.metadata.lastError : "";

    return <div
        className="wd-folder-card"
        data-dragging={dragging ? "true" : "false"}
        onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setDragging(false); void drop(Array.from(event.dataTransfer.files)); }}
    >
        <div className="wd-folder-title">
            <FolderOpen size={14} />
            <span className="wd-folder-name">{meta?.name || "未绑定文件夹"}</span>
            <span className="wd-folder-count">{state.status === "ready" ? `${count} 个文件` : ""}</span>
        </div>
        {state.status === "ready" ? <div className="wd-folder-grid">
            {state.previews.map((url, index) => <img key={url} src={url} alt="" className="wd-folder-thumb" loading="lazy" data-index={index} />)}
            {Array.from({ length: Math.max(0, 9 - state.previews.length) }).map((_, index) => <div key={`empty-${index}`} className="wd-folder-thumb wd-folder-thumb-empty" />)}
        </div> : <FolderStatus state={state} onAuthorize={authorize} />}
        <div className="wd-folder-foot">
            <span>{busy ? "正在写入…" : meta?.mode === "readwrite" ? "拖文件到这里即可存入" : "只读文件夹"}</span>
            {error ? <span className="wd-folder-error">{error}</span> : null}
        </div>
    </div>;
}

function FolderPanel({ ctx, onClose }: { ctx: CanvasNodeContext; onClose: () => void }) {
    const meta = folderMeta(ctx.node.metadata);
    const { state, authorize, refresh } = useFolder(meta ?? { folderId: "", name: "", mode: "read" });
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);

    const put = async (files: File[]) => {
        if (!meta || !files.length) return;
        setBusy(true);
        try {
            const result = await saveIntoFolder(meta, files);
            const failed = result.failed.length ? `，${result.failed.length} 个失败` : "";
            ctx.updateMetadata({ lastError: failed ? `写入 ${result.names.length} 个文件${failed}` : undefined });
            refresh();
        } catch (error) {
            ctx.updateMetadata({ lastError: error instanceof Error ? error.message : String(error) });
        } finally {
            setBusy(false);
        }
    };

    return <div data-canvas-no-zoom className="wd-folder-panel">
        <div className="wd-folder-panel-head">
            <div className="wd-folder-title">
                <FolderOpen size={14} />
                <span className="wd-folder-name">{meta?.name || "未绑定文件夹"}</span>
                <span className="wd-folder-count">{state.status === "ready" ? `${state.entries.length} 个文件` : ""}</span>
            </div>
            <div className="wd-bar">
                <button type="button" className="wd-btn" disabled={busy || meta?.mode !== "readwrite"} onClick={() => input.current?.click()} title="把文件存入这个文件夹"><Upload size={13} /> 放入文件</button>
                <button type="button" className="wd-icon-btn" onClick={refresh} title="刷新"><RefreshCw size={13} /></button>
                <button type="button" className="wd-link" onClick={onClose}>关闭</button>
            </div>
        </div>
        <input ref={input} type="file" multiple hidden onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void put(files);
        }} />
        <div className="wd-scroll">
            {state.status !== "ready" ? <FolderStatus state={state} onAuthorize={authorize} /> : state.entries.length === 0 ? <p className="wd-empty">这个文件夹还是空的。拖文件到卡片上，或点「放入文件」。</p> : <div className="wd-rows">
                {state.entries.map((entry) => <div key={entry.name} className="wd-row">
                    <span className="wd-row-name" title={entry.name}>{entry.name}</span>
                    <span className="wd-row-size">{formatSize(entry.size)}</span>
                </div>)}
            </div>}
        </div>
    </div>;
}

export const folderNode: CanvasNodeDefinition = {
    type: FOLDER_NODE,
    title: "文件夹",
    icon: <FolderOpen size={16} />,
    description: "画布上的磁盘文件夹，拖文件进去就存到本地",
    defaultSize: FOLDER_SIZE,
    defaultMetadata: { folderId: "", name: "", mode: "read" },
    showInCreateMenu: false,
    hidePanel: false,
    Content: ({ ctx }) => <FolderContent ctx={ctx} />,
    Panel: ({ ctx, onClose }) => <FolderPanel ctx={ctx} onClose={onClose} />,
    onDoubleClick: (ctx) => { ctx.openPanel(); return true; },
};
