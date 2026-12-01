import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, ChevronDown, ChevronRight, File as FileIcon, FileText, FolderPlus, ImageIcon, LoaderCircle, RefreshCw, ShieldAlert, Trash2, Video } from "lucide-react";
import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@infinite-canvas/plugin-sdk/ui/select";
import { directoryPicker, dropHandle, entriesOf, formatSize, listDirectory, loadHandle, permission, readFolders, saveHandle, writeFolders, type FolderStatus, type ShelfEntry, type ShelfFolder, type ShelfKind } from "./model";

type Slot = { folder: ShelfFolder; status: FolderStatus; entries: ShelfEntry[]; message?: string };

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

function importable(entry: ShelfEntry) {
    return entry.kind === "image" || entry.kind === "video" || entry.kind === "audio";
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
        const next = URL.createObjectURL(entry.file);
        setUrl(next);
        return () => URL.revokeObjectURL(next);
    }, [entry]);
    if (entry.kind === "image" && url) return <img className="wd-thumb" src={url} alt={entry.name} loading="lazy" draggable={false} />;
    return <span className="wd-thumb"><KindIcon entry={entry} /></span>;
}

function preview(entry: ShelfEntry) {
    window.open(URL.createObjectURL(entry.file), "_blank", "noopener");
}

function drag(event: React.DragEvent, entry: ShelfEntry) {
    if (!importable(entry)) return;
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData("text/plain", entry.name);
    event.dataTransfer.items.add(entry.file);
}

