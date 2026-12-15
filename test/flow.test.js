import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import { tools } from "../dist/tools.js";
import { runRound } from "../dist/round.js";
import { makeScript, parseOutput } from "../dist/bridge.js";

const click = target => ({ op: "click", target });
const collect = { op: "collect", name: "items", extract: { selector: "#item" } };
const done = { selector: "#next", state: "unavailable" };
const loop = (opts = {}) => ({
  op: "repeatUntil", steps: [collect], until: done, advance: [click("#next")], ...opts,
});
const branch = (condition, then, otherwise) => ({ op: "if", condition, then, else: otherwise });
const stop = { op: "break" };

// Execute the runner's actual, fixed document callbacks with a tiny DOM. The
// test data crosses the same JSON boundary as it does in the browser.
function fixture({ pages = [1, 2, 3], sameURL = false, nextState = "missing" } = {}) {
  let index = 0;
  const events = [];
  const id = () => pages[index];
  const url = () => "https://example.org/" + (sameURL ? "list" : id());
  const node = (text, state) => ({
    innerText: text, textContent: text,
    getClientRects: () => state === "hidden" ? [] : [{ width: 1, height: 2 }],
    matches: () => state === "disabled",
    closest: () => state === "aria-disabled" ? {} : null,
  });
  const element = selector => {
    if (selector === "#item" || selector === "body") return node(" item   " + id() + " ");
    if (selector === "#number") return node(String(id()));
    if (selector === "#state") return node([1, 4].includes(id()) ? "待处理" : "已处理");
    if (selector === "#result") return node(events.at(-1)?.target ?? "");
    if (selector === "#next") {
      if (index < pages.length - 1) return node("next");
      if (nextState !== "missing") return node("next", nextState);
    }
    return null;
  };
  const document = {
    readyState: "complete", querySelector: element, querySelectorAll: s => [element(s)].filter(Boolean),
  };
  const evaluate = async (fn, input) => {
    const value = runInNewContext("(" + fn.toString() + ")(input)", {
      input, document, location: { href: url() }, getComputedStyle: () => ({ visibility: "visible" }),
    });
    return JSON.parse(JSON.stringify(value));
  };
  const page = {
    label: "p1", url: async () => url(), evaluate,
    click: async (target, options) => {
      events.push({ target, id: id(), options });
      if (target === "#next") index++;
      if (target === "#dialog") return { dialog: { type: "confirm" } };
    },
    waitForFunction: async () => { throw new Error("Timeout waiting for changed page"); },
    waitForSelector: async () => {},
    keyboard: { down: async key => events.push({ down: key }), up: async key => events.push({ up: key }) },
  };
  const api = { useTaskSpace: async () => ({
    name: "flow", spaceId: 42, page: () => page, tabs: async () => [],
  }) };
  const run = (steps, options = {}) => runRound({ tool: "ego_act",
    ...tools.ego_act.input.parse({ space: "flow", steps, snapshot: false, ...options }) }, api);
  return { api, page, run, events, clicks: () => events.map(e => e.target) };
}

test("every branch validates up front, including unreachable branches and break scope", () => {
  const valid = steps => tools.ego_act.input.safeParse({ space: "a", steps }).success;
  assert.ok(valid([loop({ steps: [branch({ text: "end" }, [stop], [collect])] })]));
  assert.ok(valid([loop({ advance: [branch({ selector: "a" }, [stop])] })]));
  const invalid = [
    stop, branch({ text: "x" }, [stop]), branch({}, [click("a")]),
    branch({ selector: "  " }, [click("a")]), branch({ selector: "p", exact: true }, [click("a")]),
    branch({ text: "x" }, [click("a")], [{ op: "goto", url: "file:///secrets" }]),
    branch({ expression: "process.env" }, [click("a")]), branch({ text: "x" }, [], []),
    loop({ steps: [] }), loop({ advance: [] }), loop({ until: {} }), loop({ maxIterations: 51 }),
    loop({ maxIterations: 0 }), loop({ timeout: 45001 }), loop({ progressSelector: "  " }),
    loop({ steps: [{ op: "permission", permission: { name: "camera", setting: "granted" } }] }),
    { op: "collect", extract: {} }, { op: "collect", extract: { kind: "text", fields: [{ name: "x" }] } },
    { op: "collect", extract: { selector: ".a", limit: 201 } },
  ];
  for (const step of invalid) assert.equal(valid([click("#first"), step]), false, JSON.stringify(step));
  const flat = count => Array.from({ length: count }, () => click("#x"));
  assert.ok(valid(flat(30)));
  assert.ok(valid([branch(done, flat(15), flat(14))]));
  assert.equal(valid([branch(done, flat(15), flat(15))]), false);
  let nested = [click("#x")];
  for (let i = 0; i < 4; i++) nested = [branch(done, nested)];
  assert.ok(valid(nested));
  assert.equal(valid([branch(done, nested)]), false);
});

