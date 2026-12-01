import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, ChevronRight, File as FileIcon, FileText, Folder as FolderIcon, FolderOpen, LayoutGrid, List, Maximize2, Minimize2, RefreshCw, ShieldCheck, Upload, Video } from "lucide-react";
import type { CanvasNodeContext, CanvasNodeDefinition } from "@infinite-canvas/plugin-sdk";
import { formatSize, kindOf, listChildren, listFileHandles, type ShelfKind } from "../shelf/model";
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

function KindIcon({ kind }: { kind: ShelfKind }) {
    if (kind === "image") return <FileIcon size={18} />;
    if (kind === "video") return <Video size={18} />;
    if (kind === "audio") return <AudioLines size={18} />;
    if (kind === "text" || kind === "pdf") return <FileText size={18} />;
    return <FileIcon size={18} />;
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
    const [open, setOpen] = useState(false);
    const [view, setView] = useState<"grid" | "list">("grid");
    const [stack, setStack] = useState<{ name: string; handle: FileSystemDirectoryHandle }[]>([]);
    const [kids, setKids] = useState<{ folders: { name: string; handle: FileSystemDirectoryHandle }[]; entries: Entry[]; urls: string[] } | null>(null);

    const current = stack.length ? stack[stack.length - 1].handle : undefined;

    // 双击卡片：像手机桌面一样把文件夹展开成网格/详情视图，同时把卡片放大。
    const toggleOpen = () => {
        const next = !open;
        setOpen(next);
        ctx.updateNode({ width: next ? 560 : FOLDER_SIZE.width, height: next ? 460 : FOLDER_SIZE.height });
        if (!next) { setStack([]); setKids(null); }
    };

    useEffect(() => {
        if (!open || !meta) return;
        let cancelled = false;
        void (async () => {
            const resolved = await resolveHandle(meta.folderId, meta.mode, false);
            if (!resolved.ok) { if (!cancelled) setKids(null); return; }
            const handle = current ?? resolved.handle;
            if (!stack.length) setStack([{ name: meta.name, handle }]);
            try {
                const children = await listChildren(handle, 300);
                if (cancelled) return;
                const entries: Entry[] = children.files.map((file) => ({ name: file.name, kind: file.kind, size: file.size }));
                const urls: string[] = [];
                for (const file of children.files) {
                    if (file.kind === "image" && urls.length < 24) urls.push(URL.createObjectURL(file.file));
                }
                setKids((old) => { for (const url of old?.urls ?? []) URL.revokeObjectURL(url); return { folders: children.folders.map((folder) => ({ name: folder.name, handle: folder.handle })), entries, urls }; });
            } catch {
                if (!cancelled) setKids({ folders: [], entries: [], urls: [] });
            }
        })();
        return () => { cancelled = true; };
    }, [open, meta?.folderId, meta?.mode, current, stack.length, meta]);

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
            if (open) setKids(null);
        } catch (error) {
            ctx.updateMetadata({ lastError: error instanceof Error ? error.message : String(error) });
        } finally {
            setBusy(false);
        }
    };

    const openFile = (name: string) => {
        const handle = current ?? stack[0]?.handle;
        if (!handle) return;
        void handle.getFileHandle(name).then(async (fileHandle) => {
            const file = await fileHandle.getFile();
            window.open(URL.createObjectURL(file), "_blank", "noopener");
        }).catch(() => undefined);
    };

    const count = state.entries.length;
    const error = typeof ctx.node.metadata?.lastError === "string" ? ctx.node.metadata.lastError : "";
    const folders = kids?.folders ?? [];
    const entries = kids?.entries ?? [];
    const empty = !folders.length && !entries.length;

    return <div
        className="wd-folder-card"
        data-workdesk-folder={meta?.folderId}
        data-dragging={dragging ? "true" : "false"}
        data-open={open ? "true" : "false"}
        onDoubleClick={(event) => { event.stopPropagation(); toggleOpen(); }}
        onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); event.stopPropagation(); setDragging(false); void drop(Array.from(event.dataTransfer.files)); }}
    >
        <div className="wd-folder-title">
            <FolderOpen size={14} />
            <span className="wd-folder-name">{meta?.name || "未绑定文件夹"}</span>
            <span className="wd-folder-count">{state.status === "ready" ? `${count} 个文件` : ""}</span>
            <button type="button" className="wd-icon-btn" title={open ? "收起文件夹" : "展开文件夹"} onClick={(event) => { event.stopPropagation(); toggleOpen(); }}>{open ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
            {open ? <button type="button" className="wd-icon-btn" title="切换网格/详情" onClick={(event) => { event.stopPropagation(); setView(view === "grid" ? "list" : "grid"); }}>{view === "grid" ? <List size={13} /> : <LayoutGrid size={13} />}</button> : null}
        </div>
        {!open ? (state.status === "ready" ? <div className="wd-folder-grid">
            {state.previews.map((url, index) => <img key={url} src={url} alt="" className="wd-folder-thumb" loading="lazy" data-index={index} />)}
            {Array.from({ length: Math.max(0, 9 - state.previews.length) }).map((_, index) => <div key={`empty-${index}`} className="wd-folder-thumb wd-folder-thumb-empty" />)}
        </div> : <FolderStatus state={state} onAuthorize={authorize} />) : <div className="wd-folder-body">
            {stack.length ? <div className="wd-crumbs">
                <button type="button" className="wd-crumb" onClick={() => { setStack(stack.slice(0, 1)); }}>{meta?.name || "根目录"}</button>
                {stack.slice(1).map((item, index) => <span key={`${item.name}-${index}`} className="wd-crumb-wrap">
                    <ChevronRight size={12} />
                    <button type="button" className="wd-crumb" onClick={() => setStack(stack.slice(0, index + 2))}>{item.name}</button>
                </span>)}
            </div> : null}
            <div className="wd-scroll">
                {state.status !== "ready" ? <FolderStatus state={state} onAuthorize={authorize} /> : empty ? <p className="wd-empty">这个文件夹还是空的。拖文件到卡片上就能存进去。</p> : <>
                    {!!folders.length && <div className="wd-dir-list">{folders.map((folder) => <button type="button" key={folder.name} className="wd-dir-row" onClick={() => { setStack((old) => old.length ? [...old, { name: folder.name, handle: folder.handle }] : [{ name: meta?.name || "文件夹", handle: folder.handle }]); setKids(null); }} title="打开这个子文件夹">
                        <FolderIcon size={15} />
                        <span className="wd-row-name">{folder.name}</span>
                        <ChevronRight size={13} />
                    </button>)}</div>}
                    {!!entries.length && (view === "grid"
                        ? <div className="wd-folder-grid-view">{entries.map((entry, index) => <button type="button" key={`${entry.name}-${index}`} className="wd-tile" onClick={() => openFile(entry.name)} title={entry.name}>
                            {entry.kind === "image" && kids?.urls[index] ? <img src={kids.urls[index]} alt="" className="wd-tile-thumb" loading="lazy" /> : <KindIcon kind={entry.kind} />}
                            <span className="wd-tile-name">{entry.name}</span>
                            <span className="wd-tile-size">{formatSize(entry.size)}</span>
                        </button>)}</div>
                        : <div className="wd-rows">{entries.map((entry, index) => <button type="button" key={`${entry.name}-${index}`} className="wd-row" onClick={() => openFile(entry.name)}>
                            <KindIcon kind={entry.kind} />
                            <span className="wd-row-name" title={entry.name}>{entry.name}</span>
                            <span className="wd-row-size">{formatSize(entry.size)}</span>
                        </button>)}</div>)}
                </>}
            </div>
        </div>}
        <div className="wd-folder-foot">
            <span>{busy ? "正在写入…" : open ? "双击收起" : meta?.mode === "readwrite" ? "拖文件即可存入 · 点右上角展开" : "只读文件夹 · 点右上角展开"}</span>
            {error ? <span className="wd-folder-error">{error}</span> : null}
        </div>
    </div>;
}

