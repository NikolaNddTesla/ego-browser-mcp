import { createRequire } from "node:module";

const pkg = createRequire(import.meta.url)("../package.json");
export const packageName: string = pkg.name;
export const version: string = pkg.version;
const skillVersion: string = pkg.egoBrowserSkillVersion;
export const entrySkill = {
  name: "ego-browser",
  version: skillVersion,
  source: `https://github.com/citrolabs/ego-lite/blob/v${skillVersion}/skills/ego-browser/SKILL.md`,
};