test("one loop processes the first and last page, with independent final extract", async () => {
  const { run, clicks } = fixture();
  const result = await run([loop({ steps: [
    branch({ selector: "#item", text: "item 2", exact: true }, [click("yes")], [click("no")]),
    collect,
  ] }), click("after")], { extract: "#number" });
  assert.equal(result.ok, true);
  assert.deepEqual(clicks(), ["no", "#next", "yes", "#next", "no", "after"]);
  assert.deepEqual(result.collected.map(v => [v.iteration, v.name, v.data.rows[0].text]),
    [[1, "items", "item   1"], [2, "items", "item   2"], [3, "items", "item   3"]]);
  assert.deepEqual(result.branches.map(b => b.branch), ["else", "then", "else"]);
  assert.deepEqual(result.loops, [{ path: "steps[1]", iterations: 3, stop: "until" }]);
  assert.equal(result.data.rows[0].text, "3");
  assert.equal(result.failedPath, undefined);
});

test("unavailable handles missing, hidden, native disabled and ARIA disabled next controls", async () => {
  for (const state of ["missing", "hidden", "disabled", "aria-disabled"]) {
    const { run, clicks } = fixture({ pages: [1], nextState: state });
    const result = await run([loop({ maxIterations: 1 })]);
    assert.equal(result.ok, true, state);
    assert.equal(result.collected.length, 1);
    assert.equal(result.loops[0].stop, "until");
    assert.deepEqual(clicks(), []);
  }
});

