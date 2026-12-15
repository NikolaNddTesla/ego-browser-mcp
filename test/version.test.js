import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { version } from "../dist/mcp.js";

test("server, lockfile, upstream Skill reference and release links agree", () => {
  const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");
  const pkg = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  assert.equal(version, pkg.version);
  assert.equal(version, lock.version);
  assert.equal(version, lock.packages[""].version);
  const source = "https://github.com/citrolabs/ego-lite/blob/v" + version + "/skills/ego-browser/SKILL.md";
  const readme = read("README.md");
  for (const document of [readme, read("docs/API.md"), read("docs/verification.md")]) {
    assert.ok(document.includes(source), "Upstream reference missing or out of date");
  }
  const base = pkg.name + "-" + version;
  const repo = pkg.repository.url.replace(/^git\+/, "").replace(/\.git$/, "");
  for (const file of [base + ".tgz", base + "-portable.zip", "SHA256SUMS.txt"]) {
    assert.ok(readme.includes(repo + "/releases/download/v" + version + "/" + file), file);
  }
});
