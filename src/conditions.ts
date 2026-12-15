import type { Page } from "./ego.js";
import type { Bindings } from "./bindings.js";
import type { Condition } from "./tools.js";

// Evaluate only the necessary leaves. A failed frame lookup must never be
// interpreted as a missing element (particularly for "unavailable" or "not").
export async function matchesCondition(
  c: Condition, page: Page, bindings: Bindings, budget: () => unknown,
): Promise<boolean> {
  budget();
  if ("not" in c) return !await matchesCondition(c.not, page, bindings, budget);
  if ("all" in c) {
    for (const part of c.all) if (!await matchesCondition(part, page, bindings, budget)) return false;
    return true;
  }
  if ("any" in c) {
    for (const part of c.any) if (await matchesCondition(part, page, bindings, budget)) return true;
    return false;
  }
  if ("from" in c) return bindings.compare(bindings.get(c).value, c);
  if ("root" in c) {
    const view = await page.snapshot({ scope: "subtree", root: c.root });
    return view.replace(/\s+/g, " ").includes(c.text.replace(/\s+/g, " "));
  }
  const result = await page.evaluate(test => {
    let doc = document;
    if (test.frame) {
      const frames = document.querySelectorAll(test.frame);
      const inner = frames.length === 1 && (frames[0] as HTMLIFrameElement).contentDocument;
      if (!inner) throw new Error("Expected one accessible same-origin iframe. For cross-origin text use root with a native snapshot ref.");
      doc = inner;
    }
    const nodes = doc.querySelectorAll(test.selector ?? "body");
    const clean = (s: string) => s.replace(/\s+/g, " ").trim();
    if ("compare" in test) {
      if (nodes.length > 1) throw new Error("A comparison requires one matching element");
      const el = nodes[0] as HTMLElement | undefined;
      if (!el) return null;
      const value = test.attribute ? el.getAttribute(test.attribute) : el.innerText ?? el.textContent;
      if (value && value.length > 8192) throw new Error("Choose a shorter value to compare");
      return value === null ? null : clean(value);
    }
    const { state = "visible", text, exact } = test;
    const wanted = text && clean(text);
    const negative = state === "hidden" || state === "detached" || state === "unavailable";
    for (const el of nodes) {
      if (wanted) {
        const value = clean((el as HTMLElement).innerText ?? el.textContent ?? "");
        if (exact ? wanted !== value : !value.includes(wanted)) continue;
      }
      if (state === "attached" || state === "detached") return !negative;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.visibility === "collapse" ||
          !Array.from(el.getClientRects()).some(r => r.width > 0 && r.height > 0)) continue;
      if (state === "visible" || state === "hidden") return !negative;
      const disabled = el.matches(":disabled") || !!el.closest('[aria-disabled="true"],[inert]');
      if (state === "disabled" ? disabled : !disabled) return !negative;
    }
    return negative;
  }, c);
  if ("compare" in c) return result !== null && bindings.compare(result, c);
  if (typeof result !== "boolean") throw new Error("Expected a boolean result from the page condition");
  return result;
}
