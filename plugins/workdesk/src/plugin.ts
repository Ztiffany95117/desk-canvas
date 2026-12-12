import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { canvasOverlays, canvasWidgets, menus, nodes, pages, projectData, settings } from "@infinite-canvas/plugin-sdk/builtin";
import { AnnotationOverlay } from "./annotations/overlay";
import { cadPreviewOverlay } from "./cad/preview";
import { workdeskCss } from "./css";
import { archiveMenu } from "./folder/archive";
import { archiveDialogOverlay } from "./folder/archive-dialog";
import { folderMenu } from "./folder/menu";
import { folderNode } from "./folder/folder-node";
import { fileNode } from "./file/file-node";
import { FileIntakeOverlay } from "./file/intake";
import { pageIcon } from "./icons";
import { WorkdeskPage } from "./pages/workdesk-page";
import { overview } from "./settings/overview";
import { annotationWidget } from "./widgets/annotation-widget";
import { clipboardWidget } from "./widgets/clipboard-widget";
import { shelfWidget } from "./widgets/shelf-widget";
import { todoWidget } from "./widgets/todo-widget";

export default definePlugin({
    css: workdeskCss,
    contributions: [
        contribute(projectData, { id: "workdesk:annotations-domain", value: { id: "annotations", dataVersion: 1 } }),
        contribute(canvasOverlays, { id: "workdesk:annotation-overlay", value: { Content: AnnotationOverlay } }),
        contribute(canvasOverlays, { id: "workdesk:file-intake", value: { Content: FileIntakeOverlay } }),
        contribute(canvasOverlays, { id: "workdesk:archive-dialog", value: archiveDialogOverlay }),
        contribute(canvasOverlays, { id: "workdesk:cad-preview", value: cadPreviewOverlay }),
        contribute(canvasWidgets, { id: "workdesk:shelf-widget", value: shelfWidget }),
        contribute(canvasWidgets, { id: "workdesk:clipboard-widget", value: clipboardWidget }),
        contribute(canvasWidgets, { id: "workdesk:todo-widget", value: todoWidget }),
        contribute(canvasWidgets, { id: "workdesk:annotations-widget", value: annotationWidget }),
        contribute(nodes, { id: folderNode.type, value: folderNode }),
        contribute(nodes, { id: fileNode.type, value: fileNode }),
        contribute(menus, { id: folderMenu.id, value: folderMenu }),
        contribute(menus, { id: archiveMenu.id, value: archiveMenu }),
        contribute(pages, { id: "workdesk:home", value: { id: "workdesk:home", title: "工作台", icon: pageIcon, navigation: true, Content: WorkdeskPage } }),
        contribute(settings, { id: overview.id, value: overview }),
    ],
});
