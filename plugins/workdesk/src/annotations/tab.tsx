import { useSyncExternalStore } from "react";
import { ArrowUpRight, Circle, Hand, MapPin, Minus, MousePointer2, Pencil, Square, Trash2, Type, X } from "lucide-react";
import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import { annotationColors, annotationState, annotationWidths, brushSizes, clearAnnotations, removeAnnotation, saveAnnotations, setAnnotationState, subscribeAnnotations, type AnnotationTool } from "./model";

const TOOLS: { tool: AnnotationTool; label: string; key: string; Icon: typeof Minus }[] = [
    { tool: "select", label: "选择", key: "V", Icon: MousePointer2 },
    { tool: "pen", label: "画笔", key: "P", Icon: Pencil },
    { tool: "line", label: "直线", key: "L", Icon: Minus },
    { tool: "arrow", label: "箭头", key: "A", Icon: ArrowUpRight },
    { tool: "rect", label: "矩形", key: "R", Icon: Square },
    { tool: "ellipse", label: "圆圈", key: "O", Icon: Circle },
    { tool: "text", label: "文字", key: "T", Icon: Type },
    { tool: "pin", label: "编号", key: "N", Icon: MapPin },
    { tool: "select", label: "退出", key: "Esc", Icon: Hand },
];

const TYPE_LABEL: Record<string, string> = { line: "直线", arrow: "箭头", rect: "矩形", ellipse: "圆圈", text: "文字", pin: "编号", pen: "画笔" };

export function AnnotationTab({ ctx }: { ctx: PluginContext }) {
    const state = useSyncExternalStore(subscribeAnnotations, annotationState);
    const status = state.status === "saving" ? "保存中…" : state.status === "saved" ? "已保存" : "";
    return <div className="wd">
        <div className="wd-tools">
            {TOOLS.map(({ tool, label, key, Icon }) => <button key={`${tool}:${label}`} type="button" className="wd-tool" data-active={state.tool === tool && label !== "退出"} title={`${label}（${key}）`} onClick={() => setAnnotationState({ tool })}>
                <Icon size={15} />
                <span>{label}</span>
            </button>)}
        </div>
        <div className="wd-swatches">
            {annotationColors.map((color) => <button key={color} type="button" className="wd-swatch" data-active={state.color === color} style={{ background: color }} aria-label={`颜色 ${color}`} onClick={() => setAnnotationState({ color })} />)}
            <span className="wd-dim">{state.width}px</span>
        </div>
        <div className="wd-bar">
            {annotationWidths.map((width) => <button key={width} type="button" className="wd-tool" data-active={state.width === width} style={{ flex: "0 0 auto", padding: "4px 8px" }} onClick={() => setAnnotationState({ width })}>{width}</button>)}
        </div>
        <div className="wd-bar wd-brush" data-active={state.tool === "pen"}>
            <span className="wd-dim">画笔</span>
            {brushSizes.map((size) => <button key={size} type="button" className="wd-tool" data-active={state.width === size} style={{ flex: "0 0 auto", padding: "2px 6px" }} onClick={() => setAnnotationState({ width: size })} aria-label={`画笔粗细 ${size}`}>{size}</button>)}
            <input className="wd-range" type="range" min={1} max={32} value={state.width} aria-label="画笔粗细" onChange={(event) => setAnnotationState({ width: Number(event.target.value) })} />
        </div>
        <div className="wd-bar">
            <span className="wd-dim">{state.items.length} 条批注 {status}</span>
            <span className="wd-grow" />
            <button type="button" className="wd-tool" style={{ flex: "0 0 auto", flexDirection: "row", gap: 4, padding: "4px 8px" }} disabled={state.items.length === 0} onClick={() => { clearAnnotations(); saveAnnotations(ctx); }}>
                <Trash2 size={13} />清空
            </button>
        </div>
        <div className="wd-anno-list">
            {state.items.length === 0 ? <p className="wd-empty">选画笔可自由手写，按住 Shift 画直线；选其他工具按住拖动即可。Delete 删除选中，Esc 退出。</p> : state.items.map((item) => <div key={item.id} className="wd-anno-row" data-active={state.selectedId === item.id} onClick={() => setAnnotationState({ tool: "select", selectedId: item.id })}>
                <span className="wd-dot" style={{ background: item.color }} />
                <span className="wd-name">{TYPE_LABEL[item.type]}{item.text ? `：${item.text}` : item.index ? ` ${item.index}` : ""}{item.type === "pen" ? `（${item.points?.length ?? 0} 点）` : ""}</span>
                <button type="button" className="wd-tool" style={{ flex: "0 0 auto", border: "none", padding: 2, background: "transparent" }} aria-label="删除批注" onClick={(event) => { event.stopPropagation(); removeAnnotation(item.id); saveAnnotations(ctx); }}><X size={13} /></button>
            </div>)}
        </div>
    </div>;
}
