import test from "node:test";
import assert from "node:assert/strict";
import { runRound } from "../dist/round.js";

function fake() {
  const log = [];
  const record = (key, result) => async (...args) => {
    log.push([key, ...args]);
    return result;
  };
  const page = {
    label: "p1", goto: record("goto"), snapshot: record("snapshot", "[p1] textbox [ref=2]"),
    click: record("click", { popups: [{ label: "p2" }] }), fill: record("fill"),
    waitForSelector: record("waitForSelector"), close: record("close"), url: record("url", "https://example.org"),
    mouse: { move: record("move"), wheel: record("wheel") },
    keyboard: { press: record("press") }, evaluate: record("evaluate", 9),
  };
  const tab = { ...page, page, title: "Demo", url: "https://example.org", openedBy: "agent", active: true };
  const task = {
    name: "work", spaceId: 55, page: label => { assert.equal(label, "p1"); return page; },
    tabs: record("tabs", [tab]), newPage: record("newPage", { label: "p2" }),
    handOff: record("handOff"), finish: record("finish"), userPage: () => ({ label: "p3" }),
  };
  const api = {
    createTaskSpace: record("create", task), useTaskSpace: record("use", task),
    takeOverTaskSpace: record("resume", task), claimTaskSpace: record("claim", task),
    listTaskSpaces: record("list", [{ id: 55, name: "work", ownership: "agent", recentTabTitles: ["private"] }]),
  };
  const run = (tool, args = {}) => runRound({ tool, space: "work", ...args }, api);
  return { run, log, calls: () => log.map(entry => entry[0]), page, task, tab, api, record };
}

test("new task navigates the initial page once, no auto-reading personal new tab", async () => {
  const { run, calls } = fake();
  assert.equal((await run("ego_open")).snapshot, undefined);
  assert.deepEqual(calls(), ["create", "tabs"]);
  const { run: open, calls: ops } = fake();
  const result = await open("ego_open", { url: "https://example.org" });
  assert.equal(result.created, true);
  assert.match(result.snapshot, /ref=2/);
  assert.deepEqual(ops(), ["create", "goto", "tabs", "snapshot"]);
  assert.equal(result.tabs[0].page, undefined);
});

test("failed navigation reports creation and never creates a replacement", async () => {
  const { run, page, calls } = fake();
  page.goto = async () => { throw new Error("navigation failed"); };
  const result = await run("ego_open", { url: "https://example.org" });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "goto");
  assert.equal(result.created, true);
  assert.deepEqual(calls(), ["create"]);
});

test("one round uses current space, then actions, waits, snapshot and popup labels", async () => {
  const { run, calls, log } = fake();
  const result = await run("ego_act", { steps: [
    { op: "fill", target: "@2", value: "中文" }, { op: "click", target: "text=Submit" },
    { op: "waitForSelector", target: "#done", timeout: 1000 }, { op: "press", key: "Enter" },
    { op: "wheel", x: 32, y: 16, deltaY: 400 },
  ] });
  assert.deepEqual(calls(), ["use", "fill", "click", "waitForSelector", "press", "move", "wheel", "tabs", "snapshot"]);
  assert.deepEqual(log[3], ["waitForSelector", "#done", { state: "visible", timeout: 1000 }]);
  assert.deepEqual(log[6].slice(1, 3), [0, 400]);
  assert.deepEqual(result.popups, ["p2"]);
});

test("dialog pauses batch immediately, without probing the blocked page", async () => {
  const { run, calls, page, record } = fake();
  page.click = record("click", { dialog: { type: "confirm" } });
  const r = await run("ego_act", { steps: [{ op: "click", target: "@1" }, { op: "click", target: "@2" }] });
  assert.equal(r.paused, "dialog");
  assert.equal(r.remaining, 1);
  assert.deepEqual(calls(), ["use", "click"]);
});

test("an action error reports 1-based step and stops, never replays or closes", async () => {
  const { run, calls, page } = fake();
  page.click = async () => { throw Object.assign(new Error("blocked"), { code: "EGO_UNAVAILABLE" }); };
  const r = await run("ego_act", { steps: [
    { op: "fill", target: "@1", value: "private" }, { op: "click", target: "@2" }, { op: "press", key: "Enter" },
  ] });
  assert.equal(r.ok, false);
  assert.equal(r.failedStep, 2);
  assert.equal(r.stage, "click");
  assert.equal(r.code, "EGO_UNAVAILABLE");
  assert.deepEqual(r.completed, ["fill"]);
  assert.ok(!JSON.stringify(r).includes("private"));
  assert.deepEqual(calls(), ["use", "fill"]);
});

test("keep is explicit and finish is always a separate round", async () => {
  const { run, log } = fake();
  await run("ego_finish");
  await run("ego_finish", { keep: ["p1"] });
  assert.deepEqual(log, [["use", "work"], ["finish", { keep: [] }], ["use", "work"], ["finish", { keep: ["p1"] }]]);
});

test("ownership: no implicit claim or takeover, no user tab close", async () => {
  const { run, calls, tab, api } = fake();
  tab.openedBy = "unknown";
  assert.equal((await run("ego_tabs", { action: "close", page: "p1" })).ok, false);
  assert.deepEqual(calls(), ["use", "tabs"]);
  api.useTaskSpace = async () => { throw new Error("user control"); };
  assert.equal((await run("ego_snapshot")).ok, false);
  assert.deepEqual(calls(), ["use", "tabs"]);
  assert.equal((await run("ego_control", { action: "resume" })).ok, false);
  assert.deepEqual(calls(), ["use", "tabs"]);
});

test("handOff stops, explicit resume and claim report the user's page", async () => {
  const { run, calls } = fake();
  assert.equal((await run("ego_control", { action: "handOff" })).handedOff, true);
  assert.deepEqual(calls(), ["use", "handOff"]);
  for (const action of ["resume", "claim"]) {
    const result = await run("ego_control", { action, confirmed: true });
    assert.equal(result.userPage, "p3");
  }
  assert.deepEqual(calls(), ["use", "handOff", "resume", "tabs", "claim", "tabs"]);
});

test("space list projects only necessary fields; custom IDs remain numeric", async () => {
  const { run, log } = fake();
  assert.deepEqual((await run("ego_spaces")).spaces, [{ id: 55, name: "work", ownership: "agent" }]);
  await run("ego_tabs", { space: 55 });
  assert.deepEqual(log[1], ["use", 55]);
});

test("snapshot pagination preserves multibyte text and infers subtree", async () => {
  const { run, page, log, record } = fake();
  const original = "中".repeat(99) + "🚀abc";
  page.snapshot = record("snapshot", original);
  const first = await run("ego_snapshot", { root: "@2", maxChars: 100 });
  assert.equal(first.nextOffset, 99);
  assert.deepEqual(log[2][1], { scope: "subtree", root: "@2" });
  const second = await run("ego_snapshot", { root: "@2", offset: first.nextOffset });
  assert.equal(first.snapshot + second.snapshot, original);
});

test("evaluate passes a plain string to page only, excluding internal pages", async () => {
  const { run, page, calls, record } = fake();
  assert.equal((await run("ego_evaluate", { expression: "3 * 3" })).value, 9);
  page.url = record("url", "chrome://settings/");
  assert.equal((await run("ego_evaluate", { expression: "3 * 3" })).ok, false);
  assert.deepEqual(calls(), ["use", "url", "evaluate", "use", "url"]);
});
