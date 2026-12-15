// Opt-in integration check. Uses only a fresh Ego Lite space and localhost.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startFixture } from "./fixture.js";
import { checkFlow } from "./flow-live.js";
import { checkData } from "./data-live.js";

const site = await startFixture();
const resume = process.argv[2];
if (resume && !/^[a-f0-9]{8}$/.test(resume)) throw new Error("Expected a previous test ID");
const space = "Ego Lite 本机验收 " + (resume ?? randomUUID().slice(0, 8));
const server = fileURLToPath(new URL("../dist/server.js", import.meta.url));
const transport = new StdioClientTransport({
  command: process.execPath, args: [server],
  env: process.env.EGO_BROWSER_BIN ? { EGO_BROWSER_BIN: process.env.EGO_BROWSER_BIN } : {},
});
const client = new Client({ name: "ego-browser-mcp-check", version: "1.0.0" });

function request(tool, args = {}) {
  return client.callTool({ name: tool, arguments: { space, ...args } });
}
async function call(tool, args = {}) {
  const result = await request(tool, args);
  if (result.isError) throw new Error(tool + " failed: " + result.content[0]?.text);
  assert.equal(result.structuredContent?.ok, true);
  console.log("OK", tool);
  return result.structuredContent;
}

function ref(snapshot, role) {
  const match = snapshot.match(new RegExp(role + "[^\\n]*?\\[ref=(\\d+)"));
  assert.ok(match, "Missing " + role);
  return "@" + match[1];
}

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  console.log("stdio", tools.length, "tools;", space);
  if (resume) {
    const old = await call("ego_tabs");
    assert.ok(old.tabs.some(t => t.label === "p1" && t.openedBy === "agent" && t.url.startsWith("http://127.0.0.1:")));
  }
  const first = resume ? await call("ego_act", { steps: [{ op: "goto", url: site.url }] }) : await call("ego_open", { url: site.url });
  if (!resume) assert.equal(first.created, true);
  assert.equal(first.page, "p1");
  assert.match(first.snapshot, /验收页/);
  const text = "中文输入 👋 'quotes' \" ` $ { } \\";
  const frame = ref((await call("ego_snapshot", { scope: "full_page" })).snapshot, "iframe");
  const form = await call("ego_act", { steps: [
    { op: "fill", target: ref(first.snapshot, "textbox"), value: text },
    { op: "select", target: ref(first.snapshot, "combobox"), value: { label: "乙" } },
    { op: "click", target: ref(first.snapshot, "button"), label: "Submit test form" },
    { op: "waitForSelector", target: "#status.done", timeout: 4000 },
  ] });
  assert.deepEqual(form.completed, ["fill", "select", "click", "waitForSelector"]);
  assert.match(form.snapshot, /1 \/ 中文输入/);
  const summary = await call("ego_evaluate", { expression: "document.querySelector('#status').textContent" });
  assert.equal(summary.value, "1 / " + text + " / 乙");
  const data = await call("ego_extract", { selector: "li", limit: 1, fields: [
    { name: "title" }, { name: "url", selector: "a", attribute: "href" },
  ] });
  assert.deepEqual(data.data.rows, [{ title: "第一个链接", url: site.url + "first" }]);
  assert.equal(data.data.nextOffset, 1);
  const iframe = await call("ego_snapshot", { root: frame });
  assert.match(iframe.snapshot, /内部按钮/);
  const shot = await client.callTool({ name: "ego_screenshot", arguments: { space, clip: { x: 0, y: 0, width: 400, height: 200 } } });
  const image = shot.content.find(item => item.type === "image");
  assert.equal(image?.mimeType, "image/png", shot.content[0]?.text);
  const buffer = Buffer.from(image.data, "base64");
  assert.equal(buffer.readUInt32BE(16), 400);
  assert.equal(buffer.readUInt32BE(20), 200);
  console.log("OK ego_screenshot", buffer.length, "PNG bytes");
  const tabs = await call("ego_tabs");
  assert.equal(tabs.spaceId, first.spaceId);
  assert.equal(tabs.tabs.find(t => t.label === "p1").openedBy, "agent");
  await checkFlow(call, site.url);
  await checkData(call, request, site);
  assert.equal((await call("ego_finish", { keep: [] })).finished, true);
  console.log("PASS. Test space finished.");
} catch (error) {
  console.error("Stopped without replaying actions. Inspect this test space if it was created:", space);
  throw error;
} finally {
  site.close();
  await client.close();
}
