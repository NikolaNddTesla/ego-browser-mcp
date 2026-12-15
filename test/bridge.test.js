import test from "node:test";
import assert from "node:assert/strict";
import { makeScript, parseOutput } from "../dist/bridge.js";

test("stdin program is self-contained and treats quotes, newlines and JS-looking text as data", async () => {
  const marker = "EGO_MCP_mark:";
  const value = "你好\n'\"); throw Error('injected'); // `$" + "{3} \\ 🚀\u2028";
  const cmd = { tool: "ego_act", space: value, steps: [{ op: "fill", target: "@2", value }], snapshot: false };
  const script = makeScript(cmd, marker);
  assert.doesNotMatch(script, /const answer = await \(/);
  let captured, output;
  const use = async space => {
    assert.equal(space, value);
    return { tabs: async () => [], page: () => ({ fill: async (_, text) => { captured = text; } }) };
  };
  // Compile our generated stdin exactly as an async program, with only CLI globals.
  const AsyncFunction = (async () => {}).constructor;
  const exec = new AsyncFunction("console", "createTaskSpace", "useTaskSpace", "listTaskSpaces", "takeOverTaskSpace", "claimTaskSpace", "profiles", script);
  const unexpected = () => assert.fail("unexpected native call");
  await exec({ log: text => { output = text; } }, unexpected, use, unexpected, unexpected, unexpected, unexpected);
  assert.equal(captured, value);
  assert.deepEqual(parseOutput(marker, "", output, 0).completed, ["fill"]);
});

test("an older browser reports missing globals without creating or reusing a space", async () => {
  const marker = "mark:";
  const script = makeScript({ tool: "ego_open", space: "old" }, marker);
  const AsyncFunction = (async () => {}).constructor;
  const exec = new AsyncFunction("console", "taskSpace", script);
  let output;
  await exec({ log: line => { output = line; } }, () => assert.fail("unsafe fallback"));
  const result = parseOutput(marker, "", output, 0);
  assert.equal(result.ok, false);
  assert.equal(result.code, "EGO_INCOMPATIBLE_RUNTIME");
  assert.match(result.message, /createTaskSpace, useTaskSpace/);
  assert.match(result.next, /ego-browser-mcp --doctor/);
});

test("CLI result can be on stderr or stdout with unrelated footer, CRLF or JSON noise", () => {
  const marker = "EGO_MCP_mark:";
  const payload = { ok: true, snapshot: "手机\n下一行 😃" };
  const full = "warning\r\n" + marker + JSON.stringify(payload) + "\r\n[3 test ready: p1]\r\n";
  assert.deepEqual(parseOutput(marker, "", full, 0), payload);
  assert.deepEqual(parseOutput(marker, full, '{"ok":false}', 0), payload);
  assert.equal(parseOutput(marker, full, "", 1).ok, false);
});

test("bad frames and connection failures never echo CLI output or silently succeed", () => {
  assert.throws(() => parseOutput("m:", "", "m:{PRIVATE", 0), e => !e.message.includes("PRIVATE") && /No complete/.test(e.message));
  assert.throws(() => parseOutput("m:", "m:{}", "", 0), /No complete/);
  assert.throws(() => parseOutput("m:", "", "Failed to connect to ego_cli bootstrap", 1), /Cannot connect/);
  assert.throws(() => makeScript({ value: "a".repeat(600000) }, "m:"), /too large/);
});
