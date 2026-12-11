// 剪贴板数据来自桌面主进程（Electron preload 暴露的 window.desktopClipboard），
// 插件只读这一个桥，不直接依赖 workbench 的桌面桥实现。
export type ClipboardEntry = {
    id: string;
    kind: "text" | "image";
    text?: string;
    width?: number;
    height?: number;
    bytes?: number;
    createdAt: number;
    pinned: boolean;
};

export type ClipboardData =
    | { kind: "text"; text: string }
    | { kind: "image"; dataUrl: string; width?: number; height?: number };

export type ClipboardState = { paused: boolean; count: number; limit: number };

type ClipboardApi = {
    list(query: string, kind: "all" | "text" | "image"): Promise<ClipboardEntry[]>;
    state(): Promise<ClipboardState>;
    read(id: string): Promise<ClipboardData | null>;
    thumb(id: string): Promise<string>;
    copy(id: string): Promise<boolean>;
    remove(id: string): Promise<boolean>;
    pin(id: string, pinned: boolean): Promise<boolean>;
    clear(): Promise<boolean>;
    pause(paused: boolean): Promise<boolean>;
    onChanged(callback: () => void): () => void;
};

export function clipboardApi(): ClipboardApi | undefined {
    return (window as unknown as { desktopClipboard?: ClipboardApi }).desktopClipboard;
}
