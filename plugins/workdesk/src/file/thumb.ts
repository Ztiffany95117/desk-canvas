// 卡片与置物架只显示 320 px 缩略图：6 MP 原图放进 100 px 格子里会被反复重采样，把画布拖动拖卡。
const blobs = new Map<string, Promise<Blob | undefined>>();

/** 缩略图的 Blob 按文件身份缓存，调用方仍然自己建 object URL 并负责释放。 */
export function thumbBlob(file: File, size = 320): Promise<Blob | undefined> {
    const key = `${file.name}|${file.size}|${file.lastModified}|${size}`;
    const hit = blobs.get(key);
    if (hit) return hit;
    const next = build(file, size);
    blobs.set(key, next);
    if (blobs.size > 200) {
        const oldest = blobs.keys().next().value;
        if (oldest) blobs.delete(oldest);
    }
    return next;
}

export async function thumbUrlFor(file: File, size = 320): Promise<string | undefined> {
    const blob = await thumbBlob(file, size);
    return blob ? URL.createObjectURL(blob) : undefined;
}

async function build(file: File, size: number): Promise<Blob | undefined> {
    try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return undefined;
        context.drawImage(bitmap, 0, 0, width, height);
        bitmap.close();
        return (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82))) ?? undefined;
    } catch {
        return undefined;
    }
}
