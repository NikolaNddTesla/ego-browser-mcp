import type { Row } from "./extract.js";
import type { SpaceId } from "./ego.js";

export type JournalEntry = { spaceId: SpaceId; index?: number; rows: Row[] };
export type Checkpoint = { spaceId: SpaceId; done: number[]; bytes: number };
export type RecordWriter = ReturnType<typeof createRecordWriter>;

// Executed by the embedded CLI. The host alone chooses the scratch file. One
// complete line commits a page, including an empty page, before the next one.
export function createRecordWriter(file: string, spaceId: SpaceId, checkpoint?: Checkpoint) {
  if (checkpoint && checkpoint.spaceId !== spaceId) throw new Error("This checkpoint belongs to a different task space");
  const done = new Set(checkpoint?.done);
  let bytes = checkpoint?.bytes ?? 0;
  async function write(rows: Row[], index?: number) {
    const entry: JournalEntry = { spaceId, index, rows };
    const line = JSON.stringify(entry) + "\n";
    bytes += Buffer.byteLength(line, "utf8");
    if (bytes > 32 * 1024 * 1024) throw new Error("Export exceeds 32 MiB. Split the work into smaller files.");
    const { appendFile } = await import("node:fs/promises");
    await appendFile(file, line, "utf8");
  }
  return { done, write };
}
