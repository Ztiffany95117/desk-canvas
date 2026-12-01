import { rm } from "node:fs/promises";
import { buildPlugin } from "@infinite-canvas/plugin-sdk/build";

// Windows 上把新产物 rename 到同名 generation 目录会 EPERM，构建前先清掉上一代。
const publicPlugins = new URL("../../packages/workbench/public/plugins/", import.meta.url);
await rm(new URL("workdesk/", publicPlugins), { recursive: true, force: true });
await buildPlugin(import.meta.url, { publicDir: publicPlugins });
