import type { Command } from "./tools.js";
import type { Page } from "./ego.js";

type Extraction = NonNullable<Extract<Command, { tool: "ego_act" }>["extract"]>;

export async function extractRows(page: Page, input: Extraction) {
  const opts: Exclude<Extraction, string> = typeof input === "string" ? { selector: input } : input;
  const { kind, offset = 0, limit = 50 } = opts;
  const selector = opts.selector ?? (kind === "links" ? "a[href]" : kind === "table" ? "table tr" : "body");
  const fields = opts.fields ?? (kind === "links" ? [{ name: "title" }, { name: "url", attribute: "href" }] : [{ name: "text" }]);
  const data = await page.evaluate(({ selector, offset, limit, fields, kind }) => {
    const all = document.querySelectorAll(selector);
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
          else if (attribute === "href" && node instanceof HTMLAnchorElement) value = node.href;
          else if (attribute === "src" && node instanceof HTMLImageElement) value = node.src;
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
  }, { selector, offset, limit, fields, kind: kind ?? "text" });
  return data;
}
