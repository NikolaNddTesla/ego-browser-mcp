import { readFileSync } from "node:fs";

const doc = readFileSync(new URL("../docs/API.md", import.meta.url), "utf8");
export const mapping = [...doc.matchAll(/^\| `([\w.]+)` \| `(ego_\w+)` \| (.+?) \| (实机|模拟|原生受限) \|/gm)]
  .map(([, api, tool, usage, level]) => ({ api, tool, usage, level }));
