import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { runRound } from "../dist/round.js";
import { makeScript, parseOutput } from "../dist/bridge.js";
import { tools } from "../dist/tools.js";

const home = "https://example.org/list";
const get = { op: "fetch", url: "/data", name: "list", path: ["items"], storeOnly: true };
const value = (field, from = "item") => ({ from, field });
const fill = input => ({ op: "fill", target: "#code", value: input });
const click = { op: "click", target: "#show" };
const each = (steps, opts = {}) => ({ op: "forEach", from: "list", steps, ...opts });
const act = (steps, options = {}) => ({ tool: "ego_act", ...tools.ego_act.input.parse({ space: "test", steps, snapshot: false, ...options }) });

function browser(items = []) {
  const log = [];
  let url = home;
  const page = {
    label: "p1", url: async () => url,
    goto: async target => { log.push(["goto", target]); url = target; },
    fetch: async (url, options) => {
      assert.equal(options.method, "GET");
      assert.equal(url, "https://example.org/data");
      return { ok: true, body: JSON.stringify({ items }) };
    },
    fill: async (target, input) => log.push(["fill", input]),
    selectOption: async (target, input) => log.push(["select", input]),
    click: async () => log.push(["click"]),
    keyboard: {
      down: async () => log.push(["down"]), up: async () => log.push(["up"]),
      type: async text => log.push(["type", text]), paste: async text => log.push(["paste", text]),
      insertText: async text => log.push(["insertText", text]),
    },
    waitForSelector: async () => {},
    evaluate: async () => ({ rows: items, total: items.length, clipped: false, nextOffset: null }),
  };
  const tabs = [{ label: "p1", openedBy: "agent", url: home, title: "Test" }];
  const task = { name: "test", spaceId: 8, page: () => page, tabs: async () => tabs };
  const api = { useTaskSpace: async () => task };
  const run = (steps, options) => runRound(act(steps, options), api);
  return { run, page, task, api, log, tabs };
}

test("serialized CLI resolves collected values across navigation, without interpreting templates or expressions", async () => {
  const text = "';throw Error('data only'); // 你好 🚀";
  const { api, log } = browser([{ text }]);
  const steps = [
    { op: "collect", extract: "#code", name: "sku", storeOnly: true },
    { op: "goto", url: "https://example.org/form" }, fill(value("text", "sku")), fill("{{sku}}"),
    { op: "select", target: "#name", value: value("text", "sku") },
    ...["type", "paste", "insertText"].map(op => ({ op, text: value("text", "sku") })),
  ];
  const AsyncFunction = (async () => {}).constructor;
  const run = new AsyncFunction("console", "createTaskSpace", "useTaskSpace", "listTaskSpaces",
    "takeOverTaskSpace", "claimTaskSpace", "profiles", makeScript(act(steps), "result:"));
  let line;
  const unexpected = () => assert.fail("unexpected native call");
  await run({ log: msg => { line = msg; } }, unexpected, api.useTaskSpace, unexpected, unexpected, unexpected, unexpected);
  const res = parseOutput("result:", line, "", 0);
  assert.ok(res.ok, res.message);
  assert.equal(res.collected, undefined);
  assert.deepEqual(log, [["goto", "https://example.org/form"], ["fill", text], ["fill", "{{sku}}"],
    ["select", text], ["type", text], ["paste", text], ["insertText", text]]);
});

test("forEach deduplicates in order, short-circuits compound conditions and uses the capture URL as base", async () => {
  const { run, log } = browser([
    { price: "￥ 479.90", stock: 2, url: "item/a", sku: "A" },
    { price: "￥1,288", stock: 4, url: "item/b", sku: "B" },
    { price: "419", stock: 1, url: "item/a", sku: "A" },
    { price: "0", stock: 1, url: "item/c", sku: "C" },
    { price: "unknown", stock: 8, url: "item/d", sku: "D" },
    { price: "2", stock: 0, url: "item/e", sku: "E" },
  ]);
  const r = await run([get, each([{ op: "if", condition: { all: [
    { ...value("price"), compare: "lt", value: 500 },
    { not: { ...value("stock"), compare: "eq", value: 0 } },
    { any: [{ ...value("sku"), compare: "ne", value: "excluded" }, { ...value("missing"), compare: "eq", value: 1 }] },
  ] }, then: [{ op: "goto", url: value("url") }, fill(value("sku"))] }], { uniqueBy: "url" })]);
  assert.ok(r.ok, r.message);
  assert.deepEqual(log, [["goto", "https://example.org/item/a"], ["fill", "A"],
    ["goto", "https://example.org/item/c"], ["fill", "C"]]);
  assert.deepEqual(r.loops, [{ path: "steps[2]", iterations: 5, duplicates: 1, total: 5, stop: "done" }]);
  assert.equal(r.collected, undefined);
});

