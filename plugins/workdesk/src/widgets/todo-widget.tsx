import { ListChecks } from "lucide-react";
import type { PluginCanvasWidget } from "@infinite-canvas/plugin-sdk";
import { TodoTab } from "../todo/todo-tab";

export const todoWidget: PluginCanvasWidget = {
    title: "待办",
    replacesTab: "workdesk:todo",
    icon: <ListChecks size={13} />,
    defaultRect: { x: 800, y: 88, width: 300, height: 380 },
    minWidth: 220,
    minHeight: 160,
    Content: ({ ctx }) => <TodoTab ctx={ctx} />,
};
