import type { Page, Receipt, RoundResult } from "./ego.js";
import type { Step } from "./tools.js";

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
export async function triggerEvent<T>(wait: Promise<T>, page: Page, target: string, label: string, timeout?: number) {
  const pending = wait.then(value => ({ value }), error => ({ error }));
  const receipt = await page.click(target, { label, ...(timeout && { timeout }) });
  if (receipt?.dialog) return { dialog: receipt.dialog } as const;
  const event = await pending;
  if ("error" in event) throw event.error;
  return { value: event.value } as const;
}

export async function performActions(start: Page, steps: Step[], out: RoundResult): Promise<Page> {
  let page = start;
  const heldKeys = new Set<string>();
  const heldButtons = new Set<string>();
  const completed: string[] = [];
  const popups = new Set<string>();
  out.completed = completed;

  async function act(s: Step): Promise<Receipt> {
    const time = "timeout" in s && s.timeout !== undefined ? { timeout: s.timeout } : {};
    const delay = "delay" in s && s.delay !== undefined ? { delay: s.delay } : {};
    const label = ("label" in s && s.label) || "Interact with page element";
    switch (s.op) {
      case "goto": {
        const { op, url, ...options } = s;
        await page.goto(url, options);
        return;
      }
      case "reload": await page.reload({ waitUntil: s.waitUntil ?? "load", ...time }); return;
      case "click": case "dblclick": case "hover": {
        const { op, target, ...options } = s;
        return page[op](target, { ...options, label });
      }
      case "drag": {
        const { op, target, to, ...options } = s;
        return page.dragAndDrop(target, to, { ...options, label });
      }
      case "fill": return page.fill(s.target, s.value, { ...time, clearFirst: s.clearFirst ?? true });
      case "select": return page.selectOption(s.target, s.value, time);
      case "focus": return page.focus(s.target, time);
      case "press": return s.target ? page.press(s.target, s.key, { ...delay, ...time }) : page.keyboard.press(s.key, delay);
      case "type": return page.keyboard.type(s.text, delay);
      case "paste": return page.keyboard.paste(s.html === undefined ? s.text : { text: s.text, html: s.html });
      case "insertText": return page.keyboard.insertText(s.text);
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
      case "waitForTimeout": await page.waitForTimeout(s.ms); return;
      case "popup": {
        if (heldButtons.size || heldKeys.size) throw new Error("Release keys/buttons before moving to another page");
        const event = await triggerEvent(page.waitForEvent("popup", time), page, s.target, s.label ?? "Open linked page", s.timeout);
        if ("dialog" in event) return { dialog: event.dialog };
        page = event.value;
        popups.add(page.label);
        out.page = page.label;
        await page.waitForLoadState("load", time);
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
    for (const [i, step] of steps.entries()) {
      out.failedStep = i + 1;
      out.stage = step.op;
      const receipt = await act(step);
      completed.push(step.op);
      delete out.failedStep;
      delete out.stage;
      for (const popup of receipt?.popups ?? []) popups.add(popup.label);
      if (receipt?.dialog) {
        Object.assign(out, { paused: "dialog", dialog: receipt.dialog, remaining: steps.length - completed.length,
          next: "Decide whether to acceptDialog or dismissDialog before further actions." });
        break;
      }
    }
  } catch (error) {
    controlLost = /user.control|taken.over|not.owned|handed.off/i.test(String(error));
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
