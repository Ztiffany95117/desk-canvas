import { useEffect, useState } from "react";
import type { PluginContext, PluginSettings } from "@infinite-canvas/plugin-sdk";
import { Button } from "@infinite-canvas/plugin-sdk/ui/button";
import { dropHandle, readFolders, writeFolders, type ShelfFolder } from "../shelf/model";

function Overview({ ctx }: { ctx: PluginContext }) {
    const [folders, setFolders] = useState<ShelfFolder[]>([]);
    useEffect(() => { void readFolders(ctx.storage).then(setFolders); }, [ctx]);

    const clear = async () => {
        for (const folder of folders) await dropHandle(folder.id).catch(() => undefined);
        await writeFolders(ctx.storage, []);
        setFolders([]);
    };

    return <div className="wd">
        <dl className="wd-kv">
            <dt>置物架文件夹</dt><dd>{folders.length} 个{folders.length ? `：${folders.map((folder) => folder.name).join("、")}` : ""}</dd>
            <dt>使用位置</dt><dd>画布右侧面板的「置物架」和「待办」两个标签</dd>
            <dt>待办存储</dt><dd>按画布项目分别保存</dd>
        </dl>
        <p className="wd-sub">文件夹授权只留在本机浏览器，插件不会上传任何文件内容。</p>
        {!!folders.length && <div><Button size="sm" variant="outline" onClick={() => void clear()}>清空置物架文件夹</Button></div>}
    </div>;
}

export const overview: PluginSettings = { id: "workdesk:overview", title: "概览", Content: Overview };
