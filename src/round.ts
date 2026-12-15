import type { Command, Step } from "./tools.js";
import type { Ego, RoundResult, Task } from "./ego.js";

import { pageExpression, performActions, setPermission } from "./actions.js";
import { debugRound, transfer, pageFetch } from "./advanced.js";
import { extractRows, readBatch } from "./extract.js";
import { createRecordWriter, type Checkpoint } from "./records.js";

// This complete function is sent to ego-browser nodejs through stdin. Keep it
// self-contained: its only runtime dependencies are the injected Ego APIs.
export async function runRound(cmd: Command, api: Ego, stagingPath?: string, checkpoint?: Checkpoint): Promise<RoundResult> {
  const result: RoundResult = { ok: true };
  let stage = cmd.tool as string;
  const shorten = (s: string, max: number) => s.length > max ? s.slice(0, max) + "…" : s;

  async function tabs(task: Task) {
    return (await task.tabs()).map(({ label, title, url, openedBy, active }) => ({
      label, title: shorten(title, 250), url: shorten(url, 1200), openedBy, active,
    }));
  }

  try {
    if (cmd.tool === "ego_help") throw new Error("Help is handled directly by the host");
    if (cmd.tool === "ego_profiles") return { ok: true, profiles: await api.profiles() };
    if (cmd.tool === "ego_spaces") {
      return { ok: true, spaces: (await api.listTaskSpaces()).map(({ id, name, ownership }) => ({ id, name, ownership })) };
    }
    result.space = cmd.space;
    stage = "useTaskSpace";
    let task: Task;
    if (cmd.tool === "ego_open") {
      stage = "createTaskSpace";
      task = await api.createTaskSpace(cmd.space, cmd.profileId ? { profileId: cmd.profileId } : {});
      result.created = true;
    } else if (cmd.tool === "ego_control" && cmd.action !== "handOff") {
      if (!cmd.confirmed) throw new Error("User confirmation required");
      stage = cmd.action;
      task = cmd.action === "claim" ? await api.claimTaskSpace(cmd.space) : await api.takeOverTaskSpace(cmd.space);
      result.userPage = task.userPage()?.label;
    } else {
      task = await api.useTaskSpace(cmd.space);
    }
    result.spaceId = task.spaceId;
    result.ownership = task.ownership;
    if (cmd.space !== task.name) result.spaceName = task.name;
    stage = cmd.tool;
    if (cmd.tool === "ego_finish") {
      await task.finish({ keep: cmd.keep ?? [] });
      delete result.ownership;
      return { ...result, finished: true, keep: cmd.keep ?? [] };
    }
    if (cmd.tool === "ego_control") {
      if (cmd.action === "handOff") {
        await task.handOff();
        result.handedOff = true;
        delete result.ownership;
        if (!cmd.waitMs) return { ...result, next: "Stop and wait for the user to confirm before resume." };
        stage = "waitForControl";
        await task.waitForControl({ timeout: cmd.waitMs, ...(cmd.interval && { interval: cmd.interval }) });
        result.controlReturned = true;
      }
      return { ...result, tabs: await tabs(task) };
    }
    if (cmd.tool === "ego_tabs") {
      if (cmd.action === "pages") {
        const pages = (await task.pages()).map(p => ({ label: p.label, openedBy: p.openedBy }));
        return { ...result, pages };
      }
      const before = await tabs(task);
      if (cmd.action === "new") {
        if (before.filter(t => t.label).length >= 5) throw new Error("Reuse an existing page (five open pages)");
        const opened = await task.newPage();
        result.opened = opened.label;
        if (cmd.url) {
          stage = "goto";
          await opened.goto(cmd.url, {});
          stage = "snapshot";
          result.snapshot = (await opened.snapshot()).slice(0, 12000);
        }
      } else if (cmd.action === "close" && cmd.page) {
        const tab = before.find(t => t.label === cmd.page);
        if (!tab || tab.openedBy !== "agent") throw new Error("Can only close an existing agent page");
        await task.page(cmd.page).close();
        result.closed = cmd.page;
      } else {
        return { ...result, tabs: before };
      }
      return { ...result, tabs: await tabs(task) };
    }

    const pageLabel = cmd.tool === "ego_open" ? "p1" : cmd.page ?? "p1";
    result.page = pageLabel;
    let page = task.page(pageLabel);
    if (cmd.tool === "ego_info") {
      // page(label) is lazy. Resolve the tab first, then read its current metadata.
      const info = await page.info();
      const tab = (await task.tabs()).find(t => t.label === pageLabel);
      return { ...result, page: page.label, pageSpaceId: page.spaceId, openedBy: tab?.openedBy ?? page.openedBy,
        targetId: tab?.targetId ?? page.targetId, info, url: await page.url(), title: await page.title() };
    }
    if (cmd.tool === "ego_fetch") return await pageFetch(page, cmd, result, stagingPath);
    if (cmd.tool === "ego_cdp") return await debugRound(task, page, cmd, result);
    if (cmd.tool === "ego_upload" || cmd.tool === "ego_download") {
      await transfer(page, cmd, result, stagingPath);
      if (cmd.tool === "ego_download" || result.paused) return result;
    }
    if (cmd.tool === "ego_screenshot") {
      if (!stagingPath) throw new Error("Missing screenshot destination");
      await page.screenshot({ path: stagingPath, ...(cmd.raw && { raw: true }), ...(cmd.scale && { scale: cmd.scale }), fullPage: cmd.fullPage ?? false, ...(cmd.clip && { clip: cmd.clip }) });
      return result;
    }
    if (cmd.tool === "ego_evaluate") {
      if (!/^https?:\/\//i.test(await page.url())) throw new Error("Evaluate requires an HTTP(S) page");
      const value = await page.evaluate(pageExpression(cmd));
      const json = JSON.stringify(value ?? null);
      if (json.length > 50000) throw new Error("Result over 50000 characters. Return a smaller slice. The expression already ran.");
      return { ...result, value: value ?? null };
    }
    const writer = (cmd.tool === "ego_extract" || cmd.tool === "ego_act") && cmd.saveAs
      ? createRecordWriter(stagingPath!, task.spaceId, checkpoint) : undefined;
    if (cmd.tool === "ego_extract") {
      if (!writer) return { ...result, data: await extractRows(page, cmd) };
      const data = await readBatch(page, cmd, true, () => {});
      await writer.write(data.rows);
      return { ...result, total: data.total, nextOffset: data.nextOffset };
    }
    if (cmd.tool === "ego_open" && cmd.url) {
      if (cmd.permission) {
        stage = "permission";
        await setPermission(page, cmd.permission, cmd.url);
      }
      stage = "goto";
      await page.goto(cmd.url, { waitUntil: cmd.waitUntil ?? "load", ...(cmd.timeout && { timeout: cmd.timeout }),
        ...(cmd.referer && { referer: cmd.referer }) });
      result.navigated = true;
    }
    if (cmd.tool === "ego_act" || cmd.tool === "ego_form") {
      let steps: Step[];
      if (cmd.tool === "ego_form") {
        steps = Object.entries(cmd.fields).map(([target, value]) => typeof value === "string"
          ? { op: "fill", target, value } : { op: "select", target, value: value.select });
        if (cmd.submit) steps.push({ op: "click", target: cmd.submit, label: "Submit completed form" });
      } else steps = cmd.steps;
      page = await performActions(page, steps, result, task, cmd.tool === "ego_act" ? cmd.allowedOrigins : undefined, writer);
      if (result.paused) return result;
    }
    if (cmd.tool !== "ego_snapshot") {
      const waitFor = cmd.waitFor ?? (typeof cmd.extract === "string" ? cmd.extract : undefined);
      if (waitFor) {
        stage = "waitFor";
        await page.waitForSelector(waitFor, { state: "visible" });
      }
      if (cmd.extract) {
        stage = "extract";
        result.data = await extractRows(page, cmd.extract);
      }
    }
    stage = "tabs";
    result.tabs = await tabs(task);
    const needSnapshot = cmd.tool === "ego_snapshot" ||
      (cmd.snapshot ?? (!writer && !cmd.extract && (cmd.tool !== "ego_open" || !!cmd.url)));
    if (needSnapshot) {
      stage = "snapshot";
      const opts = cmd.tool === "ego_snapshot" ? cmd : undefined;
      const content = await page.snapshot(opts ? {
        scope: opts.scope ?? (opts.root ? "subtree" : "only_within_viewport"),
        ...(opts.root && { root: opts.root }),
        ...(opts.includeStableLocator !== undefined && { includeStableLocator: opts.includeStableLocator }),
        ...(opts.includeActionMarks !== undefined && { includeActionMarks: opts.includeActionMarks }),
      } : {});
      const offset = opts?.offset ?? 0;
      let end = offset + (opts?.maxChars ?? 12000);
      // Avoid cutting an emoji between UTF-16 surrogate halves across pages.
      if (end < content.length && /[\uD800-\uDBFF]/.test(content[end - 1]!)) end--;
      result.snapshot = content.slice(offset, end);
      if (end < content.length) result.nextOffset = end;
    }
    return result;
  } catch (e) {
    const error = e as { code?: string; message?: string };
    return { ...result, ok: false, stage: result.stage ?? stage, code: error?.code,
      message: shorten(String(error?.message ?? e), 1200),
      next: "Stop on user control. Otherwise inspect this space before retrying. Completed steps were not rolled back." };
  }
}
