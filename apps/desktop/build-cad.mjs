import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const framework = "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319";
const csc = join(framework, "csc.exe");
const vendor = join(root, "vendor", "acadsharp");
const output = join(root, "cad", "bin");

if (process.platform !== "win32") {
    console.warn("[cad] 仅 Windows 需要 DWG 转换器，跳过编译");
    process.exit(0);
}

const references = [
    join(framework, "System.dll"),
    join(framework, "System.Core.dll"),
    ...(await readdir(vendor)).filter((name) => name.endsWith(".dll")).map((name) => join(vendor, name)),
];

await mkdir(output, { recursive: true });
execFileSync(csc, [
    "/nologo",
    "/langversion:5",
    "/target:exe",
    `/out:${join(output, "cad-convert.exe")}`,
    ...references.map((path) => `/r:${path}`),
    join(root, "cad", "Program.cs"),
], { stdio: "inherit" });

for (const name of await readdir(vendor)) {
    if (name.endsWith(".dll")) await copyFile(join(vendor, name), join(output, name));
}
console.log(`[cad] 已生成 ${join(output, "cad-convert.exe")}`);
