import type { Page, Task, RoundResult } from "./ego.js";
import type { Command } from "./tools.js";
import { performActions, triggerEvent } from "./actions.js";

type Input<T extends Command["tool"]> = Extract<Command, { tool: T }>;

export async function transfer(page: Page, cmd: Input<"ego_upload" | "ego_download">, out: RoundResult, destination?: string) {
  const time = { timeout: cmd.timeout ?? 30000 };
  if (cmd.tool === "ego_upload") {
    let receipt;
    if (cmd.chooser) {
      const event = await triggerEvent(page.waitForFileChooser(time), page, cmd.target, "Choose files for upload", cmd.timeout, cmd.trigger);
      if ("dialog" in event) return Object.assign(out, { paused: "dialog", dialog: event.dialog });
      const chooser = event.value;
      out.multiple = chooser.isMultiple();
      if (!out.multiple && cmd.files.length > 1) throw new Error("The chooser accepts just one file");
      receipt = await chooser.setFiles(cmd.files);
    } else {
      receipt = await page.setInputFiles(cmd.target, cmd.files);
    }
    out.uploaded = cmd.files.length;
    if (receipt?.dialog) Object.assign(out, { paused: "dialog", dialog: receipt.dialog });
    return out;
  }
  const mode = cmd.mode ?? "save";
  if (mode === "save" && !destination) throw new Error("Missing download staging path");
  const event = await triggerEvent(page.waitForEvent("download", time), page, cmd.target, "Start requested download", cmd.timeout, cmd.trigger);
  if ("dialog" in event) return Object.assign(out, { paused: "dialog", dialog: event.dialog });
  const download = event.value;
  out.sourcePage = download.page().label;
  out.url = download.url().slice(0, 2000);
  out.suggestedFilename = download.suggestedFilename();
  if (mode === "cancel") {
    try {
      await download.cancel();
    } catch (error) {
      if (!/Browser\.cancelDownload.*(?:wasn't found|not found|unavailable)/i.test(String(error))) throw error;
      return Object.assign(out, { ok: false, cancelled: false, code: "EGO_CANCEL_UNAVAILABLE", stage: "download.cancel",
        message: "This Ego Lite runtime does not provide Browser.cancelDownload. Cancellation was not confirmed.",
        next: "Do not click again. Check the download in Ego Lite and cancel it there if still active." });
    }
    out.cancelled = true;
    return out;
  }
  const failure = await download.failure();
  if (failure) throw new Error("Download failed: " + failure);
  if (mode === "discard") {
    await download.path(); // the path is only valid until this round ends
    await download.delete();
    out.discarded = true;
    return out;
  }
  await download.saveAs(destination!);
  return out;
}

export async function pageFetch(page: Page, cmd: Input<"ego_fetch">, out: RoundResult, destination?: string) {
  const { tool, space, page: label, url, json, saveAs, ...opts } = cmd;
  const context = await page.url();
  if (!/^https?:\/\//i.test(context) || !/^https?:$/.test(new URL(url, context).protocol)) {
    throw new Error("Web requests require an HTTP(S) page and URL");
  }
  if (json !== undefined) {
    opts.body = JSON.stringify(json);
    opts.method ??= "POST";
    const headers = opts.headers ??= {};
    if (!Object.keys(headers).some(h => h.toLowerCase() === "content-type")) headers["content-type"] = "application/json";
  }
  const response = await page.fetch(url, { ...opts, ...(destination && { saveAs: destination }) });
  const { body, saveAs: internalPath, path, ...metadata } = response;
  out.response = metadata;
  if (typeof body === "string" && !destination) {
    metadata.body = body.slice(0, 50000);
    if (body.length > 50000) metadata.truncated = true;
  } else if (!destination && body !== undefined) metadata.body = body;
  return out;
}

export async function debugRound(task: Task, page: Page, cmd: Input<"ego_cdp">, out: RoundResult) {
  const results: unknown[] = [];
  out.results = results;
  const commands = [...cmd.commands ?? [], ...cmd.after ?? []];
  for (const { method, params } of commands) {
    if (params && "sessionId" in params) throw new Error("Ego already binds the CDP session");
    if (/^Browser\.(?:setPermission|grantPermissions|resetPermissions)$/.test(method)) {
      throw new Error("Set a scoped permission with ego_act permission or ego_open permission");
    }
    if (/^(Browser\.close|Page\.close|Target\.(?:closeTarget|disposeBrowserContext)|Browser\.setDownloadBehavior|Page\.setDownloadBehavior)$/.test(method)) {
      throw new Error("Use the Ego Lite page, space or download tools for this operation");
    }
    if (/^(Network\.(clearBrowserCookies|clearBrowserCache|deleteCookies)|Storage\.clear|DOMStorage\.clear)/.test(method) && !cmd.confirmed) {
      throw new Error("State changes require explicit user approval. Check the skill's clearing-state guide first.");
    }
  }
  async function send(list: typeof commands) {
    for (const { scope, method, params, timeout } of list) {
      out.stage = method;
      let input = params ?? {};
      if (params?.targetId === "$page" || (scope === "task" && method === "Target.getTargetInfo" && !params?.targetId)) {
        const current = (await task.tabs()).find(t => t.label === page.label);
        if (!current?.targetId) throw new Error("The requested page has no active target");
        input = { ...params, targetId: current.targetId };
      }
      const data = await (scope === "task" ? task : page).cdp(method, input, timeout ? { timeout } : {});
      const encoded = JSON.stringify(data ?? null);
      results.push({ method, ...(encoded.length <= 50000 ? { data } : { truncated: true, preview: encoded.slice(0, 8000) }) });
      delete out.stage;
    }
  }
  await send(cmd.commands ?? []);
  if (cmd.trigger) await performActions(page, [cmd.trigger], out, task);
  if (out.paused) return out;
  if (cmd.waitFor) await page.waitForSelector(cmd.waitFor, { state: "visible" });
  await send(cmd.after ?? []);
  if (cmd.events || cmd.eventNames) {
    const all = await page.events();
    const matching = all.filter(e => !cmd.eventNames || cmd.eventNames.includes((e as { method: string }).method));
    const events: unknown[] = [];
    let bytes = 0;
    for (const entry of matching.slice(0, cmd.limit ?? 30)) {
      const data = JSON.stringify(entry);
      bytes += data.length;
      if (bytes > 60000) {
        events.push({ truncated: true, preview: data.slice(0, 1500) });
        break;
      }
      events.push(entry);
    }
    Object.assign(out, { events, matched: matching.length, total: all.length });
  }
  out.next = "Take a fresh snapshot before using refs after CDP.";
  return out;
}
