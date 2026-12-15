import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { withFiles } from "./files.js";
import { recipes } from "./recipes.js";
import { performActions, pageExpression, setPermission, triggerEvent } from "./actions.js";
import { runSteps } from "./flow.js";
import { debugRound, transfer, pageFetch } from "./advanced.js";
import { extractRows, readBatch } from "./extract.js";
import { createBindings } from "./bindings.js";
import { matchesCondition } from "./conditions.js";
import { readPages } from "./pages.js";
import { createRecordWriter, type Checkpoint } from "./records.js";
import { lostControl, type RoundResult } from "./ego.js";
import { runRound } from "./round.js";
import { missingGlobals, recovery } from "./compatibility.js";
import type { Command } from "./tools.js";

const maxOutput = 2 * 1024 * 1024;
const library = { performActions, runSteps, pageExpression, setPermission, triggerEvent, extractRows, readBatch,
  createBindings, matchesCondition, readPages, createRecordWriter, lostControl, debugRound, transfer, pageFetch };
// Use explicit names so helpers that call one another work in the CLI module.
const sourceCode = Object.entries(library).map(([name, fn]) => "const " + name + " = " + fn.toString() + ";").join("\n");
const uncertain = "The round may have had effects. Check the same space before retrying.";

export function makeScript(command: Command, marker: string, stagingPath?: string, checkpoint?: Checkpoint): string {
  // Only our fixed runner is code. Even untrusted selectors and page expressions
  // cross the Node boundary as data, never as CLI arguments or template code.
  if (command.tool === "ego_help") return "help(" + JSON.stringify(command.topic) + ");\n";
  const data = JSON.stringify(JSON.stringify(command));
  if (Buffer.byteLength(data) > 512 * 1024) throw new Error("Batch too large. Split the actions.");
  // A leading "await (...)" can be parsed as a call to a variable named
  // await in the Windows CLI. A named call forces top-level await parsing.
  return `${sourceCode}\nconst executeRound = ${runRound.toString()};
const missing = ${missingGlobals};
const answer = missing.length ? {
    ok: false, stage: "compatibility", code: "EGO_INCOMPATIBLE_RUNTIME",
    message: "Missing Ego Lite APIs: " + missing.join(", "), next: ${JSON.stringify(recovery)}
} : await executeRound(JSON.parse(${data}),
    { profiles: () => profiles(), createTaskSpace, useTaskSpace, listTaskSpaces, takeOverTaskSpace, claimTaskSpace },
    ${JSON.stringify(stagingPath)}, ${JSON.stringify(checkpoint)});
console.log(${JSON.stringify(marker)} + JSON.stringify(answer));
`;
}

export function parseOutput(marker: string, stdout: string, stderr: string, code: number | null): RoundResult {
  // Windows Ego Lite currently writes console.log to stderr, including the
  // trailing human-readable space summary. Never relay those streams to MCP.
  for (const stream of [stdout, stderr]) {
    const line = stream.split(/\r?\n/).find(s => s.startsWith(marker));
    if (line) {
      try {
        const result: RoundResult = JSON.parse(line.slice(marker.length));
        if (typeof result.ok === "boolean") {
          if (code !== 0 && result.ok) return { ...result, ok: false, message: `Ego Lite exited ${code}. ${uncertain}` };
          return result;
        }
      } catch { /* Report a framing error without leaking unrelated data. */ }
    }
  }
  if (/bootstrap|failed to connect to ego/i.test(stderr + stdout)) {
    throw new Error("Cannot connect to Ego Lite. Check that Ego Lite is running and the MCP host can reach ego_cli bootstrap.");
  }
  throw new Error(`No complete Ego Lite result (exit ${code}). Check 'ego-browser skill' and CLI compatibility. ${uncertain}`);
}

