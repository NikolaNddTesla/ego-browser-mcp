import type { Page } from "./ego.js";
import type { Extraction } from "./tools.js";

export type Row = Record<string, unknown>;
export type Batch = { rows: Row[]; total: number; clipped: boolean; nextOffset: number | null };

export async function extractRows(page: Page, input: Extraction): Promise<Batch> {
  const opts: Exclude<Extraction, string> = typeof input === "string" ? { selector: input } : input;
  if (opts.root) {
    const text = await page.snapshot({ scope: "subtree", root: opts.root });
    return { rows: [{ text: text.slice(0, 48000) }], total: 1, clipped: text.length > 48000, nextOffset: null };
  }
  const { kind, offset = 0, limit = 50 } = opts;
  const selector = opts.selector ?? (kind === "links" ? "a[href]" : kind === "table" ? "table tr" : "body");
  const fields = opts.fields ?? (kind === "links" ? [{ name: "title" }, { name: "url", attribute: "href" }] : [{ name: "text" }]);
  const data = await page.evaluate(({ selector, offset, limit, fields, kind, frame }) => {
    let doc = document;
    if (frame) {
      const matches = document.querySelectorAll(frame);
      const inner = matches.length === 1 && (matches[0] as HTMLIFrameElement).contentDocument;
      if (!inner) throw new Error("Expected one accessible same-origin iframe. For cross-origin text use root with a native snapshot ref.");
      doc = inner;
    }
    const all = doc.querySelectorAll(selector);
    const rows = [];
    let remaining = 48000;
    let clipped = false;
    for (let i = offset; i < Math.min(all.length, offset + limit); i++) {
      const row = all[i]!;
      const item = kind === "table" ? { cells: Array.from(row.querySelectorAll(":scope > th,:scope > td"), cell => {
        const value = ((cell as HTMLElement).innerText ?? cell.textContent ?? "").trim();
        if (value.length > 2000) clipped = true;
        return value.slice(0, 2000);
      }) } : Object.fromEntries(fields.map(({ name, selector, attribute }) => {
        const node = selector ? row.querySelector(selector) : row;
        let value: string | null = null;
        if (node) {
          if (!attribute) value = ((node as HTMLElement).innerText ?? node.textContent ?? "").trim();
          else if (attribute === "href" && node.tagName === "A") value = (node as HTMLAnchorElement).href;
          else if (attribute === "src" && node.tagName === "IMG") value = (node as HTMLImageElement).src;
          else value = node.getAttribute(attribute);
        }
        if (value && value.length > 2000) {
          clipped = true;
          value = value.slice(0, 2000) + "…";
        }
        return [name, value];
      }));
      remaining -= JSON.stringify(item).length;
      if (remaining < 0 && rows.length) break;
      rows.push(item);
    }
    return { rows, total: all.length, clipped, nextOffset: offset + rows.length < all.length ? offset + rows.length : null };
  }, { selector, offset, limit, fields, kind: kind ?? "text", frame: opts.frame });
  return data;
}

// Export explicitly drains offset windows. Ordinary responses retain the
// documented one-window behavior, including nextOffset and clipped.
export async function readBatch(page: Page, input: Extraction, exporting: boolean, budget: () => unknown): Promise<Batch> {
  if (!exporting) return extractRows(page, input);
  const spec = typeof input === "string" ? { selector: input } : input;
  if (spec.root) {
    const result = await extractRows(page, spec);
    if (result.clipped) throw new Error("Subtree exceeds export limit. Choose a smaller root.");
    return result;
  }
  const rows: Row[] = [];
  let offset = spec.offset ?? 0, size = 0;
  const limit = spec.limit ?? 10000;
  while (true) {
    budget();
    const data = await extractRows(page, { ...spec, offset, limit: Math.min(200, limit - rows.length) });
    if (data.clipped) throw new Error("A field would be truncated. Choose narrower fields for export.");
    size += JSON.stringify(data.rows).length;
    if (size > 4000000) throw new Error("A page exceeds the export limit of 4 million JSON characters. Use offset and limit.");
    rows.push(...data.rows);
    if (data.nextOffset === null || rows.length >= limit) {
      if (data.nextOffset !== null && spec.limit === undefined) throw new Error("More than 10000 rows on one page. Use offset and limit.");
      return { ...data, rows };
    }
    if (data.nextOffset <= offset) throw new Error("Extraction offset did not advance");
    offset = data.nextOffset;
  }
}