test("aliases are scoped, nested breaks leave the nearest loop, missing fields stop subsequent actions", async () => {
  const { run, log } = browser([{ id: "a" }, { id: "b" }]);
  const r = await run([get, each([
    each([fill(value("id")), { op: "break" }, click]), fill(value("id")),
  ]), fill(value("id")), click]);
  assert.equal(r.code, "EGO_BINDING");
  assert.equal(r.failedStep, 3);
  assert.deepEqual(log, [["fill", "a"], ["fill", "a"], ["fill", "a"], ["fill", "b"]]);
  assert.deepEqual(r.loops.map(l => l.stop), ["done", "break", "break"]);
  const missing = await run([get, each([fill(value("toString")), click])]);
  assert.equal(missing.code, "EGO_BINDING");
  assert.match(missing.failedPath, /rows\[1\]/);
  assert.equal(log.length, 4);
  const empty = await browser([]).run([get, each([click])]);
  assert.equal(empty.loops[0].iterations, 0);
});

test("dynamic URLs and data entry enforce HTTP(S), credentials and origin boundaries", async () => {
  for (const url of ["javascript:alert(0)", "file:///secret", "//other.example/list", "https://name@example.org/"]) {
    const { run, log } = browser([{ url }]);
    const r = await run([get, { op: "goto", url: value("url", "list") }, click]);
    assert.equal(r.code, "EGO_BINDING");
    assert.deepEqual(log, []);
  }
  const url = "https://other.example/item";
  const { run, log } = browser([{ url, code: "A" }]);
  const rejected = await run([get, { op: "goto", url }, fill(value("code", "list"))]);
  assert.equal(rejected.code, "EGO_BINDING");
  assert.deepEqual(log, [["goto", url]]);
  const allowed = browser([{ url, code: "A" }]);
  const r = await allowed.run([get, each([{ op: "goto", url: value("url") }, fill(value("code"))])],
    { allowedOrigins: ["https://other.example"] });
  assert.equal(r.ok, true, r.message);
  assert.deepEqual(allowed.log, [["goto", url], ["fill", "A"]]);
});

test("frame selectors, native subtree text, attributes and counts work with the actual browser predicates", async () => {
  const { run, log, page } = browser();
  let accessible = true;
  let count = 1;
  const button = {
    innerText: "内部按钮", getAttribute: key => key === "data-price" ? "￥199.90" : String(count),
    getClientRects: () => [{ width: 4, height: 2 }],
  };
  const inner = {
    querySelector: () => button,
    querySelectorAll: selector => selector === ".row" ? Array(count).fill(button) : [button],
  };
  const document = {
    readyState: "complete",
    querySelectorAll: selector => selector === "iframe" ? [{ contentDocument: accessible ? inner : null }] : [],
  };
  page.snapshot = async opts => {
    assert.deepEqual(opts, { scope: "subtree", root: "@15" });
    return "button 内部按钮 [ref=16]";
  };
  page.evaluate = async (fn, args) => JSON.parse(JSON.stringify(runInNewContext("(" + fn + ")(args)", {
    document, location: { href: home }, args, getComputedStyle: () => ({ visibility: "visible" }),
  })));
  page.click = async () => { count++; log.push(["click"]); };
  const frame = { frame: "iframe", selector: "button" };
  const match = { op: "if", condition: { all: [
    { ...frame, text: "内部按钮" }, { ...frame, attribute: "data-price", compare: "lte", value: 200 },
    { root: "@15", text: "内部按钮" },
  ] }, then: [{ op: "collect", extract: frame }, { op: "collect", extract: { root: "@15" } }] };
  const r = await run([match]);
  assert.ok(r.ok, r.message);
  assert.equal(r.collected[0].data.rows[0].text, "内部按钮");
  assert.match(r.collected[1].data.rows[0].text, /ref=16/);
  for (const progress of [{ progressAttribute: "data-id" }, { progressCount: true }]) {
    count = 1;
    const done = await run([{ op: "repeatUntil", progressFrame: "iframe", progressSelector: ".row", ...progress,
      steps: [click], until: { ...frame, attribute: "data-id", compare: "gte", value: 4 } }]);
    assert.ok(done.ok, done.message);
    assert.equal(done.loops[0].iterations, 3);
  }
  accessible = false;
  const failed = await run([{ op: "if", condition: { ...frame, state: "unavailable" }, then: [click] }]);
  assert.equal(failed.ok, false);
  assert.match(failed.message, /iframe/);
  assert.equal(log.length, 6);
  assert.match((await run([{ op: "collect", extract: frame }])).message, /iframe/);
  const subtree = await run([{ op: "if", condition: { root: "@15", text: "内部按钮" }, then: [click] }]);
  assert.equal(subtree.branches[0].branch, "then");
});

