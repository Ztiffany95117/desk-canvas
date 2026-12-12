import { Info, X } from "lucide-react";
import { useState } from "react";

const DISMISS_KEY = "infinite-canvas:web-deprecation-dismissed";
const MIGRATION_URL = "https://github.com/Ztiffany95117/desk-canvas/blob/main/apps/docs/content/docs/overview/migrate-from-web.mdx";

export function WebDeprecationNotice() {
    const [visible, setVisible] = useState(() => {
        try {
            return localStorage.getItem(DISMISS_KEY) !== "1";
        } catch {
            return true;
        }
    });

    if (!visible) return null;

    const dismiss = () => {
        setVisible(false);
        try {
            localStorage.setItem(DISMISS_KEY, "1");
        } catch {
            // 浏览器禁用本地存储时只关闭当前页面
        }
    };

    return (
        <aside role="status" aria-live="polite" className="fixed bottom-4 right-4 z-[80] w-[min(380px,calc(100vw-2rem))] rounded-xl border border-amber-500/35 bg-background/95 p-4 text-foreground shadow-xl backdrop-blur">
            <div className="flex items-start gap-3">
                <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="min-w-0 flex-1">
                    <p className="m-0 text-sm font-semibold">纯 Web 版已停止更新</p>
                    <p className="m-0 mt-1 text-xs leading-5 text-muted-foreground">作品仍保存在当前浏览器。请先导出画布与配置，再改用桌面版。</p>
                    <a className="mt-3 inline-block text-xs font-medium text-amber-700 underline-offset-4 hover:underline dark:text-amber-300" href={MIGRATION_URL} target="_blank" rel="noreferrer">查看迁移说明</a>
                </div>
                <button type="button" aria-label="关闭提示" className="shrink-0 rounded-md p-1 text-muted-foreground transition hover:bg-black/5 hover:text-foreground dark:hover:bg-white/10" onClick={dismiss}>
                    <X aria-hidden className="size-3.5" />
                </button>
            </div>
        </aside>
    );
}
