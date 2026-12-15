// Install the release without accessing a registry or the user's global prefix.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startFixture } from "../test/fixture.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const { name, version, egoBrowserSkillVersion } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const base = name + "-" + version;
const release = join(root, "release");
const temp = realpathSync(tmpdir());
const work = mkdtempSync(join(temp, "ego-mcp-安装 "));
const win = process.platform === "win32";
const flags = { windowsHide: true, encoding: "utf8", cwd: work, timeout: 60000 };
const hashes = readFileSync(join(release, base + "-SHA256SUMS.txt"), "utf8").trim().split(/\r?\n/);
function verified(file) {
  const path = join(release, file);
  const hash = createHash("sha256").update(readFileSync(path)).digest("hex");
  assert.ok(hashes.includes(hash + "  " + file), "Invalid hash for " + file);
  return path;
}

async function verifyServer(folder, format) {
  const entry = join(folder, "dist", "server.js");
  const cli = (...args) => execFileSync(process.execPath, [entry, ...args], flags).trim();
  assert.equal(cli("--version"), version);
  const doctor = JSON.parse(cli("--doctor"));
  assert.equal(doctor.ok, true);
  assert.equal(doctor.entrySkill.version, egoBrowserSkillVersion);
  assert.equal(doctor.name, name);
  const config = JSON.parse(cli("--config"));
  assert.deepEqual(config, JSON.parse(cli("--config", "stdio")));
  assert.deepEqual(Object.keys(config), ["mcpServers"]);
  assert.deepEqual(Object.keys(config.mcpServers), [name]);
  const standard = config.mcpServers[name];
  assert.deepEqual(Object.keys(standard).sort(), ["args", "command", "env"]);
  assert.equal(standard.command, process.execPath);
  assert.deepEqual(standard.args, [entry]);
  assert.equal(standard.env.EGO_BROWSER_BIN, doctor.browser);
  const client = new Client({ name: "check-installed-package", version });
  const fixture = await startFixture();
  const space = "Ego release " + basename(work).slice(-6) + " " + format;
  try {
    await client.connect(new StdioClientTransport({ ...standard, cwd: work }));
    assert.equal(client.getServerVersion().name, name);
    assert.equal(client.getServerVersion().version, version);
    assert.equal((await client.listTools()).tools.length, 18);
    async function call(tool, args = {}) {
      const result = await client.callTool({ name: tool, arguments: { space, ...args } });
      assert.ok(!result.isError, result.content[0]?.text);
      return result.structuredContent;
    }
    const page = await call("ego_open", { url: fixture.url });
    assert.match(page.snapshot, /验收页/);
    const data = await call("ego_form", { fields: { "#query": "分发验收" }, submit: "#submit", extract: ".done" });
    assert.equal(data.data.rows[0].text, "1 / 分发验收 / 甲");
    assert.equal((await call("ego_finish")).finished, true);
    console.log("PASS", format, version, "doctor, default stdio configuration, 18 tools, live Ego Lite form");
  } catch (error) {
    console.error("Check test space if it was created:", space);
    throw error;
  } finally {
    fixture.close();
    await client.close();
  }
}

try {
  const zip = verified(base + "-portable.zip");
  if (win) execFileSync("tar.exe", ["-xf", zip], flags);
  else execFileSync("unzip", ["-q", zip], flags);
  if (win) {
    const text = execFileSync("cmd.exe", ["/d", "/c", "configure.cmd", "--no-pause"], { ...flags, cwd: join(work, base) });
    const block = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    assert.deepEqual(Object.keys(block), ["mcpServers"]);
    assert.equal(block.mcpServers[name].args[0], join(work, base, "dist", "server.js"));
  }
  await verifyServer(join(work, base), "zip");

  const prefix = join(work, "npm prefix");
  execFileSync(process.execPath, [process.env.npm_execpath, "install", "--global", "--prefix", prefix,
    "--cache", join(work, "empty-cache"), "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
    verified(base + ".tgz")], flags);
  const installed = win ? join(prefix, "node_modules", name) : join(prefix, "lib", "node_modules", name);
  const output = win ? execFileSync("cmd.exe", ["/d", "/c", name + ".cmd", "--version"], { ...flags, cwd: prefix })
    : execFileSync(join(prefix, "bin", name), ["--version"], flags);
  assert.equal(output.trim(), version);
  await verifyServer(installed, "tgz");
} finally {
  const actual = realpathSync(work);
  if (dirname(actual) !== temp || !/^ego-mcp-安装 [a-z0-9]{6}$/i.test(basename(actual))) {
    throw new Error("Refusing to remove an unexpected test directory");
  }
  rmSync(actual, { recursive: true, force: true, maxRetries: 3 });
}
