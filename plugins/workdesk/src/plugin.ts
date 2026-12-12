import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { canvasOverlays, canvasWidgets, menus, nodes, pages, projectData, settings } from "@infinite-canvas/plugin-sdk/builtin";
import { AnnotationOverlay } from "./annotations/overlay";
import { annotationWidget } from "./annotations/widget";
import { clipboardWidget } from "./clipboard/widget";
import { workdeskCss } from "./css";
import { archiveMenu } from "./folder/archive";
import { archiveDialogOverlay } from "./folder/archive-dialog";
import { folderNode } from "./folder/folder-node";
import { folderMenu } from "./folder/menu";
import { fileNode } from "./file/file-node";
import { FileIntakeOverlay } from "./file/intake";
import { pageIcon } from "./icons";
import { WorkdeskPage } from "./pages/workdesk-page";
import { overview } from "./settings/overview";
import { shelfWidget } from "./shelf/widget";
import { todoWidget } from "./todo/widget";

export default definePlugin({
    css: workdeskCss,
    contributions: [
        contribute(canvasWidgets, { id: "workdesk:shelf-widget", value: shelfWidget }),
        contribute(canvasWidgets, { id: "workdesk:todo-widget", value: todoWidget }),
        contribute(canvasWidgets, { id: "workdesk:clipboard-widget", value: clipboardWidget }),
        contribute(projectData, { id: "workdesk:annotations-domain", value: { id: "annotations", dataVersion: 1 } }),
        contribute(canvasWidgets, { id: "workdesk:annotations-widget", value: annotationWidget }),
        contribute(canvasOverlays, { id: "workdesk:annotation-overlay", value: { Content: AnnotationOverlay } }),
        contribute(canvasOverlays, { id: "workdesk:file-intake", value: { Content: FileIntakeOverlay } }),
        contribute(nodes, { id: fileNode.type, value: fileNode }),
        contribute(nodes, { id: folderNode.type, value: folderNode }),
        contribute(menus, { id: folderMenu.id, value: folderMenu }),
        contribute(menus, { id: archiveMenu.id, value: archiveMenu }),
        contribute(canvasOverlays, { id: "workdesk:archive-dialog", value: archiveDialogOverlay }),
        contribute(pages, { id: "workdesk:home", value: { id: "workdesk:home", title: "工作台", icon: pageIcon, navigation: true, Content: WorkdeskPage } }),
        contribute(settings, { id: overview.id, value: overview }),
    ],
});
