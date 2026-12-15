import { createRequire } from "node:module";

const pkg = createRequire(import.meta.url)("../package.json");
export const packageName: string = pkg.name;
export const version: string = pkg.version;
export const entrySkill = {
  name: "ego-browser",
  version,
  source: `https://github.com/citrolabs/ego-lite/blob/v${version}/skills/ego-browser/SKILL.md`,
};
