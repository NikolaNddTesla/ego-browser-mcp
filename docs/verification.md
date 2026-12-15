# Ego Browser MCP v2.3.0-mcp.1 验证记录

本项目基于 Citro Labs 的 [ego-browser Skill v2.3.0](https://github.com/citrolabs/ego-lite/blob/v2.3.0/skills/ego-browser/SKILL.md) 开发。验证时将本地入口文件与该版本的官方文件逐行对照，内容一致。

## 版本核对

`ego-browser-mcp@2.3.0-mcp.1` 的基础版本与官方 `ego-browser` 入口 Skill v2.3.0 完全一致。后缀 `-mcp.1` 只标识 MCP 第 1 次修订。`npm run check:skill` 核对官方 v2.3.0 标签中的名称和 `metadata.version`。更名后在 Windows、Node.js 22.19.0、Ego Lite 0.6.5.30 上验证了 `--doctor`。运行指南 v2.3.1 的 73 个原生接口名称全部匹配。旧版运行指南 v2.2.1 缺少 `createTaskSpace` 和 `useTaskSpace`，离线回归覆盖了这个错误分支。

更名后的标准和扩展实机测试均已通过。首次运行遇到一次 `Page.captureScreenshot` 超时。等待该测试页加载完成后，重试截图得到尺寸正确的 PNG，随后重新运行两套测试均通过。中途取消下载仍受浏览器限制。

## 条件与分页测试

2026-12-16（上海），使用 Windows x64、Node.js 22.19.0 和本机 Ego Lite，在只监听 `127.0.0.1` 的测试页上验证了[条件分支和自动翻页](../README.md#条件分支和自动翻页)。这些功能从 `2.3.0-mcp.1` 开始提供。

通过 Codex 本机客户端连接 Lazy，按服务名刷新 `ego-browser-mcp` 的工具清单，仍有 18 个工具。每组先打开列表并读取快照，再用一次 `lazy_call` 调用 `ego-browser-mcp/ego_act`。表中的次数仅计算处理列表的调用，不含准备页面和最后的 `ego_finish`。

| 测试 | 处理调用 | 结果 |
| --- | ---: | --- |
| 每次点击都加载新文档，末页移除链接 | 1 | 处理 4 页，依次返回查看、跳过、跳过、查看 |
| 网址不变，异步更新页码，末页禁用按钮 | 1 | 处理 4 页，结果与整页跳转相同 |
| 第 3 页采集后执行 `break` | 1 | 保留 3 页结果，未进入第 4 页 |

`npm test` 覆盖完整计划校验、嵌套分支、停止条件、重复页、无进展、超时、结果上限、对话框和用户接管。`npm run test:live` 的标准测试包括上述三个用例，见 [flow-live.js](../test/flow-live.js)。同一流程里多次点击仍然是多次网页操作，减少的是请求模型决策的次数。

## 批量操作验收

2026-12-16（上海），使用同一台 Windows 测试机的 Ego Lite 运行指南 v2.3.1，标准 stdio 客户端直连本次修订的本地构建。测试只访问 `127.0.0.1`。[浏览器验收脚本](../test/data-live.js)使用[本地测试页](../test/fixture.js)，临时文件在测试结束时清理。

| 验收任务 | 观察结果 |
| --- | --- |
| 读取目录、去重、筛选、跨页填编号 | 一次 `ego_act` 读取 4 行，去重为 3 项，筛出价格低于 500 且有货的 1 项。整页跳转后填入随机编号，回显一致 |
| iframe 判断和提取 | 同源 CSS 与原生子树快照都读到“内部按钮”。首次在默认视口内未找到框架，验收脚本改用整页快照，在原空间复测通过 |
| 新标签与文件事件 | 按回车打开弹窗，读完关闭并返回列表。按回车触发下载和双击打开文件选择器均通过 |
| 读取接口 | GET 读取嵌套的两条 JSON 记录，按布尔值命中其中一条 |
| 并发加载详情 | 3 个需要执行页面脚本的网址，服务器观察到的并发请求峰值为 3。结果按输入顺序返回，使用完只剩原目录页 |
| 中断后继续导出 | 故意让第 2 页首次返回超过字段限制的数据。第一次保留第 1、3 页，第二次只请求第 2 页。JSONL 共 360 行，逐条核对编号、顺序和内容长度 |
| 直接导出 CSV | 当前目录 4 行按网址去重，写入 3 行，带 UTF-8 BOM |

另用本机 Lazy 开发网关按服务名刷新工具目录。`lazy_find` 返回 18 个工具，通过 `lazy_call` 得到的 `flow`、`data`、`export` 共 10 个帮助示例均通过输入校验。浏览器并发数取自对本机服务的直接调用，只用于验证请求发生重叠。

## 基准环境

以下计时来自更名前的 v2.3.0 构建，使用 Windows、Node.js 22.23.3 和 Ego Lite CLI 指南 v2.3.1。测试页只监听本机回环地址。下表记录 2026-12-15 连续五次运行的中位数，[原始数据](benchmark.json)保留每一次计时。

## 原 Skill 和 MCP 的操作成本

| 同一个任务 | Skill 源码字节 | MCP 请求字节 | Skill 中位耗时 | MCP 中位耗时 |
| --- | ---: | ---: | ---: | ---: |
| 填写中文、选择选项、点击、等待并读取结果 | 310 | 153 | 275 ms | 267 ms |
| 提取全部链接的标题和 URL | 205 | 76 | 109 ms | 107 ms |
| 以页面身份提交 JSON 并读取响应 | 228 | 102 | 100 ms | 103 ms |

三种任务各做一次，输入量由 743 字节减到 331 字节，减少约 55.5%。各做五轮，按 Windows Skill 的文件执行方式共生成了 15 个临时脚本，MCP 路径没有生成脚本文件。两条路径每个样本都只调用一次 Ego Lite。此次没有观察到稳定的执行速度优势。

[对比程序](https://github.com/NikolaNddTesla/ego-browser-mcp/blob/v2.3.0/test/compare.js)使用同一页面、同一浏览器会话，交替调整两种方式的先后顺序。每个样本都校验输出。原方式按本机 Skill 的 PowerShell 指引，写入独立 UTF-8 脚本后由 CLI 导入。其输入量只计算脚本正文，未计算文件路径和启动命令。MCP 输入量按紧凑 JSON 的 UTF-8 长度计算，使用实际传给 MCP 客户端的 `name` 和 `arguments`，不计 JSON-RPC 外层。此处衡量的是这些示例的输入量，无法直接推算 token 节省或主观易用性。

耗时从写脚本或发起 stdio 请求开始，到收到结果为止。单独测得 MCP 启动和列出工具用了 167 ms。表中不包含冷启动、页面准备和模型决策。其他系统上原 Skill 也可以通过 stdin 调用，因此文件数对比仅针对本机 PowerShell 工作流。

## 覆盖边界

- 更名后 `npm test` 的 30 项离线测试全部通过。包括真实 SDK 协议校验、全量 API 模拟调用、错误中断、弹窗、任务移交、目标文件冲突、输出清理、输入转义、安装路径、配置生成和发布版本一致性。
- `npm run check:api` 将本机 `help()` 返回的 73 个方法及属性与[接口对照表](API.md)比较。模拟测试通过真实参数校验和执行器，用调用记录确认这些名称都能到达。此检查不等同于验证所有参数组合。
- `npm run test:live` 包含标准和扩展两套实机测试。覆盖表单、长中文输入、iframe、键鼠、上传下载、文件保存、JSON 请求、对话框、弹出页、CDP 和本地拒绝定位。验证了 8 万字节中文和 emoji 请求原样返回。另行复核了表格、表单、链接、POST、事件筛选和结束空间等路径。
- 合计 64 项有成功的实机样本。8 项仅模拟，包括 profiles、claimTaskSpace、takeOverTaskSpace、userPage、waitForControl、handOff、waitForTimeout 和原生剪贴板粘贴。未切换用户资料或模拟用户确认接管。
- 1 项原生能力受限。本机 `download.cancel()` 调用了不可用的 `Browser.cancelDownload`，工具返回 `isError`、`cancelled: false` 和 `EGO_CANCEL_UNAVAILABLE`。实机测试明确检查了这个失败分支。若下载仍在进行，请在 Ego Lite 的下载界面取消。清理本轮临时文件的 `discard` 不能中止网络传输。
- 原生 CDP 只支持浏览器开放的命令。本机任务级 `Target.getTargetInfo`、页面级 `Page.enable` 和 `Page.getLayoutMetrics` 调用成功。任务级 `Browser.getVersion` 返回方法不存在。事件测试在一次刷新中收到了 38 条事件，按名称筛选到 1 条 `Page.loadEventFired`。事件数量可能随页面变化。
