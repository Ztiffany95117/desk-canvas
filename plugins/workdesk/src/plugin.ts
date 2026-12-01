import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { canvasOverlays, canvasSideTabs, canvasWidgets, menus, nodes, pages, projectData, settings } from "@infinite-canvas/plugin-sdk/builtin";
import { AnnotationOverlay } from "./annotations/overlay";
import { AnnotationTab } from "./annotations/tab";
import { workdeskCss } from "./css";
import { archiveMenu } from "./folder/archive";
import { folderMenu } from "./folder/menu";
import { folderNode } from "./folder/folder-node";
import { fileNode } from "./file/file-node";
import { FileIntakeOverlay } from "./file/intake";
import { pageIcon, penIcon, shelfIcon, todoIcon } from "./icons";
import { WorkdeskPage } from "./pages/workdesk-page";
import { ShelfTab } from "./shelf/shelf-tab";
import { overview } from "./settings/overview";
import { TodoTab } from "./todo/todo-tab";
import { shelfWidget } from "./widgets/shelf-widget";
import { todoWidget } from "./widgets/todo-widget";

export default definePlugin({
    css: workdeskCss,
    contributions: [
        contribute(projectData, { id: "workdesk:annotations-domain", value: { id: "annotations", dataVersion: 1 } }),
        contribute(canvasSideTabs, { id: "workdesk:shelf", value: { title: "文件", icon: shelfIcon, Content: ShelfTab } }),
        contribute(canvasSideTabs, { id: "workdesk:todo", value: { title: "待办", icon: todoIcon, Content: TodoTab } }),
        contribute(canvasSideTabs, { id: "workdesk:annotations", value: { title: "批注", icon: penIcon, Content: AnnotationTab } }),
        contribute(canvasOverlays, { id: "workdesk:annotation-overlay", value: { Content: AnnotationOverlay } }),
        contribute(canvasOverlays, { id: "workdesk:file-intake", value: { Content: FileIntakeOverlay } }),
        contribute(canvasWidgets, { id: "workdesk:shelf-widget", value: shelfWidget }),
        contribute(canvasWidgets, { id: "workdesk:todo-widget", value: todoWidget }),
        contribute(nodes, { id: folderNode.type, value: folderNode }),
        contribute(nodes, { id: fileNode.type, value: fileNode }),
        contribute(menus, { id: folderMenu.id, value: folderMenu }),
        contribute(menus, { id: archiveMenu.id, value: archiveMenu }),
        contribute(pages, { id: "workdesk:home", value: { id: "workdesk:home", title: "工作台", icon: pageIcon, navigation: true, Content: WorkdeskPage } }),
        contribute(settings, { id: overview.id, value: overview }),
    ],
});
