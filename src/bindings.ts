import type { Page } from "./ego.js";
import type { Condition, Reference } from "./tools.js";
import type { Batch, Row } from "./extract.js";

export type Bindings = ReturnType<typeof createBindings>;
type Comparison = Extract<Condition, { compare: string }>;

// Rows and aliases live only inside this invocation. Never interpolate page
// strings into executable code, selectors, output paths or permission settings.
export function createBindings(allowedOrigins: string[] = []) {
  type Source = { rows: Row[]; base: string; clipped?: boolean };
  const sources = new Map<string, Source>();
  const aliases = new Map<string, Source>();
  const allowed = new Set(allowedOrigins.map(origin => new URL(origin).origin));
  function error(message: string): never {
    throw Object.assign(new Error(message), { code: "EGO_BINDING" });
  }
  function store(name: string, data: Batch, base: string) {
    if (aliases.has(name)) error("Cannot overwrite a forEach alias: " + name);
    sources.set(name, { rows: data.rows, base, clipped: data.clipped });
  }
  function source(name: string) {
    const value = aliases.get(name) ?? sources.get(name);
    if (!value) error("Unknown collection or row: " + name);
    if (value.clipped) error("Collection has clipped fields. Extract narrower fields before using " + name);
    return value;
  }
  function scalar(row: Row, field: string) {
    const value = Object.hasOwn(row, field) ? row[field] : undefined;
    if (typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return value;
    error("Missing or non-scalar field: " + field);
  }
  function get(ref: Reference) {
    const { rows, base } = source(ref.from);
    const row = rows[ref.row ?? 0];
    if (!row) error("Missing row " + (ref.row ?? 0) + " in " + ref.from);
    return { value: scalar(row, ref.field), base };
  }
  function bind(as: string, row: Row, base: string) {
    const previous = aliases.get(as);
    aliases.set(as, { rows: [row], base });
    return () => { if (previous) aliases.set(as, previous); else aliases.delete(as); };
  }
  function check(url: URL, base: string) {
    if (!/^https?:$/.test(url.protocol) || url.username || url.password ||
        (url.origin !== new URL(base).origin && !allowed.has(url.origin))) {
      error("Dynamic destination must be HTTP(S), without credentials, on the source origin or in allowedOrigins.");
    }
  }
  function link(ref: Reference) {
    const { value, base } = get(ref);
    if (typeof value !== "string" || !value.trim() || value.length > 4096 || /[\x00-\x1f]/.test(value)) error("Invalid URL field: " + ref.field);
    const url = new URL(value, base);
    check(url, base);
    return url.href;
  }
  async function input(value: string | Reference, page: Page) {
    if (typeof value === "string") return value;
    const result = get(value);
    check(new URL(await page.url()), result.base);
    return String(result.value);
  }
  function compare(left: unknown, c: Comparison) {
    const right = c.value;
    if (c.compare === "contains") return String(left).includes(String(right));
    if (typeof right === "number") {
      // Accept plain decimal prices, including a currency sign and grouped thousands.
      const text = String(left).trim().replace(/^[¥￥$€£]\s*/, "");
      if (!/^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/.test(text)) return false;
      const number = Number(text.replaceAll(",", ""));
      if (!Number.isFinite(number)) return false;
      if (c.compare === "lt") return number < right;
      if (c.compare === "gt") return number > right;
      if (c.compare === "lte") return number <= right;
      if (c.compare === "gte") return number >= right;
      left = number;
    }
    return c.compare === "eq" ? left === right : left !== right;
  }
  return { store, source, scalar, get, bind, link, input, compare, check };
}
