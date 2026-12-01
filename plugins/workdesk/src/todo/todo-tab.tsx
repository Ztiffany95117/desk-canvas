import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { PluginContext } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { Input } from "@infinite-canvas/plugin-sdk/ui/input";
import { readTodos, writeTodos, type Todo } from "./model";

export function TodoTab({ ctx }: { ctx: PluginContext }) {
    const [projectId, setProjectId] = useState<string>();
    const [todos, setTodos] = useState<Todo[]>([]);
    const [draft, setDraft] = useState("");
    const [showDone, setShowDone] = useState(true);
    const todosRef = useRef<Todo[]>([]);

    useEffect(() => { todosRef.current = todos; }, [todos]);

    useEffect(() => {
        let canvas;
        try { canvas = ctx.canvas(); } catch { return; }
        setProjectId(canvas.projectId);
        void readTodos(ctx, canvas.projectId).then(setTodos);
    }, [ctx]);

    const commit = useCallback((next: Todo[]) => {
        setTodos(next);
        if (projectId) void writeTodos(ctx, projectId, next).catch((error) => console.error("[workdesk] 保存待办", error));
    }, [ctx, projectId]);

    const add = () => {
        const title = draft.trim();
        if (!title) return;
        commit([{ id: crypto.randomUUID(), title, done: false, priority: "normal", createdAt: Date.now() }, ...todosRef.current]);
        setDraft("");
    };

    const toggle = (id: string) => commit(todosRef.current.map((todo) => todo.id === id ? { ...todo, done: !todo.done } : todo));
    const remove = (id: string) => commit(todosRef.current.filter((todo) => todo.id !== id));
    const clearDone = () => commit(todosRef.current.filter((todo) => !todo.done));

    const left = todos.filter((todo) => !todo.done).length;
    const visible = showDone ? todos : todos.filter((todo) => !todo.done);

    return <div className="wd-todo">
        <div className="wd-todo-add">
            <Input value={draft} placeholder="添加待办，回车保存" onChange={(event) => setDraft(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Enter") add(); }} />
            <Button size="icon-sm" variant="outline" onClick={add} title="添加"><Plus size={14} /></Button>
        </div>
        <div className="wd-bar">
            <span className="wd-dim">{left} 项未完成 / 共 {todos.length} 项</span>
            <span className="wd-grow" />
            <Button size="xs" variant="ghost" onClick={() => setShowDone(!showDone)}>{showDone ? "只看未完成" : "显示全部"}</Button>
            {!!todos.length && <Button size="xs" variant="ghost" onClick={clearDone}>清除已完成</Button>}
        </div>
        <div className="wd-todo-list">
            {!visible.length && <p className="wd-empty">{todos.length ? "没有未完成的事项" : "还没有待办。写下这次要画的东西，避免漏项。"}</p>}
            {visible.map((todo) => <div className="wd-todo-item" key={todo.id}>
                <span className="wd-priority" data-level={todo.priority} />
                <input type="checkbox" checked={todo.done} onChange={() => toggle(todo.id)} />
                <span className={`wd-todo-text${todo.done ? " is-done" : ""}`} title={todo.title}>{todo.title}</span>
                <Button size="icon-xs" variant="ghost" onClick={() => remove(todo.id)} title="删除"><Trash2 size={12} /></Button>
            </div>)}
        </div>
    </div>;
}
