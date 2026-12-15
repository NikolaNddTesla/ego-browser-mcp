import test from "node:test";
import assert from "node:assert/strict";
import { runRound } from "../dist/round.js";
import { tools } from "../dist/tools.js";
import { mapping } from "./api-map.js";

test("the validated dispatch paths exercise every native member in the installed API matrix", async () => {
  const covered = new Set();
  const calls = [];
  function watch(prefix, object) {
    return new Proxy(object, {
      get(target, key) {
        if (typeof key !== "string" || key === "then" || key === "mouse" || key === "keyboard") return target[key];
        const member = prefix + key;
        const value = target[key];
        if (typeof value !== "function") {
          covered.add(member);
          return value;
        }
        return (...args) => {
          covered.add(member);
          calls.push([member, ...args]);
          return value(...args);
        };
      },
    });
  }
  const noop = async () => {};
  const download = watch("Download.", {
    page: () => page, url: () => "https://example.org/a", suggestedFilename: () => "test.txt",
    path: async () => "temporary.txt", failure: async () => null, saveAs: noop, delete: noop, cancel: noop,
  });
  const chooser = watch("FileChooser.", { isMultiple: () => true, setFiles: noop });
  const page = watch("Page.", {
    label: "p1", targetId: "current", spaceId: 12, openedBy: "agent",
    info: async () => ({ w: 100 }), title: async () => "Test", url: async () => "https://example.org",
    snapshot: async () => "[p1]", screenshot: noop, goto: noop, reload: noop, waitForURL: noop,
    waitForEvent: async name => name === "popup" ? page : download,
    waitForTimeout: noop, waitForSelector: noop, waitForLoadState: noop, waitForFunction: noop,
    acceptDialog: async () => true, dismissDialog: async () => true,
    click: noop, dblclick: noop, hover: noop, dragAndDrop: noop, fill: noop, selectOption: noop,
    focus: noop, press: noop, setInputFiles: noop, waitForFileChooser: async () => chooser, close: noop,
    evaluate: async () => "example", fetch: async () => ({ ok: true, body: "text" }),
    events: async () => [{ method: "Page.loadEventFired" }], cdp: async () => ({ targetInfo: { browserContextId: "ctx" } }),
    mouse: watch("Page.mouse.", { click: noop, move: noop, down: noop, up: noop, wheel: noop }),
    keyboard: watch("Page.keyboard.", { down: noop, up: noop, press: noop, type: noop, insertText: noop, paste: noop }),
  });
  const task = watch("TaskSpace.", {
    spaceId: 12, name: "demo", ownership: "agent", page: () => page, userPage: () => page,
    tabs: async () => [{ label: "p1", title: "test", url: "about:blank", openedBy: "agent" }],
    pages: async () => [page], newPage: async () => page, handOff: noop, finish: noop, waitForControl: noop, cdp: noop,
  });
  const api = watch("", {
    profiles: async () => [{ id: "Demo" }], listTaskSpaces: async () => [],
    createTaskSpace: async () => task, useTaskSpace: async () => task, claimTaskSpace: async () => task,
    takeOverTaskSpace: async () => task,
  });
  async function run(tool, args = {}) {
    const withSpace = tool === "ego_profiles" || tool === "ego_spaces" ? {} : { space: "demo" };
    const parsed = tools[tool].input.parse({ ...withSpace, ...args });
    const r = await runRound({ tool, ...parsed }, api, "staged");
    assert.equal(r.ok, true, tool + " " + JSON.stringify(r));
    return r;
  }
  await run("ego_profiles");
  await run("ego_spaces");
  await run("ego_open", { url: "https://example.org", profileId: "Demo", permission: { name: "geolocation", setting: "denied" } });
  await run("ego_info");
  await run("ego_tabs", { action: "pages" });
  await run("ego_tabs", { action: "new" });
  await run("ego_tabs", { action: "close", page: "p1" });
  await run("ego_control", { action: "handOff", waitMs: 2000, interval: 200 });
  for (const action of ["claim", "resume"]) await run("ego_control", { action, confirmed: true });
  await run("ego_screenshot", { raw: true });
  await run("ego_evaluate", { expression: "document.title" });
  await run("ego_fetch", { url: "/api", json: { hi: "中文" } });
  for (const useChooser of [true, false]) await run("ego_upload", { target: "#f", files: ["test.txt"], chooser: useChooser });
  for (const mode of ["save", "cancel", "discard"]) await run("ego_download", { target: "#d", mode });
  await run("ego_cdp", { commands: [{ method: "Page.enable" }, { scope: "task", method: "Target.getTargetInfo", params: { targetId: "current" } }], events: true });
  await run("ego_act", { steps: [
    { op: "reload" }, { op: "waitForURL", url: "**/test" }, { op: "waitForFunction", expression: "document.readyState" },
    { op: "waitForTimeout", ms: 1 }, { op: "waitForSelector", target: "@1" }, { op: "popup", target: "@1" },
    { op: "acceptDialog", text: "ok" }, { op: "dismissDialog" }, { op: "dblclick", target: "@1" },
    { op: "hover", target: "@1" }, { op: "drag", target: "@1", to: "@2" }, { op: "fill", target: "@2", value: "abc" },
    { op: "select", target: "@3", value: { label: "a", index: 1 } }, { op: "focus", target: "@4" },
    { op: "press", key: "Enter", target: "@4" },
  ] });
  await run("ego_act", { steps: [
    { op: "mouseMove", x: 12, y: 15, steps: 5 }, { op: "mouseDown" }, { op: "mouseUp" }, { op: "mouseClick", x: 12, y: 13 },
    { op: "wheel", x: 15, y: 20, deltaY: 100 }, { op: "keyDown", key: "Shift" }, { op: "press", key: "s" },
    { op: "keyUp", key: "Shift" }, { op: "type", text: "test" }, { op: "insertText", text: "测试" },
    { op: "paste", text: "bold", html: "<b>bold</b>" },
  ] });
  await run("ego_finish", { keep: "all" });
  const first = name => calls.find(row => row[0] === name);
  assert.deepEqual(first("createTaskSpace").slice(1), ["demo", { profileId: "Demo" }]);
  assert.deepEqual(first("Page.keyboard.paste")[1], { text: "bold", html: "<b>bold</b>" });
  assert.deepEqual(first("TaskSpace.waitForControl")[1], { timeout: 2000, interval: 200 });
  assert.equal(first("Page.click")[2].force, undefined);
  assert.equal(first("Download.saveAs")[1], "staged");
  assert.equal(first("Page.fetch")[2].body, '{"hi":"中文"}');
  assert.equal(mapping.length, 73);
  assert.deepEqual([...covered].sort(), mapping.map(r => r.api).sort());
});
