import { useSyncExternalStore } from "react";
import { ArrowUpRight, Circle, MapPin, MousePointer2, Pencil, Square, Trash2, Type } from "lucide-react";
import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import { annotationColors, annotationState, clearAnnotations, saveAnnotations, setAnnotationState, subscribeAnnotations, type AnnotationTool } from "./model";

const TOOLS: { tool: AnnotationTool; label: string; key: string; Icon: typeof ArrowUpRight }[] = [
    { tool: "select", label: "选择", key: "V", Icon: MousePointer2 },
    { tool: "pen", label: "画笔", key: "P", Icon: Pencil },
    { tool: "arrow", label: "箭头", key: "A", Icon: ArrowUpRight },
    { tool: "rect", label: "矩形", key: "R", Icon: Square },
    { tool: "ellipse", label: "圆圈", key: "O", Icon: Circle },
    { tool: "text", label: "文字", key: "T", Icon: Type },
    { tool: "pin", label: "编号", key: "N", Icon: MapPin },
];

export function AnnotationTab({ ctx }: { ctx: PluginContext }) {
    const state = useSyncExternalStore(subscribeAnnotations, annotationState);
    const brush = state.tool === "pen";
    const max = brush ? 32 : 12;

    const pickTool = (tool: AnnotationTool) => {
        const nextMax = tool === "pen" ? 32 : 12;
        setAnnotationState({ tool, ...(state.width > nextMax ? { width: tool === "pen" ? 4 : 3 } : {}) });
    };

    return <div className="wd wd-anno-dock">
        <div className="wd-anno-row">
            <div className="wd-anno-tools">
                {TOOLS.map(({ tool, label, key, Icon }) => <button key={tool} type="button" className="wd-tool" data-active={state.tool === tool} title={`${label}（${key}）`} aria-label={label} onClick={() => pickTool(tool)}>
                    <Icon size={15} />
                </button>)}
            </div>
            <span className="wd-anno-sep" />
            <div className="wd-anno-colors">
                {annotationColors.map((color) => <button key={color} type="button" className="wd-swatch" data-active={state.color === color} style={{ background: color }} aria-label={`颜色 ${color}`} onClick={() => setAnnotationState({ color })} />)}
            </div>
        </div>
        <div className="wd-bar wd-anno-row">
            <span className="wd-dim">{brush ? "粗细" : "线宽"}</span>
            <input className="wd-range" type="range" min={1} max={max} value={Math.min(state.width, max)} aria-label={brush ? "画笔粗细" : "线宽"} onChange={(event) => setAnnotationState({ width: Number(event.target.value) })} />
            <span className="wd-dim wd-anno-value">{Math.min(state.width, max)}</span>
            <span className="wd-grow" />
            <span className="wd-dim">{state.items.length} 条</span>
            <button type="button" className="wd-tool" style={{ flex: "0 0 auto", flexDirection: "row", gap: 4, padding: "4px 8px" }} disabled={state.items.length === 0} onClick={() => { clearAnnotations(); saveAnnotations(ctx); }}>
                <Trash2 size={13} />清空
            </button>
        </div>
    </div>;
}
