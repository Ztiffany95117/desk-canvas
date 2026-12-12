import { useCallback, useEffect, useRef, useState } from "react";
import { AudioLines, ChevronRight, File as FileIcon, FileText, Folder as FolderIcon, FolderOpen, FolderOutput, LayoutGrid, List, Maximize2, Minimize2, RotateCw, ShieldCheck, Upload, Video } from "lucide-react";
import type { CanvasNodeContext, CanvasNodeDefinition } from "@infinite-canvas/plugin-sdk";
import { directoryPicker, formatSize, kindOf, listChildren, listPreview, permission, type ShelfKind } from "../shelf/model";
import { copyPathFolderInto, hasFolderBridge, listPath, pathFileUrl, pickFolderPath, writePathFiles } from "../file/path-source";
import { reportWrite } from "../file/receipt";
import { thumbUrlFor } from "../file/thumb";
import { useShelfDrag } from "../shelf/drag";
import { FOLDER_NODE, FOLDER_SIZE, copyFolderInto, findFolderId, folderMeta, registerFolder, rememberFolder, resolveHandle, writeFiles, type FolderMeta } from "./model";

type Entry = { name: string; kind: ShelfKind; size: number; path?: string };
type LoadStatus = "loading" | "ready" | "auth" | "missing" | "error";
type PreviewItem = { key: string; name: string; kind: "folder" | ShelfKind; url?: string; path?: string };
type PreviewState = { status: LoadStatus; message?: string; count: number; items: PreviewItem[] };
type StackItem = { name: string; handle?: FileSystemDirectoryHandle; path?: string };
type KidsState = { status: LoadStatus; message?: string; folders: { name: string; handle?: FileSystemDirectoryHandle; path?: string }[]; entries: Entry[]; urls: Map<string, string> };

