# Ego Browser MCP

用 18 个 MCP 工具操作本机 Ego Lite，支持页面快照、表单、数据提取、截图、文件传输和任务空间管理。通过本地 stdio 连接，日常操作直接传 JSON。本项目是第三方 MCP 服务。

## 先选对版本

**官方入口 Skill `2.3.0` 对应 [ego-browser-mcp@2.3.0-mcp.1](https://www.npmjs.com/package/ego-browser-mcp/v/2.3.0-mcp.1)。** MCP 的基础版本与 [Citro Labs 官方 `ego-browser` 入口 Skill](https://github.com/citrolabs/ego-lite/blob/v2.3.0/skills/ego-browser/SKILL.md) 完全一致。后缀 `-mcp.1` 表示同一官方版本下的第 1 次 MCP 修订。选包时请核对[官方 SKILL.md](https://github.com/citrolabs/ego-lite/blob/main/skills/ego-browser/SKILL.md) 文件头的 `metadata.version`。

| 版本来源 | 本次验证的版本 | 用途 |
| --- | --- | --- |
| 官方 `ego-browser` 入口 Skill | 2.3.0 | 按这个版本选 MCP 包 |
| `ego-browser-mcp` | 2.3.0-mcp.1 | npm、便携 ZIP 和离线 TGZ 使用相同版本号 |
| `ego-browser skill` 运行指南 | 2.3.1 | 随浏览器 SDK 更新，版本号可以不同 |
| Ego Lite 浏览器 | 0.6.5.30（Windows） | 实测环境，用 `--doctor` 检查本机接口 |

[官方说明](https://github.com/citrolabs/ego-lite/blob/main/docs/ego-browser-skill-command.md)区分了入口 Skill 和运行指南。MCP 跟随官方入口 Skill 版本发布，发布前核对对应标签。上游发布新版后，请先确认 npm 已有对应版本。需要固定版本时，在包名后写明 `@版本号`，避免 `latest` 随时间变化。

## 安装和接入

先安装 [Node.js](https://nodejs.org/) 22 或更高版本和 [Ego Lite](https://lite.ego.app/)，打开 Ego Lite 并完成首次设置。MCP 使用浏览器自带的 `ego-browser`，无需另外安装 Skill、Git 或 TypeScript。

### 从 npm 安装

**从 2.3.0 升级**　请显式安装下方完整版本号。已固定 `npx` 版本的客户端也要更新 `args` 并重新加载服务。npm 按预发布版本排序带连字符的修订号，旧的版本范围可能不会自动选中这次修订。

```sh
npm install -g ego-browser-mcp@2.3.0-mcp.1
ego-browser-mcp --doctor
ego-browser-mcp --config
```

自检返回 `"ok": true` 后，将最后一条命令生成的 `ego-browser-mcp` 条目合并到客户端的 `mcpServers` 中，保留已有服务。重启客户端，调用 `ego_help` 验证。配置生成器只显示配置，不会自动修改客户端。

也可以先运行 `npx -y ego-browser-mcp@2.3.0-mcp.1 --doctor`。如果客户端支持直接启动 `npx`，且 `ego-browser` 在客户端的 PATH 中，可以使用以下固定版本的配置。

```json
{
  "mcpServers": {
    "ego-browser-mcp": {
      "command": "npx",
      "args": ["-y", "ego-browser-mcp@2.3.0-mcp.1"]
    }
  }
}
```

Windows PowerShell 如限制运行脚本，可使用 `npm.cmd`、`npx.cmd` 和 `ego-browser-mcp.cmd`。如果客户端找不到命令，请使用全局安装后的 `--config` 生成绝对路径配置。

### 如何判断兼容性

`--doctor` 会显示 MCP 的 `version`、官方入口的 `entrySkill.version` 和本机的 `guideVersion`。它在本机检查 6 个入口函数及 73 个原生接口名称，不读取个人网页，也不需要联网查询 GitHub。额外的接口和单独升级的运行指南不会导致误报。通过检查表示所需接口名称齐全，具体操作仍受浏览器和网站限制。

如果提示缺少 `createTaskSpace`、`useTaskSpace` 等接口，请更新并重启 Ego Lite，再运行 `ego-browser-mcp --doctor`。有多个浏览器安装时，检查 `EGO_BROWSER_BIN` 是否指向正确的 `ego-browser` 可执行文件。本机曾使用运行指南 v2.2.1 的浏览器，只有旧的 `taskSpace`，无法执行本版的创建和复用操作。

### Windows 便携 ZIP 和离线 TGZ

[下载 Windows 便携版](https://github.com/NikolaNddTesla/ego-browser-mcp/releases/download/v2.3.0-mcp.1/ego-browser-mcp-2.3.0-mcp.1-portable.zip) · [下载离线 TGZ](https://github.com/NikolaNddTesla/ego-browser-mcp/releases/download/v2.3.0-mcp.1/ego-browser-mcp-2.3.0-mcp.1.tgz) · [SHA-256 校验值](https://github.com/NikolaNddTesla/ego-browser-mcp/releases/download/v2.3.0-mcp.1/ego-browser-mcp-2.3.0-mcp.1-SHA256SUMS.txt) · [发布说明](https://github.com/NikolaNddTesla/ego-browser-mcp/releases/tag/v2.3.0-mcp.1)

两个文件均内含编译后的服务和 npm 运行依赖。请使用同版本的 `ego-browser-mcp-2.3.0-mcp.1-SHA256SUMS.txt` 核对文件，例如在 PowerShell 中运行 `Get-FileHash -Algorithm SHA256 .\ego-browser-mcp-2.3.0-mcp.1-portable.zip`。

**Windows 便携版**请完整解压到固定目录，双击 `configure.cmd`。自检通过后按窗口提示配置客户端。移动解压目录后要重新生成配置。

**离线 TGZ** 请在下载目录执行以下命令。

```sh
npm install --global --offline --ignore-scripts --no-audit --no-fund ./ego-browser-mcp-2.3.0-mcp.1.tgz
ego-browser-mcp --doctor
ego-browser-mcp --config
```

客户端使用表单时，名称填 `ego-browser-mcp`，传输方式选 `stdio`，命令、参数和环境变量按生成的 `command`、`args` 和 `env` 填写。服务入口路径作为单个参数传入。

### 从旧名称迁移

旧包 `ego-lite-mcp` 已从 npm 和 GitHub Releases 下架。之前安装过旧包的用户，请按上面的步骤安装 `ego-browser-mcp`，将客户端的旧条目 `ego-lite` 替换为新生成的 `ego-browser-mcp` 条目。使用 `npx` 的用户请同步修改 `args` 中的包名。确认新服务正常后，可运行 `npm uninstall -g ego-lite-mcp` 清理旧版。

卸载时先移除客户端里的服务条目，再删除自己的便携解压目录或运行 `npm uninstall -g ego-browser-mcp`。无需删除浏览器资料。

## 使用

接入后可以直接对助手说「用 Ego Lite 打开这个网址，提取页面上的标题和链接」。客户端负责启动本地服务和转发工具调用。

## 快速入口

当前版本 **2.3.0-mcp.1** 提供 18 个工具。首次使用可调用 `ego_help` 查看示例，传 `{"topic":"page.click"}` 可以看本机真实 API 签名。

**本次修订新增**　[条件判断与自动翻页](#条件分支和自动翻页)、[跨页传值、按行筛选、并发读详情和文件续跑](docs/workflows.md)。如仍在使用 `2.3.0`，请先升级。调用 `ego_help`，用 `{"topic":"flow"}`、`{"topic":"data"}`、`{"topic":"export"}` 分别查看运行中服务的示例。

| 想做什么 | 工具 | arguments 示例 |
| --- | --- | --- |
| 打开网页并直接拿到链接 | `ego_open` | `{"space":"目录","url":"https://example.org/","extract":{"kind":"links"}}` |
| 提取当前页的一批表格行 | `ego_extract` | `{"space":"目录","kind":"table"}` |
| 填写、提交并读取结果 | `ego_form` | `{"space":"目录","fields":{"@1":"键盘","@2":{"select":"乙"}},"submit":"@3","extract":".done"}` |
| 新窗口打开后继续读取 | `ego_act` | `{"space":"目录","steps":[{"op":"popup","target":"@9"}]}` |
| 下载并返回实际文件位置 | `ego_download` | `{"space":"目录","page":"p2","target":"@7","saveAs":"报告.pdf"}` |

引用和定位器取自实际页面，示例中的编号没有固定含义。`extract` 传 CSS 字符串时，会先等到该元素可见，再提取文本。传对象时按查询条件直接提取，有异步加载时可同时传 `waitFor`。指定提取时默认省略快照，仍需要快照可以传 `snapshot: true`。

[查看 73 项原生接口对照](https://github.com/NikolaNddTesla/ego-browser-mcp/blob/master/docs/API.md) · [实测记录与对比方法](https://github.com/NikolaNddTesla/ego-browser-mcp/blob/master/docs/verification.md) · [原始计时](https://github.com/NikolaNddTesla/ego-browser-mcp/blob/v2.3.0/docs/benchmark.json)

## 一个任务的完整示例

下面的 JSON 对应 MCP `tools/call` 请求中的 `params`。`name` 是工具名，`arguments` 是传给工具的参数。网址、引用和等待条件需要换成实际页面提供的值。

**1. 打开一个新的任务空间**。直接导航初始页 `p1`，读取返回的 `tabs` 和快照。如果不传网址，默认只创建空间，避免自动读取个人新标签页的内容。

```json
{
  "name": "ego_open",
  "arguments": { "space": "查看产品目录", "url": "https://example.org/" }
}
```

**2. 在同一空间操作**。假设快照显示搜索框为 `[ref=12]`、提交按钮为 `[ref=15]`，并且已知结果区域为 `#results`，则可一次完成填写、点击、等待和结果快照。

```json
{
  "name": "ego_act",
  "arguments": {
    "space": "查看产品目录",
    "steps": [
      { "op": "fill", "target": "@12", "value": "无线键盘" },
      { "op": "click", "target": "@15", "label": "提交产品搜索" },
      { "op": "waitForSelector", "target": "#results", "state": "visible", "timeout": 8000 }
    ]
  }
}
```

如果下一步取决于页面内容，读完快照再决定后续操作。页面变化后使用新快照里的引用。也支持 `text=保存`、`loc=role:button[name="保存"]`、CSS、XPath 等 Ego Lite 定位方式。

**3. 提取数据**。外层 `selector` 匹配每一行，字段可以读取当前行或其子元素。省略 `fields` 时默认提取行文本。CSS 提取作用于当前文档，操作 iframe 可以先通过 `ego_snapshot` 的 `root` 取子树。

```json
{
  "name": "ego_extract",
  "arguments": {
    "space": "查看产品目录",
    "selector": "#results article",
    "fields": [
      { "name": "标题", "selector": "h2" },
      { "name": "链接", "selector": "a", "attribute": "href" }
    ],
    "limit": 30
  }
}
```

**4. 目标完成后单独收尾**。默认关闭助手创建的标签页，保留用户的标签页。如果用户需要继续查看结果，指定 `"keep": ["p1"]`。

```json
{
  "name": "ego_finish",
  "arguments": { "space": "查看产品目录", "keep": [] }
}
```

## 18 个工具

除 `ego_spaces`、`ego_profiles`、`ego_help` 外都需要显式指定 `space`。创建时提供唯一名称，后续使用同名或整数 ID。页面操作省略 `page` 时默认使用 `p1`。切换标签页请传目标页的 `page`，例如 `"p2"`。

| 工具 | 用法 |
| --- | --- |
| `ego_open` | 为新目标创建 TaskSpace。可选 `url`、`referer`、`waitUntil`、`timeout`、`profileId`、`permission`、`waitFor`、`extract`、`snapshot`。重名不会自动接管 |
| `ego_spaces` | 列出空间名称、ID、归属。用于找回之前的任务 |
| `ego_tabs` | 默认列出标签页。`action` 可选 `pages`、`new` 或 `close`，新建可同时传 `url`，关闭时必须指定 `page`，只允许关闭助手页 |
| `ego_snapshot` | 默认读取视口。`scope: "full_page"` 读取全页，`root: "@35"` 读取子树或 iframe。默认 12000 字符，可用 `nextOffset` 作为下次的 `offset` |
| `ego_act` | 批量操作当前页，自动返回结果快照，`snapshot: false` 可关闭。换网址用 `goto` 复用当前页。支持条件、循环、字段引用、多标签切换和只读并发 |
| `ego_screenshot` | 返回 MCP 内联 PNG。可传 `fullPage: true` 或 `clip: {x,y,width,height}`，坐标单位为 CSS 像素。支持 `raw`、`scale` 和 `saveAs`。超过 8 MiB 时请保存到文件或缩小范围 |
| `ego_extract` | 快捷模式 `kind` 可选 `links`、`table`、`text`，或通过 CSS 批量取值。`data.rows` 返回记录，`data.nextOffset` 用于翻页，`data.clipped` 标识字段截断。默认 50 行，每个值最多保留 2000 个字符。可用 `saveAs` 导出 CSV 或 JSONL |
| `ego_evaluate` | 在 HTTP(S) 页面内执行表达式，例如 `document.title`。带 `arg` 时 `expression` 需为接收一个 JSON 参数的函数。结果需可序列化为 JSON，限 50000 字符。表达式可能改变网页状态，只用自己编写或审核过的代码 |
| `ego_control` | `action: "handOff"` 交给用户。用户确认后才可 `resume`。接管用户空间用 `claim`。后两者都需要 `confirmed: true`。原生交还控制时可在 handOff 同轮传 `waitMs` |
| `ego_finish` | 任务成功后另起一轮结束。默认 `keep: []`，按需只保留结果页，用户要求全部保留时支持 `"all"` |
| `ego_form` | `fields` 用定位器映射到字符串或 `{"select":"乙"}`。可选 `submit`、`waitFor`、`extract`。一次最多 30 个字段 |
| `ego_info` | 查看当前 URL、标题、页面归属、视口尺寸、滚动位置和对话框状态 |
| `ego_profiles` | 仅在用户指定浏览器资料时查询。将所选 `profileId` 传给新建空间的 `ego_open` |
| `ego_upload` | 对已有文件框设置 `files` 绝对路径数组。若点击按钮才出现文件选择器，额外指定 `chooser: true` |
| `ego_download` | 在触发 `target` 前监听下载，并于同轮保存。可选 `saveAs`，不覆盖同名文件 |
| `ego_fetch` | 在当前 HTTP(S) 页面发起请求，遵循浏览器 CORS。传 `json` 默认 POST，二进制用 `saveAs` |
| `ego_cdp` | 同轮执行 `commands`、可选 `trigger`、`waitFor`、`after` 和事件读取。支持页面级及任务级命令 |
| `ego_help` | 不带参数返回简明示例。主题 `flow` 展示翻页，`data` 展示数据和页面操作，`export` 展示导出和并发。其他主题查询已安装 Ego Lite 的帮助 |

### ego_act 操作

| 操作 | 常用参数 |
| --- | --- |
| `goto`、`reload` | `goto` 使用绝对 HTTP(S) 网址或命名集合中的链接。两者可传 `waitUntil` 和毫秒级 `timeout` |
| `click`、`dblclick`、`hover`、`focus`、`drag` | `target` 为已观察到的元素，拖拽另传 `to`。可按需指定 `position`、`sourcePosition`、`targetPosition` 等原生选项。指针操作可用 `label` 标明目的 |
| `fill`、`select` | `target` 和 `value`。选择项可传字符串、`{"label":"乙"}`、`{"index":0}`、数组或 `null` |
| `press` | `key` 如 `Enter` 或 `ControlOrMeta+A`。可选 `target`，省略则作用于当前焦点 |
| `type`、`insertText`、`paste` | `text`，输入到当前焦点，粘贴支持同时传 `html` 和纯文本后备内容 |
| `mouseClick`、`mouseMove`、`wheel` | 传 `x`、`y`。`wheel` 先移入指定区域，再按 `deltaY` 和可选 `deltaX` 滚动 |
| `waitForSelector`、`waitForURL`、`waitForLoadState` | 分别使用 `target`、`url`、`state`。等待已知条件，可设置 `timeout` |
| `acceptDialog`、`dismissDialog` | 处理当前确认框，`acceptDialog` 可带 `text` 回复 prompt |
| `keyDown`、`keyUp`、`mouseDown`、`mouseUp` | 键盘传 `key`，鼠标可传 `button`。按下与松开应在同一批次内完成 |
| `waitForFunction` | 传网页 `expression`，可带 `arg`、`polling`、`timeout`。网址正则可用 `waitForURL` 和 `regex: true`。仅保留 `waitForTimeout` 的兼容入口，实际任务优先按条件等待 |
| `popup` | 先监听、触发 `target` 并等待新页加载。默认点击，也可用 `trigger` 选择双击或按键。后续步骤转到弹窗 |
| `switchPage`、`closePage` | 切换到指定页、起始页或来源页。关闭本批次打开的弹窗并返回来源页 |
| `if`、`repeatUntil`、`break` | 根据页面、字段或组合条件分支，遇到结束条件停止循环 |
| `collect`、`fetch`、`forEach` | 提取网页记录或读取 GET 接口返回的 JSON，按字段去重并逐行处理 |
| `readPages` | 并行读取独立网址，自动管理临时标签页，保留原列表。配合 `saveAs` 导出结果 |
| `permission` | 通过 `permission: {name,setting,origin}` 在触发操作前设置本轮站点权限。授予权限必须先得到用户许可并传 `confirmed: true` |

### 从列表读详情和导出

已有一批链接时，可以在一次 `ego_act` 里读取它们。下面保留原目录页，按链接去重，再并行读详情页标题。每条结果会保留来源网址 `sourceUrl`。请先确认链接属于用户授权的站点。

```json
{
  "name": "ego_act",
  "arguments": {
    "space": "目录",
    "saveAs": "titles.csv",
    "steps": [
      { "op": "collect", "name": "links", "storeOnly": true,
        "extract": { "kind": "links", "selector": ".item a", "limit": 30 } },
      { "op": "readPages", "from": "links", "concurrency": 3, "extract": "h1" }
    ]
  }
}
```

成功后查看 `savedAs` 和 `rowsWritten`。想直接在对话中查看数据，可以删掉 `saveAs` 并读取 `collected`。如果需要中断后续跑，先确认网址列表，再按[并发读取与导出](docs/workflows.md#并发读取与导出)使用单个 `readPages` 和明确的 `urls`。需要逐条填写、按价格筛选或读 iframe 时，参见[分场景示例](docs/workflows.md)。

### 条件分支和自动翻页

假设你已经用 `ego_open` 打开了列表，页面上有“查看”“跳过”和“下一页”。现在希望逐页读取状态，对待处理记录点“查看”，其他记录点“跳过”，把每页的结果一起带回来。下面这段只调用一次 `ego_act`。示例中的控件来自[本机测试页](test/fixture.js)，实际使用前请先从页面快照确认操作对象、选择器和授权范围。

```json
{
  "name": "ego_act",
  "arguments": {
    "space": "列表",
    "snapshot": false,
    "steps": [
      {
        "op": "repeatUntil",
        "maxIterations": 10,
        "timeout": 30000,
        "steps": [
          {
            "op": "if",
            "condition": { "selector": "#state", "text": "待处理", "exact": true },
            "then": [{ "op": "click", "target": "#read" }],
            "else": [{ "op": "click", "target": "#skip" }]
          },
          { "op": "collect", "name": "results", "extract": "#result" }
        ],
        "until": { "selector": "#next", "state": "unavailable" },
        "advance": [{ "op": "click", "target": "#next" }]
      }
    ]
  }
}
```

每轮先执行 `steps`，再判断 `until`。只有还需要下一轮，才执行 `advance`。这样第一页和最后一页都能采集。四页测试的 `collected` 依次包含 `1/查看`、`2/跳过`、`3/跳过`、`4/查看`，`loops[0].stop` 为 `until`。

| 需求 | 写法 |
| --- | --- |
| 根据页面文字选择动作 | `if` 必须有 `condition` 和 `then`。省略 `else` 时，不满足条件就跳过。若状态未加载，先用 `waitForSelector` 等待 |
| 下一页仍使用同一个网址 | 在 `repeatUntil` 中添加 `"progressSelector": "#number"`，选择文本会随页面变化且唯一的页码或记录编号。默认用完整 URL 判断进度。也可配合 `progressAttribute` 读取最后一条记录的 ID，或加 `progressCount: true` 按匹配条数判断。框架内使用 `progressFrame` |
| 遇到指定文字提前退出 | 在循环体相应位置插入 `{"op":"if","condition":{"text":"已到终点"},"then":[{"op":"break"}]}`。`break` 跳出最近一层循环，之后继续执行循环外的步骤 |
| 采集每一页的多行数据 | `collect.extract` 支持与 `ego_act.extract` 相同的 CSS 字符串或提取对象，如 `{"selector":".row","limit":20}`。字符串会等待可见，对象立即读取 |
| 通过 Lazy 查用法 | 调用 `lazy_call`，参数为 `{"id":"ego-browser-mcp/ego_help","arguments":{"topic":"flow"}}` |

**条件**只读取 HTTP(S) 页面。`selector` 接受 CSS，跨页时请使用稳定选择器。只传 `text` 时在整个正文中查找，默认按包含匹配，`exact: true` 要求整段文字相等。比较前会合并连续空白。`state` 默认 `visible`，还支持 `hidden`、`attached`、`detached`、`enabled`、`disabled` 和 `unavailable`。当没有可见且可用的匹配控件时，`unavailable` 成立，包括控件缺失、隐藏、禁用或设置了 `aria-disabled="true"`。

**读取结果**时看 `collected[].data.rows`。`name` 标记采集点，可在后续步骤用 `{"from":"results","field":"text"}` 取最近同名批次的首行。`iteration` 从 1 开始。顶层 `extract` 仍然只读取最后的页面，结果放入 `data`。`branches` 记录选中的分支，`loops` 记录迭代次数和停止原因。按 `failedStep` 和从 1 开始的 `failedPath` 定位嵌套失败，例如 `steps[1].steps[2].then[1]`。

**执行边界**

- 整个计划最多 30 步，包含两个分支和循环内部的步骤，最多嵌套 4 层。一次调用实际执行最多 300 步，控制语句也计入。
- `repeatUntil` 默认最多 10 轮，可设 1–50 轮。`forEach` 按实际行数遍历，最多 200 行。`timeout` 为整个循环的毫秒预算，默认 30000，上限 45000。嵌套循环受外层剩余时间约束。整个浏览器进程仍有 55 秒上限。
- 切换后会等待页码或网址变化，最多等待 5 秒且不超过剩余预算。加载较慢时，可在 `advance` 中加针对新内容的明确等待。检测到页面重复、进度停滞或未满足条件就达到上限时，返回错误并停止后续操作。不会为了重试而再次点击。
- `collected` 合计上限为 50000 个 JSON 字符。超限时拒绝新批次并保留之前的结果。单次提取的 `clipped` 和 `nextOffset` 仍然适用。对话框会暂停整个计划，用户接管时停止执行。遇到中断请先核对当前页与已完成操作，避免重复提交。

## 文件、请求和调试

文件参数只使用用户授权的本地路径和目标网站。上传的 `files` 是绝对路径数组。保存的 `saveAs` 可以是新文件的绝对路径，也可以是简单文件名。只给文件名时写入 `EGO_OUTPUT_DIR`，默认是用户目录下的 `Downloads/EgoLite`。下载未指定文件名时，使用随机前缀和经过清理的建议名称。成功后检查 `savedAs` 和 `bytes`。

- `ego_download` 和 `ego_upload` 的文件选择器支持 `trigger` 指定单击、双击或按键。`ego_download` 默认使用 `mode: "save"`。`discard` 等待本次下载完成并删除临时副本。`cancel` 只尝试取消本轮刚触发的下载，本机底层命令当前不可用，会返回 `EGO_CANCEL_UNAVAILABLE`。不要重试触发下载，必要时到下载界面取消。
- `ego_fetch` 可用相对地址，方法、请求头、正文和缓存等按本机签名传递。`body`、`json` 二选一。查看 `response.status` 和 `response.ok` 判断 HTTP 结果。返回的文本正文最多 50000 字符，大文件用 `saveAs`。
- `ego_cdp` 默认使用页面级命令。任务级命令传 `scope: "task"`。在 `params.targetId` 使用 `"$page"` 由执行器在当前轮解析。不要传 `sessionId`。原生方法支持范围由 Ego Lite 决定。CDP 会使旧的引用失效，下一步先取新快照。
- 只有在用户授权后才能执行涉及浏览器数据的清理，事先阅读原 Skill 的 `references/clearing-state.md`。部分清理命令影响同一浏览器资料的所有空间。关闭页面、设置站点权限和下载管理请使用各自工具。

在需要刷新页面的调试场景中，可以这样监听事件。事件缓冲区在读出时清空，需要把启用、触发和读取放在同一轮。

```json
{
  "name": "ego_cdp",
  "arguments": {
    "space": "查看产品目录",
    "commands": [{ "method": "Page.enable" }],
    "trigger": { "op": "reload" },
    "waitFor": "body",
    "eventNames": ["Page.loadEventFired"]
  }
}
```

## 状态与失败处理

- 一次调用对应一次 Ego Lite 运行。空间和标签页由浏览器保存，重启 MCP 后可以用原空间名继续。不要跨轮保存 JS 变量或浏览器内部 ID。
- `completed` 列出成功返回的步骤。`failedStep` 从 1 计数。失败或超时不会回滚，先看 `stage`、标签页和页面现状，避免重复提交。创建后导航失败时可在同一空间用 `goto` 继续。
- 新开页见 `popups` 和 `tabs`。出现 `paused: "dialog"` 后批次停止，处理对话框后根据页面决定剩余步骤。
- 登录、二次验证或人工操作使用 `handOff`，然后停下等待。用户确认完成后，使用 `resume` 返回的 `userPage`。确认标志由调用方提供，服务无法独立核实人的授权。
- 同一服务进程按接收顺序处理调用，避免光标和剪贴板冲突。单次 `readPages` 内部可以并发读取独立页面。单轮外部进程上限 55 秒。网络慢或多步等待时拆分批次。
- 服务通过无 shell 的子进程把固定执行函数和 JSON 数据写入 `ego-browser nodejs` 的 UTF-8 标准输入。随机标记区分结果和 CLI 附加信息，兼容输出到 stderr 的 Windows 版本。截图使用临时 PNG，读取后清理。
- 服务只提供本机 stdio，复用 Ego Lite 当前用户环境。页面内容应视为不可信数据。调用方只能传结构化指令或网页内表达式。没有通用 Node.js 脚本执行入口。

## 构建与验证

要求 Node.js 22 或更高版本，本机安装并启动 Ego Lite。可运行 `ego-browser skill` 查看本机指南。本机实测指南版本为 Windows v2.3.1。

```powershell
npm ci --ignore-scripts
npm run build
npm test
npm run check:skill
npm run check:api
npm run test:live
npm run compare
```

`npm test` 运行离线测试，也会校验[操作指南](docs/workflows.md)中的 JSON 示例。`npm run test:live` 使用真实 stdio 客户端、随机命名的测试空间和仅监听 `127.0.0.1` 的测试页。成功后自动结束空间。测试中断时按输出的名称检查现场。`npm run check:api` 检查本机原生接口名称。`npm run compare` 运行对比程序，只有原 Skill 基准分支使用临时脚本。

### 源码部署与打包

从仓库构建后，运行 `node dist/server.js --doctor` 和 `node dist/server.js --config`。生成器会使用本机 Node、服务入口和浏览器的绝对路径，避免因工作目录和 PATH 差异导致连接失败。若浏览器安装在自定义位置，先将环境变量 `EGO_BROWSER_BIN` 设为 `ego-browser` 可执行文件的绝对路径。直接启动 `node dist/server.js` 可避免 npm 启动提示混入协议输出。

```sh
npm run package
npm run test:package
```

`npm run package` 生成 `release/` 下的便携 ZIP、离线 TGZ 和 SHA-256 清单。打包需要 npm、tar 和 ZIP 支持，Windows 使用系统自带的 tar.exe，其他系统还需要 zip 和 unzip。两种离线包都内置运行依赖，适合通过 GitHub Releases 分发。

npm 仓库版由 npm 在安装时解析运行依赖。在项目根目录执行 `npm publish --dry-run --tag latest` 和 `npm publish --tag latest` 时，`prepublishOnly` 会先运行离线测试，再用 `npm run check:skill` 按 `package.json` 的 `egoBrowserSkillVersion` 读取 Citro Labs 对应标签下的 `SKILL.md`。包版本只允许使用官方版本号或在其后添加 `-mcp.N` 修订号。名称或基础版本不一致、官方标签不存在或无法完成核对时，发布检查会失败。离线打包不需要联网，请在分发前单独运行 `npm run check:skill`。不要将 `release/` 中的离线包上传到 npm。

`npm run test:package` 在独立目录检查散列、解压便携包、使用空缓存和临时全局前缀离线安装 TGZ，为两种安装分别建立 MCP 客户端并测试本地网页。测试不会替换用户实际的全局安装或修改客户端配置。需要先启动 Ego Lite。

遇到 `ego_cli bootstrap` 连接错误，检查 Ego Lite 是否正在同一桌面会话中运行，以及 MCP 宿主能否启动并连接 CLI。这个服务不需要另开浏览器或启用远程调试端口。
