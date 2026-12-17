export type Scalar = string | number | boolean;
export type Value = Scalar | Scalar[] | null;

export class FrontmatterError extends Error {
  constructor(
    public file: string,
    public line: number,
    message: string,
  ) {
    super(`${file}:${line}: ${message}`);
  }
}

export interface Parsed {
  data: Record<string, Value>;
  body: string;
  /** 1-based line where the body starts. */
  bodyLine: number;
}

function stripComment(s: string): string {
  let q: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    if (q) {
      if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(s[i - 1] as string))) return s.slice(0, i);
  }
  return s;
}

function scalar(raw: string): Scalar {
  const v = raw.trim();
  if (
    (v.startsWith('"') && v.endsWith('"') && v.length >= 2) ||
    (v.startsWith("'") && v.endsWith("'") && v.length >= 2)
  )
    return v.slice(1, -1);
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

function splitList(inner: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q: string | null = null;
  for (const c of inner) {
    if (q) {
      cur += c;
      if (c === q) q = null;
    } else if (c === '"' || c === "'") {
      q = c;
      cur += c;
    } else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/** The strict subset: `key: scalar` and `key: [a, b]`, `#` comments. Nested YAML is an error with file:line. */
export function parse(text: string, file: string): Parsed {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return { data: {}, body: lines.join("\n"), bodyLine: 1 };
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (end === -1) throw new FrontmatterError(file, 1, "frontmatter starts with --- but never closes");
  const data: Record<string, Value> = {};
  for (let i = 1; i < end; i++) {
    const raw = stripComment(lines[i] as string);
    if (!raw.trim()) continue;
    if (/^\s/.test(raw) || raw.trimStart().startsWith("- "))
      throw new FrontmatterError(
        file,
        i + 1,
        "nested YAML is not supported; use `key: value` or `key: [a, b]`",
      );
    const m = /^([A-Za-z_][A-Za-z0-9_]*):\s*(.*)$/.exec(raw);
    if (!m) throw new FrontmatterError(file, i + 1, `expected "key: value", got "${raw.trim()}"`);
    const key = m[1] as string;
    const val = (m[2] as string).trim();
    if (key in data) throw new FrontmatterError(file, i + 1, `duplicate key "${key}"`);
    if (val === "") data[key] = null;
    else if (val.startsWith("[")) {
      if (!val.endsWith("]")) throw new FrontmatterError(file, i + 1, "a list must be on one line: [a, b]");
      data[key] = splitList(val.slice(1, -1)).map(scalar);
    } else if (val.startsWith("{")) throw new FrontmatterError(file, i + 1, "nested YAML is not supported");
    else data[key] = scalar(val);
  }
  return { data, body: lines.slice(end + 1).join("\n"), bodyLine: end + 2 };
}

/** Set one scalar key (replacing its line or inserting before the closing ---), leaving every other byte alone. */
export function setField(text: string, key: string, value: Scalar): string {
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return `---${nl}${key}: ${value}${nl}---${nl}${text}`;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  const re = new RegExp(`^${key}:`);
  for (let i = 1; i < end; i++) {
    if (re.test(lines[i] as string)) {
      const comment = /(\s+#.*)$/.exec(lines[i] as string)?.[1] ?? "";
      lines[i] = `${key}: ${value}${comment}`;
      return lines.join(nl);
    }
  }
  lines.splice(end, 0, `${key}: ${value}`);
  return lines.join(nl);
}