function execute(command: Command, signal: AbortSignal, stagingPath?: string, checkpoint?: Checkpoint): Promise<RoundResult> {
  signal.throwIfAborted();
  const marker = `EGO_MCP_${randomUUID()}:`;
  const source = makeScript(command, marker, stagingPath, checkpoint);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.EGO_BROWSER_BIN || "ego-browser", ["nodejs"], {
      shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    });
    let failure: Error | undefined;
    let size = 0;
    const stdout: Buffer[] = [], stderr: Buffer[] = [];
    function stop(reason: string) {
      failure ??= new Error(`${reason} ${uncertain}`);
      child.kill();
    }
    const cancel = () => stop("Ego Lite call cancelled.");
    signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => stop("Ego Lite round exceeded 55 seconds."), 55000);
    function collect(buffers: Buffer[]) {
      return (chunk: Buffer) => {
        if (failure) return;
        size += chunk.length;
        if (size > maxOutput) return stop("Ego Lite output too large. Reduce the result size.");
        buffers.push(chunk);
      };
    }
    child.stdout.on("data", collect(stdout));
    child.stderr.on("data", collect(stderr));
    child.once("error", (err: NodeJS.ErrnoException) => {
      failure ??= new Error(`Cannot run ego-browser (${err.code}). Check EGO_BROWSER_BIN and host permissions.`);
    });
    // Early CLI exits can close stdin before the full script is written.
    child.stdin.on("error", () => {});
    child.once("close", code => {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      if (failure) return reject(failure);
      try {
        if (command.tool === "ego_help" && code === 0) {
          const help = Buffer.concat([...stdout, ...stderr]).toString().trim();
          resolve({ ok: !!help, topic: command.topic, help: help.slice(0, 24000) });
          return;
        }
        resolve(parseOutput(marker, Buffer.concat(stdout).toString(), Buffer.concat(stderr).toString(), code));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(source, "utf8");
  });
}

export type Reply = { result: RoundResult; png?: string };

export async function invoke(command: Command, signal: AbortSignal): Promise<Reply> {
  if (command.tool === "ego_help" && (command.topic === "data" || command.topic === "export")) {
    return { result: { ok: true, topic: command.topic, ...recipes[command.topic] } };
  }
  if (command.tool === "ego_help" && command.topic === "flow") {
    return { result: { ok: true, topic: "flow", examples: [
      { ego_act: { space: "列表", steps: [
        { op: "if", condition: { selector: "#status", text: "待处理", exact: true },
          then: [{ op: "click", target: "#read" }], else: [{ op: "click", target: "#skip" }] },
      ] } },
      { ego_act: { space: "列表", snapshot: false, steps: [{
        op: "repeatUntil", maxIterations: 10, timeout: 30000,
        steps: [
          { op: "if", condition: { text: "请先登录" }, then: [{ op: "break" }] },
          { op: "collect", extract: { selector: ".result", limit: 20 } },
        ],
        until: { selector: "#next", state: "unavailable" },
        advance: [{ op: "click", target: "#next", label: "Open next result page" }],
      }] } },
    ], note: "Use observed CSS selectors. Run steps on the current page, test until, then advance. " +
      "For same-URL updates set progressSelector to a stable page number element. " +
      "Read collected[].data.rows and loops[].stop. On errors inspect partial data and the current page before retrying." } };
  }
  if (command.tool === "ego_help" && !command.topic) {
    return { result: { ok: true, examples: [
      { ego_open: { space: "目录", url: "https://example.org/" } },
      { ego_form: { space: "目录", fields: { "@12": "键盘", "@13": { select: "中文" } }, submit: "@15", extract: "#results" } },
      { ego_extract: { space: "目录", kind: "links" } },
      { ego_act: { space: "目录", steps: [{ op: "popup", target: "@17" }] } },
      { ego_help: { topic: "flow" } },
      { ego_help: { topic: "data" } },
      { ego_help: { topic: "export" } },
      { ego_download: { space: "目录", page: "p2", target: "@22", saveAs: "report.pdf" } },
      { ego_finish: { space: "目录", keep: [] } },
    ], note: "Use the actual refs in the latest snapshot. Topics: flow for pagination, data for references, conditions and tabs, export for readPages and files. Native topics include page.click." } };
  }
  return withFiles(command, (path, checkpoint) => execute(command, signal, path, checkpoint));
}
