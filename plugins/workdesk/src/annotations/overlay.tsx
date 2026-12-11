import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CanvasOverlayView, PluginContext } from "@infinite-canvas/plugin-sdk";
import { addAnnotation, annotationState, loadAnnotations, MAX_POINTS, newAnnotation, removeAnnotation, saveAnnotations, setAnnotationState, subscribeAnnotations, updateAnnotation, type Annotation, type AnnotationTool } from "./model";

const SPAN = 10000;
const TOOL_KEYS: Record<string, AnnotationTool> = { v: "select", p: "pen", a: "arrow", r: "rect", o: "ellipse", t: "text", n: "pin" };

type Point = { x: number; y: number };

function normalize(item: Annotation): Annotation {
    // 直线/箭头保留带符号的 w/h：方向由起点指向终点，不能折成正数。
    if (item.type === "line" || item.type === "arrow") return item;
    if (item.w >= 0 && item.h >= 0) return item;
    return { ...item, x: item.w < 0 ? item.x + item.w : item.x, y: item.h < 0 ? item.y + item.h : item.y, w: Math.abs(item.w), h: Math.abs(item.h) };
}

function snapAngle(from: Point, to: Point): Point {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) * (Math.PI / 4);
    return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
}

/** 世界坐标批注层：不改画布文档，只叠加显示，随项目保存在插件数据域。 */
export function AnnotationOverlay({ ctx, view }: { ctx: PluginContext; view: CanvasOverlayView }) {
    const canvas = useMemo(() => ctx.canvas(), [ctx]);
    const state = useSyncExternalStore(subscribeAnnotations, annotationState);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const [zoom, setZoom] = useState(() => canvas.getSnapshot().viewport.k);
    const [draft, setDraft] = useState<Annotation | null>(null);
    const draftRef = useRef<Annotation | null>(null);
    /** 画笔按住 Shift 时用「上一次落笔点」作为起点，连续点击就能连成折线（PS 式两点画直线）。 */
    const penAnchor = useRef<Point | null>(null);
    /** 文字批注直接画布内编辑：新建时 id 为空，双击已有文字时带上 id。 */
    const [editing, setEditing] = useState<{ id: string | null; x: number; y: number; text: string } | null>(null);
    const editorRef = useRef<HTMLTextAreaElement | null>(null);
    const committing = useRef(false);

    useEffect(() => {
        void loadAnnotations(ctx, canvas.projectId).catch((error) => console.error("[workdesk] 读取批注失败", error));
        setZoom(canvas.getSnapshot().viewport.k);
        return canvas.subscribe(() => setZoom(canvas.getSnapshot().viewport.k));
    }, [canvas, ctx]);

    useEffect(() => {
        if (!editing) return;
        const timer = setTimeout(() => { editorRef.current?.focus(); editorRef.current?.select(); }, 0);
        return () => clearTimeout(timer);
    }, [editing]);

    // 点击批注以外的区域取消选中：覆盖层在选装态下 pointer-events 为 none，收不到画布上的点击。
    useEffect(() => {
        const onDown = (event: PointerEvent) => {
            if (!annotationState().selectedId) return;
            if ((event.target as Element | null)?.closest?.("[data-anno-item]")) return;
            setAnnotationState({ selectedId: null });
        };
        window.addEventListener("pointerdown", onDown, true);
        return () => window.removeEventListener("pointerdown", onDown, true);
    }, []);

    const commitText = () => {
        if (committing.current) return;
        committing.current = true;
        const current = editing;
        setEditing(null);
        setTimeout(() => { committing.current = false; }, 0);
        if (!current) return;
        const text = current.text.trim();
        if (current.id) {
            if (!text) removeAnnotation(current.id);
            else updateAnnotation(current.id, { text });
        } else if (text) {
            addAnnotation({ ...newAnnotation("text", { x: current.x, y: current.y }), text, w: 0, h: 0 });
        }
        saveAnnotations(ctx);
    };

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            const target = event.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
            if (event.key === "Escape") { penAnchor.current = null; setAnnotationState({ tool: "select", selectedId: null }); return; }
            if ((event.key === "Delete" || event.key === "Backspace") && annotationState().selectedId) {
                event.preventDefault();
                event.stopPropagation();
                removeAnnotation(annotationState().selectedId!);
                saveAnnotations(ctx);
                return;
            }
            const tool = TOOL_KEYS[event.key.toLowerCase()];
            if (tool && !event.metaKey && !event.ctrlKey && !event.altKey) setAnnotationState({ tool });
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [ctx]);

    const world = (event: { clientX: number; clientY: number }): Point => {
        const host = svgRef.current?.parentElement ?? svgRef.current;
        const rect = host?.getBoundingClientRect();
        if (!rect) return { x: 0, y: 0 };
        const k = view.getZoom();
        return { x: (event.clientX - rect.left) / k, y: (event.clientY - rect.top) / k };
    };

    const track = (move: (event: PointerEvent) => void, end: () => void) => {
        const onMove = (event: PointerEvent) => move(event);
        const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            end();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    };

    const startDraw = (event: React.PointerEvent<SVGSVGElement>) => {
        if (event.button !== 0) return;
        if (editing) { commitText(); return; }
        if (state.tool === "select") { setAnnotationState({ selectedId: null }); return; }
        event.preventDefault();
        event.stopPropagation();
        const start = world(event);
        if (state.tool === "text") {
            setEditing({ id: null, x: start.x, y: start.y, text: "" });
            return;
        }
        if (state.tool === "pin") {
            const index = annotationState().items.filter((item) => item.type === "pin").length + 1;
            addAnnotation({ ...newAnnotation("pin", start), index });
            saveAnnotations(ctx);
            return;
        }
        const base = newAnnotation(state.tool, start);
        if (state.tool === "pen") {
            if (event.shiftKey) {
                const anchor = penAnchor.current;
                penAnchor.current = start;
                if (!anchor) return;
                const dx = start.x - anchor.x;
                const dy = start.y - anchor.y;
                const minX = Math.min(0, dx);
                const minY = Math.min(0, dy);
                const line: Annotation = {
                    ...newAnnotation("pen", anchor),
                    x: anchor.x + minX,
                    y: anchor.y + minY,
                    w: Math.abs(dx),
                    h: Math.abs(dy),
                    points: [{ x: -minX, y: -minY }, { x: dx - minX, y: dy - minY }],
                };
                addAnnotation(line);
                saveAnnotations(ctx);
                return;
            }
            const path: Point[] = [{ x: 0, y: 0 }];
            const compose = (straight: boolean): Annotation => {
                const rel = straight && path.length > 1 ? [{ x: 0, y: 0 }, path[path.length - 1]] : path;
                let minX = 0;
                let minY = 0;
                let maxX = 0;
                let maxY = 0;
                for (const point of rel) {
                    minX = Math.min(minX, point.x);
                    minY = Math.min(minY, point.y);
                    maxX = Math.max(maxX, point.x);
                    maxY = Math.max(maxY, point.y);
                }
                return {
                    ...base,
                    x: start.x + minX,
                    y: start.y + minY,
                    w: maxX - minX,
                    h: maxY - minY,
                    points: rel.map((point) => ({ x: point.x - minX, y: point.y - minY })),
                };
            };
            const first = compose(false);
            draftRef.current = first;
            setDraft(first);
            track((moveEvent) => {
                const point = world(moveEvent);
                const rel = { x: point.x - start.x, y: point.y - start.y };
                if (moveEvent.shiftKey && path.length > 0) {
                    path.splice(1, path.length, rel);
                } else {
                    const last = path[path.length - 1];
                    if (path.length < MAX_POINTS && Math.hypot(rel.x - last.x, rel.y - last.y) > 1.5 / view.getZoom()) path.push(rel);
                }
                const next = compose(moveEvent.shiftKey);
                draftRef.current = next;
                setDraft(next);
            }, () => {
                const current = draftRef.current;
                draftRef.current = null;
                setDraft(null);
                const last = current?.points?.[(current.points?.length ?? 0) - 1];
                if (current && last) penAnchor.current = { x: current.x + last.x, y: current.y + last.y };
                if (current && (current.points?.length ?? 0) > 1) {
                    addAnnotation(current);
                    saveAnnotations(ctx);
                }
            });
            return;
        }
        draftRef.current = base;
        setDraft(base);
        track((moveEvent) => {
            const point = world(moveEvent);
            let end = point;
            if (moveEvent.shiftKey) {
                if (base.type === "line" || base.type === "arrow") {
                    end = snapAngle(start, point);
                } else if (base.type === "ellipse") {
                    const dx = point.x - start.x;
                    const dy = point.y - start.y;
                    const size = Math.max(Math.abs(dx), Math.abs(dy));
                    end = { x: start.x + (dx < 0 ? -size : size), y: start.y + (dy < 0 ? -size : size) };
                }
            }
            const next = { ...base, w: end.x - start.x, h: end.y - start.y };
            draftRef.current = next;
            setDraft(next);
        }, () => {
            const current = draftRef.current;
            draftRef.current = null;
            setDraft(null);
            if (current && (Math.abs(current.w) > 2 || Math.abs(current.h) > 2)) {
                addAnnotation(normalize(current));
                // 画完立刻切回选择工具，新图形直接带端点手柄可调方向。
                setAnnotationState({ tool: "select" });
                saveAnnotations(ctx);
            }
        });
    };

    const startMove = (event: React.PointerEvent<SVGElement>, item: Annotation) => {
        if (event.button !== 0) return;
        if (annotationState().tool !== "select") return;
        event.stopPropagation();
        setAnnotationState({ selectedId: item.id });
        const from = world(event);
        track((moveEvent) => {
            const point = world(moveEvent);
            updateAnnotation(item.id, { x: item.x + point.x - from.x, y: item.y + point.y - from.y });
        }, () => saveAnnotations(ctx));
    };

    // 选中直线/箭头后露出的端点手柄：拖动起点或终点改方向，箭头始终指向终点。
    const startHandle = (event: React.PointerEvent<SVGElement>, item: Annotation, end: "start" | "end") => {
        if (event.button !== 0) return;
        if (annotationState().tool !== "select") return;
        event.stopPropagation();
        setAnnotationState({ selectedId: item.id });
        const endX = item.x + item.w;
        const endY = item.y + item.h;
        track((moveEvent) => {
            const point = world(moveEvent);
            if (end === "end") updateAnnotation(item.id, { w: point.x - item.x, h: point.y - item.y });
            else updateAnnotation(item.id, { x: point.x, y: point.y, w: endX - point.x, h: endY - point.y });
        }, () => saveAnnotations(ctx));
    };

    const handles = (item: Annotation) => {
        const endX = item.x + item.w;
        const endY = item.y + item.h;
        const style = { pointerEvents: "auto" as const, cursor: "crosshair" };
        return <g key={`${item.id}-handles`}>
            <circle cx={item.x} cy={item.y} r={6 / k} fill="#0b0b0d" stroke={item.color} strokeWidth={1.5} style={style} onPointerDown={(event) => startHandle(event, item, "start")} />
            <circle cx={endX} cy={endY} r={6 / k} fill={item.color} stroke="#0b0b0d" strokeWidth={1.5} style={style} onPointerDown={(event) => startHandle(event, item, "end")} />
        </g>;
    };

    const editText = (item: Annotation) => {
        setEditing({ id: item.id, x: item.x, y: item.y - 18 / zoom, text: item.text ?? "" });
    };

    const k = zoom;
    const textSize = (item: Annotation) => Math.max(12, item.width * 5) / k;
    const textWidth = (item: Annotation) => Math.max(1, (item.text ?? "").length) * textSize(item) * 0.6;

    const bounds = (item: Annotation) => {
        if (item.type === "text") {
            const size = textSize(item);
            return { x: item.x, y: item.y - size, w: Math.max(textWidth(item), size), h: size * 1.3 };
        }
        if (item.type === "pin") {
            const radius = 11 / k;
            return { x: item.x - radius, y: item.y - radius, w: radius * 2, h: radius * 2 };
        }
        return { x: Math.min(item.x, item.x + item.w), y: Math.min(item.y, item.y + item.h), w: Math.max(Math.abs(item.w), 2 / k), h: Math.max(Math.abs(item.h), 2 / k) };
    };

    /** 选中后给一个直观的删除按钮，避免用户找不到删除方式。 */
    const removeBadge = (item: Annotation) => {
        const box = bounds(item);
        return <g key={`${item.id}-remove`} style={{ pointerEvents: "auto", cursor: "pointer" }} onPointerDown={(event) => { event.stopPropagation(); removeAnnotation(item.id); saveAnnotations(ctx); }}>
            <circle cx={box.x + box.w} cy={box.y - 10 / k} r={9 / k} fill="#ef4444" />
            <text x={box.x + box.w} y={box.y - 10 / k} textAnchor="middle" dominantBaseline="central" fontSize={12 / k} fontWeight={700} fill="#fff">×</text>
        </g>;
    };

    const shape = (item: Annotation, selected: boolean) => {
        const box = bounds(item);
        const props = { "data-anno-item": item.id, onPointerDown: (event: React.PointerEvent<SVGElement>) => startMove(event, item), style: { pointerEvents: "auto" as const, cursor: state.tool === "select" ? "move" : "crosshair" } };
        const stroke = { stroke: item.color, strokeWidth: item.width, fill: "none", vectorEffect: "non-scaling-stroke" as const };
        const hit = { stroke: "transparent", strokeWidth: 14, fill: "none", vectorEffect: "non-scaling-stroke" as const };
        const outline = selected ? <rect x={box.x} y={box.y} width={box.w} height={box.h} stroke={item.color} strokeDasharray="4 3" fill="none" vectorEffect="non-scaling-stroke" /> : null;
        if (item.type === "line") return <g key={item.id} {...props}>
            <line x1={item.x} y1={item.y} x2={item.x + item.w} y2={item.y + item.h} {...hit} />
            <line x1={item.x} y1={item.y} x2={item.x + item.w} y2={item.y + item.h} {...stroke} />
            {outline}
        </g>;
        if (item.type === "arrow") {
            const tipX = item.x + item.w;
            const tipY = item.y + item.h;
            const angle = Math.atan2(item.h, item.w);
            const head = Math.max(item.width * 3.4, 10) / k;
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            const notchX = tipX - dx * head * 0.8;
            const notchY = tipY - dy * head * 0.8;
            const leftX = tipX - Math.cos(angle - 0.42) * head;
            const leftY = tipY - Math.sin(angle - 0.42) * head;
            const rightX = tipX - Math.cos(angle + 0.42) * head;
            const rightY = tipY - Math.sin(angle + 0.42) * head;
            return <g key={item.id} {...props}>
                <line x1={item.x} y1={item.y} x2={tipX} y2={tipY} {...hit} />
                <line x1={item.x} y1={item.y} x2={notchX} y2={notchY} {...stroke} />
                <polygon points={`${tipX},${tipY} ${leftX},${leftY} ${notchX},${notchY} ${rightX},${rightY}`} fill={item.color} />
                {outline}
            </g>;
        }
        if (item.type === "rect") return <g key={item.id} {...props}>
            <rect x={item.x} y={item.y} width={item.w} height={item.h} fill="transparent" />
            <rect x={item.x} y={item.y} width={item.w} height={item.h} {...stroke} fill={selected ? `${item.color}14` : "none"} />
            {outline}
        </g>;
        if (item.type === "ellipse") return <g key={item.id} {...props}>
            <ellipse cx={item.x + item.w / 2} cy={item.y + item.h / 2} rx={Math.abs(item.w / 2)} ry={Math.abs(item.h / 2)} fill="transparent" />
            <ellipse cx={item.x + item.w / 2} cy={item.y + item.h / 2} rx={Math.abs(item.w / 2)} ry={Math.abs(item.h / 2)} {...stroke} fill={selected ? `${item.color}14` : "none"} />
            {outline}
        </g>;
        if (item.type === "pin") return <g key={item.id} {...props}>
            <circle cx={item.x} cy={item.y} r={14 / k} fill="transparent" />
            <circle cx={item.x} cy={item.y} r={11 / k} fill={item.color} />
            <text x={item.x} y={item.y} textAnchor="middle" dominantBaseline="central" fontSize={12 / k} fontWeight={700} fill="#fff" style={{ userSelect: "none" }}>{item.index ?? 1}</text>
            {outline}
        </g>;
        if (item.type === "pen") {
            const points = item.points ?? [];
            const d = points.map((point, index) => `${index === 0 ? "M" : "L"} ${item.x + point.x} ${item.y + point.y}`).join(" ");
            const line = { strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none", vectorEffect: "non-scaling-stroke" as const };
            return <g key={item.id} {...props}>
                <path d={d} stroke="transparent" strokeWidth={16} {...line} />
                <path d={d} stroke={item.color} strokeWidth={item.width} {...line} />
                {outline}
            </g>;
        }
        return <g key={item.id} {...props} onDoubleClick={() => editText(item)}>
            <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="transparent" />
            <text x={item.x} y={item.y} fill={item.color} fontSize={textSize(item)} fontWeight={600} style={{ userSelect: "none" }}>{item.text}</text>
            {outline}
        </g>;
    };

    return <svg ref={svgRef} data-workdesk-annotations="true" style={{ position: "absolute", overflow: "visible", left: -SPAN, top: -SPAN, width: SPAN * 2, height: SPAN * 2, pointerEvents: state.tool === "select" ? "none" : "auto", cursor: state.tool === "select" ? undefined : "crosshair" }} onPointerDown={startDraw}>
        <g transform={`translate(${SPAN}, ${SPAN})`}>
            {state.items.filter((item) => item.id !== editing?.id).map((item) => [
                shape(item, item.id === state.selectedId),
                item.id === state.selectedId && (item.type === "line" || item.type === "arrow") ? handles(item) : null,
                item.id === state.selectedId ? removeBadge(item) : null,
            ])}
            {draft ? shape(normalize(draft), false) : null}
            {editing ? <foreignObject x={editing.x} y={editing.y} width={240 / k} height={72 / k} style={{ overflow: "visible" }}>
                <textarea ref={editorRef} value={editing.text} placeholder="输入文字" onChange={(event) => setEditing((current) => current ? { ...current, text: event.target.value } : current)}
                    onPointerDown={(event) => event.stopPropagation()}
                    onBlur={commitText}
                    onKeyDown={(event) => {
                        if (event.key === "Escape") { event.preventDefault(); setEditing(null); return; }
                        if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); commitText(); }
                    }}
                    style={{ width: "100%", height: "100%", resize: "none", outline: "none", borderRadius: 4 / k, border: `1px solid ${state.color}`, background: "rgba(15,15,18,0.86)", color: state.color, fontSize: 14 / k, lineHeight: 1.35, padding: 4 / k, fontFamily: "inherit" }} />
            </foreignObject> : null}
        </g>
    </svg>;
}
