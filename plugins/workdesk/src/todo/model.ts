import type { PluginContext } from "@infinite-canvas/plugin-sdk";

export type Todo = {
    id: string;
    title: string;
    done: boolean;
    priority: "high" | "normal" | "low";
    createdAt: number;
};

const KEY_PREFIX = "todo/";

export function readTodos(ctx: PluginContext, projectId: string): Promise<Todo[]> {
    return ctx.storage.get<Todo[]>(`${KEY_PREFIX}${projectId}`).then((value) => Array.isArray(value) ? value : []);
}

export function writeTodos(ctx: PluginContext, projectId: string, todos: Todo[]): Promise<void> {
    return ctx.storage.set(`${KEY_PREFIX}${projectId}`, todos);
}
