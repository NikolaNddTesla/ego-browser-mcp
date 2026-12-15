// Run via npm run package. No registry or publication required.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const { name, version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const release = join(root, "release");
mkdirSync(release, { recursive: true });
const output = realpathSync(release);
if (dirname(output) !== realpathSync(root)) throw new Error("Expected release/ inside this checkout");
const stage = mkdtempSync(join(output, ".pack-"));
const base = name + "-" + version;
const bundle = base + ".tgz";
const zip = base + "-portable.zip";
const options = { cwd: stage, windowsHide: true, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 };
try {
  const [manifest] = JSON.parse(execFileSync(process.execPath, [
    process.env.npm_execpath, "pack", "--ignore-scripts", "--offline", "--json", "--pack-destination", stage,
  ], { ...options, cwd: root }));
  if (manifest.filename !== bundle || !manifest.bundled?.includes("zod") ||
      !manifest.bundled.includes("@modelcontextprotocol/sdk")) throw new Error("Runtime dependencies missing");
  const files = manifest.files.map(f => f.path);
  if (files.some(p => /^(src|test|scripts|release|node_modules\/typescript)\//.test(p)) ||
      !files.includes("dist/server.js")) throw new Error("Unexpected package contents");

  execFileSync("tar", ["-xzf", bundle], options);
  const portable = join(stage, base);
  renameSync(join(stage, "package"), portable);
  const launcher = readFileSync(join(root, "scripts/configure.cmd"), "utf8").replace(/\r?\n/g, "\r\n");
  writeFileSync(join(portable, "configure.cmd"), launcher);
  if (process.platform === "win32") execFileSync("tar.exe", ["-a", "-cf", zip, base], options);
  else execFileSync("zip", ["-qr", zip, base], options);
  const sums = [];
  for (const file of [bundle, zip]) {
    const data = readFileSync(join(stage, file));
    const sha = createHash("sha256").update(data).digest("hex");
    writeFileSync(join(output, file), data);
    sums.push(sha + "  " + file);
    console.log(file, data.length, "bytes");
  }
  writeFileSync(join(output, "SHA256SUMS.txt"), sums.join("\n") + "\n");
} finally {
  const actual = realpathSync(stage);
  if (dirname(actual) !== output || !/^\.pack-[a-z0-9]{6}$/i.test(basename(actual))) {
    throw new Error("Refusing to remove an unexpected staging directory");
  }
  rmSync(actual, { recursive: true, force: true, maxRetries: 3 });
}
