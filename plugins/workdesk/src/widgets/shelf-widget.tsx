import { FolderOpen } from "lucide-react";
import type { PluginCanvasWidget } from "@infinite-canvas/plugin-sdk";
import { ShelfTab } from "../shelf/shelf-tab";

export const shelfWidget: PluginCanvasWidget = {
    title: "置物架",
    replacesTab: "workdesk:shelf",
    icon: <FolderOpen size={13} />,
    defaultRect: { x: 1120, y: 88, width: 380, height: 520 },
    minWidth: 260,
    minHeight: 180,
    Content: ({ ctx }) => <ShelfTab ctx={ctx} />,
};
