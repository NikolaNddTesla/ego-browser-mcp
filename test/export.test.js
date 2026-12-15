import test from "node:test";
import assert from "node:assert/strict";
import { appendFile, mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { runRound } from "../dist/round.js";
import { tools } from "../dist/tools.js";
import { withFiles } from "../dist/files.js";
import { makeScript, parseOutput } from "../dist/bridge.js";

const home = "https://example.org/";
const urls = [1, 2, 3, 4].map(id => home + id);
const read = { op: "readPages", urls, extract: { selector: ".row" } };

async function directory(t) {
  const dir = await mkdtemp(join(tmpdir(), "ego-export-test-"));
  t.after(async () => {
    for (const f of await readdir(dir)) await unlink(join(dir, f));
    await rmdir(dir);
  });
  return dir;
}
function command(tool, options) {
  return { tool, ...tools[tool].input.parse({ space: "test", ...options }) };
}

function pool() {
  const stats = { peak: 0, seen: [], closed: [], failures: new Set() };
  let count = 1, active = 0;
  const tabs = new Map();
  function page(label) {
    const p = {
      label, current: home, openedBy: "agent",
      url: async () => p.current, title: async () => "test",
      goto: async url => {
        assert.notEqual(label, "p1");
        stats.seen.push(url);
        stats.peak = Math.max(stats.peak, ++active);
        await setImmediate();
        active--;
        if (stats.failures.has(url)) throw new Error(stats.lost ? "user control" : "detail timed out");
        p.current = url;
      },
      evaluate: async () => ({ rows: [{ id: p.current.at(-1) }], total: 1, nextOffset: null, clipped: false }),
      close: async () => { stats.closed.push(label); tabs.delete(label); },
      waitForSelector: async () => {},
    };
    tabs.set(label, p);
    return p;
  }
  const initial = page("p1");
  const task = {
    spaceId: 42, name: "test", page: l => tabs.get(l), newPage: async () => page("p" + (++count)),
    tabs: async () => [...tabs.values()].map(p => ({ label: p.label, openedBy: p.openedBy, url: p.current, title: "test" })),
  };
  const api = { useTaskSpace: async () => task };
  async function run(cmd) {
    return (await withFiles(cmd, (file, checkpoint) => runRound(cmd, api, file, checkpoint))).result;
  }
  const act = (steps, options) => run(command("ego_act", { steps, snapshot: false, ...options }));
  return { task, api, stats, initial, run, act };
}

test("isolated detail pages read concurrently in order, deduplicate URLs and respect free tab slots", async () => {
  const { task, stats, act } = pool();
  const userPage = await task.newPage();
  userPage.openedBy = "unknown";
  const r = await act([{ ...read, urls: [...urls, urls[1]], concurrency: 4 }]);
  assert.equal(r.ok, true, r.message);
  assert.equal(r.page, "p1");
  assert.equal(stats.peak, 3);
  assert.equal(stats.closed.length, 3);
  assert.deepEqual(r.tabs.map(t => t.label), ["p1", "p2"]);
  assert.deepEqual(stats.seen, urls);
  assert.equal(r.reads[0].duplicates, 1);
  assert.deepEqual(r.collected.map(c => c.data.rows[0].sourceUrl), urls);
  for (let i = 0; i < 3; i++) await task.newPage();
  const error = await act([read]);
  assert.match(error.message, /free page slots/);
  assert.equal(stats.seen.length, 4);
});

test("dynamic details check every origin before starting and lose control without closing or retrying", async () => {
  const { initial, stats, act } = pool();
  const steps = [{ op: "collect", extract: "a", name: "items", storeOnly: true },
    { op: "readPages", from: "items", field: "link", extract: "h1" }];
  const items = [{ link: "/1" }, { link: "https://other.example/2" }];
  initial.evaluate = async () => ({ rows: items, total: items.length, nextOffset: null, clipped: false });
  assert.equal((await act(steps)).code, "EGO_BINDING");
  assert.deepEqual(stats.seen, []);
  items[1].link = "/2";
  const read = await act(steps);
  assert.equal(read.ok, true, read.message);
  assert.deepEqual(read.collected.map(v => v.data.rows[0].id), ["1", "2"]);
  stats.lost = true;
  stats.failures.add(urls[0]);
  const lost = await act([{ ...steps[0] }, { ...steps[1], concurrency: 1 }]);
  assert.equal(lost.code, "EGO_USER_CONTROL");
  assert.deepEqual(stats.seen, [urls[0], urls[1], urls[0]]);
  assert.equal(stats.closed.length, 2);
});

test("failed read-only exports resume only missing pages and preserve original order, including later siblings", async t => {
  const dir = await directory(t);
  const { task, stats, act } = pool();
  stats.failures.add(urls[1]);
  const saveAs = join(dir, "records.jsonl");
  const partial = await act([read], { saveAs });
  assert.equal(partial.ok, false);
  assert.equal(partial.pagesSaved, 2);
  assert.deepEqual(partial.reads[0].items.map(i => i.status), ["done", "failed", "done", "pending"]);
  assert.equal((await readdir(dir)).length, 0);
  const resume = partial.resume;
  assert.match(resume, /^[0-9a-f-]{36}$/);
  await assert.rejects(act([{ ...read, urls: urls.slice().reverse() }], { saveAs, resume }), /original task/);
  await assert.rejects(act([read], { saveAs: join(dir, "different.jsonl"), resume }), /original task/);
  task.spaceId++;
  const mismatch = await act([read], { saveAs, resume });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.message, /different task/);
  task.spaceId--;
  stats.failures.clear();
  const done = await act([read], { saveAs, resume });
  assert.equal(done.ok, true, done.message);
  assert.equal(done.rowsWritten, 4);
  assert.equal(done.collected, undefined);
  assert.deepEqual(stats.seen, [urls[0], urls[1], urls[2], urls[1], urls[3]]);
  assert.deepEqual((await readFile(saveAs, "utf8")).trim().split("\n").map(line => JSON.parse(line).sourceUrl), urls);
  await assert.rejects(act([read], { saveAs, resume }), /already exists/);
});

