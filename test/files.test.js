import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, readdir, rmdir, unlink, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { withFiles, checkUploads, outputPath } from "../dist/files.js";

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), "ego-mcp-unit-"));
  t.after(async () => {
    for (const f of await readdir(dir)) await unlink(join(dir, f));
    await rmdir(dir);
  });
  return dir;
}

test("reject an existing destination before any browser click and never overwrite a racing writer", async t => {
  const dir = await folder(t);
  const saveAs = join(dir, "example.bin");
  const cmd = { tool: "ego_download", target: "#file", saveAs };
  let clicks = 0;
  const { result } = await withFiles(cmd, async path => {
    clicks++;
    await writeFile(path, "response");
    await writeFile(saveAs, "user");
    return { ok: true };
  });
  assert.equal(result.ok, false);
  assert.equal(result.stage, "save");
  await assert.rejects(withFiles(cmd, async () => { clicks++; }), /already exists/);
  assert.equal(clicks, 1);
  assert.equal(await readFile(saveAs, "utf8"), "user");
});

test("download suggestions cannot escape the output directory or collide with an existing file", async t => {
  const dir = await folder(t);
  const prev = process.env.EGO_OUTPUT_DIR;
  process.env.EGO_OUTPUT_DIR = dir;
  t.after(() => {
    if (prev === undefined) delete process.env.EGO_OUTPUT_DIR;
    else process.env.EGO_OUTPUT_DIR = prev;
  });
  let scratch;
  const { result } = await withFiles({ tool: "ego_download" }, async path => {
    scratch = path;
    await writeFile(path, "中文");
    return { ok: true, suggestedFilename: "../dir/..\\escaped.txt" };
  });
  assert.equal(result.ok, true);
  assert.equal(dirname(result.savedAs), dir);
  assert.match(result.savedAs, /-escaped.txt$/);
  assert.equal(result.bytes, 6);
  await assert.rejects(stat(scratch), { code: "ENOENT" });
});

test("failed transfers, invalid PNGs and paused dialogs leave no destination or scratch file", async t => {
  const dir = await folder(t);
  for (const outcome of [{ ok: true }, { ok: false }, { ok: true, paused: "dialog" }]) {
    let scratch;
    const { result } = await withFiles({ tool: "ego_screenshot", saveAs: join(dir, "bad.png") }, async path => {
      scratch = path;
      await writeFile(path, "not an image");
      return outcome;
    });
    assert.ok(!result.ok || result.paused);
    await assert.rejects(stat(scratch), { code: "ENOENT" });
    assert.deepEqual(await readdir(dir), []);
  }
});

test("only regular absolute upload paths and local output filenames are accepted", async t => {
  const dir = await folder(t);
  const file = join(dir, "input.txt");
  await writeFile(file, "demo");
  await checkUploads([file]);
  await assert.rejects(checkUploads([dir]), /regular files/);
  await assert.rejects(checkUploads(["relative.txt"]));
  for (const name of ["../escape", "a/b", "//server/share", "bad\0name"]) await assert.rejects(outputPath(name));
});
