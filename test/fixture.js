import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { pathToFileURL } from "node:url";

const html = `<!DOCTYPE html><html lang="zh"><meta charset="utf-8">
<title>Ego Browser MCP 验收页</title>
<style>body{margin:30px;font:20px sans-serif}input,button,select{font:inherit;margin:6px}li{margin:8px}</style>
<h1>Ego Browser MCP 验收页</h1>
<label>内容<input id="query" autocomplete="off"></label>
<select aria-label="分类" id="kind"><option>甲</option><option>乙</option></select>
<button id="submit">确认</button>
<p role="status" id="status">等待输入</p>
<ul><li><a href="/first">第一个链接</a></li><li><a href="/second">第二个链接</a></li></ul>
<button id="dialog">打开对话框</button>
<a id="popup" href="/popup" target="_blank">打开新标签</a>
<p><input type="file" id="file"><button id="chooser">选择本地文件</button>
<a id="download" href="/sample.txt" download="示例文件.txt">下载样本</a></p>
<p id="fileResult" role="status">还没有文件</p>
<div id="editor" contenteditable="true">编辑区</div>
<table><tr><th>名称</th><th>数量</th></tr><tr><td>测试</td><td>2</td></tr></table>
<iframe title="局部" srcdoc="<button>内部按钮</button>"></iframe>
<button id="pointer">测试点击</button><span id="drag" draggable="true">拖动</span>
<span id="drop" style="display:inline-block;padding:10px;margin-left:60px">放置</span>
<a id="slow" href="/slow.txt" download="slow.txt">临时取消测试</a>
<script>
window.counts = { clicked: 0, dragged: 0 };
document.querySelector("#pointer").onclick = () => window.counts.clicked++;
document.querySelector("#drag").ondragstart = e => { window.counts.dragged++; e.dataTransfer.setData("text/plain", "local"); };
document.querySelector("#drop").ondragover = e => e.preventDefault();
document.querySelector("#drop").ondrop = e => e.preventDefault();
let count = 0;
function selected(e) {
  const file = e.target.files[0];
  document.querySelector('#fileResult').textContent = file ? file.name + ':' + file.size : 'empty';
}
document.querySelector('#file').onchange = selected;
document.querySelector('#chooser').onclick = () => {
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.multiple = true;
  picker.onchange = selected;
  picker.click();
};
const output = document.querySelector('#status');
document.querySelector('#submit').onclick = () => {
  output.className = 'done';
  output.textContent = (++count) + ' / ' + document.querySelector('#query').value + ' / ' + document.querySelector('#kind').value;
};
document.querySelector('#dialog').onclick = () => {
  output.textContent = confirm('本机对话框测试') ? '已接受' : '已取消';
};
</script></html>`;

function flowPage(n, dynamic) {
  const next = dynamic ? '<button id="next">下一页</button>' :
    n < 4 ? `<a id="next" href="/flow/${n + 1}">下一页</a>` : "";
  return `<!doctype html><meta charset="UTF-8"><title>本机分页测试</title>
    <h1>第 <span id="number">${n}</span> 页</h1>
    <p id="state"></p>
    <button id="read">查看</button><button id="skip">跳过</button>
    <p id="result"></p>${next}
    <script>
      const el = id => document.getElementById(id);
      function show(page) {
        el('state').textContent = page === 1 || page === 4 ? '待处理' : '已处理';
        el('result').textContent = '';
        el('number').textContent = page;
      }
      show(${n});
      for (const id of ['read','skip']) el(id).onclick = e => {
        el('result').textContent += el('number').textContent + '/' + e.target.textContent;
      };
      if (${dynamic}) el('next').onclick = () => {
        const page = Number(el('number').textContent) + 1;
        el('next').disabled = true;
        // Simulate a delayed render that keeps the same document and URL.
        setTimeout(() => { show(page); el('next').disabled = page === 4; }, 180);
      };
    </script>`;
}

export async function startFixture() {
  const audit = { code: randomUUID().slice(0, 12), peak: 0, active: 0, visits: [] };
  const server = createServer((req, res) => {
    if (req.url === "/inventory.json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: { items: [{ id: 1, enabled: true }, { id: 2, enabled: false }] } }));
      return;
    }
    if (req.url === "/catalog") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      const items = [[1, 349, 1], [2, 520, 2], [3, 129, 0], [1, 349, 1]];
      res.end('<!doctype html><meta charset="utf-8"><h1>本机目录</h1>' + items.map(([n, price, stock]) =>
        `<div class="item"><a href="/goods/${n}">商品 ${n}</a>
          <b class="price">￥${price}</b><i class="stock">${stock}</i></div>`).join("") +
        '<button id="choose">双击选择文件</button><p id="selected">无</p>' +
        `<script>document.querySelector('#choose').ondblclick = () => {
          const input = document.createElement('input');
          input.type = 'file';
          input.onchange = () => document.querySelector('#selected').textContent = input.files[0].name;
          input.click();
        };</script>`);
      return;
    }
    if (/^\/(goods|batch)\/[1-3]$/.test(req.url)) {
      const path = req.url, n = path.at(-1);
      audit.visits.push(path);
      audit.peak = Math.max(audit.peak, ++audit.active);
      const firstFailure = path === "/batch/2" && audit.visits.filter(v => v === path).length === 1;
      res.on("finish", () => audit.active--);
      // Overlap is measured on the server. The browser waits on navigation or DOM state.
      setTimeout(() => {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        const details = path.startsWith("/goods/") ? "" : Array.from({ length: 120 }, (_, i) =>
          `<div class="row" data-id="${n}-${i}">${"值".repeat(firstFailure && i === 0 ? 2100 : 165)}</div>`).join("");
        res.end(`<!doctype html><meta charset="utf-8"><h1>商品 ${n}</h1><b id="sku"></b>${details}
          <script>document.querySelector('#sku').textContent = '${audit.code}-${n}';</script>`);
      }, 300);
      return;
    }
    if (req.url === "/slow.txt") {
      res.writeHead(200, { "Content-Type": "text/plain", "Content-Disposition": "attachment; filename=slow.txt" });
      res.write("Local test");
      const timer = setTimeout(() => res.end(" end"), 3000);
      res.on("close", () => clearTimeout(timer));
      return;
    }
    if (req.url === "/sample.txt") {
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": "attachment; filename=sample.txt" });
      res.end("测试文件 🚀");
      return;
    }
    if (req.url === "/echo") {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", chunk => { body += chunk; });
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ method: req.method, body, type: req.headers["content-type"] }));
      });
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    if (/^\/flow\/[1-4]$/.test(req.url)) res.end(flowPage(Number(req.url.at(-1)), false));
    else if (req.url === "/flow/async") res.end(flowPage(1, true));
    else if (req.url === "/popup") res.end("<title>测试弹窗</title><h1>测试弹窗</h1>");
    else if (req.url === "/long") res.end("<title>长页面</title><p>" + "中文🚀".repeat(15000) + "</p>");
    else res.end(html);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/";
  return { url, audit, close: () => { server.close(); server.closeAllConnections(); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = await startFixture();
  console.log(site.url);
  const stop = () => { site.close(); process.stdin.pause(); };
  process.stdin.once("data", stop);
  setTimeout(stop, 5 * 60_000).unref();
}
