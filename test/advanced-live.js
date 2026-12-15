import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, writeFile, readFile, readdir, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startFixture } from "./fixture.js";

const resume = process.argv[2];
if (resume && !/^[a-f0-9]{8}$/.test(resume)) throw new Error("Expected a previous test ID");
const space = "Ego Lite advanced " + (resume ?? randomUUID().slice(0, 8));
const site = await startFixture();
const dir = await mkdtemp(join(tmpdir(), "ego-mcp-integration-"));
const upload = join(dir, "本地上传.txt");
await writeFile(upload, "abc", { flag: "wx" });

const client = new Client({ name: "advanced-live", version: "1" });
const transport = new StdioClientTransport({
  command: process.execPath, args: [fileURLToPath(new URL("../dist/server.js", import.meta.url))],
  env: { EGO_OUTPUT_DIR: dir, ...(process.env.EGO_BROWSER_BIN && { EGO_BROWSER_BIN: process.env.EGO_BROWSER_BIN }) },
});

async function call(name, args = {}) {
  const response = await client.callTool({ name: "ego_" + name, arguments: { space, ...args } });
  if (response.isError) throw new Error(name + ": " + response.content[0]?.text);
  const data = response.structuredContent;
  assert.equal(data.ok, true);
  console.log("OK", name, data.completed?.join(",") ?? "");
  return data;
}

