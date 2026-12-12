import { packager } from "@electron/packager";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const pkg = JSON.parse(await readFile(new URL("package.json", import.meta.url), "utf8"));
const temporary = await mkdtemp(join(tmpdir(), "infinite-canvas-desktop-"));
// 打包由 pnpm script 触发时 npm_execpath 指向 pnpm 入口；直接调用它可避免依赖 node_modules 里的 pnpm 包。
// pnpm 12 在 Windows 上可能把自己暴露成 pnpm.exe，此时不能再用 node 去执行它。
const pnpmScript = process.env.npm_execpath ?? "";
const pnpmAsScript = /\.(c?js|mjs)$/i.test(pnpmScript);
const runPnpm = (args) => execFileSync(pnpmAsScript ? process.execPath : pnpmScript || "pnpm",
    pnpmAsScript ? [pnpmScript, ...args] : args,
    { cwd: fileURLToPath(new URL("../../", import.meta.url)), stdio: "inherit", shell: !pnpmAsScript && process.platform === "win32" });
try {
    await cp(new URL("main.mjs", import.meta.url), join(temporary, "main.mjs"));
    for (const file of ["clipboard.js", "calc.js", "capture.html", "capture.css", "capture.js", "capture-preload.cjs", "island.html", "island.css", "island.js", "island-preload.cjs", "settings.html", "settings.css", "settings.js", "settings-preload.cjs", "workbench-preload.cjs"]) {
        await cp(new URL(file, import.meta.url), join(temporary, file));
    }
    await writeFile(join(temporary, "package.json"), JSON.stringify({ name: "infinite-canvas", productName: pkg.productName, version: pkg.version, type: "module", main: "main.mjs" }));
    await packager({
        dir: temporary, out: fileURLToPath(new URL("dist/", import.meta.url)), name: "InfiniteCanvas",
        appBundleId: "com.infinitecanvas.desktop", electronVersion: pkg.devDependencies.electron,
        // 网络拉不动 electron 时可把已有压缩包放在目录里，用 ELECTRON_ZIP_DIR 指过去直接解压。
        ...(process.env.ELECTRON_ZIP_DIR ? { electronZipDir: process.env.ELECTRON_ZIP_DIR } : {}),
        asar: false, prune: false, overwrite: true,
        afterCopy: [async ({ buildPath }) => {
            // hoisted 布局会生成实体目录，避免 Windows 无符号链接权限时复制 .pnpm 失败。
            runPnpm(["--filter", "@ztiffany95117/desk-canvas", "deploy", "--prod", "--ignore-scripts", "--node-linker=hoisted", join(buildPath, "cli")]);
        }],
    });
} finally {
    await rm(temporary, { recursive: true, force: true });
}
