import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, extname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { app, shell } from "electron";

// 转换器输出格式变化时递增，避免复用旧缓存。
const CACHE_VERSION = 2;
const EXTENSIONS = new Set([".dwg", ".dxf"]);
const MAX_BYTES = 50 * 1024 * 1024;
const CONVERT_TIMEOUT = 60_000;

function toolPath() {
    return app.isPackaged
        ? join(app.getAppPath(), "cad", "cad-convert.exe")
        : fileURLToPath(new URL("cad/bin/cad-convert.exe", import.meta.url));
}

function validateInput(input) {
    const name = basename(String(input?.name ?? ""));
    const extension = extname(name).toLowerCase();
    if (!EXTENSIONS.has(extension)) {
        return { error: { code: "cad_unsupported", message: "只支持 DWG / DXF 图纸" } };
    }
    const path = typeof input?.path === "string" && input.path ? input.path : undefined;
    const bytes = input?.bytes instanceof Uint8Array ? input.bytes : undefined;
    if (!path && !bytes) {
        return { error: { code: "cad_missing", message: "没有读到图纸文件" } };
    }
    if (path && (!isAbsolute(path) || path.includes("\0"))) {
        return { error: { code: "cad_missing", message: "图纸路径无效" } };
    }
    return { name, extension, path: path ? resolve(path) : undefined, bytes };
}

async function runTool(input, output, report, directory) {
    const tool = toolPath();
    if (!existsSync(tool)) {
        return { error: { code: "cad_tool_missing", message: "当前安装包缺少 DWG 转换组件，请重新安装桌面版" } };
    }
    return await new Promise((resolvePromise) => {
        execFile(tool, ["--input", input, "--output", output, "--report", report], {
            timeout: CONVERT_TIMEOUT,
            windowsHide: true,
            maxBuffer: 4 * 1024 * 1024,
            cwd: directory,
        }, (error, stdout, stderr) => {
            if (!error) {
                resolvePromise({ ok: true });
                return;
            }
            const timedOut = error.killed || error.code === "ETIMEDOUT";
            let detail = String(stderr || "").trim().split(/\r?\n/).pop() || String(stdout || "").trim().split(/\r?\n/).pop();
            try {
                const parsed = JSON.parse(detail || "");
                if (parsed?.error) detail = String(parsed.error);
            } catch {
                // 转换器异常退出时可能没有 JSON，保留原始最后一行。
            }
            resolvePromise({
                error: {
                    code: timedOut ? "cad_timeout" : "cad_convert_failed",
                    message: timedOut ? "图纸转换超时，文件可能过于复杂" : `图纸转换失败${detail ? `：${detail}` : ""}`,
                },
            });
        });
    });
}

export function createCadService() {
    const cacheRoot = join(app.getPath("userData"), "cad-cache");
    let queue = Promise.resolve();

    async function preview(input) {
        const checked = validateInput(input);
        if (checked.error) return checked;

        let source = checked.path;
        let temporaryDirectory;
        try {
            const info = source ? await stat(source) : undefined;
            const size = info ? info.size : checked.bytes.byteLength;
            if (size > MAX_BYTES) return { error: { code: "cad_too_large", message: "图纸超过 50 MB，暂不支持预览" } };

            const data = info ? await readFile(source) : checked.bytes;
            const hash = createHash("sha256").update(`${CACHE_VERSION}:`).update(data).digest("hex");
            const directory = join(cacheRoot, hash);
            const dxfPath = join(directory, "preview.dxf");

            if (existsSync(dxfPath)) {
                return { data: new Uint8Array(await readFile(dxfPath)), name: checked.name, cached: true, ms: 0 };
            }

            if (!source) {
                temporaryDirectory = await mkdtemp(join(tmpdir(), "infinite-canvas-cad-"));
                source = join(temporaryDirectory, `source${checked.extension}`);
                await writeFile(source, data);
            }

            await mkdir(directory, { recursive: true });
            const temporaryDxf = join(directory, `preview-${process.pid}.tmp.dxf`);
            const report = join(directory, "report.json");
            const started = Date.now();
            const result = await runTool(source, temporaryDxf, report, directory);
            if (result.error) {
                await rm(temporaryDxf, { force: true });
                return result;
            }
            await rename(temporaryDxf, dxfPath);
            const dxf = new Uint8Array(await readFile(dxfPath));
            await writeFile(join(directory, "meta.json"), JSON.stringify({ name: checked.name, bytes: size, convertedAt: new Date().toISOString() }));
            return { data: dxf, name: checked.name, cached: false, ms: Date.now() - started };
        } catch (error) {
            return {
                error: {
                    code: "cad_convert_failed",
                    message: `图纸转换失败：${error instanceof Error ? error.message : String(error)}`,
                },
            };
        } finally {
            if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true }).catch(() => undefined);
        }
    }

    return {
        preview(input) {
            const task = queue.then(() => preview(input));
            queue = task.then(() => undefined, () => undefined);
            return task;
        },
        async openExternal(value) {
            const target = String(value ?? "");
            if (!target || target.includes("\0") || !isAbsolute(target)) return { error: "图纸路径无效" };
            const info = await stat(resolve(target)).catch(() => undefined);
            if (!info?.isFile()) return { error: "图纸文件不存在" };
            const result = await shell.openPath(resolve(target));
            return result ? { error: result } : { ok: true };
        },
    };
}
