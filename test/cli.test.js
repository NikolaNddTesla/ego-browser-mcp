import test from "node:test";
import assert from "node:assert/strict";
import { isAbsolute, basename } from "node:path";
import { clientConfig, findBrowser } from "../dist/cli.js";

test("config generation returns one stdio entry with absolute paths", () => {
  const cli = process.execPath;
  const config = clientConfig(cli);
  assert.deepEqual(Object.keys(config), ["mcpServers"]);
  assert.deepEqual(Object.keys(config.mcpServers), ["ego-lite"]);
  const { command, args, env } = config.mcpServers["ego-lite"];
  assert.equal(command, process.execPath);
  assert.equal(env.EGO_BROWSER_BIN, cli);
  assert.equal(args.length, 1);
  assert.ok(isAbsolute(args[0]));
  assert.equal(basename(args[0]), "server.js");
  assert.deepEqual(config.mcpServers["ego-lite"], { command, args, env });
});

test("an explicit executable takes precedence over PATH", () => {
  assert.equal(findBrowser({ EGO_BROWSER_BIN: process.execPath, PATH: "" }), process.execPath);
});

test("a bad override produces an actionable error instead of falling back", () => {
  assert.throws(() => findBrowser({ EGO_BROWSER_BIN: "relative-path" }), /EGO_BROWSER_BIN/);
});