// 收起态只铺 9 格：子文件夹排前面，图片给缩略图，其它文件给图标，不为了统计去 getFile。
function usePreview(meta: FolderMeta) {
    const [state, setState] = useState<PreviewState>({ status: "loading", count: 0, items: [] });
    const urls = useRef<string[]>([]);
    const generation = useRef(0);

    const revoke = useCallback(() => {
        for (const url of urls.current) URL.revokeObjectURL(url);
        urls.current = [];
    }, []);

    const load = useCallback(async (request: boolean) => {
        const token = ++generation.current;
        if (meta.path) {
            setState((current) => ({ ...current, status: "loading" }));
            try {
                const rows = await listPath(meta.path);
                if (token !== generation.current) return;
                const folders = rows.filter((entry) => entry.kind === "folder");
                const files = rows.filter((entry) => entry.kind !== "folder");
                const items = [...folders, ...files].slice(0, 9).map((entry): PreviewItem => ({
                    key: entry.path ?? entry.name,
                    name: entry.name,
                    kind: entry.kind === "folder" ? "folder" : entry.kind === "other" ? "file" : entry.kind,
                    url: entry.thumbUrl ?? entry.url,
                    path: entry.path,
                }));
                revoke();
                setState({ status: "ready", count: rows.length, items });
            } catch (error) {
                if (token !== generation.current) return;
                revoke();
                setState({ status: "error", message: error instanceof Error ? error.message : String(error), count: 0, items: [] });
            }
            return;
        }
        if (!meta.folderId) {
            if (token === generation.current) setState({ status: "missing", count: 0, items: [] });
            return;
        }
        setState((current) => ({ ...current, status: "loading" }));
        const resolved = await resolveHandle(meta.folderId, meta.mode, request);
        if (token !== generation.current) return;
        if (!resolved.ok) {
            revoke();
            setState({ status: resolved.reason, count: 0, items: [] });
            return;
        }
        try {
            const preview = await listPreview(resolved.handle);
            if (token !== generation.current) return;
            const next: string[] = [];
            const items = await Promise.all(preview.items.map(async (entry): Promise<PreviewItem> => {
                const url = entry.file ? await thumbUrlFor(entry.file) : undefined;
                if (url) next.push(url);
                return { key: entry.name, name: entry.name, kind: entry.kind, url };
            }));
            revoke();
            urls.current = next;
            setState({ status: "ready", count: preview.count, items });
        } catch (error) {
            if (token !== generation.current) return;
            revoke();
            setState({ status: "error", message: error instanceof Error ? error.message : String(error), count: 0, items: [] });
        }
    }, [meta.folderId, meta.mode, meta.path, revoke]);

    useEffect(() => {
        void load(false);
        return () => { generation.current += 1; revoke(); };
    }, [load, revoke]);

    return { state, refresh: useCallback(() => void load(false), [load]), authorize: useCallback(() => void load(true), [load]) };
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

function FolderStatus({ state, onAuthorize, onRebind, onRetry }: { state: { status: LoadStatus; message?: string }; onAuthorize: () => void; onRebind: () => void; onRetry: () => void }) {
    if (state.status === "loading") return <p className="wd-folder-tip">正在读取…</p>;
    if (state.status === "auth") return <div className="wd-folder-tip">
        <span>需要访问授权</span>
        <button type="button" className="wd-link" onClick={onAuthorize}><ShieldCheck size={13} /> 授权</button>
    </div>;
    if (state.status === "missing") return <div className="wd-folder-tip">
        <span>文件夹句柄已失效，请重新选择目录。</span>
        <button type="button" className="wd-link" onClick={onRebind}><FolderOpen size={13} /> 重新选择目录</button>
    </div>;
    if (state.status === "error") return <div className="wd-folder-tip">
        <span>{state.message || "读取失败"}</span>
        <button type="button" className="wd-link" onClick={onRetry}><RotateCw size={13} /> 重试</button>
    </div>;
    return null;
}

// 桌面版新建的「链接文件夹」先显示路径输入框：粘贴本机路径即可读取，不需要目录授权；路径失效时也用它就地换路径。
function PathEntry({ ctx, initial = "", onCancel }: { ctx: CanvasNodeContext; initial?: string; onCancel?: () => void }) {
    const [value, setValue] = useState(initial);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);

    const submit = async () => {
        const path = value.trim();
        if (!path || busy) return;
        setBusy(true);
        setError("");
        try {
            await listPath(path);
            const name = path.split(/[\\/]/).filter(Boolean).pop() || path;
            ctx.updateMetadata({ path, name, folderId: "", mode: "read", lastError: undefined });
            ctx.updateNode({ title: name });
            onCancel?.();
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause));
        } finally {
            setBusy(false);
        }
    };

    return <div className="wd-path-entry" onDoubleClick={(event) => event.stopPropagation()}>
        <p className="wd-folder-tip">粘贴本机文件夹路径，直接读取，不需要授权。</p>
        <div className="wd-path-row">
            <input className="wd-path-input" value={value} placeholder="例如 F:\\相册" disabled={busy} onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => {
                if (event.key === "Enter") { event.preventDefault(); void submit(); }
            }} />
            <button type="button" className="wd-btn" disabled={busy || !value.trim()} onClick={() => void submit()}>{busy ? "读取中…" : "打开"}</button>
            {onCancel ? <button type="button" className="wd-btn" disabled={busy} onClick={onCancel}>取消</button> : null}
        </div>
        {error ? <p className="wd-folder-error">{error}</p> : null}
    </div>;
}

