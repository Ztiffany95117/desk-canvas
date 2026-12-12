import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, ChevronDown, ChevronRight, File as FileIcon, FileText, Folder as FolderIcon, FolderPlus, FolderTree, ImageIcon, LoaderCircle, RefreshCw, ShieldAlert, Trash2, Video } from "lucide-react";
import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { directoryPicker, dropHandle, entriesOf, formatSize, listChildren, listTree, loadHandle, permission, readFolders, saveHandle, writeFolders, type FolderStatus, type ShelfEntry, type ShelfFolder, type ShelfKind, type ShelfSubfolder } from "./model";
import { registerFolder, rememberFolder, resolveHandle, writeFiles } from "../folder/model";
import { SHELF_DROP_EVENT } from "../file/intake";
import { reportWrite } from "../file/receipt";
import { useShelfDrag } from "./drag";
import { hasFolderBridge, listPath, listPathInfo, writePathFiles, type PathEntry } from "../file/path-source";
import { thumbUrlFor } from "../file/thumb";

type Slot = { folder: ShelfFolder; status: FolderStatus; entries: ShelfEntry[]; folders: ShelfSubfolder[]; message?: string; all?: ShelfEntry[]; truncated?: boolean };

const FILTERS: { value: ShelfKind | "all"; label: string }[] = [
    { value: "all", label: "全部" },
    { value: "image", label: "图片" },
    { value: "video", label: "视频" },
    { value: "audio", label: "音频" },
    { value: "text", label: "文档" },
];

const SORTS = [
    { value: "name", label: "名称" },
    { value: "modified", label: "时间" },
    { value: "size", label: "大小" },
] as const;

const COMPARATORS = {
    name: (a: ShelfEntry, b: ShelfEntry) => a.name.localeCompare(b.name, "zh-Hans-CN", { numeric: true }),
    modified: (a: ShelfEntry, b: ShelfEntry) => b.modified - a.modified,
    size: (a: ShelfEntry, b: ShelfEntry) => b.size - a.size,
};

function extensionOf(name: string) {
    const index = name.lastIndexOf(".");
    return index > 0 && index < name.length - 1 ? name.slice(index + 1).toUpperCase() : "FILE";
}

function KindIcon({ entry }: { entry: ShelfEntry }) {
    if (entry.kind === "video") return <Video size={22} />;
    if (entry.kind === "audio") return <AudioLines size={22} />;
    if (entry.kind === "text") return <FileText size={22} />;
    return <FileIcon size={22} />;
}

// 缩略图按需创建 object URL，卸载时释放，避免一次列出几百个文件就占用内存。
function Thumbnail({ entry }: { entry: ShelfEntry }) {
    const [url, setUrl] = useState<string>();
    useEffect(() => {
        if (entry.kind !== "image") return;
        const direct = entry.thumbUrl ?? entry.url;
        if (direct) { setUrl(direct); return; }
        if (!entry.file) return;
        let alive = true;
        let created: string | undefined;
        void thumbUrlFor(entry.file).then((next) => {
            if (!next) return;
            if (!alive) { URL.revokeObjectURL(next); return; }
            created = next;
            setUrl(next);
        });
        return () => { alive = false; if (created) URL.revokeObjectURL(created); };
    }, [entry]);
    if (entry.kind === "image" && url) return <img className="wd-thumb" src={url} alt={entry.name} loading="lazy" draggable={false} />;
    return <span className="wd-thumb"><KindIcon entry={entry} /></span>;
}

function preview(entry: ShelfEntry) {
    const url = entry.url ?? (entry.file ? URL.createObjectURL(entry.file) : null);
    if (url) window.open(url, "_blank", "noopener");
}

type StartDrag = (event: React.PointerEvent, entry: ShelfEntry) => void;
type StartFolderDrag = (event: React.PointerEvent, name: string, resolve: () => Promise<FileSystemDirectoryHandle | null>, path?: string) => void;

// 非图片文件统一压成一行：图标 + 文件名 + 扩展名 + 大小，比大卡片省一半以上高度。
function FileRows({ entries, onStart }: { entries: readonly ShelfEntry[]; onStart: StartDrag }) {
    return <div className="wd-rows">{entries.map((entry) => <div className="wd-row" key={entry.key} onPointerDown={(event) => onStart(event, entry)} onDoubleClick={() => preview(entry)} title={`拖到画布或文件夹卡片 · ${entry.name}`}>
        <Thumbnail entry={entry} />
        <span className="wd-name" title={entry.name}>{entry.name}</span>
        <span className="wd-ext">{extensionOf(entry.name)}</span>
        <span className="wd-dim">{formatSize(entry.size)}</span>
    </div>)}</div>;
}

