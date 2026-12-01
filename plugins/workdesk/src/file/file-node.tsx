import { useEffect, useState } from "react";
import type { CanvasNodeContext, CanvasNodeDefinition, CanvasNodeContentProps } from "@infinite-canvas/plugin-sdk";
import { File, FileArchive, FileAudio, FileImage, FileText, FileVideo } from "lucide-react";
import { FILE_NODE } from "../folder/model";
import { fileMeta, formatSizeOf, openStoredFile } from "./model";

function IconOf({ mimeType }: { mimeType: string | undefined }) {
    if (mimeType?.startsWith("image/")) return <FileImage size={26} />;
    if (mimeType?.startsWith("video/")) return <FileVideo size={26} />;
    if (mimeType?.startsWith("audio/")) return <FileAudio size={26} />;
    if (mimeType?.startsWith("text/") || mimeType === "application/pdf") return <FileText size={26} />;
    if (mimeType?.includes("zip") || mimeType?.includes("compressed")) return <FileArchive size={26} />;
    return <File size={26} />;
}

function FileCard({ ctx }: { ctx: CanvasNodeContext }) {
    const meta = fileMeta(ctx.node.metadata);
    const [missing, setMissing] = useState(false);
    useEffect(() => { setMissing(false); }, [meta?.storageKey]);
    return (
        <div
            className="wd-file-card"
            onDoubleClick={() => {
                void openStoredFile(ctx.plugin, meta).then((ok) => { if (!ok) setMissing(true); });
            }}
        >
            <span className="wd-file-icon"><IconOf mimeType={meta?.mimeType} /></span>
            <span className="wd-file-name" title={meta?.name}>{meta?.name ?? ctx.node.title}</span>
            <span className="wd-file-meta">{formatSizeOf(meta?.bytes)}{missing ? " · 文件已丢失" : ""}</span>
        </div>
    );
}

export const fileNode: CanvasNodeDefinition = {
    type: FILE_NODE,
    title: "文件",
    icon: <File size={16} />,
    description: "拖进画布的任意文件；双击用系统默认程序打开",
    defaultSize: { width: 260, height: 116 },
    showInCreateMenu: false,
    hasSourceHandle: false,
    Content: ({ ctx }: CanvasNodeContentProps) => <FileCard ctx={ctx} />,
    onDoubleClick: (ctx: CanvasNodeContext) => {
        void openStoredFile(ctx.plugin, fileMeta(ctx.node.metadata));
        return true;
    },
};