test("event listeners are armed before press/double click and only current batch popups can close", async () => {
  const { page, tabs, task, log, run } = browser();
  const extra = { label: "p2", title: "popup", url: home, openedBy: "agent" };
  const popup = { label: "p2", waitForLoadState: async () => {}, close: async () => { log.push(["close"]); tabs.pop(); } };
  task.page = name => name === "p1" ? page : popup;
  page.waitForEvent = async event => { log.push(["wait", event]); return popup; };
  page.press = async (...args) => { tabs.push(extra); log.push(["key", ...args.slice(0, 2)]); };
  const open = { op: "popup", target: "#go", trigger: { op: "press", key: "Enter" } };
  const close = { op: "closePage" };
  const r = await run([open, { op: "switchPage", page: "opener" }, { op: "switchPage", page: "p2" }, close, click]);
  assert.ok(r.ok, r.message);
  assert.deepEqual(log, [["wait", "popup"], ["key", "#go", "Enter"], ["close"], ["click"]]);
  assert.equal(r.page, "p1");
  assert.deepEqual(r.closedPages, ["p2"]);
  assert.equal((await run([close])).ok, false);
  extra.openedBy = "unknown";
  assert.equal((await run([open, close])).ok, false);
  assert.equal(tabs.length, 2);
  assert.equal((await run([{ op: "keyDown", key: "Shift" }, { op: "switchPage", page: "p2" }])).ok, false);
  assert.deepEqual(log.slice(-2), [["down"], ["up"]]);
});

test("download and chooser triggers arm before acting, and canceled dialogs do not transfer files", async () => {
  const { page, api, log } = browser();
  page.waitForFileChooser = async () => { log.push("arm chooser"); return { isMultiple: () => false, setFiles: async () => log.push("transfer") }; };
  page.dblclick = async () => { log.push("dblclick"); return { dialog: { type: "confirm" } }; };
  const upload = await runRound({ tool: "ego_upload", space: "test", target: "#open", files: ["test.txt"],
    trigger: { op: "dblclick" }, chooser: true }, api);
  assert.equal(upload.paused, "dialog");
  page.waitForEvent = async name => { log.push("arm " + name); return { page: () => page, url: () => home,
    suggestedFilename: () => "item.csv", failure: async () => null, saveAs: async () => log.push("save") }; };
  page.press = async (target, key) => { log.push(key); };
  const res = await runRound({ tool: "ego_download", space: "test", target: "#get", trigger: { op: "press", key: "Enter" } }, api, "stage");
  assert.equal(res.ok, true);
  assert.deepEqual(log, ["arm chooser", "dblclick", "arm download", "Enter", "save"]);
});

