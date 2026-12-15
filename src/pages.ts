import { lostControl, type Page, type RoundResult, type Task } from "./ego.js";
import type { Bindings } from "./bindings.js";
import { readBatch, type Batch } from "./extract.js";
import type { Step } from "./tools.js";
import type { RecordWriter } from "./records.js";

type Request = Extract<Step, { op: "readPages" }>;
type Item = { index: number; url: string; status: "pending" | "done" | "skipped" | "failed"; rows?: number; message?: string };

// Only isolated detail pages navigate concurrently. No arbitrary actions, keys,
// clipboard or shared page handles are accepted in this worker pool.
export async function readPages(
  task: Task, s: Request, bindings: Bindings, out: RoundResult, path: string,
  budget: () => number | undefined, receive: (data: Batch, index: number) => Promise<void>, writer?: RecordWriter,
) {
  const urls = s.urls?.map(value => {
    const url = new URL(value);
    if (url.username || url.password) throw new Error("Credentials in detail URLs are not allowed");
    return url.href;
  }) ?? bindings.source(s.from!).rows.map((_, row) => bindings.link({ from: s.from!, field: s.field ?? "url", row }));
  const unique = [...new Set(urls)];
  if (unique.length > 50) throw new Error("readPages accepts at most 50 distinct URLs. Reduce the source collection.");
  const items: Item[] = unique.map((url, index) => ({
    index, url: url.slice(0, 500), status: writer?.done.has(index) ? "skipped" : "pending",
  }));
  const pending = items.filter(v => v.status === "pending");
  const open = (await task.tabs()).filter(t => t.label).length;
  const width = Math.max(0, Math.min(5 - open, s.concurrency ?? 3, pending.length));
  ((out.reads ??= []) as unknown[]).push({ path, concurrency: width, duplicates: urls.length - unique.length, items });
  if (!pending.length) return;
  if (!width) throw new Error("No free page slots. Close an unneeded agent tab first.");
  const expires = Date.now() + (s.timeout ?? 30000);
  function remaining() {
    if (lost) throw new Error("User control. Stop and inspect the task.");
    const timeout = Math.min(budget() ?? Infinity, expires - Date.now());
    if (timeout <= 0) throw Object.assign(new Error("readPages timed out"), { code: "EGO_READ_TIMEOUT" });
    return timeout;
  }
  const pages: Page[] = [];
  let lost = false;
  function inspect(error: unknown) {
    if (lostControl(error)) lost = true;
  }
  async function read(page: Page, item: Item) {
    try {
      const url = unique[item.index]!;
      await page.goto(url, { waitUntil: "load", timeout: remaining() });
      if (lost) return;
      const finalUrl = await page.url();
      if (!/^https?:\/\//i.test(finalUrl)) throw new Error("Detail page must remain HTTP(S)");
      if (s.from) bindings.check(new URL(finalUrl), bindings.source(s.from).base);
      const target = s.waitFor ?? (typeof s.extract === "string" ? s.extract : undefined);
      if (target && !lost) await page.waitForSelector(target, { state: "visible", timeout: remaining() });
      if (lost) return;
      remaining();
      const data = await readBatch(page, s.extract, !!writer || !!s.storeOnly, remaining);
      remaining();
      const rows = data.rows.map(row => {
        if (Object.hasOwn(row, "sourceUrl")) throw new Error("sourceUrl is reserved by readPages");
        return { sourceUrl: url, ...row };
      });
      return { ...data, rows };
    } catch (e) {
      inspect(e);
      item.status = "failed";
      item.message = String(e).slice(0, 300);
      throw e;
    }
  }
  try {
    for (let i = 0; i < width; i++) {
      remaining();
      pages.push(await task.newPage());
    }
    for (let pos = 0; pos < pending.length; pos += width) {
      const group = pending.slice(pos, pos + width);
      const outcomes = await Promise.allSettled(group.map((item, i) => read(pages[i]!, item)));
      // Commit each success in input order, even if a sibling failed. No
      // subsequent group starts on failure and completed pages can be skipped.
      for (const [i, outcome] of outcomes.entries()) {
        if (outcome.status !== "fulfilled" || !outcome.value) continue;
        const item = group[i]!;
        await receive(outcome.value, item.index);
        item.status = "done";
        item.rows = outcome.value.rows.length;
      }
      if (lost) throw Object.assign(new Error("User control. Stop and inspect the task."), { code: "EGO_USER_CONTROL" });
      const failure = outcomes.find(x => x.status === "rejected");
      if (failure) throw failure.reason;
    }
  } catch (e) {
    inspect(e);
    throw e;
  } finally {
    if (!lost && pages.length) {
      // Only handles created above can be closed, and only while agent-owned.
      const tabs = await task.tabs();
      for (const page of pages) {
        if (tabs.some(t => t.label === page.label && t.openedBy === "agent")) await page.close();
      }
    }
  }
}