try {
  await client.connect(transport);
  console.log(space);
  if (resume) {
    const old = await call("tabs");
    assert.ok(old.tabs.some(t => t.label === "p1" && t.openedBy === "agent" && t.url.startsWith("http://127.0.0.1:")));
    await call("act", { steps: [{ op: "goto", url: site.url }] });
  } else await call("open", { url: site.url, waitFor: "#query" });
  const info = await call("info");
  assert.equal(info.url, site.url);
  assert.ok(info.info.w > 0 && info.info.h > 0);
  assert.equal(info.pageSpaceId, info.spaceId);
  assert.ok(info.targetId, "targetId missing");
  assert.equal((await call("tabs", { action: "pages" })).pages[0].label, "p1");
  const table = await call("extract", { kind: "table" });
  assert.deepEqual(table.data.rows, [{ cells: ["名称", "数量"] }, { cells: ["测试", "2"] }]);
  const form = await call("form", {
    fields: { "#query": "中文🚀", "#kind": { select: "乙" } }, submit: "#submit",
    waitFor: ".done", extract: { selector: "#status" },
  });
  assert.equal(form.data.rows[0].text, "1 / 中文🚀 / 乙");
  assert.equal(form.snapshot, undefined);
  const expr = "q => document.querySelector(q).textContent";
  const status = await call("evaluate", { expression: expr, arg: "#status" });
  assert.equal(status.value, form.data.rows[0].text);
  const keys = await call("act", { steps: [
    { op: "press", target: "#query", key: "ControlOrMeta+A" }, { op: "type", text: "abc" },
    { op: "insertText", text: "中文" }, { op: "hover", target: "#pointer" },
    { op: "dblclick", target: "#pointer" }, { op: "drag", target: "#drag", to: "#drop" },
  ] });
  assert.equal(keys.completed.length, 6);
  const pointer = await call("evaluate", { expression: `(() => {
    const r=document.querySelector('#pointer').getBoundingClientRect();
    return {x:r.left+r.width/2,y:r.top+r.height/2,typed:document.querySelector('#query').value,...window.counts}
  })()` });
  const { x, y, typed, clicked, dragged } = pointer.value;
  assert.equal(typed, "abc中文");
  assert.equal(clicked, 2);
  assert.ok(dragged >= 1);
  await call("act", { steps: [{ op: "mouseClick", x, y }, { op: "wheel", x, y, deltaY: 50 }] });
  assert.equal((await call("evaluate", { expression: "window.counts.clicked" })).value, 3);
  await call("act", { steps: [
    { op: "waitForFunction", expression: expr, arg: "#status", timeout: 3000 },
    { op: "waitForURL", url: "^http://127[.]0[.]0[.]1:", regex: true, timeout: 3000 },
    { op: "focus", target: "#query" }, { op: "keyDown", key: "Shift" },
    { op: "press", key: "a" }, { op: "keyUp", key: "Shift" },
    { op: "mouseMove", x: 8, y: 8 }, { op: "mouseDown" }, { op: "mouseMove", x: 12, y: 9, steps: 2 }, { op: "mouseUp" },
  ] });
  for (const chooser of [false, true]) {
    const form = await call("upload", {
      target: chooser ? "#chooser" : "#file", files: [upload], chooser,
      timeout: 6000, extract: { selector: "#fileResult" },
    });
    if (chooser) assert.equal(form.multiple, true);
    assert.equal(form.uploaded, 1);
    assert.equal(form.data.rows[0].text, "本地上传.txt:3");
  }
  const response = await call("fetch", { url: "/echo", json: { test: "中文" } });
  assert.deepEqual(JSON.parse(response.response.body), { method: "POST", type: "application/json", body: '{"test":"中文"}' });
  const large = "中文🚀".repeat(8000);
  const echoed = await call("fetch", { url: "/echo", method: "POST", body: large });
  assert.equal(JSON.parse(echoed.response.body).body, large);
  const binary = await call("fetch", { url: "/sample.txt", saveAs: "下载内容.txt" });
  assert.equal(await readFile(binary.savedAs, "utf8"), "测试文件 🚀");
  const download = await call("download", { target: "#download", timeout: 8000 });
  assert.equal(await readFile(download.savedAs, "utf8"), "测试文件 🚀");
  assert.equal(download.sourcePage, "p1");
  assert.equal((await call("download", { target: "#download", mode: "discard", timeout: 6000 })).discarded, true);
  const cancel = await client.callTool({ name: "ego_download", arguments: {
    space, target: "#slow", mode: "cancel", timeout: 6000,
  } });
  if (cancel.isError) {
    assert.equal(cancel.structuredContent?.code, "EGO_CANCEL_UNAVAILABLE", cancel.content[0]?.text);
    assert.equal(cancel.structuredContent.cancelled, false);
    console.log("RUNTIME LIMIT: no Browser.cancelDownload, accurately returned isError");
  } else assert.equal(cancel.structuredContent.cancelled, true);
  const saved = await call("screenshot", { saveAs: "截图.png", fullPage: true });
  assert.ok(saved.bytes > 1000);
  const paused = await call("act", { steps: [{ op: "click", target: "#dialog" }, { op: "click", target: "#submit" }] });
  assert.equal(paused.remaining, 1);
  assert.equal(paused.paused, "dialog");
  const accepted = await call("act", { steps: [{ op: "acceptDialog" }], extract: "#status" });
  assert.equal(accepted.data.rows[0].text, "已接受");
  const popup = await call("act", { steps: [{ op: "popup", target: "#popup", timeout: 5000 }] });
  assert.match(popup.snapshot, /测试弹窗/);
  assert.ok(popup.page !== "p1");
  await call("tabs", { action: "close", page: popup.page });
  const extra = await call("tabs", { action: "new", url: site.url + "popup" });
  assert.match(extra.snapshot, /测试弹窗/);
  await call("tabs", { action: "close", page: extra.opened });
  const cdp = await call("cdp", {
    commands: [{ method: "Page.enable" }, { scope: "task", method: "Target.getTargetInfo" }],
    trigger: { op: "reload" }, waitFor: "#query", after: [{ method: "Page.getLayoutMetrics" }], events: true,
  });
  console.log("events", cdp.total, "fields", Object.keys(cdp.events[0] ?? {}));
  assert.ok(cdp.total > 0);
  assert.equal(cdp.results[1].data.targetInfo.url, site.url);
  assert.ok(cdp.results[2].data.cssLayoutViewport.clientWidth > 0);
  await call("act", { steps: [
    { op: "permission", permission: { name: "geolocation", setting: "denied" } },
    { op: "reload", waitUntil: "domcontentloaded" }, { op: "waitForLoadState", state: "load" },
  ] });
  await call("finish");
  console.log("PASS advanced live");
} finally {
  await client.close();
  site.close();
  for (const file of await readdir(dir)) await unlink(join(dir, file));
  await rmdir(dir);
}