test("interrupted journal drops a torn tail and a fresh MCP host can use the checkpoint", async t => {
  const dir = await directory(t);
  const saveAs = join(dir, "items.jsonl");
  const cmd = command("ego_act", { steps: [read], saveAs, snapshot: false });
  const { result } = await withFiles(cmd, async file => {
    await appendFile(file, JSON.stringify({ spaceId: 42, index: 0, rows: [{ id: "1" }] }) + "\n" + '{"partial":');
    throw new Error("interrupted");
  });
  assert.equal(result.pagesSaved, 1);
  const { act, stats } = pool();
  const done = await act([read], { saveAs, resume: result.resume });
  assert.ok(done.ok, done.message);
  assert.equal(done.rowsWritten, 4);
  assert.deepEqual(stats.seen, urls.slice(1));
});

test("large exports drain offset windows, bypass the inline cap, deduplicate and never overwrite", async t => {
  const dir = await directory(t);
  const { initial, run, act } = pool();
  const rows = Array.from({ length: 903 }, (_, i) => ({ id: i % 901, text: "汉字".repeat(75) + i }));
  const offsets = [];
  initial.evaluate = async (_, { offset, limit }) => {
    offsets.push(offset);
    const part = rows.slice(offset, offset + Math.min(112, limit));
    return { rows: part, total: rows.length, clipped: false, nextOffset: offset + part.length < rows.length ? offset + part.length : null };
  };
  const saveAs = join(dir, "all.jsonl");
  const cmd = command("ego_extract", { selector: ".row", saveAs, uniqueBy: "id" });
  const r = await run(cmd);
  assert.equal(r.ok, true, r.message);
  assert.equal(r.duplicates, 2);
  assert.equal(r.rowsWritten, 901);
  assert.ok(r.bytes > 50000);
  assert.equal(r.data, undefined);
  assert.deepEqual(offsets, [0, 112, 224, 336, 448, 560, 672, 784, 896]);
  const lines = (await readFile(saveAs, "utf8")).trim().split("\n");
  assert.deepEqual(lines.map(line => JSON.parse(line)), rows.slice(0, 901));
  await assert.rejects(run(cmd), /already exists/);
  const single = await act([{ op: "collect", extract: { selector: ".row", offset: 20, limit: 180 } }],
    { saveAs: join(dir, "partial.csv") });
  assert.equal(single.rowsWritten, 180);
  const race = join(dir, "race.jsonl");
  const { result } = await withFiles({ ...cmd, saveAs: race }, async file => {
    await writeFile(race, "user");
    assert.ok(file);
    return { ok: true };
  });
  assert.equal(result.ok, false);
  assert.equal(await readFile(race, "utf8"), "user");
});

