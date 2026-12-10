import { useEffect } from "react";
import { PenLine } from "lucide-react";
import type { PluginCanvasWidget } from "@infinite-canvas/plugin-sdk";
import { setAnnotationState } from "../annotations/model";
import { AnnotationTab } from "../annotations/tab";

/** 批注工具浮窗：停靠在底部工具条上方，收起时把工具复位成选择，避免批注层继续拦截画布拖拽。 */
export const annotationWidget: PluginCanvasWidget = {
    title: "批注",
    icon: <PenLine size={13} />,
    defaultRect: { x: 16, y: 88, width: 300, height: 520 },
    minWidth: 260,
    minHeight: 300,
    dock: "bottom",
    Content: ({ ctx }) => {
        useEffect(() => () => setAnnotationState({ tool: "select" }), []);
        return <AnnotationTab ctx={ctx} />;
    },
};
