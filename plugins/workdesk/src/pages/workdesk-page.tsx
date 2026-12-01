import { useEffect, useState } from "react";
import type { PluginPageProps } from "@infinite-canvas/plugin-sdk";
import { readFolders, type ShelfFolder } from "../shelf/model";

export function WorkdeskPage({ ctx }: PluginPageProps) {
    const [folders, setFolders] = useState<ShelfFolder[]>([]);
    useEffect(() => { void readFolders(ctx.storage).then(setFolders); }, [ctx]);

    return <div className="wd-page"><div className="wd-page-inner">
        <div>
            <h1 className="wd-title">工作台</h1>
            <p className="wd-sub">把常用素材文件夹和当天待办放在画布旁边，画图时不用来回切窗口。</p>
        </div>
        <div className="wd-box">
            <h3>置物架（{folders.length} 个文件夹）</h3>
            <ul className="wd-list">
                <li>打开任意画布，右侧面板顶部切到「置物架」。</li>
                <li>点「添加文件夹」选择本机目录；多个目录会以上下分区同时列出。</li>
                <li>把图片 / 视频 / 音频拖到画布上，就会在你放手的位置生成节点。</li>
                <li>双击文件用浏览器预览；每个分区可以单独刷新、收起或移除。</li>
                <li>浏览器会记住已授权的目录，重开页面只需点一次「允许访问」。</li>
            </ul>
        </div>
        <div className="wd-box">
            <h3>待办</h3>
            <ul className="wd-list">
                <li>右侧面板切到「待办」，按画布分别保存，换画布不会混在一起。</li>
                <li>回车添加，勾选完成，可以只看未完成或一键清除已完成。</li>
            </ul>
        </div>
        <div className="wd-box">
            <h3>说明</h3>
            <ul className="wd-list">
                <li>文件夹访问授权保存在本机浏览器；换浏览器或清理站点数据后需要重新添加。</li>
                <li>拖入能力沿用画布自己的导入链路，不会复制原文件，只是引用后导入到画布资源。</li>
                <li>待办和置物架清单保存在当前工作区的插件存储里，随工作区一起走。</li>
            </ul>
        </div>
    </div></div>;
}
