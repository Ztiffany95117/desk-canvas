import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ExternalLink, FileWarning, X } from "lucide-react";
import type { PluginCanvasOverlay } from "@infinite-canvas/plugin-sdk";
import { cadBridge, closeCadPreview, readCadRequest, subscribeCadRequest } from "./open";

type Runtime = {
    reactDom?: { createPortal?: (node: React.ReactNode, container: Element) => React.ReactNode };
};

function CadDialog({ request }: { request: NonNullable<ReturnType<typeof readCadRequest>> }) {
    const bodyRef = useRef<HTMLDivElement | null>(null);
    const [phase, setPhase] = useState<"prepare" | "view" | "error">("prepare");
    const [message, setMessage] = useState("正在转换图纸…");
    const [note, setNote] = useState("");

    useEffect(() => {
        let cancelled = false;
        let dispose: (() => Promise<void>) | null = null;
        (async () => {
            const bridge = cadBridge();
            if (!bridge) throw new Error("当前环境不支持 CAD 预览，请在桌面版中打开");
            const result = await bridge.preview({ name: request.name, path: request.path, bytes: request.bytes });
            if (cancelled) return;
            if ("error" in result) throw new Error(result.error.message);
            setMessage("正在加载图纸…");
            const container = bodyRef.current;
            if (!container) throw new Error("查看器容器未就绪");
            const viewer = await import("./viewer");
            if (cancelled) return;
            const bytes = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data);
            const dxfName = (result.name || request.name).replace(/\.[^.]+$/, "") + ".dxf";
            await viewer.mountCadViewer(container, dxfName, bytes);
            if (cancelled) {
                await viewer.disposeCadViewer();
                return;
            }
            dispose = viewer.disposeCadViewer;
            setPhase("view");
        })().catch((error) => {
            if (cancelled) return;
            setPhase("error");
            setMessage(error instanceof Error ? error.message : "图纸打开失败");
        });
        return () => {
            cancelled = true;
            if (dispose) void dispose();
        };
    }, [request.key]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            closeCadPreview();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, []);

    const openExternal = async () => {
        if (!request.path) return;
        const result = await cadBridge()?.openExternal(request.path);
        if (result?.error) setNote(result.error);
    };

    return <div className="wd-modal-backdrop" onPointerDown={() => closeCadPreview()}>
        <div className="wd-modal wd-cad-modal" role="dialog" aria-modal="true" aria-label={`${request.name} 预览`}
            onPointerDown={(event) => event.stopPropagation()}>
            <header className="wd-modal-head wd-cad-head">
                <span className="wd-cad-title" title={request.name}>{request.name}</span>
                <div className="wd-cad-actions">
                    {request.path ? <button type="button" className="wd-cad-link" onClick={() => void openExternal()}>
                        <ExternalLink size={13} />在 CAD 中打开
                    </button> : null}
                    <button type="button" className="wd-icon-btn" title="关闭" onClick={() => closeCadPreview()}>
                        <X size={14} />
                    </button>
                </div>
            </header>
            <div className="wd-cad-body" ref={bodyRef}>
                {phase !== "view" ? <div className={`wd-cad-status${phase === "error" ? " wd-error" : ""}`}>
                    {phase === "error" ? <FileWarning size={22} /> : null}
                    <span>{message}</span>
                    {phase === "error" && request.path ? <button type="button" className="wd-cad-link" onClick={() => void openExternal()}>
                        <ExternalLink size={13} />在 CAD 中打开
                    </button> : null}
                </div> : null}
            </div>
            {note ? <p className="wd-modal-note wd-error wd-cad-note">{note}</p> : null}
        </div>
    </div>;
}

function CadPortal() {
    const request = useSyncExternalStore(subscribeCadRequest, readCadRequest, readCadRequest);
    const [host, setHost] = useState<HTMLDivElement | null>(null);

    useEffect(() => {
        const element = document.createElement("div");
        element.className = "wd-modal-host";
        document.body.appendChild(element);
        setHost(element);
        return () => {
            element.remove();
            setHost(null);
        };
    }, []);

    const portal = (globalThis as { InfiniteCanvasRuntime?: Runtime }).InfiniteCanvasRuntime?.reactDom?.createPortal;
    if (!host || !portal || !request) return null;
    return portal(<CadDialog request={request} />, host);
}

export const cadPreviewOverlay: PluginCanvasOverlay = {
    Content: () => <CadPortal />,
};
