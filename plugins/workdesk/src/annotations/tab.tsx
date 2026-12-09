import { useSyncExternalStore } from "react";
import { ArrowUpRight, Circle, MapPin, MousePointer2, Pencil, Square, Trash2, Type, X } from "lucide-react";
import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import { annotationColors, annotationState, clearAnnotations, removeAnnotation, saveAnnotations, setAnnotationState, subscribeAnnotations, type AnnotationTool } from "./model";

const TOOLS: { tool: AnnotationTool; label: string; key: string; Icon: typeof ArrowUpRight }[] = [
    { tool: "select", label: "选择", key: "V", Icon: MousePointer2 },
    { tool: "pen", label: "画笔", key: "P", Icon: Pencil },
    { tool: "arrow", label: "箭头", key: "A", Icon: ArrowUpRight },
    { tool: "rect", label: "矩形", key: "R", Icon: Square },
    { tool: "ellipse", label: "圆圈", key: "O", Icon: Circle },
    { tool: "text", label: "文字", key: "T", Icon: Type },
    { tool: "pin", label: "编号", key: "N", Icon: MapPin },
];

const TYPE_LABEL: Record<string, string> = { line: "直线", arrow: "箭头", rect: "矩形", ellipse: "圆圈", text: "文字", pin: "编号", pen: "画笔" };

export function AnnotationTab({ ctx }: { ctx: PluginContext }) {
    const state = useSyncExternalStore(subscribeAnnotations, annotationState);
    const status = state.status === "saving" ? "保存中…" : state.status === "saved" ? "已保存" : "";
    const brush = state.tool === "pen";
    const max = brush ? 32 : 12;

    const pickTool = (tool: AnnotationTool) => {
        const nextMax = tool === "pen" ? 32 : 12;
        setAnnotationState({ tool, ...(state.width > nextMax ? { width: tool === "pen" ? 4 : 3 } : {}) });
    };

    return <div className="wd">
        <div className="wd-tools" style={{ gridTemplateColumns: "repeat(7, 1fr)" }}>
            {TOOLS.map(({ tool, label, key, Icon }) => <button key={tool} type="button" className="wd-tool" data-active={state.tool === tool} title={`${label}（${key}）`} aria-label={label} style={{ padding: "6px 0" }} onClick={() => pickTool(tool)}>
                <Icon size={16} />
            </button>)}
        </div>
        <div className="wd-bar">
            {annotationColors.map((color) => <button key={color} type="button" className="wd-swatch" data-active={state.color === color} style={{ background: color }} aria-label={`颜色 ${color}`} onClick={() => setAnnotationState({ color })} />)}
            <span className="wd-grow" />
            <span className="wd-dim">{brush ? "粗细" : "线宽"}</span>
            <input className="wd-range" type="range" min={1} max={max} value={Math.min(state.width, max)} aria-label={brush ? "画笔粗细" : "线宽"} onChange={(event) => setAnnotationState({ width: Number(event.target.value) })} />
            <span className="wd-dim" style={{ minWidth: 16, textAlign: "right" }}>{Math.min(state.width, max)}</span>
        </div>
        <div className="wd-anno-list">
            {state.items.length === 0
                ? <p className="wd-empty">画笔可手写，Shift 连直线；拖动绘制图形，Delete 删除选中。</p>
                : state.items.map((item) => <div key={item.id} className="wd-anno-row" data-active={state.selectedId === item.id} onClick={() => setAnnotationState({ tool: "select", selectedId: item.id })}>
                    <span className="wd-dot" style={{ background: item.color }} />
                    <span className="wd-name">{TYPE_LABEL[item.type]}{item.text ? `：${item.text}` : item.index ? ` ${item.index}` : ""}{item.type === "pen" ? `（${item.points?.length ?? 0} 点）` : ""}</span>
                    <button type="button" className="wd-tool" style={{ flex: "0 0 auto", border: "none", padding: 2, background: "transparent" }} aria-label="删除批注" onClick={(event) => { event.stopPropagation(); removeAnnotation(item.id); saveAnnotations(ctx); }}><X size={13} /></button>
                </div>)}
        </div>
        <div className="wd-bar">
            <span className="wd-dim">{state.items.length} 条{status ? ` · ${status}` : ""}</span>
            <span className="wd-grow" />
            <button type="button" className="wd-tool" style={{ flex: "0 0 auto", flexDirection: "row", gap: 4, padding: "4px 8px" }} disabled={state.items.length === 0} onClick={() => { clearAnnotations(); saveAnnotations(ctx); }}>
                <Trash2 size={13} />清空
            </button>
        </div>
    </div>;
}
