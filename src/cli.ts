import { accessSync, constants, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkRuntime, missingGlobals } from "./compatibility.js";
import { entrySkill, packageName, version } from "./metadata.js";

const serverPath = fileURLToPath(new URL("./server.js", import.meta.url));
const help = `${packageName} v${version} targets the official ego-browser entry Skill v${entrySkill.version}.
The browser's usage guide is versioned separately.

${packageName}                 Start the MCP server over stdio
${packageName} --doctor        Check local Ego Lite API compatibility
${packageName} --config        Print mcpServers JSON for a local stdio client
${packageName} --config stdio  Same as --config
${packageName} --version       Print package version

Set EGO_BROWSER_BIN to the full path to ego-browser if it is not on PATH.
These commands do not change MCP client settings.`;

export function findBrowser(env = process.env, home = homedir()) {
  const executable = process.platform === "win32" ? "ego-browser.exe" : "ego-browser";
  const explicit = env.EGO_BROWSER_BIN;
  const dirs = (env.PATH ?? "").split(delimiter).map(p => p.replace(/^"|"$/g, "")).filter(isAbsolute);
  dirs.push(join(home, ".local", "share", "ego", "active_version_dir"), join(home, ".local", "bin"));
  const candidates = explicit ? [explicit] : dirs.map(dir => join(dir, executable));
  for (const path of candidates) {
    if (!isAbsolute(path)) continue;
    try {
      accessSync(path, constants.X_OK);
      // Preserve Ego's active_version_dir link, which follows browser upgrades.
      if (statSync(path).isFile()) return path;
    } catch { /* Try the next installation location. */ }
  }
  throw new Error(explicit ? "EGO_BROWSER_BIN must point to the absolute path of an executable ego-browser."
    : "Cannot find ego-browser. Finish Ego Lite onboarding, reopen the terminal or set EGO_BROWSER_BIN.");
}

export function clientConfig(bin: string) {
  const entry = { command: process.execPath, args: [serverPath], env: { EGO_BROWSER_BIN: bin } };
  return { mcpServers: { [packageName]: entry } };
}

function doctor(bin: string) {
  const run = (args: string[], input = "") => {
    const r = spawnSync(bin, args, { encoding: "utf8", input, timeout: 15000, windowsHide: true, shell: false });
    if (r.error || r.status !== 0) {
      throw new Error("Ego Lite check failed (" + (r.error?.message ?? "exit " + r.status) +
        "). Start Ego Lite and check that it is reachable from this desktop session.");
    }
    return r.stdout + "\n" + r.stderr;
  };
  const guide = run(["skill"]);
  if (!guide.includes("[ego-browser:skill] end of guide")) throw new Error("Unsupported Ego Lite skill output.");
  const probe = run(["nodejs"], `console.log("EGO_MCP_MISSING:" + ${missingGlobals}.join(","));\nhelp();`);
  return { ok: true, ...checkRuntime(guide, probe), node: process.version, browser: bin };
}

export function runCli(args: string[]) {
  try {
    const [flag, format = "stdio"] = args;
    if (flag === "--help" || flag === "-h") return console.log(help);
    if (flag === "--version" || flag === "-v") return console.log(version);
    if (Number(process.versions.node.split(".")[0]) < 22) throw new Error("Node.js 22 or later is required.");
    if (flag === "--doctor" && args.length === 1) {
      return console.log(JSON.stringify(doctor(findBrowser()), null, 2));
    }
    if (flag === "--config" && args.length <= 2 && format === "stdio") {
      return console.log(JSON.stringify(clientConfig(findBrowser()), null, 2));
    }
    throw new Error(`Invalid arguments. Run ${packageName} --help for usage.`);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