test("CSV preserves commas, multiline Unicode, quotes, sparse rows and neutralizes formula-like text", async t => {
  const dir = await directory(t);
  const { initial, act } = pool();
  const saveAs = join(dir, "中文.csv");
  initial.evaluate = async () => ({ rows: [
    { id: 0, name: '中文,🚀\n"hello"', "=field": "+12" },
    { id: 1, name: "  =1+2", different: "ok" }, { id: 0, name: "ignored" },
  ], clipped: false, nextOffset: null });
  const r = await act([{ op: "collect", extract: "#row" }], { saveAs, uniqueBy: "id" });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.rowsWritten, 2);
  assert.equal(r.duplicates, 1);
  assert.equal(await readFile(saveAs, "utf8"),
    '\uFEFF"id","name","\'=field","different"\r\n"0","中文,🚀\n""hello""","\'+12",""\r\n"1","\'  =1+2","","ok"\r\n');
});

test("no partial files or replay tokens for mutable plans, clipped fields, missing keys, or dialog interruptions", async t => {
  const dir = await directory(t);
  const { initial, act } = pool();
  initial.click = async () => ({ dialog: { type: "confirm" } });
  const collect = { op: "collect", extract: ".row" };
  const saveAs = join(dir, "stopped.csv");
  const missing = await act([collect], { saveAs, uniqueBy: "bad" });
  assert.equal(missing.ok, false);
  assert.match(missing.message, /Missing export key/);
  const paused = await act([collect, { op: "click", target: "#click" }], { saveAs });
  assert.equal(paused.paused, "dialog");
  assert.equal(paused.resume, undefined);
  initial.evaluate = async () => ({ clipped: true, rows: [{ id: "short" }] });
  const clipped = await act([collect], { saveAs });
  assert.equal(clipped.ok, false);
  assert.match(clipped.message, /truncated/);
  assert.deepEqual(await readdir(dir), []);
});

test("the serialized CLI includes the whole readPages writer and never feeds the final path to web callbacks", async t => {
  const dir = await directory(t);
  const { api } = pool();
  const saveAs = join(dir, "safe.jsonl");
  const cmd = command("ego_act", { steps: [read], saveAs });
  const { result } = await withFiles(cmd, async file => {
    let output;
    const run = new ((async () => {}).constructor)("console", "createTaskSpace", "useTaskSpace", "listTaskSpaces",
      "takeOverTaskSpace", "claimTaskSpace", "profiles", makeScript(cmd, "mark:", file));
    const unexpected = () => assert.fail("unexpected native call");
    await run({ log: line => { output = line; } }, unexpected, api.useTaskSpace, unexpected, unexpected, unexpected, unexpected);
    return parseOutput("mark:", output, "", 0);
  });
  assert.ok(result.ok, result.message);
  assert.equal(result.rowsWritten, 4);
  assert.equal(result.snapshot, undefined);
});
