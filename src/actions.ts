import { lostControl, type Page, type Receipt, type RoundResult, type Task } from "./ego.js";
import type { Action, Step, Trigger } from "./tools.js";
import { createBindings } from "./bindings.js";
import type { RecordWriter } from "./records.js";
import { runSteps } from "./flow.js";

// Only the web engine receives the expression. Never compile user input in Node.
export function pageExpression(input: { expression: string; arg?: unknown }) {
  if (input.arg === undefined) return input.expression;
  return "(" + input.expression + ")(JSON.parse(" + JSON.stringify(JSON.stringify(input.arg)) + "))";
}

export async function setPermission(page: Page, p: { name: string; setting: string; origin?: string; confirmed?: boolean }, url?: string) {
  if (p.setting === "granted" && !p.confirmed) throw new Error("Grant only after user approval");
  const origin = new URL(p.origin ?? url ?? await page.url()).origin;
  if (!/^https?:\/\//i.test(origin)) throw new Error("Specify the HTTP(S) origin for this permission");
  const info = await page.cdp("Target.getTargetInfo") as { targetInfo: { browserContextId?: string } };
  await page.cdp("Browser.setPermission", {
    permission: { name: p.name }, setting: p.setting, origin, browserContextId: info.targetInfo.browserContextId,
  });
}

// Arm the waiter before the trigger. Attach its rejection handler immediately:
// the click can fail, or return a dialog instead of the expected event.
export async function triggerEvent<T>(wait: Promise<T>, page: Page, target: string, label: string, timeout?: number, trigger?: Trigger) {
  const pending = wait.then(value => ({ value }), error => ({ error }));
  const options = timeout ? { timeout } : {};
  const receipt = trigger?.op === "press" ? await page.press(target, trigger.key, options)
    : await page[trigger?.op ?? "click"](target, { label, ...options });
  if (receipt?.dialog) return { dialog: receipt.dialog } as const;
  const event = await pending;
  if ("error" in event) throw event.error;
  return { value: event.value } as const;
}

export async function performActions(
  start: Page, steps: Step[], out: RoundResult, task: Task, allowedOrigins?: string[], writer?: RecordWriter,
): Promise<Page> {
  const bindings = createBindings(allowedOrigins);
  const openers = new Map<string, string>();
  function requireReleased() {
    if (heldButtons.size || heldKeys.size) throw new Error("Release keys/buttons before moving to another page");
  }
  let page = start;
  const heldKeys = new Set<string>();
  const heldButtons = new Set<string>();
  const popups = new Set<string>();

  async function act(s: Action, budget?: number): Promise<Receipt> {
    const requested = "timeout" in s ? s.timeout : undefined;
    const timeout = budget === undefined ? requested : Math.min(budget, requested ?? budget);
    const time = timeout === undefined ? {} : { timeout };
    const delay = "delay" in s && s.delay !== undefined ? { delay: s.delay } : {};
    const label = ("label" in s && s.label) || "Interact with page element";
    switch (s.op) {
      case "goto": {
        const { op, url, ...options } = s;
        await page.goto(typeof url === "string" ? url : bindings.link(url), { ...options, ...time });
        if (typeof url !== "string") bindings.check(new URL(await page.url()), bindings.source(url.from).base);
        return;
      }
      case "reload": await page.reload({ waitUntil: s.waitUntil ?? "load", ...time }); return;
      case "click": case "dblclick": case "hover": {
        const { op, target, ...options } = s;
        return page[op](target, { ...options, ...time, label });
      }
      case "drag": {
        const { op, target, to, ...options } = s;
        return page.dragAndDrop(target, to, { ...options, ...time, label });
      }
      case "fill": return page.fill(s.target, await bindings.input(s.value, page), { ...time, clearFirst: s.clearFirst ?? true });
      case "select": {
        const value = s.value && typeof s.value === "object" && "from" in s.value ? await bindings.input(s.value, page) : s.value;
        return page.selectOption(s.target, value, time);
      }
      case "focus": return page.focus(s.target, time);
      case "press": return s.target ? page.press(s.target, s.key, { ...delay, ...time }) : page.keyboard.press(s.key, delay);
      case "type": return page.keyboard.type(await bindings.input(s.text, page), delay);
      case "paste": {
        const text = await bindings.input(s.text, page);
        return page.keyboard.paste(s.html === undefined ? text : { text, html: s.html });
      }
      case "insertText": return page.keyboard.insertText(await bindings.input(s.text, page));
      case "keyDown": case "keyUp": {
        const down = s.op === "keyDown";
        const r = await page.keyboard[down ? "down" : "up"](s.key);
        if (down) heldKeys.add(s.key); else heldKeys.delete(s.key);
        return r;
      }
      case "mouseClick": return page.mouse.click(s.x, s.y, {
        label, button: s.button ?? "left", clickCount: s.clickCount ?? 1, ...delay,
      });
      case "mouseMove": return page.mouse.move(s.x, s.y, { label, ...(s.steps && { steps: s.steps }) });
      case "mouseDown": case "mouseUp": {
        const down = s.op === "mouseDown";
        const button = s.button ?? "left";
        const r = await page.mouse[down ? "down" : "up"]({ button, clickCount: s.clickCount ?? 1 });
        if (down) heldButtons.add(button); else heldButtons.delete(button);
        return r;
      }
      case "wheel":
        await page.mouse.move(s.x, s.y, { label });
        return page.mouse.wheel(s.deltaX ?? 0, s.deltaY, { label });
      case "waitForSelector": await page.waitForSelector(s.target, { ...time, state: s.state ?? "visible" }); return;
      case "waitForURL": await page.waitForURL(s.regex ? new RegExp(s.url) : s.url, time); return;
      case "waitForLoadState":
        await page.waitForLoadState(s.state ?? "load", { ...time, ...(s.idleMs && { idleMs: s.idleMs }) }); return;
      case "waitForFunction":
        if (!/^https?:\/\//i.test(await page.url())) throw new Error("Page predicates require HTTP(S)");
        await page.waitForFunction(pageExpression(s), undefined, { ...time, ...(s.polling && { polling: s.polling }) });
        return;
      case "waitForTimeout": await page.waitForTimeout(Math.min(s.ms, budget ?? s.ms)); return;
      case "popup": {
        requireReleased();
        if ((await task.tabs()).filter(t => t.label).length >= 5) throw new Error("Reuse an existing page (five open pages)");
        const event = await triggerEvent(page.waitForEvent("popup", time), page, s.target, s.label ?? "Open linked page", timeout, s.trigger);
        if ("dialog" in event) return { dialog: event.dialog };
        openers.set(event.value.label, page.label);
        page = event.value;
        popups.add(page.label);
        out.page = page.label;
        await page.waitForLoadState("load", time);
        return;
      }
      case "switchPage": {
        requireReleased();
        const next = s.page === "start" ? start.label : s.page === "opener" ? openers.get(page.label) : s.page;
        if (!next || !(await task.tabs()).some(t => t.label === next)) throw new Error("No such open page in this task");
        page = task.page(next);
        out.page = next;
        return;
      }
      case "closePage": {
        requireReleased();
        const label = s.page ?? page.label;
        const parent = openers.get(label);
        const tabs = await task.tabs();
        if (!parent || parent === label || !tabs.some(t => t.label === label && t.openedBy === "agent")) {
          throw new Error("closePage only closes agent popups opened in this batch");
        }
        if (!tabs.some(t => t.label === parent) || [...openers.values()].includes(label)) {
          throw new Error("Keep the opener available and close nested popups first");
        }
        await task.page(label).close();
        openers.delete(label);
        if (page.label === label) {
          page = task.page(parent);
          out.page = parent;
        }
        ((out.closedPages ??= []) as string[]).push(label);
        return;
      }
      case "permission": await setPermission(page, s.permission); return;
      case "acceptDialog":
        if (!await page.acceptDialog(s.text)) throw new Error("No dialog to accept");
        return;
      case "dismissDialog":
        if (!await page.dismissDialog()) throw new Error("No dialog to dismiss");
        return;
    }
  }

  let controlLost = false;
  try {
    await runSteps(steps, () => page, act, out, popups, task, bindings, requireReleased, writer);
  } catch (error) {
    controlLost = lostControl(error);
    throw error;
  } finally {
    if (popups.size) out.popups = [...popups];
    if (!controlLost && !out.paused) {
      for (const button of heldButtons) await page.mouse.up({ button }).catch(() => { out.checkInput = true; });
      for (const key of [...heldKeys].reverse()) await page.keyboard.up(key).catch(() => { out.checkInput = true; });
    }
  }
  return page;
}
