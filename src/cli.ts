import { accessSync, constants, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

const serverPath = fileURLToPath(new URL("./server.js", import.meta.url));
const help = `ego-lite-mcp                 Start the MCP server over stdio
ego-lite-mcp --doctor        Check Node.js and the local Ego Lite runtime
ego-lite-mcp --config mux    Print mcp-mux edit_server arguments
ego-lite-mcp --config stdio  Print a standard mcpServers entry
ego-lite-mcp --version       Print package version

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

export function clientConfig(format: "mux" | "stdio", bin: string) {
  const entry = { command: process.execPath, args: [serverPath], env: { EGO_BROWSER_BIN: bin } };
  return format === "mux" ? { action: "add", name: "ego-lite", ...entry, connect_timeout: 20 }
    : { mcpServers: { "ego-lite": entry } };
}

function doctor(bin: string, version: string) {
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
  const probe = run(["nodejs"], 'if (typeof useTaskSpace === "function" && typeof createTaskSpace === "function") console.log("EGO_MCP_READY");');
  if (!probe.includes("EGO_MCP_READY")) throw new Error("Ego Lite TaskSpace API check failed.");
  return { ok: true, version, node: process.version, browser: bin, guide: guide.split(/\r?\n/).find(s => s.includes("usage guide v")) };
}

export function runCli(args: string[], version: string) {
  try {
    const [flag, format] = args;
    if (flag === "--help" || flag === "-h") return console.log(help);
    if (flag === "--version" || flag === "-v") return console.log(version);
    if (Number(process.versions.node.split(".")[0]) < 22) throw new Error("Node.js 22 or later is required.");
    if (flag === "--doctor" && args.length === 1) {
      return console.log(JSON.stringify(doctor(findBrowser(), version), null, 2));
    }
    if (flag === "--config" && args.length === 2 && (format === "mux" || format === "stdio")) {
      return console.log(JSON.stringify(clientConfig(format, findBrowser()), null, 2));
    }
    throw new Error("Invalid arguments. Run ego-lite-mcp --help for usage.");
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}
