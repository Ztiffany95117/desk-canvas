import { saveAs } from "file-saver";
import { serializeStorageData } from "@infinite-canvas/shared/storage-data";
import type { ReadonlyCanvasNode } from "@infinite-canvas/plugin-sdk";
import type { ReadonlySnapshot } from "@infinite-canvas/plugin-sdk/readonly-snapshot";

import { createZip } from "@workbench/lib/zip";
import { readMediaBlob } from "@workbench/services/file-storage";
import { readImageBlob } from "@workbench/services/image-storage";
import { exportProjectArchive } from "./work-archive";
import type { CanvasProject } from "@workbench/stores/canvas/use-canvas-store";
import type { readNodeResource } from "./node-registry";

export type CanvasNodeFileTarget = { node: ReadonlyCanvasNode; resource: ReturnType<typeof readNodeResource> };

export async function exportCanvasProjects(projects: readonly ReadonlySnapshot<CanvasProject>[], fileName = "无限画布", signal = new AbortController().signal) {
    signal.throwIfAborted();
    const zip = await exportProjectArchive(projects, signal);
    signal.throwIfAborted();
    saveAs(zip, `${safeFileName(fileName)}.zip`);
}

export async function exportCanvasNodes(targets: readonly CanvasNodeFileTarget[], signal: AbortSignal) {
    signal.throwIfAborted();
    const nameFile = createNameMaker();
    const results = await Promise.allSettled(targets.map(async ({ node, resource }) => {
        signal.throwIfAborted();
        const converted = await convertNode(node, resource, signal);
        return converted ?? { title: node.title || node.type, ext: "json", data: JSON.stringify(serializeStorageData(node), null, 2) };
    }));
    signal.throwIfAborted();
    const files = results.map((result) => {
        if (result.status === "rejected") throw result.reason;
        const { title, ext, data } = result.value;
        return { name: nameFile(title, ext), data };
    });
    const zip = await createZip(files);
    signal.throwIfAborted();
    saveAs(zip, `画布元素-${targets.length}个.zip`);
}

/** 逐个节点转成文件并保留节点 id；没有可导出资源的节点会被跳过。 */
export async function canvasNodeFileGroups(targets: readonly CanvasNodeFileTarget[], signal: AbortSignal) {
    const nameFile = createNameMaker();
    const groups: { nodeId: string; file: File }[] = [];
    for (const { node, resource } of targets) {
        signal.throwIfAborted();
        const converted = await convertNode(node, resource, signal);
        if (!converted) continue;
        const type = typeof converted.data === "string" ? "text/plain" : converted.data.type || "application/octet-stream";
        groups.push({ nodeId: node.id, file: new File([converted.data], nameFile(converted.title, converted.ext), { type }) });
    }
    return groups;
}

/** 把画布节点转成可写入磁盘的文件；没有可导出资源的节点会被跳过。 */
export async function canvasNodeFiles(targets: readonly CanvasNodeFileTarget[], signal: AbortSignal) {
    return (await canvasNodeFileGroups(targets, signal)).map(({ file }) => file);
}

async function convertNode(node: ReadonlyCanvasNode, resource: ReturnType<typeof readNodeResource>, signal: AbortSignal) {
    if (!resource) return null;
    const title = node.title || node.type;
    if (resource.kind === "text") return { title, ext: "txt", data: resource.text ?? "" };
    const blob = resource.kind === "image"
        ? await readImageBlob(resource.storageKey, resource.url, { signal })
        : await readMediaBlob(resource.storageKey, resource.url, { signal });
    return { title, ext: fileExtension(blob.type, resource.storageKey ?? ""), data: blob };
}

function createNameMaker() {
    const used = new Set<string>();
    return (base: string, ext: string) => {
        const stem = base.replace(new RegExp(`\\.${ext}$`, "i"), "");
        const safe = safeFileName(stem) || "元素";
        let name = `${safe}.${ext}`;
        for (let i = 1; used.has(name); i += 1) name = `${safe}-${i}.${ext}`;
        used.add(name);
        return name;
    };
}

function safeFileName(value: string) {
    return value.replace(/[\\/:*?"<>|]/g, "_");
}

function fileExtension(mimeType: string, storageKey: string) {
    if (mimeType.includes("png")) return "png";
    if (mimeType.includes("jpeg")) return "jpg";
    if (mimeType.includes("webp")) return "webp";
    if (mimeType.includes("gif")) return "gif";
    if (mimeType.includes("mp4")) return "mp4";
    if (mimeType.includes("webm")) return "webm";
    if (mimeType.includes("mpeg") || mimeType.includes("mp3")) return "mp3";
    if (mimeType.includes("wav")) return "wav";
    if (mimeType.includes("ogg")) return "ogg";
    return storageKey.startsWith("image:") ? "png" : "bin";
}
