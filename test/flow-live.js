import assert from "node:assert/strict";

// Each case gets one initial snapshot and just one tools/call for all pages.
export async function checkFlow(call, url) {
  for (const mode of ["navigation", "same-url", "break"]) {
    const initial = await call("ego_act", { steps: [
      { op: "goto", url: url + (mode === "navigation" ? "flow/1" : "flow/async") },
    ] });
    for (const text of ["待处理", "查看", "跳过", "下一页"]) assert.ok(initial.snapshot.includes(text));
    const result = await call("ego_act", {
      steps: [{
        op: "repeatUntil", maxIterations: 6, timeout: 25000,
        ...(mode !== "navigation" && { progressSelector: "#number" }),
        steps: [
          { op: "if", condition: { selector: "#state", text: "待处理", exact: true },
            then: [{ op: "click", target: "#read", label: "Read pending test item" }],
            else: [{ op: "click", target: "#skip", label: "Skip processed test item" }] },
          { op: "collect", name: "results", extract: "#result" },
          ...(mode === "break" ? [{ op: "if", condition: { selector: "#number", text: "3" },
            then: [{ op: "break" }] }] : []),
        ],
        until: { selector: "#next", state: "unavailable" },
        advance: [{ op: "click", target: "#next", label: "Open next test page" }],
      }],
      extract: { selector: "#number" },
    });
    const count = mode === "break" ? 3 : 4;
    assert.deepEqual(result.collected.map(e => e.data.rows[0].text), ["1/查看", "2/跳过", "3/跳过", "4/查看"].slice(0, count));
    assert.deepEqual(result.collected.map(e => e.iteration), [1, 2, 3, 4].slice(0, count));
    assert.equal(result.data.rows[0].text, String(count));
    assert.equal(result.loops[0].stop, mode === "break" ? "break" : "until");
    assert.equal(result.loops[0].iterations, count);
    assert.equal(result.completed.filter(op => op === "click").length, count * 2 - 1);
    console.log("PASS one ego_act call", mode, result.collected.map(e => e.data.rows[0].text));
  }
}
