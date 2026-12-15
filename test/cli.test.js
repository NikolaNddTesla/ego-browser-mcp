import test from "node:test";
import assert from "node:assert/strict";
import { isAbsolute, basename } from "node:path";
import { clientConfig, findBrowser } from "../dist/cli.js";
import { checkRuntime } from "../dist/compatibility.js";
import { version } from "../dist/metadata.js";
import { mapping } from "./api-map.js";

const probe = "EGO_MCP_MISSING:\r\n" + mapping.map(row => row.api).join("\r\n");
test("doctor accepts separately versioned guides and extra APIs", () => {
  const result = checkRuntime("[ego-browser:skill] ego-browser usage guide v2.3.1 (windows)", probe + "\r\nPage.future");
  assert.equal(result.name, "ego-browser-mcp");
  assert.equal(result.version, version);
  assert.equal(result.entrySkill.version, version.replace(/-mcp\.[1-9]\d*$/, ""));
  assert.equal(result.guideVersion, "2.3.1");
  assert.equal(result.matchedApis, mapping.length);
});

test("doctor reports missing methods, unavailable globals and incomplete checks", () => {
  const guide = "ego-browser usage guide v2.2.1 (windows)";
  const old = probe.replace("createTaskSpace", "taskSpace").replace("useTaskSpace", "");
  assert.throws(() => checkRuntime(guide, old), /2\.2\.1.*createTaskSpace, useTaskSpace.*Update Ego Lite/);
  assert.throws(() => checkRuntime(guide, probe.replace("Page.goto", "")), /Page\.goto/);
  assert.throws(() => checkRuntime(guide, probe.replace("MISSING:", "MISSING:profiles")), /APIs: profiles/);
  assert.throws(() => checkRuntime(guide, ""), /did not complete/);
});

test("config generation returns one stdio entry with absolute paths", () => {
  const cli = process.execPath;
  const config = clientConfig(cli);
  assert.deepEqual(Object.keys(config), ["mcpServers"]);
  assert.deepEqual(Object.keys(config.mcpServers), ["ego-browser-mcp"]);
  const { command, args, env } = config.mcpServers["ego-browser-mcp"];
  assert.equal(command, process.execPath);
  assert.equal(env.EGO_BROWSER_BIN, cli);
  assert.equal(args.length, 1);
  assert.ok(isAbsolute(args[0]));
  assert.equal(basename(args[0]), "server.js");
  assert.deepEqual(config.mcpServers["ego-browser-mcp"], { command, args, env });
});

test("an explicit executable takes precedence over PATH", () => {
  assert.equal(findBrowser({ EGO_BROWSER_BIN: process.execPath, PATH: "" }), process.execPath);
});

test("a bad override produces an actionable error instead of falling back", () => {
  assert.throws(() => findBrowser({ EGO_BROWSER_BIN: "relative-path" }), /EGO_BROWSER_BIN/);
});
