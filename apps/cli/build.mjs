import { build } from "esbuild";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("./", import.meta.url);
const dependencies = JSON.parse(await readFile(new URL("package.json", root), "utf8")).dependencies;
await rm(new URL("dist/", root), { recursive: true, force: true });
await mkdir(new URL("dist/", root), { recursive: true });
await build({
    entryPoints: [fileURLToPath(new URL("src/index.ts", root))],
    outfile: fileURLToPath(new URL("dist/index.js", root)),
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    external: Object.keys(dependencies),
});
await cp(new URL("../../packages/server/agent-instructions.md", root), new URL("agent-instructions.md", root));
await cp(new URL("ui/dist/", root), new URL("dist/ui/", root), { recursive: true });
// 内置插件随包分发：首次启动时由本地服务复制到工作区，保证打包版打开就有插件可用。
const publicPlugins = new URL("../../packages/workbench/public/plugins/", root);
const builtinPlugins = new URL("dist/builtin-plugins/", root);
await mkdir(builtinPlugins, { recursive: true });
for (const entry of await readdir(publicPlugins, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory()) continue;
    const source = new URL(`${entry.name}/`, publicPlugins);
    const development = await readFile(new URL("development.json", source), "utf8").then((text) => JSON.parse(text), () => null);
    const meta = development?.package?.infiniteCanvas;
    const generation = development?.clientFiles?.generation;
    if (!meta || !generation) continue;
    const target = new URL(`${entry.name}/`, builtinPlugins);
    await cp(new URL(`${generation}/`, source), target, { recursive: true });
    const { name, version, description, author } = development.package;
    await writeFile(new URL("package.json", target), JSON.stringify({ name, version, description, author }, null, 2));
    await writeFile(new URL("plugin.json", target), JSON.stringify({ name: meta.name, description, author }, null, 2));
}
