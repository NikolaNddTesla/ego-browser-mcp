import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, toMcp } from "../dist/mcp.js";
import { tools } from "../dist/tools.js";

async function connect(t, run) {
  const client = new Client({ name: "ego-test", version: "1.0.0" });
  const [serverEnd, clientEnd] = InMemoryTransport.createLinkedPair();
  const server = createServer(run);
  t.after(() => client.close());
  await Promise.all([server.connect(serverEnd), client.connect(clientEnd)]);
  return { client, call: (name, args) => client.callTool({ name, arguments: args }) };
}

test("MCP initialization advertises actual tools with object schemas and useful instructions", async t => {
  const { client, call } = await connect(t, async cmd => ({ result: { ok: true, tool: cmd.tool } }));
  assert.equal(client.getServerVersion().name, "ego-browser-mcp");
  const catalog = (await client.listTools()).tools;
  assert.deepEqual(catalog.map(entry => entry.name), Object.keys(tools));
  assert.ok(catalog.every(entry => entry.inputSchema.type === "object"));
  assert.match(client.getInstructions(), /ego_finish/);
  assert.match(catalog.find(entry => entry.name === "ego_act").description, /click/);
  assert.equal((await call("ego_spaces", {})).structuredContent.tool, "ego_spaces");
  const result = await call("ego_act", { space: "demo", steps: [{ op: "click", target: "@16" }] });
  assert.equal(result.structuredContent.tool, "ego_act");
});

test("MCP rejects invalid requests before they can reach the browser", async t => {
  let calls = 0;
  const { call } = await connect(t, async () => { calls++; return { result: { ok: true } }; });
  const bad = [
    ["ego_open", { space: " " }],
    ["ego_open", { space: "a", url: "javascript:alert(1)" }],
    ["ego_open", { space: "a", url: "file:///tmp/demo" }],
    ["ego_open", { space: "a", tool: "ego_finish" }],
    ["ego_act", { space: "a", steps: [] }],
    ["ego_act", { space: "a", steps: [{ op: "click" }] }],
    ["ego_act", { space: "a", steps: [{ op: "click", target: "#submit" }, { op: "waitForURL", regex: true, url: "(" }] }],
    ["ego_act", { space: "a", steps: [{ op: "fill", value: "abc", target: "@1" }, { op: "nodejs", script: "" }] }],
    ["ego_act", { space: "a", steps: [{ op: "goto", url: "data:text/html,foo" }] }],
    ["ego_act", { space: "a", steps: [{ op: "click", target: "@1", force: "yes" }] }],
    ["ego_act", { space: "a", steps: [{ op: "waitForSelector", target: "#go", timeout: 90000 }] }],
    ["ego_tabs", { space: "a", action: "close" }],
    ["ego_tabs", { space: "a", action: "new", page: "p1" }],
    ["ego_control", { space: "a", action: "resume" }],
    ["ego_control", { space: "a", action: "claim" }],
    ["ego_snapshot", { space: "a", page: "missing" }],
    ["ego_snapshot", { space: "a", scope: "subtree" }],
    ["ego_snapshot", { space: "a", scope: "full_page", root: "@1" }],
    ["ego_screenshot", { space: "a", path: "/tmp/example.png" }],
    ["ego_screenshot", { space: "a", fullPage: true, clip: { x: 0, y: 0, width: 2, height: 2 } }],
    ["ego_finish", { space: "a", keep: ["bad"] }],
    ["ego_open", { space: "a", url: "https://example.org", permission: { name: "geolocation", setting: "granted" } }],
    ["ego_act", { space: "a", steps: [{ op: "permission", permission: { name: "camera", setting: "granted" } }] }],
    ["ego_control", { space: "a", action: "resume", waitMs: 20, confirmed: true }],
    ["ego_extract", { space: "a" }],
    ["ego_form", { space: "a", fields: {} }],
    ["ego_download", { space: "a", target: "@2", mode: "cancel", saveAs: "abc.txt" }],
    ["ego_upload", { space: "a", target: "@2", files: [] }],
    ["ego_fetch", { space: "a", url: "/", json: {}, body: "hello" }],
    ["ego_cdp", { space: "a", commands: [{ method: "Page.enable", params: { sessionId: "abc" } }] }],
    ["ego_help", { topic: "some();code" }],
  ];
  for (const [tool, input] of bad) assert.equal((await call(tool, input)).isError, true, JSON.stringify(input));
  assert.equal(calls, 0);
});

test("parallel MCP requests serialize, and one rejection never poisons the queue", async t => {
  const activity = [];
  const { call } = await connect(t, async cmd => {
    activity.push("start " + cmd.space);
    await new Promise(resolve => setImmediate(resolve));
    activity.push("end " + cmd.space);
    if (cmd.space === "a") throw new Error("broken");
    return { result: { ok: true } };
  });
  const [a, b] = await Promise.all([call("ego_tabs", { space: "a" }), call("ego_tabs", { space: "b" })]);
  assert.equal(a.isError, true);
  assert.equal(b.isError, false);
  assert.deepEqual(activity, ["start a", "end a", "start b", "end b"]);
});

test("MCP result has readable snapshot text, structured data and optional native image", () => {
  const data = { ok: true, space: "工作", snapshot: "[p1]\n  hello" };
  const out = toMcp({ result: data, png: "AA==" });
  assert.equal(out.structuredContent, data);
  assert.ok(out.content[0].text.endsWith("\n" + data.snapshot));
  assert.deepEqual(out.content[1], { type: "image", mimeType: "image/png", data: "AA==" });
  assert.equal(toMcp({ result: { ok: false } }).isError, true);
});