function FolderContent({ ctx }: { ctx: CanvasNodeContext }) {
    const meta = folderMeta(ctx.node.metadata);
    const preview = usePreview(meta ?? { folderId: "", name: "", mode: "read" });
    const input = useRef<HTMLInputElement>(null);
    const root = useRef<FileSystemDirectoryHandle | null>(null);
    const [dragging, setDragging] = useState(false);
    const [busy, setBusy] = useState(false);
    // 展开态写入 metadata，刷新后按原样恢复；旧卡片用宽高推断，不做数据迁移。
    const [open, setOpen] = useState(() => ctx.node.metadata?.expanded === true || ctx.node.width > FOLDER_SIZE.width + 1);
    const [view, setView] = useState<"grid" | "list">(ctx.node.metadata?.view === "list" ? "list" : "grid");
    const [revision, setRevision] = useState(0);
    const [stack, setStack] = useState<StackItem[]>([]);
    const [kids, setKids] = useState<KidsState | null>(null);
    const kidsUrls = useRef<Map<string, string>>(new Map());
    const kidsToken = useRef(0);
    const [exporting, setExporting] = useState(false);
    const [notice, setNotice] = useState("");
    const [receive, setReceive] = useState(false);
    // 子目录切换：保留旧内容直到新列表到达，避免闪一下「正在读取」；内容到达后换 key 播放入场动画。
    const [navigating, setNavigating] = useState(false);
    const [back, setBack] = useState(false);
    const [page, setPage] = useState(0);
    // 路径失效后就地换路径，不必删卡重建。
    const [editPath, setEditPath] = useState(false);
    const noticeTimer = useRef<number | undefined>(undefined);

    const current = stack.length ? stack[stack.length - 1].handle : undefined;
    const drag = useShelfDrag();
    // 多选时整组拖动：按下瞬间记录，避免后续选中变化导致拖出子项和宿主拖动同时启动。
    const groupPress = useRef(false);
    const isGroupDrag = () => {
        const ids = ctx.getSnapshot().selection.nodeIds;
        return ids.length > 1 && ids.includes(ctx.node.id);
    };
    // 宿主用 mousedown 启动节点拖动；单选时内容区先拦下来，多选时放行让宿主移动整组。
    const stopNodeDrag = (event: React.MouseEvent) => {
        if (!groupPress.current) event.stopPropagation();
    };

    const revokeKids = useCallback(() => {
        for (const url of kidsUrls.current.values()) URL.revokeObjectURL(url);
        kidsUrls.current = new Map();
    }, []);

    useEffect(() => {
        if (!receive) return;
        const timer = window.setTimeout(() => setReceive(false), 420);
        return () => window.clearTimeout(timer);
    }, [receive]);

    useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

    useEffect(() => () => revokeKids(), [revokeKids]);

    // 卡片里的文件和子文件夹也能拖到画布：复用置物架的指针拖拽，松手时在落点补一个 drop 事件。
    const dragFile = (event: React.PointerEvent, item: { name: string; kind?: ShelfKind; path?: string }) => {
        if (event.button !== 0 || groupPress.current) return;
        // 拦住宿主的节点拖动，卡片里的条目只负责把文件拖出去。
        event.stopPropagation();
        const entry = kids?.entries.find((candidate) => candidate.name === item.name);
        const handle = current ?? root.current;
        const resolve = handle ? () => handle.getFileHandle(item.name).then((fileHandle) => fileHandle.getFile()) : undefined;
        drag.start(event, { key: entry?.path ?? item.path ?? item.name, name: entry?.name ?? item.name, kind: entry?.kind ?? item.kind ?? "file", size: entry?.size ?? 0, modified: 0, path: entry?.path ?? item.path }, resolve);
    };

    const dragFolder = (folder: { name: string; handle?: FileSystemDirectoryHandle; path?: string }) => (event: React.PointerEvent) => {
        if (event.button !== 0 || groupPress.current) return;
        event.stopPropagation();
        drag.startFolder(event, folder.name, async () => folder.handle ?? null, folder.path);
    };

    // 双击卡片：像手机桌面一样把文件夹展开成网格/详情视图，同时把卡片放大。
    const toggleOpen = () => {
        const next = !open;
        setOpen(next);
        ctx.updateMetadata({ expanded: next });
        ctx.updateNode({ width: next ? 560 : FOLDER_SIZE.width, height: next ? 460 : FOLDER_SIZE.height });
        if (next) setRevision((value) => value + 1);
        else {
            setStack([]);
            setKids(null);
            revokeKids();
            setNavigating(false);
            setBack(false);
            void preview.refresh();
        }
    };

    // 目录里有图片默认网格，没有图片默认详情；用户手动切换过视图后不再自动改。
    const applyDefaultView = (entries: { kind: ShelfKind }[]) => {
        if (ctx.node.metadata?.view) return;
        setView(entries.some((entry) => entry.kind === "image") ? "grid" : "list");
    };

    // 收起态双击子文件夹：直接进入并展开卡片，而不是只把卡片放大。
    const expandTo = (items: StackItem[]) => {
        setOpen(true);
        ctx.updateMetadata({ expanded: true });
        ctx.updateNode({ width: 560, height: 460 });
        setStack(items);
        setBack(false);
        setRevision((value) => value + 1);
    };

    const enterFolder = async (folder: { name: string; path?: string }) => {
        if (open || !meta) return;
        if (meta.path) {
            if (folder.path) expandTo([{ name: meta.name || "根目录", path: meta.path }, { name: folder.name, path: folder.path }]);
            return;
        }
        const resolved = await resolveHandle(meta.folderId, meta.mode, true);
        if (!resolved.ok) { ctx.updateMetadata({ lastError: "需要文件夹的读取授权" }); return; }
        try {
            const handle = await resolved.handle.getDirectoryHandle(folder.name);
            expandTo([{ name: meta.name || "根目录", handle: resolved.handle }, { name: folder.name, handle }]);
        } catch (cause) {
            ctx.updateMetadata({ lastError: cause instanceof Error ? cause.message : String(cause) });
        }
    };

    // 展开态：列当前目录（含子文件夹）；用 token 丢弃过期结果，URL 在替换与卸载时回收。
    useEffect(() => {
        if (!open || !meta) return;
        const token = ++kidsToken.current;
        let alive = true;
        setNavigating(true);
        void (async () => {
            setKids((old) => old ?? { status: "loading", folders: [], entries: [], urls: new Map() });
            if (meta.path) {
                const dir = stack.length ? stack[stack.length - 1].path ?? meta.path : meta.path;
                try {
                    const rows = await listPath(dir);
                    if (!alive || token !== kidsToken.current) return;
                    const urls = new Map<string, string>();
                    for (const entry of rows) {
                        const url = entry.thumbUrl ?? entry.url;
                        if (url) urls.set(entry.name, url);
                    }
                    revokeKids();
                    kidsUrls.current = urls;
                    setKids({
                        status: "ready",
                        folders: rows.filter((entry) => entry.kind === "folder").map((entry) => ({ name: entry.name, path: entry.path })),
                        entries: rows.filter((entry) => entry.kind !== "folder").map((entry) => ({
                            name: entry.name,
                            kind: (entry.kind === "other" ? "file" : entry.kind) as ShelfKind,
                            size: entry.size ?? 0,
                            path: entry.path,
                        })),
                        urls,
                    });
                    applyDefaultView(rows.filter((entry) => entry.kind !== "folder"));
                    setNavigating(false);
                    setPage((value) => value + 1);
                } catch (error) {
                    if (!alive || token !== kidsToken.current) return;
                    setKids({ status: "error", message: error instanceof Error ? error.message : String(error), folders: [], entries: [], urls: new Map() });
                    setNavigating(false);
                    setPage((value) => value + 1);
                }
                return;
            }
            const resolved = await resolveHandle(meta.folderId, meta.mode, false);
            if (!alive || token !== kidsToken.current) return;
            if (!resolved.ok) {
                setKids({ status: resolved.reason, folders: [], entries: [], urls: new Map() });
                setNavigating(false);
                setPage((value) => value + 1);
                return;
            }
            root.current = resolved.handle;
            const handle = current ?? resolved.handle;
            try {
                const children = await listChildren(handle);
                if (!alive || token !== kidsToken.current) return;
                const urls = new Map<string, string>();
                for (const file of children.files) {
                    if (file.kind !== "image" || !file.file || urls.size >= 24) continue;
                    const url = await thumbUrlFor(file.file);
                    if (url) urls.set(file.name, url);
                }
                revokeKids();
                kidsUrls.current = urls;
                setKids({
                    status: "ready",
                    folders: children.folders.map((folder) => ({ name: folder.name, handle: folder.handle })),
                    entries: children.files.map((file) => ({ name: file.name, kind: file.kind, size: file.size })),
                    urls,
                });
                applyDefaultView(children.files);
                setNavigating(false);
                setPage((value) => value + 1);
            } catch (error) {
                if (!alive || token !== kidsToken.current) return;
                setKids({ status: "error", message: error instanceof Error ? error.message : String(error), folders: [], entries: [], urls: new Map() });
                setNavigating(false);
                setPage((value) => value + 1);
            }
        })();
        return () => { alive = false; };
    }, [open, meta?.folderId, meta?.mode, meta?.path, current, stack, revision, revokeKids]);

    const authorize = async () => {
        if (!meta || meta.path) return;
        const resolved = await resolveHandle(meta.folderId, meta.mode, true);
        if (resolved.ok) setRevision((value) => value + 1);
    };

    // 句柄失效后就地重选目录，保留卡片位置；同一目录复用已有 folderId。
    const rebind = async () => {
        if (meta?.path) {
            // 路径卡片失效（目录被移动/改名）时直接换路径，不必删卡重建。
            ctx.updateMetadata({ lastError: undefined });
            setEditPath(true);
            return;
        }
        const pick = directoryPicker();
        if (!pick) {
            ctx.updateMetadata({ lastError: "当前浏览器不支持选择本机文件夹，请使用 Chrome" });
            return;
        }
        try {
            const handle = await pick({ mode: "readwrite", id: "workdesk-folder" });
            if (!(await permission(handle, true, "readwrite"))) throw new Error("没有拿到文件夹的写入授权");
            const folderId = await findFolderId(ctx.storage, handle) ?? await registerFolder(handle);
            await rememberFolder(ctx.storage, handle, folderId);
            ctx.updateMetadata({ folderId, name: handle.name, mode: "readwrite", lastError: undefined });
            ctx.updateNode({ title: handle.name });
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            ctx.updateMetadata({ lastError: error instanceof Error ? error.message : String(error) });
        }
    };

    // 写盘入口：卡片上的图标选择文件、以及拖入（OS 文件或画布节点）都走这里。
    const store = async (files: File[]) => {
        if (!meta || !files.length) return;
        const target = meta.name || "文件夹";
        if (!meta.path && meta.mode !== "readwrite") {
            reportWrite({ target, error: "这个文件夹是只读的，需要在置物架里以读写方式添加" });
            return;
        }
        setBusy(true);
        try {
            // 链接文件夹按本机路径直写，桌面端不需要任何授权。
            const result = meta.path ? await writePathFiles(meta.path, files) : await saveIntoFolder(meta, files);
            reportWrite({ target, ...result });
            setNotice(result.failed.length ? `已放入 ${result.written.length} 个文件，${result.failed.length} 个失败` : `已放入 ${result.written.length} 个文件`);
            window.clearTimeout(noticeTimer.current);
            noticeTimer.current = window.setTimeout(() => setNotice(""), 2500);
            if (open) setRevision((value) => value + 1);
            else void preview.refresh();
        } catch (error) {
            reportWrite({ target, error: error instanceof Error ? error.message : String(error) });
        } finally {
            setBusy(false);
        }
    };

    // 统一拖入管线写完后广播，卡片据此刷新预览与列表（路径卡片按 path 匹配）。
    useEffect(() => {
        const folderId = meta?.folderId;
        const path = meta?.path;
        if (!folderId && !path) return;
        const onChanged = (event: Event) => {
            const detail = (event as CustomEvent<{ folderId?: string; path?: string; error?: string }>).detail;
            if (path ? detail?.path !== path : detail?.folderId !== folderId) return;
            if (detail.error) { ctx.updateMetadata({ lastError: detail.error }); return; }
            ctx.updateMetadata({ lastError: undefined });
            setReceive(true);
            if (open) setRevision((value) => value + 1);
            else void preview.refresh();
        };
        window.addEventListener("workdesk:folder-changed", onChanged);
        return () => window.removeEventListener("workdesk:folder-changed", onChanged);
    }, [ctx, meta?.folderId, meta?.path, open, preview.refresh]);

    // 拖入瞬间先抖一下卡片，写盘结果再由 folder-changed 驱动。
    useEffect(() => {
        const folderId = meta?.folderId;
        if (!folderId) return;
        const onDrop = (event: Event) => {
            const target = event.target instanceof HTMLElement ? event.target : null;
            if (target?.closest("[data-workdesk-folder]")?.getAttribute("data-workdesk-folder") === folderId) setReceive(true);
        };
        window.addEventListener("canvas:files-drop", onDrop);
        return () => window.removeEventListener("canvas:files-drop", onDrop);
    }, [meta?.folderId]);

    // 导出：选一个本机目录，在里面新建同名文件夹，再把卡片目录的内容（含子目录）复制进去。
    const exportTo = async () => {
        if (!meta || exporting) return;
        setExporting(true);
        try {
            if (meta.path) {
                // 链接文件夹同样走本机路径复制，不需要授权。
                const destination = await pickFolderPath();
                if (!destination) return;
                await copyPathFolderInto(meta.path, destination.path, meta.name || destination.name);
                ctx.updateMetadata({ lastError: undefined });
                setNotice(`已导出到 ${destination.path}`);
                window.clearTimeout(noticeTimer.current);
                noticeTimer.current = window.setTimeout(() => setNotice(""), 3000);
                return;
            }
            const pick = directoryPicker();
            if (!pick) {
                ctx.updateMetadata({ lastError: "当前浏览器不支持选择本机文件夹，请使用 Chrome" });
                return;
            }
            const destination = await pick({ mode: "readwrite", id: "workdesk-folder-export" });
            const resolved = await resolveHandle(meta.folderId, "read", true);
            if (!resolved.ok) throw new Error(resolved.reason === "missing" ? "文件夹已失效，请重新添加文件夹卡片" : "需要文件夹的读取授权");
            const result = await copyFolderInto(resolved.handle, destination, meta.name, ctx.plugin.signal);
            ctx.updateMetadata({ lastError: result.failed.length ? `有 ${result.failed.length} 个文件导出失败` : undefined });
            setNotice(`已导出 ${result.files} 个文件`);
            window.clearTimeout(noticeTimer.current);
            noticeTimer.current = window.setTimeout(() => setNotice(""), 2500);
        } catch (error) {
            if (error instanceof DOMException && error.name === "AbortError") return;
            ctx.updateMetadata({ lastError: error instanceof Error ? error.message : String(error) });
        } finally {
            setExporting(false);
        }
    };

    const openFile = (name: string): boolean => {
        if (meta?.path) {
            const entry = kids?.entries.find((item) => item.name === name);
            const url = entry?.path ? pathFileUrl(entry.path) : kidsUrls.current.get(name);
            if (!url) {
                ctx.updateMetadata({ lastError: `找不到文件：${name}（可能已被移动或删除）` });
                return false;
            }
            const win = window.open(url, "_blank");
            if (win) win.opener = null;
            return true;
        }
        const handle = current ?? root.current;
        if (!handle) {
            ctx.updateMetadata({ lastError: `还没有读到文件夹内容，无法打开 ${name}` });
            return false;
        }
        void handle.getFileHandle(name).then(async (fileHandle) => {
            const file = await fileHandle.getFile();
            const url = URL.createObjectURL(file);
            const win = window.open(url, "_blank");
            if (win) win.opener = null;
            else {
                const link = document.createElement("a");
                link.href = url;
                link.download = file.name;
                link.click();
            }
            window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }).catch(() => ctx.updateMetadata({ lastError: `打开失败：${name}（文件可能已被移动或删除）` }));
        return true;
    };

    // 进入子文件夹：保留当前列表，等新列表到达后整体替换并由 key 触发滑动动画。
    const openFolder = (folder: { name: string; handle?: FileSystemDirectoryHandle; path?: string }) => {
        if (meta?.path) {
            if (!folder.path) return;
            const base = stack.length ? stack : [{ name: meta.name || "根目录", path: meta.path }];
            setBack(false);
            setStack([...base, { name: folder.name, path: folder.path }]);
            return;
        }
        if (!folder.handle) return;
        const base = stack.length ? stack : root.current ? [{ name: meta?.name || "文件夹", handle: root.current }] : [];
        setBack(false);
        setStack([...base, { name: folder.name, handle: folder.handle }]);
    };

    const goBack = (length: number) => {
        setBack(true);
        setStack(stack.slice(0, length));
    };

    const toggleView = () => {
        const next = view === "grid" ? "list" : "grid";
        setView(next);
        ctx.updateMetadata({ view: next });
    };

    const error = typeof ctx.node.metadata?.lastError === "string" ? ctx.node.metadata.lastError : "";
    const folders = kids?.folders ?? [];
    const entries = kids?.entries ?? [];
    const empty = !folders.length && !entries.length;
    // 收起态最多 9 格，超出留一格显示 +N。
    const shownItems = preview.state.count > preview.state.items.length ? preview.state.items.slice(0, 8) : preview.state.items;
    const moreCount = preview.state.count - shownItems.length;
    // 展开态按数量选列数：少量条目铺满卡片，多了再退回自适应网格。
    const total = folders.length + entries.length;
    const columns = total === 1 ? 1 : total <= 4 ? 2 : total <= 9 ? 3 : 0;

    return <div
        className="wd-folder-card"
        data-workdesk-folder={meta?.folderId}
        data-workdesk-folder-name={meta?.name}
        data-workdesk-folder-mode={meta?.mode}
        data-workdesk-folder-path={meta?.path || undefined}
        data-canvas-file-drop="true"
        data-canvas-no-zoom="true"
        data-dragging={dragging ? "true" : "false"}
        data-open={open ? "true" : "false"}
        data-receive={receive ? "true" : "false"}
        onPointerDownCapture={() => {
            groupPress.current = isGroupDrag();
        }}
        onDragStart={(event) => {
            // 缩略图和按钮不要触发原生拖拽，拖出文件统一交给指针拖拽。
            event.preventDefault();
        }}
        onDoubleClick={(event) => {
            // 双击子文件夹/文件/面包屑是导航，不放大卡片。
            if ((event.target as HTMLElement).closest(".wd-tile, .wd-row, .wd-dir-row, .wd-crumb")) return;
            event.stopPropagation();
            toggleOpen();
        }}
        onDragOver={(event) => {
            if (meta?.path || meta?.mode !== "readwrite") return;
            event.preventDefault();
            event.stopPropagation();
            setDragging(true);
        }}
        onDragLeave={(event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            setDragging(false);
        }}
    >
        <div className="wd-folder-title">
            <FolderOpen size={14} />
            <span className="wd-folder-name">{meta?.name || "未绑定文件夹"}</span>
            <input ref={input} type="file" multiple hidden onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                void store(files);
            }} />
            <button type="button" className="wd-icon-btn" title="放入文件" aria-label="放入文件" disabled={busy || (!meta?.path && meta?.mode !== "readwrite")} onClick={(event) => { event.stopPropagation(); input.current?.click(); }}><Upload size={13} /></button>
            <button type="button" className="wd-icon-btn" title="导出到文件夹" aria-label="导出到文件夹" disabled={exporting || !meta} onClick={(event) => { event.stopPropagation(); void exportTo(); }}><FolderOutput size={13} /></button>
            <button type="button" className="wd-icon-btn" title={open ? "收起文件夹" : "展开文件夹"} aria-label={open ? "收起文件夹" : "展开文件夹"} onClick={(event) => { event.stopPropagation(); toggleOpen(); }}>{open ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
            {open ? <button type="button" className="wd-icon-btn" title="切换网格/详情" aria-label="切换网格/详情" onClick={(event) => { event.stopPropagation(); toggleView(); }}>{view === "grid" ? <List size={13} /> : <LayoutGrid size={13} />}</button> : null}
        </div>
        {meta?.path === "" || editPath ? <PathEntry ctx={ctx} initial={meta?.path} onCancel={meta?.path ? () => setEditPath(false) : undefined} /> : !open ? (preview.state.status !== "ready"
            ? <FolderStatus state={preview.state} onAuthorize={preview.authorize} onRebind={rebind} onRetry={preview.refresh} />
            : preview.state.count === 0
                ? <p className="wd-empty">空文件夹 · 拖文件到这里</p>
                : <div className="wd-folder-grid" onMouseDown={stopNodeDrag}>
                    {shownItems.map((item) => item.kind === "folder"
                        ? <button type="button" key={item.key} className="wd-folder-thumb wd-folder-thumb-tile" title={`双击打开 ${item.name}`} onPointerDown={dragFolder({ name: item.name, path: item.path })} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => { event.stopPropagation(); void enterFolder(item); }}><FolderIcon size={15} /><span>{item.name}</span></button>
                        : item.kind === "image" && item.url
                            ? <img key={item.key} src={item.url} alt={item.name} className="wd-folder-thumb" loading="lazy" draggable={false} onPointerDown={(event) => dragFile(event, item)} />
                            : <div key={item.key} className="wd-folder-thumb wd-folder-thumb-tile" onPointerDown={(event) => dragFile(event, item)}><KindIcon kind={item.kind} /><span>{item.name}</span></div>)}
                    {moreCount > 0 ? <div className="wd-folder-thumb wd-folder-thumb-more">+{moreCount}</div> : null}
                </div>)
            : <div className="wd-folder-body" onMouseDown={stopNodeDrag}>
                {stack.length ? <div className="wd-crumbs">
                    <button type="button" className="wd-crumb" onClick={() => goBack(1)}>{meta?.name || "根目录"}</button>
                    {stack.slice(1).map((item, index) => <span key={`${item.name}-${index}`} className="wd-crumb-wrap">
                        <ChevronRight size={12} />
                        <button type="button" className="wd-crumb" onClick={() => goBack(index + 2)}>{item.name}</button>
                    </span>)}
                </div> : null}
                <div className="wd-scroll">
                    <div key={`${stack.length}:${page}`} className="wd-folder-page" data-back={back ? "true" : "false"} data-navigating={navigating ? "true" : "false"}>
                    {kids?.status !== "ready" ? <FolderStatus state={kids ?? { status: "loading" }} onAuthorize={authorize} onRebind={rebind} onRetry={() => setRevision((value) => value + 1)} /> : empty ? <p className="wd-empty">这个文件夹还是空的。拖文件到卡片上就能存进去。</p> : view === "grid" ? (
                        <div className="wd-folder-grid-view" style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}>
                            {folders.map((folder) => <button type="button" key={`dir-${folder.name}`} className="wd-tile" data-kind="folder" onPointerDown={dragFolder(folder)} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => { event.stopPropagation(); openFolder(folder); }} title={folder.name}>
                                <span className="wd-tile-icon"><FolderIcon size={20} /></span>
                                <span className="wd-tile-name">{folder.name}</span>
                                <span className="wd-tile-size">文件夹</span>
                            </button>)}
                            {entries.map((entry, index) => <button type="button" key={`${entry.name}-${index}`} className="wd-tile" onPointerDown={(event) => dragFile(event, entry)} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => { event.stopPropagation(); openFile(entry.name); }} title={entry.name}>
                                {entry.kind === "image" && kids.urls.get(entry.name) ? <img src={kids.urls.get(entry.name)} alt="" className="wd-tile-thumb" loading="lazy" draggable={false} /> : <span className="wd-tile-icon"><KindIcon kind={entry.kind} /></span>}
                                <span className="wd-tile-name">{entry.name}</span>
                                <span className="wd-tile-size">{formatSize(entry.size)}</span>
                            </button>)}
                        </div>
                    ) : <>
                        {!!folders.length && <div className="wd-dir-list">{folders.map((folder) => <button type="button" key={folder.name} className="wd-dir-row" onPointerDown={dragFolder(folder)} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => { event.stopPropagation(); openFolder(folder); }} title="打开这个子文件夹">
                            <FolderIcon size={15} />
                            <span className="wd-row-name">{folder.name}</span>
                            <ChevronRight size={13} />
                        </button>)}</div>}
                        {!!entries.length && <div className="wd-rows">{entries.map((entry, index) => <button type="button" key={`${entry.name}-${index}`} className="wd-row" onPointerDown={(event) => dragFile(event, entry)} onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => { event.stopPropagation(); openFile(entry.name); }}>
                            <KindIcon kind={entry.kind} />
                            <span className="wd-row-name" title={entry.name}>{entry.name}</span>
                            <span className="wd-row-size">{formatSize(entry.size)}</span>
                        </button>)}</div>}
                    </>}
                    </div>
                </div>
            </div>}
        {busy || exporting || notice || error ? <div className="wd-folder-foot">
            <span>{busy ? "正在写入…" : exporting ? "正在导出…" : notice}</span>
            {error ? <span className="wd-folder-error">{error}</span> : null}
            {error && meta?.path ? <button type="button" className="wd-link" onClick={() => setEditPath(true)}>更换路径</button> : null}
            {error ? <button type="button" className="wd-link" onClick={() => ctx.updateMetadata({ lastError: undefined })}>关闭</button> : null}
        </div> : null}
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
    hidePanel: true,
    Content: ({ ctx }) => <FolderContent ctx={ctx} />,
};
