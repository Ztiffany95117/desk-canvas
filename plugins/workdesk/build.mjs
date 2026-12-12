import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildPlugin } from "@infinite-canvas/plugin-sdk/build";

// Windows 上把新产物 rename 到同名 generation 目录会 EPERM，构建前先清掉上一代。
// dev server 会占用 public/plugins，先构建到临时目录，再复制回 public。
const publicPlugins = new URL("../../packages/workbench/public/plugins/", import.meta.url);
const staging = pathToFileURL((await mkdtemp(join(tmpdir(), "infinite-canvas-plugin-"))) + "/");
await buildPlugin(import.meta.url, { publicDir: staging });
await rm(new URL("workdesk/", publicPlugins), { recursive: true, force: true });
await cp(fileURLToPath(new URL("workdesk/", staging)), fileURLToPath(new URL("workdesk/", publicPlugins)), { recursive: true });
