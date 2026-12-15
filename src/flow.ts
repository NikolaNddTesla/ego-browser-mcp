import type { Page, Receipt, RoundResult, Task } from "./ego.js";
import type { Action, Condition, Step } from "./tools.js";
import { readBatch, type Batch, type Row } from "./extract.js";
import type { Bindings } from "./bindings.js";
import type { RecordWriter } from "./records.js";
import { matchesCondition } from "./conditions.js";
import { readPages } from "./pages.js";

type Loop = Extract<Step, { op: "repeatUntil" }>;
type Signal = "break" | "dialog" | undefined;

// Also serialized into the Ego CLI. Only the fixed predicates below execute in
// the document. Branches and native actions stay alive when it navigates away.
export async function runSteps(
  steps: Step[], current: () => Page, act: (s: Action, budget?: number) => Promise<Receipt>,
  out: RoundResult, popups: Set<string>, task: Task,
  bindings: Bindings, requireReleased: () => void, writer?: RecordWriter,
) {
  const completed: string[] = [];
  const loops: { path: string; iterations: number; stop: string }[] = [];
  const branches: { path: string; branch: string; iteration?: number }[] = [];
  const collected: { page: string; name?: string; iteration?: number; index?: number; data: Batch }[] = [];
  out.completed = completed;
  let count = 0, size = 2, deadline = Infinity;

  function fail(code: string, message: string): never {
    throw Object.assign(new Error(message), { code });
  }

  function budget() {
    if (deadline === Infinity) return undefined;
    const left = deadline - Date.now();
    if (left <= 0) fail("EGO_LOOP_TIMEOUT", "Loop time budget exhausted. Inspect the current page before continuing.");
    return left;
  }

  async function webPage() {
    const page = current();
    const base = await page.url();
    if (!/^https?:\/\//i.test(base)) throw new Error("Conditions, loops and collect require an HTTP(S) page");
    budget();
    return { page, base };
  }

  async function matches(c: Condition) {
    const { page } = await webPage();
    const result = await matchesCondition(c, page, bindings, budget);
    budget();
    return result;
  }

  // Shared by evaluate and waitForFunction. This callback has no host closure.
  function marker(args: { selector?: string; previous?: string; frame?: string; attribute?: string; count?: boolean }) {
    if (document.readyState === "loading") return null;
    const { selector, previous, frame, attribute, count } = args;
    let key = location.href;
    if (selector) {
      let doc = document;
      if (frame) {
        const frames = document.querySelectorAll(frame);
        const inner = frames.length === 1 && (frames[0] as HTMLIFrameElement).contentDocument;
        if (!inner) throw new Error("Expected one accessible same-origin iframe for progress");
        doc = inner;
      }
      if (count) key = String(doc.querySelectorAll(selector).length);
      else {
        const el = doc.querySelector<HTMLElement>(selector);
        if (!el) return null;
        key = (attribute ? el.getAttribute(attribute) ?? "" : el.innerText ?? el.textContent ?? "").trim();
      }
    }
    if (!key || key === previous) return null;
    if (key.length > 8192) throw new Error("Use a short, unique progressSelector such as the page number");
    return key;
  }

  async function progress(loop: Loop, previous?: string) {
    const { page } = await webPage();
    const args = { selector: loop.progressSelector, previous, frame: loop.progressFrame,
      count: loop.progressCount, attribute: loop.progressAttribute };
    let key = await page.evaluate(marker, args);
    if (key === null) {
      try {
        await page.waitForFunction(marker, args, { timeout: Math.min(5000, budget()!) });
      } catch (e) {
        if (!/timeout|timed out/i.test(String(e))) throw e;
        budget();
        fail("EGO_LOOP_STALLED", "Page did not advance. Check progressSelector or wait for updated content.");
      }
      key = await page.evaluate(marker, args);
    }
    budget();
    if (typeof key !== "string" || !key || key === previous) fail("EGO_LOOP_STALLED", "Missing or unchanged page marker.");
    return key;
  }

  type Capture = Extract<Step, { op: "collect" | "fetch" | "readPages" }>;
  async function publish(s: Capture, data: Batch, base: string, iteration?: number, index?: number) {
    if (s.name && s.op !== "readPages") bindings.store(s.name, data, base);
    if (s.storeOnly) return;
    if (writer) {
      await writer.write(data.rows, index);
      return;
    }
    const entry = { page: current().label, name: s.name, iteration, index, data };
    size += JSON.stringify(entry).length + (collected.length ? 1 : 0);
    if (size > 50000) fail("EGO_COLLECTION_LIMIT", "Collection exceeds 50000 characters. Earlier batches are retained. Reduce fields or use saveAs.");
    collected.push(entry);
    out.collected = collected;
  }

  async function capture(s: Capture, path: string, iteration?: number) {
    const { page, base } = await webPage();
    if (s.op === "readPages") {
      requireReleased();
      const all: Batch = { rows: [], total: 0, clipped: false, nextOffset: null };
      let stored = 0;
      await readPages(task, s, bindings, out, path, budget, async (data, index) => {
        await publish(s, data, base, iteration, index);
        if (s.name) {
          stored += JSON.stringify(data.rows).length;
          if (stored > 4000000) fail("EGO_COLLECTION_LIMIT", "Named readPages batch too large. Omit name for large exports.");
          all.rows.push(...data.rows);
          all.total += data.total;
          all.clipped ||= data.clipped;
        }
      }, s.storeOnly ? undefined : writer);
      if (s.name) bindings.store(s.name, all, base);
      return;
    }
    if (s.op === "fetch") {
      const url = typeof s.url === "string" ? new URL(s.url, base) : new URL(bindings.link(s.url));
      if (!/^https?:$/.test(url.protocol) || url.username || url.password) fail("EGO_FETCH_URL", "Expected a web URL without credentials");
      const response = await page.fetch(url.href, { method: "GET", timeout: Math.min(s.timeout ?? 30000, budget() ?? Infinity) });
      if (!response.ok) fail("EGO_FETCH_HTTP", "GET returned status " + response.status);
      const body = response.body;
      if (typeof body !== "string" || body.length > 1000000) fail("EGO_FETCH_LIMIT", "Expected a JSON response under 1 million characters");
      let value: unknown;
      try { value = JSON.parse(body); } catch { fail("EGO_FETCH_JSON", "Expected a JSON response"); }
      for (const key of s.path ?? []) {
        if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) fail("EGO_FETCH_PATH", "Missing JSON key: " + key);
        value = (value as Row)[key];
      }
      const rows = Array.isArray(value) ? value : [value];
      if (rows.length > 10000 || rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
        fail("EGO_FETCH_ROWS", "Expected an object or at most 10000 JSON objects. Set path for nested rows.");
      }
      await publish(s, { rows, total: rows.length, clipped: false, nextOffset: null }, url.href, iteration);
      return;
    }
    if (typeof s.extract === "string") {
      const timeout = budget();
      await page.waitForSelector(s.extract, { state: "visible", ...(timeout && { timeout }) });
    }
    const data = await readBatch(page, s.extract, !!writer || !!s.storeOnly, budget);
    if (s.include) {
      const extra = Object.entries(s.include).map(([name, ref]) => [name, bindings.get(ref).value] as const);
      if (extra.some(([name]) => data.rows.some(row => Object.hasOwn(row, name)))) {
        fail("EGO_FIELD_CONFLICT", "include cannot overwrite an extracted field");
      }
      const fields = Object.fromEntries(extra);
      if (JSON.stringify(fields).length * data.rows.length > 4000000) fail("EGO_COLLECTION_LIMIT", "Too much repeated field data");
      data.rows = data.rows.map(row => ({ ...row, ...fields }));
    }
    await publish(s, data, base, iteration);
  }

  async function forEach(s: Extract<Step, { op: "forEach" }>, path: string, tail: number): Promise<Signal> {
    const source = bindings.source(s.from);
    const seen = new Set<string | boolean | number>();
    const rows = source.rows.filter(row => {
      if (!s.uniqueBy) return true;
      const key = bindings.scalar(row, s.uniqueBy);
      if (typeof key === "string" && !key.trim()) fail("EGO_BINDING", "Empty deduplication key: " + s.uniqueBy);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!s.limit && rows.length > 200) fail("EGO_LOOP_LIMIT", "forEach has more than 200 rows. Narrow the source or supply limit.");
    const record = { path, iterations: 0, stop: "error", total: rows.length, duplicates: source.rows.length - rows.length };
    loops.push(record);
    out.loops = loops;
    const parentDeadline = deadline;
    deadline = Math.min(deadline, Date.now() + (s.timeout ?? 30000));
    try {
      for (const [i, row] of rows.slice(0, s.limit ?? 200).entries()) {
        record.iterations = i + 1;
        const restore = bindings.bind(s.as ?? "item", row, source.base);
        try {
          const signal = await block(s.steps, path + ".rows[" + (i + 1) + "].steps", tail, i + 1);
          if (signal) {
            record.stop = signal;
            return signal === "dialog" ? signal : undefined;
          }
        } finally {
          restore();
        }
      }
      record.stop = record.iterations < rows.length ? "limit" : "done";
    } catch (e) {
      record.stop = (e as { code?: string })?.code ?? "error";
      throw e;
    } finally {
      deadline = parentDeadline;
    }
  }

  async function repeat(s: Loop, path: string, pending: number): Promise<Signal> {
    const parentDeadline = deadline;
    deadline = Math.min(deadline, Date.now() + (s.timeout ?? 30000));
    const seen = new Set<string>();
    const record = { path, iterations: 0, stop: "error" };
    loops.push(record);
    out.loops = loops;
    let previous: string | undefined;
    const max = s.maxIterations ?? 10;
    try {
      for (let n = 1; n <= max; n++) {
        out.stage = s.op;
        out.failedPath = path;
        const key = await progress(s, previous);
        if (seen.has(key)) fail("EGO_LOOP_REPEATED", "Repeated page detected. Stopped before processing it again.");
        seen.add(key);
        previous = key;
        record.iterations = n;
        const signal = await block(s.steps, path + ".steps", pending, n);
        if (signal) {
          record.stop = signal;
          return signal === "dialog" ? signal : undefined;
        }
        out.stage = s.op;
        out.failedPath = path + ".until";
        if (await matches(s.until)) {
          record.stop = "until";
          return;
        }
        out.failedPath = path;
        if (n === max) fail("EGO_LOOP_LIMIT", "Reached maxIterations before until. Stopped before advancing.");
        if (s.advance) {
          const signal = await block(s.advance, path + ".advance", pending, n);
          if (signal) {
            record.stop = signal;
            return signal === "dialog" ? signal : undefined;
          }
        }
      }
    } catch (e) {
      record.stop = (e as { code?: string })?.code ?? "error";
      throw e;
    } finally {
      deadline = parentDeadline;
    }
  }

  async function block(items: Step[], prefix: string, tail: number, iteration?: number): Promise<Signal> {
    for (const [i, s] of items.entries()) {
      const path = prefix + "[" + (i + 1) + "]";
      const pending = tail + items.length - i - 1;
      if (prefix === "steps") out.failedStep = i + 1;
      out.failedPath = path;
      out.stage = s.op;
      const left = budget();
      if (++count > 300) fail("EGO_STEP_LIMIT", "Exceeded 300 executed steps. No further actions were taken.");
      if (s.op === "if") {
        const selected = await matches(s.condition) ? "then" : "else";
        const chosen = s[selected];
        branches.push({ path, branch: chosen ? selected : "skipped", iteration });
        out.branches = branches;
        if (chosen) {
          const signal = await block(chosen, path + "." + selected, pending, iteration);
          if (signal) return signal;
        }
      } else if (s.op === "repeatUntil") {
        if (await repeat(s, path, pending) === "dialog") return "dialog";
      } else if (s.op === "forEach") {
        if (await forEach(s, path, pending) === "dialog") return "dialog";
      } else if (s.op === "break") {
        completed.push(s.op);
        return "break";
      } else if (s.op === "collect" || s.op === "fetch" || s.op === "readPages") {
        await capture(s, path, iteration);
        completed.push(s.op);
      } else {
        const receipt = await act(s, left);
        completed.push(s.op);
        for (const popup of receipt?.popups ?? []) popups.add(popup.label);
        if (receipt?.dialog) {
          Object.assign(out, { paused: "dialog", dialog: receipt.dialog, remaining: pending, pausedAt: path,
            next: "Decide whether to acceptDialog or dismissDialog before further actions." });
          return "dialog";
        }
      }
      budget();
    }
  }

  await block(steps, "steps", 0);
  delete out.stage;
  delete out.failedStep;
  delete out.failedPath;
}
