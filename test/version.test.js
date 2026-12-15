import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { version } from "../dist/mcp.js";
import { entrySkill, packageName } from "../dist/metadata.js";

test("server, lockfile, upstream Skill reference and release links agree", () => {
  const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
  const pkg = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  assert.equal(packageName, "ego-browser-mcp");
  assert.equal(packageName, lock.name);
  assert.equal(packageName, lock.packages[""].name);
  assert.deepEqual(pkg.bin, { [packageName]: "dist/server.js" });
  assert.deepEqual(pkg.bin, lock.packages[""].bin);
  assert.equal(version, pkg.version);
  assert.equal(version, lock.version);
  assert.equal(version, lock.packages[""].version);
  const skillVersion = pkg.egoBrowserSkillVersion;
  assert.match(skillVersion, /^\d+\.\d+\.\d+$/);
  assert.equal(version.replace(/-mcp\.[1-9]\d*$/, ""), skillVersion);
  const source = "https://github.com/citrolabs/ego-lite/blob/v" + skillVersion + "/skills/ego-browser/SKILL.md";
  const readme = read("README.md");
  assert.deepEqual(entrySkill, { name: "ego-browser", version: skillVersion, source });
  assert.ok(readme.includes("npm install -g " + packageName + "@" + version));
  assert.ok(readme.includes("npx -y " + packageName + "@" + version + " --doctor"));
  assert.ok(readme.includes("https://www.npmjs.com/package/" + packageName));
  for (const document of [readme, read("docs/API.md"), read("docs/verification.md")]) {
    assert.ok(document.includes(source), "Upstream reference missing or out of date");
  }
  const base = pkg.name + "-" + version;
  const repo = pkg.repository.url.replace(/^git\+/, "").replace(/\.git$/, "");
  for (const file of [base + ".tgz", base + "-portable.zip", base + "-SHA256SUMS.txt"]) {
    assert.ok(readme.includes(repo + "/releases/download/v" + version + "/" + file), file);
  }
});