function FolderPanel({ ctx, onClose }: { ctx: CanvasNodeContext; onClose: () => void }) {
    const meta = folderMeta(ctx.node.metadata);
    const { state, authorize, refresh } = useFolder(meta ?? { folderId: "", name: "", mode: "read" });
    const input = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [view, setView] = useState<"grid" | "list">("grid");
    const [stack, setStack] = useState<{ name: string; handle: FileSystemDirectoryHandle }[]>([]);
    const [kids, setKids] = useState<{ folders: { name: string; handle: FileSystemDirectoryHandle }[]; entries: Entry[] } | null>(null);
    const [urls, setUrls] = useState<string[]>([]);

    const root = stack[0];
    const current = stack.length ? stack[stack.length - 1] : undefined;

    // 进入子文件夹后重新列出当前层；返回上一级时丢弃缓存。
    useEffect(() => {
        let cancelled = false;
        const target = current?.handle;
        if (!target) { setKids(null); return; }
        void (async () => {
            try {
                const children = await listChildren(target, 300);
                if (cancelled) return;
                const next: Entry[] = [];
                const previews: string[] = [];
                for (const file of children.files) {
                    next.push({ name: file.name, kind: file.kind, size: file.size });
                    if (file.kind === "image" && previews.length < 24) previews.push(URL.createObjectURL(file.file));
                }
                setKids({ folders: children.folders.map((folder) => ({ name: folder.name, handle: folder.handle })), entries: next });
                setUrls((old) => { for (const url of old) URL.revokeObjectURL(url); return previews; });
            } catch {
                if (!cancelled) setKids({ folders: [], entries: [] });
            }
        })();
        return () => { cancelled = true; };
    }, [current]);

    const enter = (name: string, handle: FileSystemDirectoryHandle) => setStack((old) => old.length ? [...old, { name, handle }] : [{ name: meta?.name || "文件夹", handle }]);
    const jump = (index: number) => setStack((old) => old.slice(0, index + 1));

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

    const openFile = (name: string) => {
        const handle = current?.handle;
        if (!handle) return;
        void handle.getFileHandle(name).then(async (fileHandle) => {
            const file = await fileHandle.getFile();
            window.open(URL.createObjectURL(file), "_blank", "noopener");
        }).catch(() => undefined);
    };

    const entries = kids?.entries ?? state.entries;
    const folders = kids?.folders ?? [];
    const empty = !entries.length && !folders.length;

    return <div data-canvas-no-zoom className="wd-folder-panel">
        <div className="wd-folder-panel-head">
            <div className="wd-folder-title">
                <FolderOpen size={14} />
                <span className="wd-folder-name">{meta?.name || "未绑定文件夹"}</span>
                <span className="wd-folder-count">{state.status === "ready" ? `${state.entries.length} 个文件` : ""}</span>
            </div>
            <div className="wd-bar">
                <button type="button" className="wd-btn" disabled={busy || meta?.mode !== "readwrite"} onClick={() => input.current?.click()} title="把文件存入这个文件夹"><Upload size={13} /> 放入文件</button>
                <button type="button" className="wd-btn" onClick={() => setView(view === "grid" ? "list" : "grid")} title="切换网格/详情">{view === "grid" ? <List size={13} /> : <LayoutGrid size={13} />}</button>
                <button type="button" className="wd-icon-btn" onClick={refresh} title="刷新"><RefreshCw size={13} /></button>
                <button type="button" className="wd-link" onClick={onClose}>关闭</button>
            </div>
        </div>
        <input ref={input} type="file" multiple hidden onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            void put(files);
        }} />
        {root ? <div className="wd-crumbs">
            <button type="button" className="wd-crumb" onClick={() => jump(0)}>{meta?.name || "根目录"}</button>
            {stack.slice(1).map((item, index) => <span key={`${item.name}-${index}`} className="wd-crumb-wrap">
                <ChevronRight size={12} />
                <button type="button" className="wd-crumb" onClick={() => jump(index + 1)}>{item.name}</button>
            </span>)}
        </div> : null}
        <div className="wd-scroll">
            {state.status !== "ready" ? <FolderStatus state={state} onAuthorize={authorize} /> : empty ? <p className="wd-empty">这个文件夹还是空的。拖文件到卡片上，或点「放入文件」。</p> : <>
                {!!folders.length && <div className="wd-dir-list">{folders.map((folder) => <button type="button" key={folder.name} className="wd-dir-row" onClick={() => enter(folder.name, folder.handle)} title="打开这个子文件夹">
                    <FolderIcon size={15} />
                    <span className="wd-row-name">{folder.name}</span>
                    <ChevronRight size={13} />
                </button>)}</div>}
                {!!entries.length && (view === "grid"
                    ? <div className="wd-folder-grid-view">{entries.map((entry, index) => <button type="button" key={`${entry.name}-${index}`} className="wd-tile" onClick={() => openFile(entry.name)} title={entry.name}>
                        {entry.kind === "image" && urls[index] ? <img src={urls[index]} alt="" className="wd-tile-thumb" loading="lazy" /> : <KindIcon kind={entry.kind} />}
                        <span className="wd-tile-name">{entry.name}</span>
                        <span className="wd-tile-size">{formatSize(entry.size)}</span>
                    </button>)}</div>
                    : <div className="wd-rows">{entries.map((entry, index) => <button type="button" key={`${entry.name}-${index}`} className="wd-row" onClick={() => openFile(entry.name)}>
                        <KindIcon kind={entry.kind} />
                        <span className="wd-row-name" title={entry.name}>{entry.name}</span>
                        <span className="wd-row-size">{formatSize(entry.size)}</span>
                    </button>)}</div>)}
            </>}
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
