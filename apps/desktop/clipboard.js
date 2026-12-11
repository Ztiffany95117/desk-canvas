import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const LIMIT = 300;
const MAX_TOTAL = 300 * 1024 * 1024;
const MAX_TEXT = 200 * 1024;
const MAX_IMAGE = 8 * 1024 * 1024;
const SENSITIVE_FORMATS = ["ExcludeClipboardContentFromMonitorProcessing", "Clipboard Viewer Ignore"];

const hash = (value) => createHash("sha1").update(value).digest("hex");

// PNG 的 IHDR 里固定带尺寸，避免为了取宽高把图片再解码一次。
function pngSize(buffer) {
    if (buffer.length < 24 || buffer.toString("ascii", 1, 4) !== "PNG") return { width: 0, height: 0 };
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

// 桌面端剪贴板历史：主进程轮询系统剪贴板，文本进 JSON、图片存 PNG 文件，供画布与灵动岛共用。
export function createClipboardHistory({ root, clipboard, ClipboardItem, nativeImage, onChange = () => {} }) {
    const dir = join(root, "clipboard");
    const images = join(dir, "images");
    let items = [];
    let paused = false;
    let lastHash = "";
    // 自己写剪贴板后系统会重新编码图片，轮询拿到的字节和写入的不同，会重复记一条。
    let skipPollUntil = 0;
    let lastImage = { width: 0, height: 0, at: 0 };
    let lastFinger = "";
    let writeTimer;
    let disposed = false;
    const thumbs = new Map();
    // 浮窗里缩略图约显示 272px 宽，留出高分屏余量；太大会让 IPC 传输和内存变重。
    const THUMB_SIZE = 480;

    function payload() {
        return { items: items.map((item) => ({ ...item, preview: item.kind === "text" ? item.text.slice(0, 120) : undefined })), paused, count: items.length };
    }

    function changed() {
        onChange(payload());
    }

    function valid(item) {
        return item && typeof item.id === "string" && (item.kind === "text" || item.kind === "image") && typeof item.createdAt === "number";
    }

    async function load() {
        await mkdir(images, { recursive: true });
        try {
            const saved = JSON.parse(await readFile(join(dir, "history.json"), "utf8"));
            items = Array.isArray(saved?.items) ? saved.items.filter(valid) : [];
            paused = saved?.paused === true;
        } catch {
            items = [];
        }
    }

    function scheduleSave() {
        clearTimeout(writeTimer);
        writeTimer = setTimeout(() => { void save(); }, 250);
    }

    async function save() {
        await mkdir(dir, { recursive: true });
        await writeFile(join(dir, "history.json"), JSON.stringify({ paused, items }, null, 2), "utf8");
    }

    async function prune() {
        let total = items.reduce((sum, item) => sum + (item.bytes ?? 0), 0);
        while (items.length > LIMIT || total > MAX_TOTAL) {
            const index = items.findLastIndex((item) => !item.pinned);
            if (index < 0) return;
            const [removed] = items.splice(index, 1);
            total -= removed.bytes ?? 0;
            if (removed.file) await rm(join(images, removed.file), { force: true });
        }
    }

    function promote(item) {
        items = [item, ...items.filter((entry) => entry.id !== item.id)];
        thumbs.clear();
        scheduleSave();
        void prune().then(changed);
        return item;
    }

    async function addText(text, source) {
        const digest = hash(Buffer.from(text, "utf8"));
        lastHash = digest;
        const existing = items.find((item) => item.hash === digest);
        if (existing) return promote({ ...existing, createdAt: Date.now() });
        return promote({ id: digest, hash: digest, kind: "text", text, bytes: Buffer.byteLength(text, "utf8"), createdAt: Date.now(), pinned: false, source });
    }

    // 系统写回剪贴板时会重新编码 PNG，字节哈希不同但像素相同；用位图指纹判断是不是同一张图。
    function fingerprint(buffer) {
        try {
            const image = nativeImage.createFromBuffer(buffer);
            if (image.isEmpty()) return "";
            const size = image.getSize();
            return createHash("sha1").update(image.toBitmap()).update(`${size.width}x${size.height}`).digest("hex");
        } catch {
            return "";
        }
    }

    async function addImage(buffer, width, height, source) {
        const digest = hash(buffer);
        const finger = fingerprint(buffer);
        lastHash = digest;
        lastFinger = finger;
        skipPollUntil = Date.now() + 1500;
        lastImage = { width, height, at: Date.now() };
        const file = `${digest}.png`;
        const existing = items.find((item) => item.hash === digest || (finger && item.finger === finger));
        if (existing) return promote({ ...existing, createdAt: Date.now() });
        await mkdir(images, { recursive: true });
        await writeFile(join(images, file), buffer);
        return promote({ id: digest, hash: digest, finger, kind: "image", file, width, height, bytes: buffer.length, createdAt: Date.now(), pinned: false, source });
    }

    async function poll() {
        if (paused || disposed || Date.now() < skipPollUntil) return;
        let entries;
        try {
            entries = await clipboard.read();
        } catch {
            return;
        }
        if (disposed) return;
        const types = entries.flatMap((entry) => entry.types ?? []);
        if (types.some((type) => SENSITIVE_FORMATS.includes(type))) return;
        try {
            const text = await clipboard.readText();
            if (text) {
                if (text.length > MAX_TEXT || hash(Buffer.from(text, "utf8")) === lastHash) return;
                await addText(text);
                return;
            }
            const image = entries.find((entry) => entry.types.includes("image/png"));
            if (!image) return;
            const png = Buffer.from(await (await image.getType("image/png")).arrayBuffer());
            if (!png.length || png.length > MAX_IMAGE || hash(png) === lastHash) return;
            if (lastFinger && fingerprint(png) === lastFinger) return;
            const { width, height } = pngSize(png);
            if (lastImage.at && Date.now() - lastImage.at < 4000 && width === lastImage.width && height === lastImage.height) return;
            await addImage(png, width, height);
        } catch (error) {
            console.error("[clipboard] poll failed", error);
        }
    }

    function find(id) {
        return items.find((item) => item.id === id);
    }

    async function copy(id) {
        const item = find(id);
        if (!item) return false;
        if (item.kind === "text") {
            await clipboard.writeText(item.text);
        } else {
            const data = await readFile(join(images, item.file));
            await clipboard.write([new ClipboardItem({ "image/png": new Blob([data], { type: "image/png" }) })]);
        }
        lastHash = item.hash;
        lastFinger = item.finger ?? "";
        promote({ ...item, createdAt: Date.now() });
        return true;
    }

    async function read(id) {
        const item = find(id);
        if (!item) return null;
        if (item.kind === "text") return { kind: "text", text: item.text };
        const data = await readFile(join(images, item.file));
        return { kind: "image", dataUrl: `data:image/png;base64,${data.toString("base64")}`, width: item.width, height: item.height };
    }

    async function thumb(id) {
        if (thumbs.has(id)) return thumbs.get(id);
        const item = find(id);
        if (!item || item.kind !== "image") return null;
        const image = nativeImage.createFromPath(join(images, item.file));
        if (image.isEmpty()) return null;
        const { width, height } = image.getSize();
        const scale = Math.min(1, THUMB_SIZE / Math.max(width, height));
        const resized = image.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: "good" });
        const url = resized.toDataURL();
        thumbs.set(id, url);
        return url;
    }

    async function remove(id) {
        const item = find(id);
        if (!item) return false;
        items = items.filter((entry) => entry.id !== id);
        if (item.file) await rm(join(images, item.file), { force: true });
        thumbs.clear();
        scheduleSave();
        changed();
        return true;
    }

    async function clear() {
        items = [];
        thumbs.clear();
        const files = await readdir(images).catch(() => []);
        await Promise.all(files.map((file) => rm(join(images, file), { force: true })));
        scheduleSave();
        changed();
        return true;
    }

    function pin(id, pinned) {
        const item = find(id);
        if (!item) return false;
        item.pinned = Boolean(pinned);
        scheduleSave();
        changed();
        return true;
    }

    function setPaused(value) {
        paused = Boolean(value);
        scheduleSave();
        changed();
        return paused;
    }

    function dispose() {
        disposed = true;
        clearTimeout(writeTimer);
    }

    return {
        load, poll, copy, read, thumb, remove, clear, pin, setPaused, dispose,
        addImage: (buffer, width, height, source) => addImage(buffer, width, height, source),
        list: (query = "", kind = "all") => payload().items.filter((item) => {
            if (kind !== "all" && item.kind !== kind) return false;
            if (!query) return true;
            return String(item.text ?? "").toLowerCase().includes(query.toLowerCase());
        }),
        state: () => ({ paused, count: items.length }),
    };
}