test("bad plans fail validation, including unreachable branches and unsafe checkpoint requests", () => {
  const invalid = [
    { op: "collect", extract: "#x", storeOnly: true },
    { op: "readPages", urls: [home], from: "x", extract: "p" },
    { op: "readPages", urls: [home], concurrency: 5, extract: "p" },
    { op: "readPages", urls: [home], steps: [click], extract: "p" },
    { op: "readPages", urls: ["data:text/plain,hello"], extract: "p" },
    { op: "collect", extract: { frame: "iframe", root: "@1" } },
    { op: "fetch", url: "/echo", method: "POST" },
    { op: "forEach", from: "a", steps: [] },
    { op: "if", condition: { any: [] }, then: [click] },
    { op: "if", condition: { selector: "p", compare: "lt", value: "9" }, then: [click] },
    { op: "if", condition: { selector: "p", root: "@2", text: "x" }, then: [click] },
    { op: "repeatUntil", progressAttribute: "id", until: { text: "x" }, steps: [click] },
    { op: "switchPage", page: "random" }, fill({ from: "a", row: -1, field: "id" }),
  ];
  for (const step of invalid) {
    assert.throws(() => act([{ op: "if", condition: { text: "hello" }, then: [click], else: [step] }]), undefined, JSON.stringify(step));
  }
  assert.throws(() => act([click], { allowedOrigins: ["https://example.org/private"] }));
  assert.throws(() => act([click], { saveAs: "file.csv" }));
  assert.throws(() => act([click, { op: "collect", extract: "h1" }], { saveAs: "file.csv", resume: "f957c760-ac87-470d-9610-317b0a01383b" }));
  assert.throws(() => act([{ op: "collect", extract: "h1" }], { saveAs: "file.exe" }));
  assert.throws(() => tools.ego_upload.input.parse({ space: "test", files: ["x"], target: "#a", trigger: { op: "dblclick" } }));
});

test("include joins list fields onto the details without altering source rows or silently overwriting keys", async () => {
  const { run, page } = browser([{ url: "a", price: 0 }, { url: "b", price: 129 }]);
  const rows = [{ sku: "SKU-1" }, { sku: "SKU-2" }];
  page.evaluate = async () => ({ rows, total: 2, clipped: false, nextOffset: null });
  const s = { op: "collect", extract: ".detail", include: { origin: value("url"), price: value("price") } };
  const r = await run([get, each([s])]);
  assert.ok(r.ok, r.message);
  assert.deepEqual(r.collected.map(c => c.data.rows.map(row => row.origin)), [["a", "a"], ["b", "b"]]);
  assert.equal(r.collected[0].data.rows[0].price, 0);
  assert.deepEqual(rows, [{ sku: "SKU-1" }, { sku: "SKU-2" }]);
  const conflict = await run([get, each([{ ...s, include: { sku: value("url") } }])]);
  assert.equal(conflict.code, "EGO_FIELD_CONFLICT");
});

test("a redirect during dynamic navigation cannot silently move following actions to another site", async () => {
  const { run, page, log } = browser([{ link: "/detail" }]);
  page.goto = async () => { page.url = async () => "https://unrelated.example/"; };
  const result = await run([get, { op: "goto", url: value("link", "list") }, click]);
  assert.equal(result.code, "EGO_BINDING");
  assert.equal(result.stage, "goto");
  assert.deepEqual(log, []);
});

test("unavailable responses, invalid JSON and missing columns stop before actions", async () => {
  for (const [reply, code] of [
    [{ ok: false, status: 503 }, "EGO_FETCH_HTTP"],
    [{ ok: true, body: "invalid" }, "EGO_FETCH_JSON"],
    [{ ok: true, body: '{"items":[1]}' }, "EGO_FETCH_ROWS"],
    [{ ok: true, body: '{}' }, "EGO_FETCH_PATH"],
    [{ ok: true, body: '{"items":[{"id":null}]}' }, "EGO_BINDING"],
  ]) {
    const { run, page, log } = browser();
    page.fetch = async () => reply;
    const r = await run([get, each([fill(value("id")), click])]);
    assert.equal(r.code, code);
    assert.deepEqual(log, []);
  }
});

test("storeOnly drains hidden pagination and forEach caps rows before any side effects", async () => {
  const { run, page, log } = browser();
  const collect = { op: "collect", name: "list", storeOnly: true, extract: ".item" };
  page.evaluate = async (_, { offset }) => ({
    rows: Array.from({ length: 101 }, (v, i) => ({ id: offset + i })), total: 202,
    clipped: false, nextOffset: offset ? null : 101,
  });
  const large = await run([collect, each([click])]);
  assert.equal(large.code, "EGO_LOOP_LIMIT");
  assert.deepEqual(log, []);
  const small = await run([collect, each([fill(value("id"))], { limit: 2 })]);
  assert.equal(small.loops[0].stop, "limit");
  assert.equal(small.loops[0].total, 202);
  assert.deepEqual(log, [["fill", "0"], ["fill", "1"]]);
});
