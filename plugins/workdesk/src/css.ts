// 插件自带样式：插件代码里的 Tailwind class 不在宿主扫描范围内，统一用 wd- 前缀写在这里。
export const workdeskCss = `
.wd { display: flex; flex-direction: column; height: 100%; min-width: 0; min-height: 0; gap: 8px; overflow-x: hidden; font-size: 13px; color: var(--foreground); }
.wd-bar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.wd-grow { flex: 1 1 auto; min-width: 0; }
.wd-search { flex: 1 1 110px; min-width: 90px; }
.wd-scroll { flex: 1 1 auto; min-height: 0; overflow: auto; overflow-x: hidden; display: flex; flex-direction: column; gap: 8px; padding-bottom: 8px; }
.wd-folder { border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--card); }
.wd-folder-head { display: flex; align-items: center; gap: 4px; padding: 5px 6px; }
.wd-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.wd-dim { color: var(--muted-foreground); font-size: 12px; white-space: nowrap; }
.wd-actions { display: flex; align-items: center; gap: 2px; }
.wd-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(88px, 1fr)); gap: 4px; padding: 0 6px 8px; min-width: 0; }
.wd-grid > * { min-width: 0; }
.wd-card { display: flex; flex-direction: column; gap: 3px; padding: 3px; border-radius: 8px; border: 1px solid transparent; cursor: grab; user-select: none; min-width: 0; }
.wd-card:hover { background: var(--accent); border-color: var(--border); }
.wd-thumb { width: 100%; aspect-ratio: 1; border-radius: 6px; object-fit: cover; background: var(--muted); display: flex; align-items: center; justify-content: center; color: var(--muted-foreground); }
.wd-thumb-wrap { position: relative; }
.wd-ext { font-size: 9px; line-height: 1; padding: 2px 3px; border-radius: 3px; background: var(--muted); color: var(--muted-foreground); letter-spacing: 0.02em; }
.wd-thumb-wrap .wd-ext { position: absolute; right: 3px; bottom: 3px; background: color-mix(in oklab, var(--background) 78%, transparent); }
.wd-label { font-size: 11px; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-rows { display: flex; flex-direction: column; padding: 0 4px 6px; }
.wd-row { display: flex; align-items: center; gap: 8px; padding: 3px 6px; border-radius: 6px; cursor: grab; user-select: none; text-align: left; }
.wd-row .wd-thumb { width: 18px; height: 18px; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; border-radius: 4px; color: var(--muted-foreground); }
.wd-row .wd-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.wd-ghost { position: fixed; z-index: 9999; pointer-events: none; max-width: 220px; padding: 4px 8px; border-radius: 6px; font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: var(--popover); color: var(--popover-foreground); border: 1px solid var(--border); box-shadow: 0 6px 20px rgba(0,0,0,.28); }
.wd-row:hover { background: var(--accent); }
.wd-empty { padding: 14px 8px; text-align: center; color: var(--muted-foreground); font-size: 12px; }
.wd-notice { margin: 0 6px 8px; padding: 8px; border-radius: 8px; background: var(--muted); color: var(--muted-foreground); font-size: 12px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.wd-todo { display: flex; flex-direction: column; height: 100%; min-height: 0; gap: 8px; }
.wd-todo-add { display: flex; gap: 6px; }
.wd-todo-list { flex: 1 1 auto; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 2px; }
.wd-todo-item { display: flex; align-items: center; gap: 8px; padding: 5px 6px; border-radius: 6px; }
.wd-todo-item:hover { background: var(--accent); }
.wd-todo-item input { accent-color: var(--primary); width: 14px; height: 14px; }
.wd-todo-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-todo-text.is-done { color: var(--muted-foreground); text-decoration: line-through; }
.wd-priority { width: 3px; height: 14px; border-radius: 2px; background: transparent; }
.wd-priority[data-level="high"] { background: #ef4444; }
.wd-priority[data-level="normal"] { background: #f59e0b; }
.wd-page { height: 100%; min-height: 0; overflow: auto; padding: 24px; display: flex; flex-direction: column; gap: 14px; }
.wd-page-inner { max-width: 760px; display: flex; flex-direction: column; gap: 14px; }
.wd-title { font-size: 18px; font-weight: 600; }
.wd-sub { color: var(--muted-foreground); font-size: 13px; }
.wd-box { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; background: var(--card); display: flex; flex-direction: column; gap: 8px; }
.wd-box h3 { font-size: 13px; font-weight: 600; margin: 0; }
.wd-list { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; color: var(--muted-foreground); }
.wd-kv { display: grid; grid-template-columns: 96px 1fr; gap: 6px 10px; align-items: center; }
.wd-kv dt { color: var(--muted-foreground); }
.wd-kv dd { margin: 0; }
.wd-tools { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
.wd-tool { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 6px 2px; border-radius: 8px; border: 1px solid var(--border); background: transparent; color: var(--foreground); font-size: 11px; cursor: pointer; }
.wd-tool:hover { background: var(--accent); }
.wd-tool[data-active="true"] { background: var(--primary); border-color: var(--primary); color: var(--primary-foreground); }
.wd-swatches { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.wd-brush { opacity: 0.6; }
.wd-brush[data-active="true"] { opacity: 1; }
.wd-range { flex: 1 1 90px; min-width: 70px; height: 16px; accent-color: var(--primary); background: transparent; cursor: pointer; }
.wd-swatch { width: 18px; height: 18px; border-radius: 999px; border: 2px solid transparent; cursor: pointer; padding: 0; }
.wd-swatch[data-active="true"] { border-color: var(--foreground); }
.wd-anno-dock { display: flex; flex-direction: column; gap: 4px; }
.wd-anno-row { display: flex; align-items: center; gap: 8px; row-gap: 6px; flex-wrap: wrap; }
.wd-anno-tools { display: flex; align-items: center; gap: 2px; }
.wd-anno-tools .wd-tool { width: 30px; height: 30px; padding: 0; border: 0; border-radius: 7px; }
.wd-anno-colors { display: flex; align-items: center; gap: 5px; }
.wd-anno-colors .wd-swatch { width: 15px; height: 15px; border-width: 1px; }
.wd-anno-sep { width: 1px; height: 16px; flex: 0 0 auto; background: currentColor; opacity: 0.12; }
.wd-anno-value { min-width: 16px; text-align: right; }
.wd-anno-dock .wd-range { flex: 1 1 120px; min-width: 90px; }
.wd-anno-dock .wd-tool:disabled { opacity: 0.4; cursor: not-allowed; }
.wd-dot { width: 8px; height: 8px; border-radius: 999px; flex: 0 0 auto; }
.wd-btn { display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; border-radius: 7px; border: 1px solid var(--border); background: transparent; color: var(--foreground); font-size: 12px; cursor: pointer; }
.wd-btn:hover { background: var(--accent); }
.wd-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.wd-icon-btn { display: inline-grid; place-items: center; width: 24px; height: 24px; border-radius: 7px; border: 1px solid transparent; background: transparent; color: var(--muted-foreground); cursor: pointer; }
.wd-icon-btn:hover { background: var(--accent); color: var(--foreground); }
.wd-link { display: inline-flex; align-items: center; gap: 3px; border: 0; background: transparent; color: var(--primary); font-size: 12px; cursor: pointer; padding: 2px 4px; border-radius: 5px; }
.wd-link:hover { background: var(--accent); }
.wd-row-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
.wd-row-size { flex: 0 0 auto; color: var(--muted-foreground); font-size: 11px; }
.wd-folder-card { display: flex; flex-direction: column; gap: 8px; width: 100%; height: 100%; min-height: 0; padding: 10px; box-sizing: border-box; }
.wd-folder-card[data-dragging="true"] { outline: 2px dashed var(--primary); outline-offset: -6px; border-radius: 8px; }
.wd-folder-card[data-canvas-file-drop-active="true"] { outline: 2px solid var(--primary); outline-offset: -6px; border-radius: 8px; background: color-mix(in oklab, var(--primary) 8%, transparent); }
.wd-folder-card[data-receive="true"] { animation: wd-folder-receive 420ms cubic-bezier(.22, 1, .36, 1); }
@keyframes wd-folder-receive { 0% { transform: scale(.96); } 55% { transform: scale(1.02); } 100% { transform: scale(1); } }
.wd-folder-body { display: flex; flex-direction: column; gap: 6px; flex: 1 1 auto; min-height: 0; animation: wd-folder-body-in 180ms cubic-bezier(.22, 1, .36, 1); }
.wd-folder-page { display: flex; flex-direction: column; gap: 8px; min-width: 0; animation: wd-folder-page-in 180ms cubic-bezier(.22, 1, .36, 1); transition: opacity 120ms ease; }
.wd-folder-page[data-back="true"] { animation-name: wd-folder-page-back; }
.wd-folder-page[data-navigating="true"] { opacity: .55; }
@keyframes wd-folder-body-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
@keyframes wd-folder-page-in { from { opacity: 0; transform: translateX(8px); } to { opacity: 1; transform: none; } }
@keyframes wd-folder-page-back { from { opacity: 0; transform: translateX(-8px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
    .wd-folder-body, .wd-folder-page { animation: none; transition: none; }
}
.wd-folder-title { display: flex; align-items: center; gap: 6px; min-width: 0; }
.wd-folder-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; font-size: 13px; }
.wd-folder-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; flex: 1 1 auto; min-height: 0; align-content: start; overflow-y: auto; overflow-x: hidden; }
.wd-folder-thumb { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 6px; background: var(--muted); }
.wd-folder-thumb-tile, .wd-folder-thumb-more { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; padding: 3px; color: var(--muted-foreground); font-size: 9px; line-height: 1.2; text-align: center; overflow: hidden; border: 0; cursor: pointer; }
.wd-folder-thumb-tile span { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.wd-folder-thumb-more { font-size: 11px; font-weight: 600; }
.wd-folder[data-drop="true"] { outline: 2px dashed var(--accent); outline-offset: -2px; }

.wd-folder-foot { display: flex; flex-wrap: wrap; gap: 4px 8px; justify-content: space-between; color: var(--muted-foreground); font-size: 11px; }
.wd-folder-error { color: #ef4444; }
.wd-folder-tip { display: flex; flex-direction: column; gap: 6px; align-items: center; justify-content: center; flex: 1 1 auto; padding: 10px; color: var(--muted-foreground); font-size: 12px; text-align: center; }
.wd-path-entry { display: flex; flex-direction: column; gap: 8px; justify-content: center; flex: 1 1 auto; padding: 10px 6px; }
.wd-path-entry .wd-folder-tip { flex: 0 0 auto; padding: 0; }
.wd-path-row { display: flex; gap: 6px; align-items: center; }
.wd-path-input { flex: 1 1 auto; min-width: 0; height: 28px; padding: 0 8px; border: 1px solid var(--border); border-radius: 6px; background: transparent; color: var(--foreground); font-size: 12px; outline: none; }
.wd-path-input:focus { border-color: var(--primary); }
.wd-file-card { display: flex; flex-direction: column; gap: 6px; height: 100%; padding: 12px; box-sizing: border-box; justify-content: center; }
.wd-file-icon { color: var(--muted-foreground); display: flex; }
.wd-file-name { font-size: 13px; font-weight: 600; color: var(--foreground); white-space: normal; overflow-wrap: anywhere; word-break: break-word; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.25; }
.wd-file-meta { font-size: 11px; color: var(--muted-foreground); }
.wd-archive { display: flex; flex-direction: column; gap: 8px; padding: 6px 8px 8px; min-width: 220px; }
.wd-archive-hint { margin: 0; font-size: 11px; color: var(--muted-foreground); }
.wd-archive-list { display: flex; flex-direction: column; gap: 2px; max-height: 200px; overflow-y: auto; }
.wd-archive-row { display: flex; align-items: center; gap: 6px; width: 100%; padding: 6px 8px; border: none; border-radius: 6px; background: transparent; color: var(--foreground); text-align: left; cursor: pointer; font-size: 12px; }
.wd-archive-row:hover { background: var(--accent); }
.wd-archive-row:disabled { opacity: 0.5; cursor: default; }
.wd-archive-note { margin: 0; font-size: 11px; color: var(--muted-foreground); }
.wd-spin { animation: wd-spin 900ms linear infinite; }
@keyframes wd-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
.wd-dir { margin: 2px 0 2px 6px; }
.wd-dir-head { display: flex; align-items: center; gap: 6px; width: 100%; padding: 3px 4px; border: 0; border-radius: 6px; background: transparent; color: var(--foreground); cursor: pointer; font-size: 12px; text-align: left; }
.wd-dir-head:hover { background: var(--accent); }
.wd-dir-body { margin-left: 10px; padding-left: 8px; border-left: 1px solid var(--border); }
.wd-crumbs { display: flex; align-items: center; flex-wrap: wrap; gap: 2px; padding: 0 4px 6px; font-size: 12px; color: var(--muted-foreground); }
.wd-crumb-wrap { display: inline-flex; align-items: center; gap: 2px; }
.wd-crumb { border: 0; background: transparent; color: var(--foreground); cursor: pointer; padding: 1px 3px; border-radius: 4px; font-size: 12px; }
.wd-crumb:hover { background: var(--accent); }
.wd-dir-list { display: flex; flex-direction: column; gap: 2px; padding: 0 2px 6px; }
.wd-dir-row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 5px 6px; border: 0; border-radius: 6px; background: transparent; color: var(--foreground); cursor: pointer; font-size: 12px; text-align: left; }
.wd-dir-row:hover { background: var(--accent); }
.wd-folder-grid-view { display: grid; gap: 6px; padding: 2px 2px 8px; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); align-content: start; }
.wd-folder-grid-view .wd-tile-icon, .wd-folder-grid-view .wd-tile-thumb { max-height: 170px; }
.wd-tile { display: flex; flex-direction: column; gap: 3px; align-items: flex-start; width: 100%; min-width: 0; padding: 4px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--foreground); cursor: pointer; overflow: hidden; }
.wd-tile:hover { background: var(--accent); border-color: var(--border); }
.wd-tile-thumb { width: 100%; aspect-ratio: 4 / 3; height: auto; object-fit: cover; border-radius: 6px; }
.wd-tile-icon { display: flex; align-items: center; justify-content: center; width: 100%; aspect-ratio: 4 / 3; border-radius: 6px; background: var(--muted); color: var(--muted-foreground); }
.wd-tile-name { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
.wd-tile-size { font-size: 10px; color: var(--muted-foreground); }
.wd-modal-host { position: fixed; inset: 0; z-index: 9999; pointer-events: none; }
.wd-modal-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); pointer-events: auto; }
.wd-modal { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 420px; max-width: 92vw; display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--popover); color: var(--foreground); box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45); }
.wd-modal-head { display: flex; align-items: center; justify-content: space-between; font-size: 13px; font-weight: 600; }
.wd-modal-note { margin: 0; font-size: 11px; line-height: 1.5; color: var(--muted-foreground); }
.wd-modal-list { display: flex; flex-direction: column; gap: 2px; max-height: 50vh; overflow: auto; }
.wd-modal-row { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 8px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: var(--foreground); cursor: pointer; font-size: 12px; text-align: left; }
.wd-modal-row:hover { background: var(--accent); border-color: var(--border); }
.wd-modal-row:disabled { opacity: 0.55; cursor: default; }
.wd-modal-name { flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wd-error { color: #f87171; }
.wd-inline-icon { display: inline-block; width: 12px; height: 12px; vertical-align: -2px; margin-right: 3px; }
.wd-link { border: 0; background: transparent; color: var(--muted-foreground); cursor: pointer; font-size: 11px; padding: 2px 4px; border-radius: 4px; }
.wd-link:hover { background: var(--accent); color: var(--foreground); }
.wd-link-danger:hover { color: #f87171; }
.wd-clip-line { position: relative; display: flex; flex-direction: column; gap: 3px; padding: 5px 6px 6px; border-radius: 6px; cursor: pointer; }
.wd-clip-line:hover { background: var(--accent); }
.wd-clip-thumb-full { display: block; width: 100%; max-height: 220px; object-fit: cover; border-radius: 5px; background: var(--muted); }
.wd-clip-thumb-empty { display: flex; align-items: center; justify-content: center; min-height: 64px; color: var(--muted-foreground); font-size: 11px; }
.wd-clip-text { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
.wd-clip-meta { color: var(--muted-foreground); font-size: 10px; }
.wd-clip-actions { position: absolute; top: 5px; right: 5px; display: flex; gap: 1px; padding: 2px; border-radius: 6px; background: var(--background); border: 1px solid var(--border); box-shadow: 0 1px 4px rgb(0 0 0 / 0.18); opacity: 0; pointer-events: none; transition: opacity 0.15s; }
.wd-clip-line:hover .wd-clip-actions, .wd-clip-line:focus-within .wd-clip-actions { opacity: 1; pointer-events: auto; }
.wd-clip-action { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border: 0; border-radius: 4px; background: transparent; color: var(--muted-foreground); cursor: pointer; }
.wd-clip-action:hover { background: var(--border); color: var(--foreground); }
.wd-clip-action:disabled { opacity: 0.5; cursor: default; }
.wd-receipt-stack { position: fixed; right: 16px; bottom: 16px; z-index: 9998; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; max-height: 70vh; overflow: hidden; pointer-events: none; }
.wd-receipt { width: 264px; max-height: 34vh; overflow: auto; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--popover); color: var(--popover-foreground); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.32); pointer-events: auto; font-size: 12px; }
.wd-receipt[data-failed="true"] { border-left: 3px solid #ef4444; }
.wd-receipt-head { display: flex; align-items: center; gap: 6px; }
.wd-receipt-target { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.wd-receipt-close { flex: 0 0 auto; border: 0; background: transparent; color: var(--muted-foreground); cursor: pointer; font-size: 14px; line-height: 1; padding: 0 2px; border-radius: 4px; }
.wd-receipt-close:hover { color: var(--foreground); background: var(--accent); }
.wd-receipt-body { display: flex; flex-direction: column; gap: 2px; margin-top: 6px; }
.wd-receipt-line { font-size: 11px; color: var(--muted-foreground); }
.wd-receipt-file { font-size: 11px; overflow-wrap: anywhere; }
.wd-receipt-bad { color: #f87171; }
.wd-receipt-note { font-size: 11px; color: var(--muted-foreground); margin-top: 4px; }
.wd-receipt-more { font-size: 11px; color: var(--muted-foreground); padding: 2px 8px; border-radius: 8px; border: 1px solid var(--border); background: var(--popover); }
`;