function FileCards({ entries, onStart }: { entries: readonly ShelfEntry[]; onStart: StartDrag }) {
    return <div className="wd-grid">{entries.map((entry) => <div className="wd-card" key={entry.key} onPointerDown={(event) => onStart(event, entry)} onDoubleClick={() => preview(entry)} title={`拖到画布或文件夹卡片 · ${entry.name}`}>
        <div className="wd-thumb-wrap"><Thumbnail entry={entry} /><span className="wd-ext">{extensionOf(entry.name)}</span></div>
        <span className="wd-label" title={entry.name}>{entry.name}</span>
    </div>)}</div>;
}

// 网格模式只把图片铺成卡片，其余类型一律走紧凑行，避免一堆大空格子。
function FileList({ entries, mode, onStart }: { entries: readonly ShelfEntry[]; mode: "grid" | "list"; onStart: StartDrag }) {
    const images = mode === "grid" ? entries.filter((entry) => entry.kind === "image") : [];
    const others = mode === "grid" ? entries.filter((entry) => entry.kind !== "image") : entries;
    return <>
        {!!images.length && <FileCards entries={images} onStart={onStart} />}
        {!!others.length && <FileRows entries={others} onStart={onStart} />}
    </>;
}

function shape(entries: readonly ShelfEntry[], keyword: string, filter: ShelfKind | "all", sort: (typeof SORTS)[number]["value"]): ShelfEntry[] {
    return [...entries]
        .filter((entry) => (filter === "all" || entry.kind === filter) && (!keyword || entry.name.toLowerCase().includes(keyword)))
        .sort(COMPARATORS[sort]);
}

// 链接文件夹的路径行转成置物架条目；句柄文件夹直接给 ShelfEntry。
function pathFiles(rows: readonly PathEntry[]): ShelfEntry[] {
    return rows.filter((row) => row.kind !== "folder").map((row) => ({
        key: row.path,
        name: row.name,
        kind: (row.kind === "other" ? "file" : row.kind) as ShelfKind,
        size: row.size ?? 0,
        modified: row.modified ?? 0,
        path: row.path,
        url: row.url,
        thumbUrl: row.thumbUrl,
    }));
}

function pathFolders(rows: readonly PathEntry[]): ShelfSubfolder[] {
    return rows.filter((row) => row.kind === "folder").map((row) => ({ name: row.name, path: row.path, osPath: row.path }));
}

// 链接文件夹拿不到句柄，按路径逐层递归；深度与总量和句柄版一致，避免大目录卡死。
async function listPathTree(root: string): Promise<ShelfEntry[]> {
    const out: ShelfEntry[] = [];
    const walk = async (path: string, depth: number): Promise<void> => {
        if (depth > 3 || out.length >= 400) return;
        const { entries } = await listPathInfo(path).catch(() => ({ entries: [] as PathEntry[], truncated: false }));
        for (const row of entries) {
            if (out.length >= 400) return;
            if (row.kind === "folder") { await walk(row.path, depth + 1); continue; }
            out.push({ key: row.path, name: row.name, kind: (row.kind === "other" ? "file" : row.kind) as ShelfKind, size: row.size ?? 0, modified: row.modified ?? 0, path: row.path, url: row.url, thumbUrl: row.thumbUrl });
        }
    };
    await walk(root, 0);
    return out;
}

