import { execFileSync, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { mapping } from "./api-map.js";
import { tools } from "../dist/tools.js";

const file = process.env.EGO_BROWSER_BIN || "ego-browser";
const guide = execFileSync(file, ["skill"], { encoding: "utf8", windowsHide: true, timeout: 20000 });
const help = spawnSync(file, ["nodejs", "-e", "help()"], { encoding: "utf8", windowsHide: true, timeout: 30000 });
assert.equal(help.status, 0, "Ego Lite API help was unavailable");
const listed = (help.stdout + help.stderr).replaceAll("\r", "").split("\n")
  .filter(line => /^(?:[a-z]\w*|[A-Z]\w*(?:\.\w+)+)$/.test(line));
assert.ok(listed.length > 0);
const reported = mapping.map(item => item.api);
for (const row of mapping) assert.ok(tools[row.tool], "Missing MCP tool: " + row.tool);
assert.deepEqual(reported.sort(), listed.sort(), "Review differences between installed native API and docs/API.md");
console.log(guide.split("\n")[0]);
console.log("Matched", listed.length, "native names,", Object.keys(tools).length, "MCP tools.");
console.log("Live examples:", mapping.filter(row => row.level === "实机").length, "Runtime limits:", mapping.filter(row => row.level === "原生受限").length, "Mock only:", mapping.filter(row => row.level === "模拟").length);
