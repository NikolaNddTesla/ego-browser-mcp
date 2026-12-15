import test from "node:test";
import assert from "node:assert/strict";
import { isAbsolute, basename } from "node:path";
import { clientConfig, findBrowser } from "../dist/cli.js";

test("config generation returns equivalent absolute paths for mux and stdio", () => {
  const cli = process.execPath;
  const mux = clientConfig("mux", cli);
  const stdio = clientConfig("stdio", cli);
  const { command, args, env } = mux;
  assert.equal(command, process.execPath);
  assert.equal(mux.name, "ego-lite");
  assert.equal(mux.action, "add");
  assert.equal(env.EGO_BROWSER_BIN, cli);
  assert.equal(args.length, 1);
  assert.ok(isAbsolute(args[0]));
  assert.equal(basename(args[0]), "server.js");
  assert.deepEqual(stdio.mcpServers["ego-lite"], { command, args, env });
});

test("an explicit executable takes precedence over PATH", () => {
  assert.equal(findBrowser({ EGO_BROWSER_BIN: process.execPath, PATH: "" }), process.execPath);
});

test("a bad override produces an actionable error instead of falling back", () => {
  assert.throws(() => findBrowser({ EGO_BROWSER_BIN: "relative-path" }), /EGO_BROWSER_BIN/);
});
