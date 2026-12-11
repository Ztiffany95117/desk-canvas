import { FolderOpen } from "lucide-react";
import type { PluginCanvasWidget } from "@infinite-canvas/plugin-sdk";
import { ShelfTab } from "../shelf/shelf-tab";

export const shelfWidget: PluginCanvasWidget = {
    title: "置物架",
    icon: <FolderOpen size={13} />,
    defaultRect: { x: 1400, y: 96, width: 300, height: 520 },
    minWidth: 280,
    minHeight: 180,
    Content: ({ ctx }) => <ShelfTab ctx={ctx} />,
};
