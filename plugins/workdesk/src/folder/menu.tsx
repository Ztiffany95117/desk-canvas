import { FolderOpen, FolderPlus } from "lucide-react";
import type { PluginCanvas, PluginContext, PluginMenu } from "@infinite-canvas/plugin-sdk";
import { directoryPicker, permission } from "../shelf/model";
import { hasFolderBridge, pickFolderPath } from "../file/path-source";
import { FOLDER_NODE, FOLDER_SIZE, registerFolder, rememberFolder } from "./model";

// 只有空白画布右键会走这里：新建一张文件夹卡片（背后是磁盘上的真实目录）。
async function createFolderCard(ctx: PluginContext, canvas: PluginCanvas, position: { x: number; y: number }) {
    // 桌面版：直接用本机目录路径，不再要求浏览器授权。
    if (hasFolderBridge()) {
        const picked = await pickFolderPath();
        if (!picked) return;
        await canvas.transact([{
            type: "add_node",
            node: {
                id: crypto.randomUUID(),
                type: FOLDER_NODE,
                title: picked.name,
                position,
                width: FOLDER_SIZE.width,
                height: FOLDER_SIZE.height,
                metadata: { folderId: "", name: picked.name, mode: "read", path: picked.path },
            },
        }]);
        return;
    }

    const picker = directoryPicker();
    if (!picker) throw new Error("当前浏览器不支持文件夹卡片，请用 Chrome 打开");

    let handle: FileSystemDirectoryHandle;
    try {
        handle = await picker({ mode: "readwrite", id: "workdesk-folder" });
    } catch (error) {
        // 用户取消选择目录时不要冒到宿主，否则会提示「插件操作未完成」。
        if ((error as DOMException | undefined)?.name === "AbortError") return;
        throw error;
    }
    if (!(await permission(handle, true, "readwrite"))) throw new Error("没有拿到文件夹的写入授权");

    const folderId = await registerFolder(handle);
    await rememberFolder(ctx.storage, handle, folderId);
    await canvas.transact([{
        type: "add_node",
        node: {
            id: crypto.randomUUID(),
            type: FOLDER_NODE,
            title: handle.name,
            position,
            width: FOLDER_SIZE.width,
            height: FOLDER_SIZE.height,
            metadata: { folderId, name: handle.name, mode: "readwrite" },
        },
    }]);
}

export const folderMenu: PluginMenu = {
    id: "workdesk:folder-menu",
    locations: ["canvas.emptyContext"],
    transform: ({ ctx, canvas, target, items }) => {
        if (target.location !== "canvas.emptyContext") return items;
        const position = { x: target.position.x, y: target.position.y };
        return [
            ...items,
            {
                id: "workdesk:new-folder-card",
                type: "action" as const,
                title: "新建文件夹卡片…",
                icon: <FolderPlus size={16} />,
                description: "选一个磁盘目录，在画布上放一个能直接收文件的文件夹",
                run: () => createFolderCard(ctx, canvas, position),
            },
            {
                id: "workdesk:folder-hint",
                type: "action" as const,
                title: "文件夹卡片怎么用",
                icon: <FolderOpen size={16} />,
                description: "拖文件到卡片上存入磁盘；双击打开文件列表；同时会出现在左侧「文件」置物架里",
                disabled: true,
                run: () => undefined,
            },
        ];
    },
};
