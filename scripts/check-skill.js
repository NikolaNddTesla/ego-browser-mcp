// Only release checks contact GitHub. Runtime and offline packaging stay local.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { name, version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const url = `https://raw.githubusercontent.com/citrolabs/ego-lite/v${version}/skills/ego-browser/SKILL.md`;
const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
assert.ok(response.ok, `Cannot verify ${url} (HTTP ${response.status})`);
const source = (await response.text()).replaceAll("\r\n", "\n");
const metadata = source.match(/^---\n([\s\S]+?)\n---(?:\n|$)/)?.[1];
assert.ok(metadata, "Official entry Skill has no front matter");
const skill = metadata.match(/^name:[ \t]*["']?([\w-]+)["']?[ \t]*$/m)?.[1];
const upstream = metadata.match(/^[ \t]+version:[ \t]*["']?([\d.]+)["']?[ \t]*$/m)?.[1];
assert.equal(skill, "ego-browser", "Unexpected official entry Skill name");
assert.equal(name, skill + "-mcp", "MCP package name must follow the entry Skill");
assert.equal(upstream, version, "MCP version must match the official entry Skill metadata.version");
console.log(`Verified ${name}@${version} against ${skill} v${upstream} at ${url}`);
