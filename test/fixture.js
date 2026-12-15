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

export async function startFixture() {
  const server = createServer((req, res) => {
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
    if (req.url === "/popup") res.end("<title>测试弹窗</title><h1>测试弹窗</h1>");
    else if (req.url === "/long") res.end("<title>长页面</title><p>" + "中文🚀".repeat(15000) + "</p>");
    else res.end(html);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/";
  return { url, close: () => { server.close(); server.closeAllConnections(); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const site = await startFixture();
  console.log(site.url);
  const stop = () => { site.close(); process.stdin.pause(); };
  process.stdin.once("data", stop);
  setTimeout(stop, 5 * 60_000).unref();
}
