// One live localhost fixture; alternate first/second order to reduce warm-up bias.
// Only the old Windows Skill baseline writes .mjs files. Each file runs once.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startFixture } from "./fixture.js";

const exec = promisify(execFile);
const site = await startFixture();
const root = await mkdtemp(join(tmpdir(), "ego-skill-baseline-"));
const id = randomUUID().slice(0, 8);
const space = "bench-" + id;
const count = 5;
const bin = process.env.EGO_BROWSER_BIN || "ego-browser";
const client = new Client({ name: "ego-compare", version: "1" });
const transport = new StdioClientTransport({ command: process.execPath,
  args: [fileURLToPath(new URL("../dist/server.js", import.meta.url))], env: { EGO_BROWSER_BIN: bin },
});
let files = 0;
const prefix = 'const page = (await useTaskSpace("' + space + '")).page("p1");\n';
const cases = [
  {
    task: "form",
    source: prefix + [
      'await page.fill("#query", "中文🚀");',
      'await page.selectOption("#kind", "乙");',
      'await page.click("#submit");',
      'await page.waitForSelector(".done");',
      'console.log(JSON.stringify(await page.evaluate(() => document.querySelector(".done").innerText)));',
    ].join("\n"),
    tool: "ego_form",
    args: { fields: { "#query": "中文🚀", "#kind": { select: "乙" } }, submit: "#submit", extract: ".done" },
    pick: r => r.data.rows[0].text,
    validate: v => assert.match(v, /^\d+ \/ 中文🚀 \/ 乙$/),
  },
  {
    task: "links",
    source: prefix + 'console.log(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll("a[href]")].map(a => ({title:a.innerText,url:a.href})))));',
    tool: "ego_extract",
    args: { kind: "links" },
    pick: r => r.data.rows,
    validate: v => assert.deepEqual(v, [
      { title: "第一个链接", url: site.url + "first" }, { title: "第二个链接", url: site.url + "second" },
      { title: "打开新标签", url: site.url + "popup" }, { title: "下载样本", url: site.url + "sample.txt" },
      { title: "临时取消测试", url: site.url + "slow.txt" },
    ]),
  },
  {
    task: "post",
    source: prefix + 'console.log(JSON.stringify((await page.fetch("/echo", {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:"中文🚀"})})).body));',
    tool: "ego_fetch",
    args: { url: "/echo", json: { text: "中文🚀" } },
    pick: r => r.response.body,
    validate: v => assert.deepEqual(JSON.parse(v), { method: "POST", type: "application/json", body: '{"text":"中文🚀"}' }),
  },
];

async function oldSkill(source) {
  const path = join(root, "round-" + (++files) + ".mjs");
  await writeFile(path, source, { flag: "wx" });
  const url = pathToFileURL(path).href.replaceAll("'", "%27");
  const r = await exec(bin, ["nodejs", "-e", "await import('" + url + "')"], { windowsHide: true, timeout: 55000 });
  const line = (r.stdout + r.stderr).split(/\r?\n/).find(l => l.startsWith('"') || l.startsWith("[{"));
  if (!line) throw new Error("Missing baseline JSON");
  return JSON.parse(line);
}
async function mcp(name, args) {
  const reply = await client.callTool({ name, arguments: { space, ...args } });
  if (reply.isError) throw new Error(reply.content[0].text);
  return reply.structuredContent;
}

function median(ms) {
  const sorted = [...ms].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor(ms.length / 2)]);
}

try {
  const start = performance.now();
  await client.connect(transport);
  await client.listTools();
  const startupMs = Math.round(performance.now() - start);
  console.log("Benchmark", space, "MCP cold start and discovery", startupMs, "ms");
  const page = await mcp("ego_open", { url: site.url });
  assert.match(page.snapshot, /验收页/);
  const results = [];
  for (const c of cases) {
    const time = { skill: [], mcp: [] };
    for (let i = 0; i < count; i++) {
      for (const method of (i % 2 ? ["mcp", "skill"] : ["skill", "mcp"])) {
        const now = performance.now();
        const value = method === "mcp" ? c.pick(await mcp(c.tool, c.args)) : await oldSkill(c.source);
        time[method].push(Math.round(performance.now() - now));
        c.validate(value);
      }
    }
    const payload = JSON.stringify({ server: "ego-lite", tool: c.tool, arguments: { space, ...c.args } });
    results.push({ task: c.task, skillBytes: Buffer.byteLength(c.source), mcpBytes: Buffer.byteLength(payload),
      skillMedianMs: median(time.skill), mcpMedianMs: median(time.mcp), time });
  }
  await mcp("ego_finish", { keep: [] });
  console.log(JSON.stringify({ count, files, startupMs, results }, null, 2));
} finally {
  await client.close();
  site.close();
  for (let n = 1; n <= files; n++) await unlink(join(root, "round-" + n + ".mjs"));
  await rmdir(root);
}
