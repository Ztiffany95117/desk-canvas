import { LayoutGrid, ListChecks, Package, PenLine } from "lucide-react";

// 插件入口固定是 src/plugin.ts（esbuild 不解析 .ts 里的 JSX），图标放在这里。
export const shelfIcon = <Package size={16} />;
export const todoIcon = <ListChecks size={16} />;
export const penIcon = <PenLine size={16} />;
export const pageIcon = <LayoutGrid size={16} />;