test("conditions distinguish visibility, attachment, disabled state and exact or partial text", async () => {
  const { run, clicks } = fixture({ pages: [11], nextState: "hidden" });
  const result = await run([
    branch({ text: "item 1" }, [click("partial")]),
    branch({ text: "item 1", exact: true }, [click("wrong")]),
    ...["visible", "hidden", "attached", "detached", "enabled", "disabled", "unavailable"].map(state =>
      branch({ selector: "#next", state }, [click(state)])),
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(clicks(), ["partial", "hidden", "attached", "unavailable"]);
  assert.equal(result.branches[1].branch, "skipped");
});

test("break exits only the nearest loop, skipping its remaining actions and advance", async () => {
  const { run, clicks } = fixture({ sameURL: true });
  const inner = loop({ steps: [branch({ selector: "#item" }, [stop, click("unreachable")])] });
  const result = await run([loop({ progressSelector: "#number", steps: [
    inner, collect, branch({ selector: "#number", text: "2" }, [stop]), click("still running"),
  ] }), click("after")]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.loops.map(l => [l.stop, l.iterations]), [["break", 2], ["break", 1], ["break", 1]]);
  assert.deepEqual(clicks(), ["still running", "#next", "after"]);
  assert.deepEqual(result.collected.map(v => v.iteration), [1, 2]);
});

test("a cycle stops before repeating a page, keeping partial data and skipping later side effects", async () => {
  for (const sameURL of [true, false]) {
    const { run, clicks } = fixture({ pages: [1, 2, 1, 4], sameURL });
    const r = await run([loop({ ...(sameURL && { progressSelector: "#number" }) }), click("after")]);
    assert.equal(r.ok, false);
    assert.equal(r.code, "EGO_LOOP_REPEATED");
    assert.equal(r.loops[0].iterations, 2);
    assert.equal(r.collected.length, 2);
    assert.deepEqual(clicks(), ["#next", "#next"]);
  }
});

test("a stalled action is never replayed and the last permitted iteration never advances", async () => {
  const stalled = fixture({ pages: [1, 1, 3] });
  const a = await stalled.run([loop(), click("after")]);
  assert.equal(a.code, "EGO_LOOP_STALLED");
  assert.equal(a.collected.length, 1);
  assert.deepEqual(stalled.clicks(), ["#next"]);
  const limited = fixture();
  const b = await limited.run([loop({ maxIterations: 2 }), click("after")]);
  assert.equal(b.code, "EGO_LOOP_LIMIT");
  assert.equal(b.collected.length, 2);
  assert.equal(b.failedStep, 1);
  assert.deepEqual(limited.clicks(), ["#next"]);
});

test("nested dialog pauses the entire plan without another probe or post-extraction", async () => {
  const { run, clicks, page } = fixture();
  let blocked = false;
  const evaluate = page.evaluate;
  page.evaluate = (...args) => { assert.equal(blocked, false); return evaluate(...args); };
  page.click = async () => { blocked = true; return { dialog: { type: "prompt" } }; };
  const result = await run([loop({ steps: [collect, branch({ text: "item" }, [click("#dialog"), click("no")])] }),
    click("after")], { extract: "#item" });
  assert.equal(result.paused, "dialog");
  assert.equal(result.pausedAt, "steps[1].steps[2].then[1]");
  assert.equal(result.loops[0].stop, "dialog");
  assert.equal(result.remaining, 2);
  assert.equal(result.collected.length, 1);
  assert.equal(result.data, undefined);
  assert.deepEqual(clicks(), []);
});

test("failures point to the exact nested step and clean up held inputs unless control was lost", async () => {
  for (const lost of [false, true]) {
    const { run, page, events } = fixture();
    page.click = async () => { throw Error(lost ? "user control" : "blocked"); };
    const r = await run([collect, loop({ steps: [
      { op: "keyDown", key: "Shift" }, branch({ text: "item" }, [click("target")]),
    ] })]);
    assert.equal(r.ok, false);
    assert.equal(r.stage, "click");
    assert.equal(r.failedStep, 2);
    assert.equal(r.failedPath, "steps[2].steps[2].then[1]");
    assert.deepEqual(r.completed, ["collect", "keyDown"]);
    assert.deepEqual(events, lost ? [{ down: "Shift" }] : [{ down: "Shift" }, { up: "Shift" }]);
  }
});

test("loop deadline clamps native calls, preserves completed work and prevents the next action", async t => {
  let now = 100;
  t.mock.method(Date, "now", () => now);
  const { run, page } = fixture();
  const options = [];
  page.click = async (_, opts) => { options.push(opts.timeout); now += 60; };
  const r = await run([loop({ timeout: 100, steps: [
    { ...click("one"), timeout: 500 }, click("two"), click("never"),
  ] })]);
  assert.equal(r.code, "EGO_LOOP_TIMEOUT");
  assert.deepEqual(options, [100, 40]);
  assert.deepEqual(r.completed, ["click", "click"]);
});

test("the shared step limit bounds expanded iterations and all branches", async () => {
  const { run, clicks } = fixture({ pages: Array.from({ length: 50 }, (_, i) => i + 1) });
  const result = await run([loop({ maxIterations: 50, steps: Array(7).fill(click("work")) })]);
  assert.equal(result.code, "EGO_STEP_LIMIT");
  assert.equal(clicks().length, 299);
});

test("collect refuses overflow, preserving previous batches and skipping the tail", async () => {
  const { run, clicks, page } = fixture();
  page.evaluate = async () => ({ rows: [{ text: "中".repeat(25000) }] });
  const result = await run([collect, collect, click("do not run")]);
  assert.equal(result.code, "EGO_COLLECTION_LIMIT");
  assert.equal(result.collected.length, 1);
  assert.equal(result.failedStep, 2);
  assert.deepEqual(clicks(), []);
});

test("control flow does not evaluate conditions or collect on internal URLs", async () => {
  for (const step of [branch(done, [click("no")]), loop(), collect]) {
    const { run, page } = fixture();
    page.url = async () => "chrome://settings";
    page.evaluate = () => assert.fail("Did not expect evaluation");
    assert.match((await run([step])).message, /HTTP/);
  }
});

test("the documented pagination example runs from the serialized CLI, including collection across documents", async () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const example = [...readme.matchAll(/```json\r?\n([\s\S]*?)\r?\n```/g)]
    .map(match => JSON.parse(match[1])).find(x => x.arguments?.steps?.[0]?.op === "repeatUntil");
  assert.equal(example.name, "ego_act");
  const { api, clicks } = fixture({ pages: [1, 2, 3, 4] });
  const cmd = { tool: example.name, ...tools.ego_act.input.parse(example.arguments) };
  const marker = "RESULT:";
  const AsyncFunction = (async () => {}).constructor;
  const execute = new AsyncFunction("console", "createTaskSpace", "useTaskSpace", "listTaskSpaces",
    "takeOverTaskSpace", "claimTaskSpace", "profiles", makeScript(cmd, marker));
  let output;
  const unexpected = () => assert.fail("unexpected task operation");
  await execute({ log: line => { output = line; } }, unexpected, api.useTaskSpace, unexpected, unexpected, unexpected, unexpected);
  const result = parseOutput(marker, output, "", 0);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(clicks(), ["#read", "#next", "#skip", "#next", "#skip", "#next", "#read"]);
  assert.deepEqual(result.collected.map(row => row.data.rows[0].text), ["#read", "#skip", "#skip", "#read"]);
  assert.equal(result.loops[0].stop, "until");
});
