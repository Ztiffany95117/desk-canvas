import { ClipboardList } from "lucide-react";
import type { PluginCanvasWidget } from "@infinite-canvas/plugin-sdk";
import { ClipboardTab } from "../clipboard/tab";

export const clipboardWidget: PluginCanvasWidget = {
    title: "剪贴板",
    icon: <ClipboardList size={13} />,
    defaultRect: { x: 1080, y: 96, width: 300, height: 460 },
    minWidth: 260,
    minHeight: 180,
    Content: ({ ctx }) => <ClipboardTab ctx={ctx} />,
};
