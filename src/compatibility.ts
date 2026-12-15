import { readFileSync } from "node:fs";
import { entrySkill, packageName, version } from "./metadata.js";

// Check globals before referencing them. Earlier Ego builds only had taskSpace().
const globals = ["createTaskSpace", "useTaskSpace", "listTaskSpaces", "claimTaskSpace", "takeOverTaskSpace", "profiles"];
export const missingGlobals = "[" + globals.map(name =>
  `typeof ${name} !== "function" && "${name}"`).join(", ") + "].filter(Boolean)";
export const recovery = `Update Ego Lite, restart it, then run ${packageName} --doctor. Check EGO_BROWSER_BIN if needed.`;

export function listedApis(help: string) {
  return help.split(/\r?\n/).filter(line => /^(?:[a-z]\w*|[A-Z]\w*(?:\.\w+)+)$/.test(line));
}

export function checkRuntime(guide: string, probe: string) {
  const header = guide.split(/\r?\n/).find(line => line.includes("usage guide v"));
  const guideVersion = header?.match(/usage guide v([\d.]+)/)?.[1];
  const functions = probe.match(/^EGO_MCP_MISSING:([\w,]*)\r?$/m);
  if (!functions) throw new Error("Ego Lite API check did not complete. " + recovery);
  // Use the same API inventory as check:api. New, extra methods are harmless.
  const doc = readFileSync(new URL("../docs/API.md", import.meta.url), "utf8");
  const expected = [...doc.matchAll(/^\| `([\w.]+)` \| `ego_\w+` \|/gm)].map(row => row[1]!);
  if (!expected.length) throw new Error("Missing Ego API inventory. Reinstall " + packageName + ".");
  const actual = new Set(listedApis(probe));
  const missing = new Set(functions[1]!.split(",").filter(Boolean));
  for (const name of expected) if (!actual.has(name)) missing.add(name);
  if (missing.size) {
    throw new Error(`${packageName}@${version} (ego-browser entry Skill v${entrySkill.version}), local guide ${guideVersion ?? "unknown"}. ` +
      `Missing Ego Lite APIs: ${[...missing].join(", ")}. ${recovery}`);
  }
  return { name: packageName, version, entrySkill, guide: header, guideVersion, matchedApis: expected.length };
}
