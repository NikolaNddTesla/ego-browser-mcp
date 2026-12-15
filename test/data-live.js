import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The fixture owns every URL, file and control. No submitted data leaves localhost.
export async function checkData(call, request, site) {
  const { url, audit } = site;
  const act = (steps, options = {}) => call("ego_act", { steps, snapshot: false, ...options });
  const catalog = await call("ego_act", { steps: [{ op: "goto", url: url + "catalog" }] });
  assert.match(catalog.snapshot, /商品 1/);
  assert.match(catalog.snapshot, /双击选择文件/);
  const list = { op: "collect", name: "products", storeOnly: true, extract: { selector: ".item", fields: [
    { name: "url", selector: "a", attribute: "href" }, { name: "price", selector: ".price" },
    { name: "stock", selector: ".stock" },
  ] } };
  const dir = await mkdtemp(join(tmpdir(), "ego-data-"));
  try {
    const trigger = join(dir, "示例.txt");
    await writeFile(trigger, "local chooser test", { flag: "wx" });
    const selected = await call("ego_upload", {
      target: "#choose", chooser: true, trigger: { op: "dblclick" }, files: [trigger], timeout: 6000, extract: "#selected",
    });
    assert.equal(selected.data.rows[0].text, "示例.txt");
    const items = await act([list, {
      op: "forEach", from: "products", uniqueBy: "url", steps: [
        { op: "if", condition: { all: [
          { from: "item", field: "price", compare: "lt", value: 500 },
          { from: "item", field: "stock", compare: "gt", value: 0 },
        ] }, then: [
          { op: "goto", url: { from: "item", field: "url" } },
          { op: "collect", name: "code", extract: "#sku", storeOnly: true },
          { op: "goto", url },
          { op: "fill", target: "#query", value: { from: "code", field: "text" } },
          { op: "click", target: "#submit", label: "Echo local code" },
          { op: "collect", extract: "#status" },
        ] },
      ],
    }]);
    assert.equal(items.loops[0].duplicates, 1);
    assert.deepEqual(items.branches.map(b => b.branch), ["then", "skipped", "skipped"]);
    assert.equal(items.collected.length, 1);
    assert.ok(items.collected[0].data.rows[0].text.includes(audit.code + "-1"));
    console.log("PASS one call: deduplicate, filter price and inventory, carry a random SKU into a new document");
    const before = await call("ego_snapshot", { scope: "full_page" });
    const frame = "@" + before.snapshot.match(/iframe[^\n]*?\[ref=(\d+)/)[1];
    const framed = await act([{
      op: "if", condition: { all: [
        { frame: "iframe", selector: "button", text: "内部按钮" }, { root: frame, text: "内部按钮" },
      ] }, then: [
        { op: "collect", extract: { frame: "iframe", selector: "button" } },
        { op: "collect", extract: { root: frame } },
      ],
    }]);
    assert.equal(framed.branches[0].branch, "then");
    assert.equal(framed.collected[0].data.rows[0].text, "内部按钮");
    assert.match(framed.collected[1].data.rows[0].text, /内部按钮/);
    const popup = await act([
      { op: "popup", target: "#popup", trigger: { op: "press", key: "Enter" }, timeout: 6000 },
      { op: "collect", extract: "h1" }, { op: "closePage" }, { op: "switchPage", page: "start" },
      { op: "collect", extract: "h1" },
    ]);
    assert.equal(popup.page, "p1");
    assert.equal(popup.tabs.length, 1);
    assert.deepEqual(popup.collected.map(c => c.data.rows[0].text), ["测试弹窗", "Ego Browser MCP 验收页"]);
    assert.equal((await call("ego_download", {
      target: "#download", mode: "discard", trigger: { op: "press", key: "Enter" }, timeout: 6000,
    })).discarded, true);
    console.log("PASS iframe, subtree, dual trigger types and returning to opener");
    const fromApi = await act([
      { op: "fetch", url: "/inventory.json", path: ["data", "items"], name: "stock", storeOnly: true },
      { op: "forEach", from: "stock", as: "record", steps: [{ op: "if",
        condition: { from: "record", field: "enabled", compare: "eq", value: true },
        then: [{ op: "collect", extract: "h1" }] }] },
    ]);
    assert.equal(fromApi.collected.length, 1);
    assert.equal(fromApi.loops[0].iterations, 2);
    audit.peak = 0;
    const details = await act([{ op: "goto", url: url + "catalog" }, list,
      { op: "readPages", from: "products", extract: "#sku", concurrency: 3 },
    ]);
    assert.equal(details.tabs.length, 1);
    assert.equal(details.reads[0].duplicates, 1);
    assert.deepEqual(details.collected.map(c => c.data.rows[0].text), [1, 2, 3].map(n => audit.code + "-" + n));
    assert.ok(audit.peak > 1);
    console.log("PASS parallel rendering, peak requests", audit.peak);
    const saveAs = join(dir, "详情.jsonl");
    const args = { saveAs, uniqueBy: "id", steps: [{
      op: "readPages", urls: [1, 2, 3].map(n => url + "batch/" + n), concurrency: 3,
      extract: { selector: ".row", fields: [{ name: "id", attribute: "data-id" }, { name: "value" }] },
    }] };
    const first = await request("ego_act", args);
    assert.equal(first.isError, true);
    const partial = first.structuredContent;
    assert.match(partial.message, /truncated/);
    assert.equal(partial.pagesSaved, 2);
    assert.ok(partial.resume);
    const remaining = await call("ego_tabs");
    assert.deepEqual(remaining.tabs.map(t => [t.label, t.openedBy]), [["p1", "agent"]]);
    assert.equal(remaining.tabs[0].url, url + "catalog");
    const result = await call("ego_act", { ...args, resume: partial.resume });
    assert.equal(result.rowsWritten, 360);
    const records = (await readFile(saveAs, "utf8")).trim().split("\n").map(line => JSON.parse(line));
    assert.deepEqual(records.map(row => row.id), Array.from({ length: 360 }, (_, i) => (1 + Math.floor(i / 120)) + "-" + (i % 120)));
    assert.ok(records.every(row => row.value.length === 165));
    assert.deepEqual(audit.visits.filter(v => v.startsWith("/batch/")).sort(), ["/batch/1", "/batch/2", "/batch/2", "/batch/3"]);
    const csv = await call("ego_extract", { ...list.extract, saveAs: join(dir, "目录.csv"), uniqueBy: "url" });
    assert.equal(csv.rowsWritten, 3);
    assert.equal(csv.duplicates, 1);
    assert.match(await readFile(csv.savedAs, "utf8"), /^\uFEFF"url","price","stock"/);
    console.log("PASS CSV + JSONL", result.rowsWritten, "rows", result.bytes, "bytes, resumed only page 2");
  } finally {
    for (const name of await readdir(dir)) await unlink(join(dir, name));
    await rmdir(dir);
  }
}
