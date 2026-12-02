import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CanvasOverlayView, PluginContext } from "@infinite-canvas/plugin-sdk";
import { addAnnotation, annotationState, loadAnnotations, MAX_POINTS, newAnnotation, removeAnnotation, saveAnnotations, setAnnotationState, subscribeAnnotations, updateAnnotation, type Annotation, type AnnotationTool } from "./model";

const SPAN = 10000;
const TOOL_KEYS: Record<string, AnnotationTool> = { v: "select", p: "pen", a: "arrow", r: "rect", o: "ellipse", t: "text", n: "pin" };

type Point = { x: number; y: number };

function normalize(item: Annotation): Annotation {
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

    useEffect(() => {
        void loadAnnotations(ctx, canvas.projectId).catch((error) => console.error("[workdesk] 读取批注失败", error));
        setZoom(canvas.getSnapshot().viewport.k);
        return canvas.subscribe(() => setZoom(canvas.getSnapshot().viewport.k));
    }, [canvas, ctx]);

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
        if (state.tool === "select") { setAnnotationState({ selectedId: null }); return; }
        event.preventDefault();
        event.stopPropagation();
        const start = world(event);
        if (state.tool === "text") {
            const text = window.prompt("批注文字");
            if (text?.trim()) { addAnnotation({ ...newAnnotation("text", start), text: text.trim(), w: 0, h: 0 }); saveAnnotations(ctx); }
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
            const end = (base.type === "line" || base.type === "arrow") && moveEvent.shiftKey ? snapAngle(start, point) : point;
            const next = { ...base, w: end.x - start.x, h: end.y - start.y };
            draftRef.current = next;
            setDraft(next);
        }, () => {
            const current = draftRef.current;
            draftRef.current = null;
            setDraft(null);
            if (current && (Math.abs(current.w) > 2 || Math.abs(current.h) > 2)) {
                addAnnotation(normalize(current));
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

    const editText = (item: Annotation) => {
        const text = window.prompt("批注文字", item.text ?? "");
        if (text === null) return;
        if (!text.trim()) { removeAnnotation(item.id); return; }
        updateAnnotation(item.id, { text: text.trim() });
        saveAnnotations(ctx);
    };

    const k = zoom;
    // 选中后给一个直观的删除按钮，避免用户找不到删除方式。
    const removeBadge = (item: Annotation) => <g key={`${item.id}-remove`} style={{ pointerEvents: "auto", cursor: "pointer" }} onPointerDown={(event) => { event.stopPropagation(); removeAnnotation(item.id); saveAnnotations(ctx); }}>
        <circle cx={item.x + item.w} cy={item.y - 16 / k} r={9 / k} fill="#ef4444" />
        <text x={item.x + item.w} y={item.y - 16 / k} textAnchor="middle" dominantBaseline="central" fontSize={12 / k} fontWeight={700} fill="#fff">×</text>
    </g>;

    const shape = (item: Annotation, selected: boolean) => {
        const props = { onPointerDown: (event: React.PointerEvent<SVGElement>) => startMove(event, item), style: { pointerEvents: "auto" as const, cursor: state.tool === "select" ? "move" : "default" } };
        const stroke = { stroke: item.color, strokeWidth: item.width, fill: "none", vectorEffect: "non-scaling-stroke" as const };
        if (item.type === "line") return <line key={item.id} x1={item.x} y1={item.y} x2={item.x + item.w} y2={item.y + item.h} {...stroke} strokeWidth={Math.max(item.width, 14 / k)} {...props} />;
        if (item.type === "arrow") {
            const angle = Math.atan2(item.h, item.w);
            const head = Math.max(16, item.width * 4) / k;
            const tipX = item.x + item.w;
            const tipY = item.y + item.h;
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            const notchX = tipX - dx * head * 0.8;
            const notchY = tipY - dy * head * 0.8;
            const leftX = tipX - Math.cos(angle - 0.42) * head;
            const leftY = tipY - Math.sin(angle - 0.42) * head;
            const rightX = tipX - Math.cos(angle + 0.42) * head;
            const rightY = tipY - Math.sin(angle + 0.42) * head;
            return <g key={item.id} {...props}>
                <line x1={item.x} y1={item.y} x2={notchX} y2={notchY} {...stroke} strokeWidth={Math.max(item.width, 14 / k)} />
                <polygon points={`${tipX},${tipY} ${leftX},${leftY} ${notchX},${notchY} ${rightX},${rightY}`} fill={item.color} />
                {selected ? <rect x={Math.min(item.x, tipX)} y={Math.min(item.y, tipY)} width={Math.abs(item.w)} height={Math.abs(item.h)} stroke={item.color} strokeDasharray="4 3" fill="none" vectorEffect="non-scaling-stroke" /> : null}
            </g>;
        }
        if (item.type === "rect") return <g key={item.id} {...props}>
            <rect x={item.x} y={item.y} width={item.w} height={item.h} {...stroke} fill={selected ? `${item.color}14` : "transparent"} />
            {selected ? <rect x={item.x} y={item.y} width={item.w} height={item.h} stroke={item.color} strokeDasharray="4 3" fill="none" vectorEffect="non-scaling-stroke" /> : null}
        </g>;
        if (item.type === "ellipse") return <ellipse key={item.id} cx={item.x + item.w / 2} cy={item.y + item.h / 2} rx={Math.abs(item.w / 2)} ry={Math.abs(item.h / 2)} {...stroke} {...props} fill={selected ? `${item.color}14` : "transparent"} />;
        if (item.type === "pin") return <g key={item.id} {...props}>
            <circle cx={item.x} cy={item.y} r={11 / k} fill={item.color} />
            <text x={item.x} y={item.y} textAnchor="middle" dominantBaseline="central" fontSize={12 / k} fontWeight={700} fill="#fff" style={{ userSelect: "none" }}>{item.index ?? 1}</text>
        </g>;
        if (item.type === "pen") {
            const points = item.points ?? [];
            const d = points.map((point, index) => `${index === 0 ? "M" : "L"} ${item.x + point.x} ${item.y + point.y}`).join(" ");
            const line = { strokeLinecap: "round" as const, strokeLinejoin: "round" as const, fill: "none", vectorEffect: "non-scaling-stroke" as const };
            return <g key={item.id} {...props}>
                <path d={d} stroke="transparent" strokeWidth={Math.max(item.width, 16 / k)} {...line} />
                <path d={d} stroke={item.color} strokeWidth={item.width} {...line} />
                {selected ? <rect x={item.x} y={item.y} width={item.w} height={item.h} stroke={item.color} strokeDasharray="4 3" fill="none" vectorEffect="non-scaling-stroke" /> : null}
            </g>;
        }
        return <text key={item.id} x={item.x} y={item.y} fill={item.color} fontSize={Math.max(12, item.width * 5) / k} fontWeight={600} style={{ pointerEvents: "auto", cursor: "move", userSelect: "none" }} onPointerDown={(event) => startMove(event, item)} onDoubleClick={() => editText(item)}>{item.text}</text>;
    };

    return <svg ref={svgRef} style={{ position: "absolute", overflow: "visible", left: -SPAN, top: -SPAN, width: SPAN * 2, height: SPAN * 2, pointerEvents: state.tool === "select" ? "none" : "auto", cursor: state.tool === "select" ? undefined : "crosshair" }} onPointerDown={startDraw}>
        <g transform={`translate(${SPAN}, ${SPAN})`}>
            {state.items.map((item) => [shape(item, item.id === state.selectedId), item.id === state.selectedId ? removeBadge(item) : null])}
            {draft ? shape(normalize(draft), false) : null}
        </g>
    </svg>;
}