// 子文件夹按需展开：点一下才读目录内容，避免一次递归扫全盘。
function DirNode({ name, path, handle, osPath, depth, keyword, filter, sort, mode, onStart, onStartFolder }: { name: string; path: string; handle?: FileSystemDirectoryHandle; osPath?: string; depth: number; keyword: string; filter: ShelfKind | "all"; sort: (typeof SORTS)[number]["value"]; mode: "grid" | "list"; onStart: StartDrag; onStartFolder: StartFolderDrag }) {
    const [open, setOpen] = useState(false);
    const [kids, setKids] = useState<{ folders: ShelfSubfolder[]; files: ShelfEntry[] }>();
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        if (!open || kids || busy || (!handle && !osPath)) return;
        setBusy(true);
        const reading = osPath
            ? listPath(osPath).then((rows) => ({ folders: pathFolders(rows), files: pathFiles(rows) }))
            : listChildren(handle!);
        void reading
            .then((next) => setKids({ folders: next.folders, files: next.files }))
            .catch(() => setKids({ folders: [], files: [] }))
            .finally(() => setBusy(false));
    }, [busy, handle, kids, open, osPath]);
    const files = kids ? shape(kids.files, keyword, filter, sort) : [];
    return <div className="wd-dir">
        <button type="button" className="wd-dir-head" onClick={() => setOpen((value) => !value)} onPointerDown={(event) => onStartFolder(event, name, async () => handle ?? null, osPath)} title={`拖到画布生成文件夹卡片 · ${path}`}>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <FolderIcon size={13} />
            <span className="wd-name" title={path}>{name}</span>
            <span className="wd-dim">{kids ? `${kids.files.length} 个` : busy ? "读取中…" : ""}</span>
        </button>
        {open ? <div className="wd-dir-body">
            {!kids && busy ? <p className="wd-empty">正在读取…</p> : null}
            {kids && depth < 3 ? kids.folders.map((folder) => <DirNode key={folder.path} name={folder.name} path={`${path}/${folder.name}`} handle={folder.handle} osPath={folder.osPath} depth={depth + 1} keyword={keyword} filter={filter} sort={sort} mode={mode} onStart={onStart} onStartFolder={onStartFolder} />) : null}
            {kids && !files.length && !kids.folders.length ? <p className="wd-empty">空文件夹</p> : null}
            {!!files.length && <FileList entries={files} mode={mode} onStart={onStart} />}
        </div> : null}
    </div>;
}

