// 写盘回执：一次写入结束后在右下角列出成功与失败的文件，避免「以为写进去了」。
export type WrittenFile = { name: string; finalName: string };
export type WriteFailure = { name: string; error: string };
export type WriteResult = { written: WrittenFile[]; failed: WriteFailure[] };

export type WriteReceipt = {
    target: string;
    written?: readonly WrittenFile[];
    failed?: readonly WriteFailure[];
    /** 整次写入失败（没有授权、目录失效等），显示在列表之前。 */
    error?: string;
    /** 额外说明，例如「2 个节点因写入失败已保留」。 */
    note?: string;
};

const MAX_CARDS = 3;
const MAX_FILES = 6;
let stack: HTMLDivElement | null = null;
let hidden = 0;

function stackOf(): HTMLDivElement {
    if (stack?.isConnected) return stack;
    stack?.remove();
    stack = document.createElement("div");
    stack.className = "wd-receipt-stack";
    document.body.appendChild(stack);
    return stack;
}

function dropIfEmpty() {
    if (stack && !stack.children.length) {
        stack.remove();
        stack = null;
        hidden = 0;
    }
}

function row(text: string, className: string): HTMLDivElement {
    const element = document.createElement("div");
    element.className = className;
    element.textContent = text;
    return element;
}

function card(receipt: WriteReceipt): HTMLDivElement {
    const written = receipt.written ?? [];
    const failed = receipt.failed ?? [];
    const element = document.createElement("div");
    element.className = "wd-receipt";
    if (failed.length || receipt.error) element.dataset.failed = "true";

    const head = document.createElement("div");
    head.className = "wd-receipt-head";
    const title = document.createElement("span");
    title.className = "wd-receipt-target";
    title.textContent = receipt.target || "文件夹";
    title.title = receipt.target || "";
    const close = document.createElement("button");
    close.type = "button";
    close.className = "wd-receipt-close";
    close.textContent = "×";
    close.title = "关闭";
    close.addEventListener("click", () => { element.remove(); dropIfEmpty(); });
    head.append(title, close);

    const body = document.createElement("div");
    body.className = "wd-receipt-body";
    if (receipt.error) body.append(row(receipt.error, "wd-receipt-line wd-receipt-bad"));
    if (written.length) body.append(row(`已写入 ${written.length} 个文件`, "wd-receipt-line"));
    for (const file of written.slice(0, MAX_FILES)) {
        body.append(row(file.finalName === file.name ? file.finalName : `${file.finalName}（原名 ${file.name}）`, "wd-receipt-file"));
    }
    if (written.length > MAX_FILES) body.append(row(`另有 ${written.length - MAX_FILES} 个文件`, "wd-receipt-file"));
    if (failed.length) body.append(row(`${failed.length} 个文件没有写入`, "wd-receipt-line wd-receipt-bad"));
    for (const file of failed.slice(0, MAX_FILES)) body.append(row(`${file.name}：${file.error}`, "wd-receipt-file wd-receipt-bad"));
    if (failed.length > MAX_FILES) body.append(row(`另有 ${failed.length - MAX_FILES} 个失败`, "wd-receipt-file"));
    if (receipt.note) body.append(row(receipt.note, "wd-receipt-note"));
    element.append(head, body);
    return element;
}

/** 每次写入结束后调用；同屏最多 3 张，更早的收起成一行计数，不自动消失。 */
export function reportWrite(receipt: WriteReceipt): void {
    if (!receipt.error && !receipt.note && !(receipt.written?.length) && !(receipt.failed?.length)) return;
    const parent = stackOf();
    parent.append(card(receipt));
    while (parent.querySelectorAll(".wd-receipt").length > MAX_CARDS) {
        parent.querySelector(".wd-receipt")?.remove();
        hidden += 1;
    }
    if (!hidden) return;
    let more = parent.querySelector<HTMLDivElement>(".wd-receipt-more");
    if (!more) {
        more = document.createElement("div");
        more.className = "wd-receipt-more";
        parent.prepend(more);
    }
    more.textContent = `更早的 ${hidden} 条回执已收起`;
}
