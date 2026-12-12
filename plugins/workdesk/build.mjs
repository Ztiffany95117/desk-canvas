import { cp, mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildPlugin } from "@infinite-canvas/plugin-sdk/build";

// mtext 渲染 worker 是自包含脚本，以字符串打进查看器懒加载块，运行时再转成 Blob URL。
const require = createRequire(import.meta.url);
const workerFile = join(dirname(require.resolve("@mlightcad/mtext-renderer")), "mtext-renderer-worker.js");
const workerSource = await readFile(workerFile, "utf8");

const mtextWorker = {
    name: "mtext-worker",
    setup(build) {
        build.onResolve({ filter: /^virtual:mtext-worker$/ }, () => ({ path: "worker", namespace: "mtext-worker" }));
        build.onLoad({ filter: /.*/, namespace: "mtext-worker" }, () => ({
            contents: `export default ${JSON.stringify(workerSource)};`,
            loader: "js",
        }));
    },
};

// Windows 上把新产物 rename 到同名 generation 目录会 EPERM，构建前先清掉上一代。
// dev server 会占用 public/plugins，先构建到临时目录，再复制回 public。
const publicPlugins = new URL("../../packages/workbench/public/plugins/", import.meta.url);
const staging = pathToFileURL((await mkdtemp(join(tmpdir(), "infinite-canvas-plugin-"))) + "/");
await buildPlugin(import.meta.url, { publicDir: staging, clientPlugins: [mtextWorker] });
await rm(new URL("workdesk/", publicPlugins), { recursive: true, force: true });
await cp(fileURLToPath(new URL("workdesk/", staging)), fileURLToPath(new URL("workdesk/", publicPlugins)), { recursive: true });
