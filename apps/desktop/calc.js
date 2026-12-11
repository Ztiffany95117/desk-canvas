const MAX_LENGTH = 64;
const PRECEDENCE = { "+": 1, "-": 1, "*": 2, "/": 2, "u-": 3 };

function tokenize(source) {
    const tokens = [];
    let index = 0;
    while (index < source.length) {
        const char = source[index];
        if (/\s/.test(char)) {
            index += 1;
            continue;
        }
        if (/[0-9.]/.test(char)) {
            let literal = "";
            while (index < source.length && /[0-9.]/.test(source[index])) {
                literal += source[index];
                index += 1;
            }
            if ((literal.match(/\./g) ?? []).length > 1) throw new Error("数字格式不正确");
            const value = Number(literal);
            if (!Number.isFinite(value)) throw new Error("数字格式不正确");
            tokens.push({ type: "number", value });
            continue;
        }
        if (char === "(" || char === ")") {
            tokens.push({ type: char });
            index += 1;
            continue;
        }
        if (char === "%") {
            tokens.push({ type: "percent" });
            index += 1;
            continue;
        }
        const operator = char === "×" ? "*" : char === "÷" ? "/" : char === "−" ? "-" : char;
        if (!["+", "-", "*", "/"].includes(operator)) throw new Error(`不支持「${char}」`);
        tokens.push({ type: "operator", value: operator });
        index += 1;
    }
    return tokens;
}

function toRpn(tokens) {
    const output = [];
    const stack = [];
    let expectOperand = true;
    for (const token of tokens) {
        if (token.type === "number") {
            output.push(token);
            expectOperand = false;
            continue;
        }
        if (token.type === "percent") {
            if (expectOperand) throw new Error("百分号位置不正确");
            output.push({ type: "percent" });
            continue;
        }
        if (token.type === "operator") {
            const value = expectOperand && token.value === "-" ? "u-" : token.value;
            if (expectOperand && value !== "u-") throw new Error("运算符位置不正确");
            while (stack.length) {
                const top = stack[stack.length - 1];
                if (top.type !== "operator") break;
                const higher = PRECEDENCE[top.value] > PRECEDENCE[value] || (PRECEDENCE[top.value] === PRECEDENCE[value] && value !== "u-");
                if (!higher) break;
                output.push(stack.pop());
            }
            stack.push({ type: "operator", value });
            expectOperand = true;
            continue;
        }
        if (token.type === "(") {
            stack.push(token);
            expectOperand = true;
            continue;
        }
        // 右括号：把括号内的运算符全部弹出
        let matched = false;
        while (stack.length) {
            const top = stack.pop();
            if (top.type === "(") {
                matched = true;
                break;
            }
            output.push(top);
        }
        if (!matched) throw new Error("括号不匹配");
        expectOperand = false;
    }
    while (stack.length) {
        const top = stack.pop();
        if (top.type === "(") throw new Error("括号不匹配");
        output.push(top);
    }
    return output;
}

function evaluateRpn(rpn) {
    const stack = [];
    for (const token of rpn) {
        if (token.type === "number") {
            stack.push(token.value);
            continue;
        }
        if (token.type === "percent") {
            if (!stack.length) throw new Error("百分号位置不正确");
            stack.push(stack.pop() / 100);
            continue;
        }
        if (token.value === "u-") {
            if (!stack.length) throw new Error("缺少数字");
            stack.push(-stack.pop());
            continue;
        }
        if (stack.length < 2) throw new Error("缺少数字");
        const right = stack.pop();
        const left = stack.pop();
        if (token.value === "+") stack.push(left + right);
        else if (token.value === "-") stack.push(left - right);
        else if (token.value === "*") stack.push(left * right);
        else {
            if (right === 0) throw new Error("不能除以 0");
            stack.push(left / right);
        }
    }
    if (stack.length !== 1) throw new Error("算式不完整");
    return stack[0];
}

export function formatResult(value) {
    if (!Number.isFinite(value)) return "错误";
    const rounded = Number(value.toPrecision(12));
    if (Number.isInteger(rounded) && Math.abs(rounded) < 1e15) return String(rounded);
    return String(rounded);
}

export function evaluate(expression) {
    const source = String(expression ?? "").trim();
    if (!source) return { ok: false, error: "请输入算式" };
    if (source.length > MAX_LENGTH) return { ok: false, error: "算式太长" };
    try {
        const value = evaluateRpn(toRpn(tokenize(source)));
        if (!Number.isFinite(value)) return { ok: false, error: "结果超出范围" };
        return { ok: true, value: Number(value.toPrecision(12)) };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "算式不正确" };
    }
}