export function ShelfTab({ ctx }: { ctx: PluginContext }) {
    const [slots, setSlots] = useState<Slot[]>([]);
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState<ShelfKind | "all">("all");
    const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("name");
    const [mode, setMode] = useState<"grid" | "list">("grid");
    const [loading, setLoading] = useState(true);
    const [pathDraft, setPathDraft] = useState<string | null>(null);
    const [pathBusy, setPathBusy] = useState(false);
    const [pathError, setPathError] = useState("");
    const [notice, setNotice] = useState("");
    const [dropId, setDropId] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const slotsRef = useRef<Slot[]>([]);
    const { start, startFolder } = useShelfDrag();

    useEffect(() => { slotsRef.current = slots; }, [slots]);

    // 落点提示 4 秒后自动消失，避免一直占着置物架顶部。
    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(""), 4000);
        return () => window.clearTimeout(timer);
    }, [notice]);

    const persist = useCallback((next: Slot[]) => writeFolders(ctx.storage, next.filter((slot) => slot.folder.engine !== "session").map((slot) => slot.folder)), [ctx]);

    const patch = useCallback((id: string, change: Partial<Slot>) => setSlots((current) => current.map((slot) => slot.folder.id === id ? { ...slot, ...change } : slot)), []);

    const load = useCallback(async (folder: ShelfFolder, request = false) => {
        if (folder.engine === "path") {
            if (!folder.path) { patch(folder.id, { status: "missing", entries: [], folders: [] }); return; }
            patch(folder.id, { status: "loading", message: undefined });
            try {
                const { entries, truncated } = await listPathInfo(folder.path);
                patch(folder.id, { status: "ready", entries: pathFiles(entries), folders: pathFolders(entries), truncated });
            } catch (error) {
                patch(folder.id, { status: "error", entries: [], folders: [], message: error instanceof Error ? error.message : String(error) });
            }
            return;
        }
        if (folder.engine !== "fsa") return;
        patch(folder.id, { status: "loading", message: undefined });
        try {
            const handle = await loadHandle(folder.id);
            if (!handle) { patch(folder.id, { status: "missing", entries: [], folders: [] }); return; }
            if (!await permission(handle, request)) { patch(folder.id, { status: "auth", entries: [], folders: [] }); return; }
            const { folders, files, truncated } = await listChildren(handle);
            patch(folder.id, { status: "ready", entries: files, folders, truncated });
        } catch (error) {
            patch(folder.id, { status: "error", entries: [], folders: [], message: error instanceof Error ? error.message : String(error) });
        }
    }, [patch]);

    useEffect(() => {
        let closed = false;
        void (async () => {
            const folders = await readFolders(ctx.storage);
            if (closed) return;
            setSlots(folders.map((folder) => ({ folder, status: folder.engine === "session" ? "ready" : "loading", entries: [], folders: [] })));
            setLoading(false);
            for (const folder of folders) {
                if (closed) return;
                await load(folder);
            }
        })();
        return () => { closed = true; };
    }, [ctx, load]);

    const add = async () => {
        // 桌面版：粘贴路径直接读取，不弹目录选择框。
        if (hasFolderBridge()) {
            setPathError("");
            setPathDraft((value) => (value === null ? "" : null));
            return;
        }
        const picker = directoryPicker();
        if (!picker) { input.current?.click(); return; }
        try {
            const handle = await picker({ mode: "read", id: "workdesk-shelf" });
            const folder: ShelfFolder = { id: crypto.randomUUID(), name: handle.name, engine: "fsa", addedAt: Date.now() };
            await saveHandle(folder.id, handle);
            const next = [...slotsRef.current, { folder, status: "loading" as FolderStatus, entries: [], folders: [] }];
            setSlots(next);
            await persist(next);
            await load(folder);
        } catch (error) {
            if ((error as DOMException | undefined)?.name !== "AbortError") console.error("[workdesk] 添加文件夹", error);
        }
    };

    // 链接文件夹：校验路径可读后再加入置物架，只读展示。
    const submitPath = async () => {
        const path = (pathDraft ?? "").trim();
        if (!path) return;
        setPathBusy(true);
        try {
            await listPath(path);
            const name = path.split(/[\\/]/).filter(Boolean).pop() || path;
            const folder: ShelfFolder = { id: crypto.randomUUID(), name, engine: "path", path, addedAt: Date.now() };
            const next = [...slotsRef.current, { folder, status: "loading" as FolderStatus, entries: [], folders: [] }];
            setSlots(next);
            await persist(next);
            setPathDraft(null);
            setPathError("");
            await load(folder);
        } catch (error) {
            setPathError(error instanceof Error ? error.message : String(error));
        } finally {
            setPathBusy(false);
        }
    };

    // 没有 Folder Access API 的环境（例如桌面版）退回系统目录选择，只在本次会话里列出。
    const pickFallback = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = [...(event.target.files ?? [])];
        event.target.value = "";
        if (!files.length) return;
        const name = files[0].webkitRelativePath.split("/")[0] || "本地文件夹";
        const folder: ShelfFolder = { id: crypto.randomUUID(), name, engine: "session", addedAt: Date.now() };
        setSlots((current) => [...current, { folder, status: "ready", entries: entriesOf(files, `${name}/`), folders: [] }]);
    };

    useEffect(() => {
        if (input.current) input.current.webkitdirectory = true;
    }, []);

    // 从系统里把文件夹拖到置物架：有本机路径的直接按路径收进分区，浏览器只拿得到句柄；拖普通文件则写进目标分区。
    useEffect(() => {
        const onShelfDrop = (event: Event) => {
            const detail = (event as CustomEvent<{ files?: File[]; dirs?: { name: string; path?: string; handle?: FileSystemDirectoryHandle }[]; folderId?: string | null }>).detail;
            if (!detail) return;
            void (async () => {
                for (const dir of detail.dirs ?? []) {
                    if (dir.path) {
                        // 桌面版拖入的目录：先确认能读，再按路径分区保存，之后完全不需要授权。
                        try {
                            await listPath(dir.path);
                        } catch (error) {
                            const broken = [...slotsRef.current, { folder: { id: crypto.randomUUID(), name: dir.name, engine: "path" as const, path: dir.path, addedAt: Date.now() }, status: "error" as FolderStatus, entries: [], folders: [], message: error instanceof Error ? error.message : String(error) }];
                            slotsRef.current = broken;
                            setSlots(broken);
                            continue;
                        }
                        const folder: ShelfFolder = { id: crypto.randomUUID(), name: dir.name, engine: "path", path: dir.path, addedAt: Date.now() };
                        const next = [...slotsRef.current, { folder, status: "loading" as FolderStatus, entries: [], folders: [] }];
                        slotsRef.current = next;
                        setSlots(next);
                        await writeFolders(ctx.storage, [...await readFolders(ctx.storage), folder]);
                        await load(folder);
                        continue;
                    }
                    if (!dir.handle) continue;
                    const id = await registerFolder(dir.handle);
                    await rememberFolder(ctx.storage, dir.handle, id);
                    const folder: ShelfFolder = { id, name: dir.name, engine: "fsa", addedAt: Date.now() };
                    const next = [...slotsRef.current, { folder, status: "loading" as FolderStatus, entries: [], folders: [] }];
                    slotsRef.current = next;
                    setSlots(next);
                    await load(folder);
                }
                const files = detail.files ?? [];
                if (!files.length) return;
                const folderId = detail.folderId ?? "";
                const folder = slotsRef.current.find((slot) => slot.folder.id === folderId);
                if (!folder) {
                    // 没有落在具体分区上时不猜目标，让用户重新拖到分区里。
                    setNotice("拖到某个分区上才会写入：请在分区标题或文件区域松手");
                    return;
                }
                // 路径分区直接写本机目录，不申请任何授权。
                if (folder.folder.engine === "path" && folder.folder.path) {
                    const result = await writePathFiles(folder.folder.path, files);
                    reportWrite({ target: folder.folder.name, ...result });
                    await load(folder.folder);
                    return;
                }
                const resolved = await resolveHandle(folder.folder.id, "readwrite", true);
                if (!resolved.ok) { patch(folder.folder.id, { status: "auth" }); return; }
                const result = await writeFiles(resolved.handle, files);
                reportWrite({ target: folder.folder.name, ...result });
                await load(folder.folder);
            })().catch((error) => console.error("[workdesk] 置物架接收失败", error));
        };
        window.addEventListener(SHELF_DROP_EVENT, onShelfDrop);
        return () => window.removeEventListener(SHELF_DROP_EVENT, onShelfDrop);
    }, [ctx, load, patch]);

    const remove = async (id: string) => {
        const next = slotsRef.current.filter((slot) => slot.folder.id !== id);
        setSlots(next);
        await dropHandle(id).catch(() => undefined);
        await persist(next);
    };

    const collapse = async (id: string) => {
        const next = slotsRef.current.map((slot) => slot.folder.id === id ? { ...slot, folder: { ...slot.folder, collapsed: !slot.folder.collapsed } } : slot);
        setSlots(next);
        await persist(next);
    };

    const visible = useMemo(() => {
        const keyword = search.trim().toLowerCase();
        return slots.map((slot) => ({
            ...slot,
            entries: shape(slot.all ?? slot.entries, keyword, filter, sort),
        }));
    }, [slots, search, filter, sort]);

    const files = slots.reduce((total, slot) => total + slot.entries.length, 0);

    const showAll = async (slot: Slot) => {
        if (slot.all) { patch(slot.folder.id, { all: undefined }); return; }
        if (slot.folder.engine === "path" && slot.folder.path) { patch(slot.folder.id, { all: await listPathTree(slot.folder.path) }); return; }
        const handle = await loadHandle(slot.folder.id);
        if (!handle) return;
        patch(slot.folder.id, { all: await listTree(handle) });
    };

    return <div className="wd" data-workdesk-shelf="true">
        <div className="wd-bar">
            <Button size="sm" variant="outline" onClick={() => void add()}><FolderPlus size={14} />添加文件夹</Button>
            <Button size="icon-sm" variant="ghost" title="刷新全部" onClick={() => { for (const slot of slotsRef.current) void load(slot.folder); }}><RefreshCw size={14} /></Button>
            <span className="wd-grow" />
            <Button size="xs" variant="ghost" onClick={() => setMode(mode === "grid" ? "list" : "grid")} title={mode === "grid" ? "切换列表" : "切换网格"}>{mode === "grid" ? "列表" : "网格"}</Button>
        </div>
        {pathDraft !== null ? <div className="wd-bar">
            <Input className="wd-path-input" autoFocus value={pathDraft} placeholder="粘贴本机文件夹路径，例如 F:\\相册" onChange={(event) => setPathDraft(event.currentTarget.value)} onKeyDown={(event) => {
                if (event.key === "Enter") { event.preventDefault(); void submitPath(); }
                else if (event.key === "Escape") setPathDraft(null);
            }} />
            <Button size="sm" variant="outline" disabled={pathBusy || !pathDraft.trim()} onClick={() => void submitPath()}>{pathBusy ? "读取中…" : "添加"}</Button>
            <Button size="sm" variant="ghost" onClick={() => setPathDraft(null)}>取消</Button>
        </div> : null}
        {pathError ? <p className="wd-folder-error">{pathError}</p> : null}
        {notice ? <p className="wd-folder-error">{notice}</p> : null}
        <div className="wd-bar">
            <Input className="wd-search" value={search} placeholder="搜索文件" onChange={(event) => setSearch(event.currentTarget.value)} />
            <Select value={filter} onValueChange={(value) => setFilter(value as ShelfKind | "all")}>
                <SelectTrigger size="sm"><SelectValue /></SelectTrigger>
                <SelectContent>{FILTERS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={sort} onValueChange={(value) => setSort(value as typeof sort)}>
                <SelectTrigger size="sm"><SelectValue /></SelectTrigger>
                <SelectContent>{SORTS.map((item) => <SelectItem key={item.value} value={item.value}>按{item.label}</SelectItem>)}</SelectContent>
            </Select>
        </div>
        <div className="wd-scroll">
            {!slots.length && <p className="wd-empty">{loading ? "正在读取置物架…" : "还没有文件夹。添加后可以同时看到多个文件夹的内容，文件直接拖进画布。"}</p>}
            {visible.map((slot) => { const { folder, status, entries, folders, message, all, truncated } = slot; return <section className="wd-folder" key={folder.id} data-shelf-folder={folder.id} data-drop={dropId === folder.id ? "true" : undefined}
                onDragOver={(event) => { event.preventDefault(); if (dropId !== folder.id) setDropId(folder.id); }}
                onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropId(""); }}
                onDrop={() => setDropId("")}>
                <div className="wd-folder-head" onPointerDown={(event) => startFolder(event, folder.name, () => loadHandle(folder.id), folder.path)}>
                    <Button size="icon-xs" variant="ghost" onClick={() => void collapse(folder.id)} title={folder.collapsed ? "展开" : "收起"}>{folder.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</Button>
                    <span className="wd-name" title={folder.name}>{folder.name}</span>
                    <span className="wd-dim">{folder.engine === "session" ? "临时" : status === "ready" ? `${entries.length}${truncated ? "+" : ""} 个` : ""}</span>
                    <span className="wd-actions">
                        {status === "auth" && <Button size="icon-xs" variant="ghost" title="重新授权" onClick={() => void load(folder, true)}><ShieldAlert size={14} /></Button>}
                        <Button size="icon-xs" variant="ghost" disabled={folder.engine === "session"} title={all ? "只看当前层" : "显示全部文件（含子文件夹）"} onClick={() => void showAll(slot)}><FolderTree size={13} /></Button>
                        <Button size="icon-xs" variant="ghost" title="刷新" onClick={() => void load(folder)}><RefreshCw size={13} /></Button>
                        <Button size="icon-xs" variant="ghost" title="移除" onClick={() => void remove(folder.id)}><Trash2 size={13} /></Button>
                    </span>
                </div>
                {!folder.collapsed && status === "loading" && <p className="wd-empty"><LoaderCircle size={14} /> 正在读取…</p>}
                {!folder.collapsed && status === "auth" && <div className="wd-notice"><span>浏览器需要你重新允许访问这个文件夹。</span><Button size="xs" variant="outline" onClick={() => void load(folder, true)}>允许访问</Button></div>}
                {!folder.collapsed && status === "missing" && <div className="wd-notice"><span>{folder.engine === "path" ? "这个路径读不到，可能已被移动或没有权限。" : "这个文件夹的访问记录已丢失，请重新添加。"}</span><Button size="xs" variant="outline" onClick={() => void remove(folder.id)}>移除</Button></div>}
                {!folder.collapsed && status === "error" && <div className="wd-notice"><span>读取失败：{message}</span><Button size="xs" variant="outline" onClick={() => void load(folder, true)}>重试</Button></div>}
                {!folder.collapsed && status === "ready" && !all && folders.map((child) => <DirNode key={child.path} name={child.name} path={`${folder.name}/${child.name}`} handle={child.handle} osPath={child.osPath} depth={0} keyword={search.trim().toLowerCase()} filter={filter} sort={sort} mode={mode} onStart={start} onStartFolder={startFolder} />)}
                {!folder.collapsed && status === "ready" && !entries.length && !all && !folders.length && <p className="wd-empty">这里没有文件，也没有子文件夹</p>}
                {!folder.collapsed && status === "ready" && !!entries.length && <FileList entries={entries} mode={mode} onStart={start} />}
            </section>; })}
        </div>
        {!!slots.length && <div className="wd-dim">共 {files}{visible.some((slot) => slot.truncated) ? "+" : ""} 个文件 · 双击预览 · 任意文件都能拖到画布或文件夹卡片 · 文件夹可直接拖进来</div>}
        <input ref={input} type="file" multiple hidden onChange={pickFallback} />
    </div>;
}
