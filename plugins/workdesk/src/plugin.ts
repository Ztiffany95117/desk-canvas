import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { canvasOverlays, canvasSideTabs, pages, projectData, settings } from "@infinite-canvas/plugin-sdk/builtin";
import { AnnotationOverlay } from "./annotations/overlay";
import { AnnotationTab } from "./annotations/tab";
import { workdeskCss } from "./css";
import { pageIcon, penIcon, shelfIcon, todoIcon } from "./icons";
import { WorkdeskPage } from "./pages/workdesk-page";
import { ShelfTab } from "./shelf/shelf-tab";
import { overview } from "./settings/overview";
import { TodoTab } from "./todo/todo-tab";

export default definePlugin({
    css: workdeskCss,
    contributions: [
        contribute(projectData, { id: "workdesk:annotations", value: { id: "annotations", dataVersion: 1 } }),
        contribute(canvasSideTabs, { id: "workdesk:shelf", value: { title: "文件", icon: shelfIcon, Content: ShelfTab } }),
        contribute(canvasSideTabs, { id: "workdesk:todo", value: { title: "待办", icon: todoIcon, Content: TodoTab } }),
        contribute(canvasSideTabs, { id: "workdesk:annotations", value: { title: "批注", icon: penIcon, Content: AnnotationTab } }),
        contribute(canvasOverlays, { id: "workdesk:annotations", value: { Content: AnnotationOverlay } }),
        contribute(pages, { id: "workdesk:home", value: { id: "workdesk:home", title: "工作台", icon: pageIcon, navigation: true, Content: WorkdeskPage } }),
        contribute(settings, { id: overview.id, value: overview }),
    ],
});
