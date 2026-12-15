import { constants } from "node:fs";
import { copyFile, lstat, mkdir, mkdtemp, open, readFile, rmdir, unlink } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, win32 } from "node:path";
import { randomUUID } from "node:crypto";
import type { Command } from "./tools.js";
import type { RoundResult } from "./ego.js";
import type { Reply } from "./bridge.js";
import type { Checkpoint } from "./records.js";
import { withRecordExport } from "./export.js";

function validateLocal(path: string) {
  if (!path.trim() || /[\x00-\x1f]/.test(path) || /^[\\/]{2}/.test(path)) throw new Error("Expected a local file path");
  if (process.platform === "win32") {
    const rest = path.replace(/^[A-Za-z]:[\\/]/, "");
    if (/[:*?"<>|]/.test(rest) || /^[\\/]/.test(path) ||
        rest.split(/[\\/]/).some(p => /^(con|nul|aux|prn|com\d|lpt\d)(\.|$)|[. ]$/i.test(p))) {
      throw new Error("Invalid Windows file path");
    }
  }
}

export async function checkUploads(files: string[]) {
  for (const path of files) {
    validateLocal(path);
    if (!isAbsolute(path) || !(await lstat(path)).isFile()) throw new Error("Upload requires absolute paths to regular files");
  }
}

export async function outputPath(name: string) {
  validateLocal(name);
  if (!isAbsolute(name) && (/[\\/]/.test(name) || name === "." || name === "..")) {
    throw new Error("Use an absolute output path or a simple filename");
  }
  const root = process.env.EGO_OUTPUT_DIR || join(homedir(), "Downloads", "EgoLite");
  const path = resolve(root, name);
  try {
    await lstat(path);
    throw new Error("Destination already exists. Choose another name: " + path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await mkdir(dirname(path), { recursive: true });
  return path;
}

function suggestedName(value: unknown) {
  const name = win32.basename(basename(String(value ?? ""))).replace(/[^\p{L}\p{N}._ -]/gu, "_")
    .slice(-140).replace(/[. ]+$/g, "");
  return randomUUID().slice(0, 8) + "-" + (name || "download.bin");
}

// Stage browser writes in a private directory. Only publish completed files;
// COPYFILE_EXCL also protects a destination created while the browser was busy.
export async function withFiles(cmd: Command, execute: (path?: string, checkpoint?: Checkpoint) => Promise<RoundResult>): Promise<Reply> {
  if (cmd.tool === "ego_upload") await checkUploads(cmd.files);
  if ((cmd.tool === "ego_extract" || cmd.tool === "ego_act") && cmd.saveAs) {
    return withRecordExport(cmd, await outputPath(cmd.saveAs), execute);
  }
  const screenshot = cmd.tool === "ego_screenshot";
  const download = cmd.tool === "ego_download" && (!cmd.mode || cmd.mode === "save");
  const saveAs = "saveAs" in cmd ? cmd.saveAs : undefined;
  if (!screenshot && !download && !saveAs) return { result: await execute() };
  let destination = saveAs ? await outputPath(saveAs) : undefined;
  const dir = await mkdtemp(join(tmpdir(), "ego-browser-mcp-"));
  const path = join(dir, screenshot ? "page.png" : "transfer.bin");
  let result: RoundResult | undefined;
  try {
    result = await execute(path);
    if (!result.ok || result.paused) return { result };
    const file = await lstat(path);
    if (!file.isFile()) throw new Error("Expected a regular file");
    if (screenshot) {
      const handle = await open(path, "r");
      try {
        const header = Buffer.alloc(8);
        await handle.read(header, 0, 8, 0);
        if (!header.equals(Buffer.from("89504e470d0a1a0a", "hex"))) throw new Error("Expected a PNG file");
      } finally {
        await handle.close();
      }
    }
    if (download && !destination) destination = await outputPath(suggestedName(result.suggestedFilename));
    if (destination) {
      await copyFile(path, destination, constants.COPYFILE_EXCL);
      result.savedAs = destination;
      result.bytes = file.size;
    }
    if (!screenshot) return { result };
    if (file.size > 8 * 1024 * 1024) {
      if (!destination) throw new Error("Screenshot over 8 MiB. Request a smaller clip or set saveAs.");
      return { result: { ...result, inline: false } };
    }
    const png = await readFile(path);
    return { result, png: png.toString("base64") };
  } catch (error) {
    if (!result) throw error;
    return { result: { ...result, ok: false, stage: "save", message: String(error),
      next: "The browser operation completed. Check the destination before retrying." } };
  } finally {
    await unlink(path).catch(() => {});
    await rmdir(dir).catch(() => {});
  }
}
