// Offline MCP recipes. Keep real example arguments in sync with the stdio
// schemas. Native help topics still go directly to the installed browser.
export const recipes = {
  data: {
    examples: [
      { ego_act: { space: "目录", snapshot: false, steps: [
        { op: "collect", name: "products", storeOnly: true, extract: { selector: ".item", fields: [
          { name: "url", selector: "a", attribute: "href" },
          { name: "price", selector: ".price" }, { name: "stock", selector: ".stock" },
        ] } },
        { op: "forEach", from: "products", uniqueBy: "url", steps: [
          { op: "if", condition: { all: [
            { from: "item", field: "price", compare: "lt", value: 500 },
            { from: "item", field: "stock", compare: "gt", value: 0 },
          ] }, then: [
            { op: "goto", url: { from: "item", field: "url" } },
            { op: "collect", name: "details", extract: "#sku", include: { url: { from: "item", field: "url" } } },
          ] },
        ] },
      ] } },
      { ego_act: { space: "目录", steps: [
        { op: "collect", name: "code", extract: "#sku", storeOnly: true },
        { op: "goto", url: "https://example.org/search" },
        { op: "fill", target: "#query", value: { from: "code", field: "text" } },
      ] } },
      { ego_act: { space: "目录", steps: [
        { op: "if", condition: { frame: "iframe#products", selector: ".price", compare: "lt", value: 500 },
          then: [{ op: "collect", extract: { frame: "iframe#products", selector: ".item" } }] },
      ] } },
      { ego_act: { space: "目录", steps: [
        { op: "fetch", name: "items", url: "/inventory.json", path: ["data", "items"], storeOnly: true },
        { op: "forEach", from: "items", as: "row", steps: [
          { op: "fill", target: "#code", value: { from: "row", field: "id" } },
        ] },
      ] } },
      { ego_act: { space: "目录", steps: [
        { op: "popup", target: "#details", trigger: { op: "press", key: "Enter" } },
        { op: "collect", extract: "h1" }, { op: "closePage" },
      ] } },
    ],
    note: "Names refer to the latest batch in this call. References use from, field and optional zero-based row. " +
      "storeOnly keeps intermediate rows out of results and exports. Use allowedOrigins for approved cross-origin destinations. " +
      "Use frame for same-origin iframe CSS or root for native subtree text. closePage returns to the popup opener. " +
      "Use topic export for parallel reads and files.",
  },
  export: {
    examples: [
      { ego_extract: { space: "目录", kind: "links", uniqueBy: "url", saveAs: "links.csv" } },
      { ego_act: { space: "目录", saveAs: "details.jsonl", steps: [{
        op: "readPages", urls: ["https://example.org/a", "https://example.org/b"],
        concurrency: 2, extract: "h1",
      }] } },
      { ego_act: { space: "目录", saveAs: "prices.csv", steps: [
        { op: "collect", name: "items", storeOnly: true, extract: { kind: "links", selector: ".item a", limit: 50 } },
        { op: "readPages", from: "items", field: "url", extract: ".price" },
      ] } },
    ],
    note: "Use only observed, authorized URLs. readPages loads up to 50 distinct URLs with 1–4 temporary tabs, " +
      "returns sourceUrl per row and keeps the original tab. saveAs exports all non-storeOnly batches to a new file. " +
      "Check savedAs, rowsWritten and duplicates. For a failed single readPages export with explicit urls, " +
      "inspect current ownership, then copy the returned resume token to the same request to skip completed URLs.",
  },
};
