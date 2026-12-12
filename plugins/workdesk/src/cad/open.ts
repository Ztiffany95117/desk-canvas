import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import { openStoredFile, type FileMeta } from "../file/model";

export type CadPreviewInput = { name: string; path?: string; bytes?: Uint8Array };

type PreviewResult =
    | { data: Uint8Array; name?: string; cached?: boolean; ms?: number }
    | { error: { code: string; message: string } };

type DesktopCad = {
    preview(input: CadPreviewInput): Promise<PreviewResult>;
    openExternal(path: string): Promise<{ ok?: boolean; error?: string }>;
};

export function cadBridge(): DesktopCad | undefined {
    return (window as unknown as { desktopCad?: DesktopCad }).desktopCad;
}

export function isCadName(name: string | undefined): boolean {
    return !!name && /\.(dwg|dxf)$/i.test(name);
}

/** 桌面版能看图时交给画布内预览；否则保持原来的系统打开方式。 */
export async function openStoredFileOrPreview(plugin: PluginContext, meta: FileMeta | null | undefined): Promise<boolean> {
    if (!meta) return false;
    if (!isCadName(meta.name) || !cadBridge()) return openStoredFile(plugin, meta);
    const blob = await plugin.files.read(meta.storageKey);
    if (!blob) return false;
    openCadPreview({ name: meta.name, bytes: new Uint8Array(await blob.arrayBuffer()) });
    return true;
}

export function openPathFileOrPreview(name: string, path: string): boolean {
    if (!isCadName(name) || !cadBridge()) return false;
    openCadPreview({ name, path });
    return true;
}

type CadRequest = CadPreviewInput & { key: number };
let request: CadRequest | null = null;
let sequence = 0;
const listeners = new Set<() => void>();

function notify() {
    for (const listener of [...listeners]) listener();
}

export function readCadRequest(): CadRequest | null {
    return request;
}

export function subscribeCadRequest(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function openCadPreview(input: CadPreviewInput) {
    request = { ...input, key: ++sequence };
    notify();
}

export function closeCadPreview() {
    request = null;
    notify();
}