export function ShelfTab({ ctx }: { ctx: PluginContext }) {
    const [slots, setSlots] = useState<Slot[]>([]);
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState<ShelfKind | "all">("all");
    const [sort, setSort] = useState<(typeof SORTS)[number]["value"]>("name");
    const [mode, setMode] = useState<"grid" | "list">("grid");
    const [loading, setLoading] = useState(true);
    const input = useRef<HTMLInputElement>(null);
    const slotsRef = useRef<Slot[]>([]);

    useEffect(() => { slotsRef.current = slots; }, [slots]);

    const persist = useCallback((next: Slot[]) => writeFolders(ctx.storage, next.filter((slot) => slot.folder.engine === "fsa").map((slot) => slot.folder)), [ctx]);

    const patch = useCallback((id: string, change: Partial<Slot>) => setSlots((current) => current.map((slot) => slot.folder.id === id ? { ...slot, ...change } : slot)), []);

    const load = useCallback(async (folder: ShelfFolder, request = false) => {
        if (folder.engine !== "fsa") return;
        patch(folder.id, { status: "loading", message: undefined });
        try {
            const handle = await loadHandle(folder.id);
            if (!handle) { patch(folder.id, { status: "missing", entries: [] }); return; }
            if (!await permission(handle, request)) { patch(folder.id, { status: "auth", entries: [] }); return; }
            patch(folder.id, { status: "ready", entries: await listDirectory(handle) });
        } catch (error) {
            patch(folder.id, { status: "error", entries: [], message: error instanceof Error ? error.message : String(error) });
        }
    }, [patch]);

    useEffect(() => {
        let closed = false;
        void (async () => {
            const folders = await readFolders(ctx.storage);
            if (closed) return;
            setSlots(folders.map((folder) => ({ folder, status: folder.engine === "fsa" ? "loading" : "ready", entries: [] })));
            setLoading(false);
            for (const folder of folders) {
                if (closed) return;
                await load(folder);
            }
        })();
        return () => { closed = true; };
    }, [ctx, load]);

    const add = async () => {
        const picker = directoryPicker();
        if (!picker) { input.current?.click(); return; }
        try {
            const handle = await picker({ mode: "read", id: "workdesk-shelf" });
            const folder: ShelfFolder = { id: crypto.randomUUID(), name: handle.name, engine: "fsa", addedAt: Date.now() };
            await saveHandle(folder.id, handle);
            const next = [...slotsRef.current, { folder, status: "loading" as FolderStatus, entries: [] }];
            setSlots(next);
            await persist(next);
            await load(folder);
        } catch (error) {
            if ((error as DOMException | undefined)?.name !== "AbortError") console.error("[workdesk] 添加文件夹", error);
        }
    };

    // 没有 Folder Access API 的环境（例如桌面版）退回系统目录选择，只在本次会话里列出。
    const pickFallback = (event: React.ChangeEvent<HTMLInputElement>) => {
        const files = [...(event.target.files ?? [])];
        event.target.value = "";
        if (!files.length) return;
        const name = files[0].webkitRelativePath.split("/")[0] || "本地文件夹";
        const folder: ShelfFolder = { id: crypto.randomUUID(), name, engine: "session", addedAt: Date.now() };
        setSlots((current) => [...current, { folder, status: "ready", entries: entriesOf(files, `${name}/`) }]);
    };

    useEffect(() => {
        if (input.current) input.current.webkitdirectory = true;
    }, []);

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
            entries: [...slot.entries]
                .filter((entry) => (filter === "all" || entry.kind === filter) && (!keyword || entry.name.toLowerCase().includes(keyword)))
                .sort(COMPARATORS[sort]),
        }));
    }, [slots, search, filter, sort]);

    const files = slots.reduce((total, slot) => total + slot.entries.length, 0);

    return <div className="wd">
        <div className="wd-bar">
            <Button size="sm" variant="outline" onClick={() => void add()}><FolderPlus size={14} />添加文件夹</Button>
            <Button size="icon-sm" variant="ghost" title="刷新全部" onClick={() => { for (const slot of slotsRef.current) void load(slot.folder); }}><RefreshCw size={14} /></Button>
            <span className="wd-grow" />
            <Button size="xs" variant="ghost" onClick={() => setMode(mode === "grid" ? "list" : "grid")} title={mode === "grid" ? "切换列表" : "切换网格"}>{mode === "grid" ? "列表" : "网格"}</Button>
        </div>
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
            {visible.map(({ folder, status, entries, message }) => <section className="wd-folder" key={folder.id}>
                <div className="wd-folder-head">
                    <Button size="icon-xs" variant="ghost" onClick={() => void collapse(folder.id)} title={folder.collapsed ? "展开" : "收起"}>{folder.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</Button>
                    <span className="wd-name" title={folder.name}>{folder.name}</span>
                    <span className="wd-dim">{folder.engine === "session" ? "临时" : status === "ready" ? `${entries.length} 个` : ""}</span>
                    <span className="wd-actions">
                        {status === "auth" && <Button size="icon-xs" variant="ghost" title="重新授权" onClick={() => void load(folder, true)}><ShieldAlert size={14} /></Button>}
                        <Button size="icon-xs" variant="ghost" title="刷新" onClick={() => void load(folder)}><RefreshCw size={13} /></Button>
                        <Button size="icon-xs" variant="ghost" title="移除" onClick={() => void remove(folder.id)}><Trash2 size={13} /></Button>
                    </span>
                </div>
                {!folder.collapsed && status === "loading" && <p className="wd-empty"><LoaderCircle size={14} /> 正在读取…</p>}
                {!folder.collapsed && status === "auth" && <div className="wd-notice"><span>浏览器需要你重新允许访问这个文件夹。</span><Button size="xs" variant="outline" onClick={() => void load(folder, true)}>允许访问</Button></div>}
                {!folder.collapsed && status === "missing" && <div className="wd-notice"><span>这个文件夹的访问记录已丢失，请重新添加。</span><Button size="xs" variant="outline" onClick={() => void remove(folder.id)}>移除</Button></div>}
                {!folder.collapsed && status === "error" && <div className="wd-notice"><span>读取失败：{message}</span><Button size="xs" variant="outline" onClick={() => void load(folder, true)}>重试</Button></div>}
                {!folder.collapsed && status === "ready" && !entries.length && <p className="wd-empty">这里没有匹配的文件</p>}
                {!folder.collapsed && status === "ready" && !!entries.length && (mode === "grid"
                    ? <div className="wd-grid">{entries.map((entry) => <div className="wd-card" key={entry.key} draggable={importable(entry)} onDragStart={(event) => drag(event, entry)} onDoubleClick={() => preview(entry)} title={importable(entry) ? "拖到画布即可导入" : entry.name}>
                        <Thumbnail entry={entry} />
                        <span className="wd-label" title={entry.name}>{entry.name}</span>
                    </div>)}</div>
                    : <div className="wd-rows">{entries.map((entry) => <div className="wd-row" key={entry.key} draggable={importable(entry)} onDragStart={(event) => drag(event, entry)} onDoubleClick={() => preview(entry)} title={importable(entry) ? "拖到画布即可导入" : entry.name}>
                        <KindIcon entry={entry} />
                        <span className="wd-name">{entry.name}</span>
                        <span className="wd-dim">{formatSize(entry.size)}</span>
                    </div>)}</div>)}
            </section>)}
        </div>
        {!!slots.length && <div className="wd-dim">共 {files} 个文件 · 双击预览，拖到画布导入图片/视频/音频</div>}
        <input ref={input} type="file" multiple hidden onChange={pickFallback} />
    </div>;
}
