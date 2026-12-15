import { constants } from "node:fs";
import { copyFile, lstat, mkdir, open, readFile, rmdir, truncate, unlink, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Command } from "./tools.js";
import type { RoundResult } from "./ego.js";
import type { Checkpoint, JournalEntry } from "./records.js";
import type { Row } from "./extract.js";

type ExportCommand = Extract<Command, { tool: "ego_act" | "ego_extract" }>;
function fingerprint(cmd: ExportCommand, destination: string) {
  // Clients may reorder object keys between requests. Bind the token to the
  // resolved destination, original space, URLs, ordered fields and options.
  const job = JSON.stringify({ ...cmd, resume: undefined, saveAs: destination }, (_, obj) =>
    obj && typeof obj === "object" && !Array.isArray(obj)
      ? Object.fromEntries(Object.keys(obj).sort().map(key => [key, obj[key]])) : obj);
  return createHash("sha256").update(job).digest("hex");
}

async function journal(path: string, recover: boolean) {
  const file = await lstat(path);
  if (!file.isFile() || file.size > 32 * 1024 * 1024) throw new Error("Invalid or oversized export journal");
  const raw = await readFile(path);
  const bytes = raw.lastIndexOf(10) + 1;
  // Never accept a half-written batch after an interrupted CLI.
  if (bytes !== raw.length) {
    if (!recover) throw new Error("Incomplete export batch");
    await truncate(path, bytes);
  }
  const entries: JournalEntry[] = [];
  for (const line of raw.toString("utf8", 0, bytes).split("\n")) {
    if (!line) continue;
    const entry: JournalEntry = JSON.parse(line);
    if (!Array.isArray(entry.rows) || entry.rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
      throw new Error("Invalid export rows");
    }
    entries.push(entry);
  }
  return { entries, bytes };
}

function csvCell(value: unknown) {
  const text = value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  // Quote separators/newlines and prevent spreadsheet formula evaluation,
  // including headers from remote JSON and whitespace-prefixed formulas.
  const escaped = typeof value === "string" && /^(?:[\t\r\n]|\s*[=+\-@＝＋－＠])/.test(text) ? "'" + text : text;
  return '"' + escaped.replaceAll('"', '""') + '"';
}

async function render(path: string, entries: JournalEntry[], csv: boolean, uniqueBy?: string) {
  const rows: Row[] = [];
  const columns = new Set<string>();
  const seen = new Set<unknown>();
  let duplicates = 0;
  for (const entry of entries) {
    for (const row of entry.rows) {
      if (uniqueBy) {
        const key = Object.hasOwn(row, uniqueBy) ? row[uniqueBy] : null;
        if (key == null || typeof key === "object" || String(key).trim() === "") throw new Error("Missing export key: " + uniqueBy);
        if (seen.has(key)) { duplicates++; continue; }
        seen.add(key);
      }
      if (csv) {
        for (const key of Object.keys(row)) columns.add(key);
        if (columns.size > 256) throw new Error("More than 256 columns. Export JSONL or choose fewer fields.");
      }
      rows.push(row);
      if (rows.length > 100000) throw new Error("More than 100000 export rows. Split the work into smaller files.");
    }
  }
  const keys = [...columns];
  const file = await open(path, "wx", 0o600);
  let bytes = 0;
  try {
    let pending = csv && keys.length ? "\uFEFF" + keys.map(csvCell).join(",") + "\r\n" : "";
    async function flush() {
      bytes += Buffer.byteLength(pending);
      if (bytes > 64 * 1024 * 1024) throw new Error("Export exceeds 64 MiB. Use a smaller selection.");
      await file.writeFile(pending);
      pending = "";
    }
    for (const row of rows) {
      pending += csv ? keys.map(k => csvCell(Object.hasOwn(row, k) ? row[k] : null)).join(",") + "\r\n" : JSON.stringify(row) + "\n";
      if (pending.length > 65536) await flush();
    }
    await flush();
  } finally {
    await file.close();
  }
  return { bytes, rowsWritten: rows.length, duplicates };
}

// Checkpoints are only issued for a single explicit list of read-only URLs.
// Nothing here can replay a click, submit a form, or append to a user file.
export async function withRecordExport(
  cmd: ExportCommand, destination: string, execute: (file: string, checkpoint?: Checkpoint) => Promise<RoundResult>,
) {
  const detail = cmd.tool === "ego_act" && cmd.steps.length === 1 ? cmd.steps[0] : undefined;
  const resumable = detail?.op === "readPages" && !!detail.urls;
  const resume = cmd.tool === "ego_act" && cmd.resume;
  if (resume && (!resumable || !/^[a-f0-9-]{36}$/i.test(resume))) throw new Error("Invalid checkpoint request");
  const id = resume || randomUUID();
  const dir = join(tmpdir(), "ego-browser-rows-" + id);
  const log = join(dir, "data.jsonl"), job = join(dir, "job"), lock = join(dir, "busy");
  const stage = join(dir, "output-" + randomUUID());
  const signature = fingerprint(cmd, destination);
  if (resume) {
    if (!(await lstat(dir)).isDirectory() || !(await lstat(job)).isFile() || (await readFile(job, "utf8")) !== signature) {
      throw new Error("Checkpoint requires the original task, URLs, settings and output name");
    }
  } else {
    await mkdir(dir, { mode: 0o700 });
  }
  await mkdir(lock);
  let keep = !!resume;
  let result: RoundResult | undefined;
  try {
    let checkpoint: Checkpoint | undefined;
    if (resume) {
      const { entries, bytes } = await journal(log, true);
      const spaceId = entries[0]?.spaceId;
      const done = entries.map(e => e.index!);
      if (spaceId === undefined || entries.some(e => e.spaceId !== spaceId || !Number.isInteger(e.index)) ||
          new Set(done).size !== done.length) throw new Error("Invalid checkpoint data");
      checkpoint = { spaceId, done, bytes };
    } else {
      await writeFile(job, signature, { flag: "wx", mode: 0o600 });
      await writeFile(log, "", { flag: "wx", mode: 0o600 });
    }
    try {
      result = await execute(log, checkpoint);
    } catch (error) {
      result = { ok: false, stage: "export", message: String(error) };
    }
    const { entries } = await journal(log, !result.ok);
    if (!result.ok || result.paused) {
      if (resumable && entries.length) {
        keep = true;
        result.resume = id;
        result.pagesSaved = entries.length;
        result.resumeHint = "Inspect the error and current ownership first. Retry only this exact readPages export with resume to skip completed URLs.";
      }
      return { result };
    }
    if (resumable) entries.sort((a, b) => a.index! - b.index!);
    const info = await render(stage, entries, /\.csv$/i.test(destination), cmd.uniqueBy);
    await copyFile(stage, destination, constants.COPYFILE_EXCL);
    keep = false;
    return { result: { ...result, ...info, savedAs: destination } };
  } catch (error) {
    if (!result) throw error;
    return { result: { ...result, ok: false, stage: "save", message: String(error),
      next: "Inspect the page and destination before retrying. Prior actions were not rolled back." } };
  } finally {
    await unlink(stage).catch(() => {});
    if (!keep) {
      await unlink(log).catch(() => {});
      await unlink(job).catch(() => {});
    }
    await rmdir(lock).catch(() => {});
    if (!keep) await rmdir(dir).catch(() => {});
  }
}
