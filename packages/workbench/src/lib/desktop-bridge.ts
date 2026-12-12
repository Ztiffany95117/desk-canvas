export type DesktopClipboardEntry = {
    id: string;
    kind: "text" | "image";
    text?: string;
    width?: number;
    height?: number;
    bytes?: number;
    createdAt: number;
    pinned: boolean;
};

export type DesktopClipboardData =
    | { kind: "text"; text: string }
    | { kind: "image"; dataUrl: string; width?: number; height?: number };

export type DesktopClipboardState = { paused: boolean; count: number; limit: number };

export type DesktopInsertPayload =
    | { kind: "text"; text?: string }
    | { kind: "clipboard"; id: string }
    | { kind: "image"; dataUrl: string; width?: number; height?: number };

type Bridges = {
    desktopShell?: { titleBar?: boolean };
    desktopWindow?: {
        minimize(): Promise<void>;
        toggleMaximize(): Promise<boolean>;
        close(): Promise<void>;
        isMaximized(): Promise<boolean>;
    };
    desktopClipboard?: {
        list(query: string, kind: "all" | "text" | "image"): Promise<DesktopClipboardEntry[]>;
        state(): Promise<DesktopClipboardState>;
        read(id: string): Promise<DesktopClipboardData | null>;
        thumb(id: string): Promise<string>;
        copy(id: string): Promise<boolean>;
        remove(id: string): Promise<boolean>;
        pin(id: string, pinned: boolean): Promise<boolean>;
        clear(): Promise<boolean>;
        pause(paused: boolean): Promise<boolean>;
        onChanged(callback: () => void): () => void;
    };
    desktopScreenshot?: {
        start(): Promise<boolean>;
        onDone(callback: (result: { width: number; height: number }) => void): () => void;
        onShortcut(callback: (event?: string) => void): () => void;
        info(): Promise<{ accelerators: string[]; registered: string | null }>;
    };
    desktopInsert?: {
        take(): Promise<DesktopInsertPayload | null>;
        onReady(callback: () => void): () => void;
    };
};

const host = window as unknown as Bridges;

export const shellBridge = () => host.desktopShell;
export const windowBridge = () => host.desktopWindow;
export const clipboardBridge = () => host.desktopClipboard;
export const screenshotBridge = () => host.desktopScreenshot;
export const insertBridge = () => host.desktopInsert;
