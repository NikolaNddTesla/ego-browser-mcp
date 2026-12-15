# Ego Lite 原生接口对照表

Ego Browser MCP v2.3.0-mcp.1 基于 Citro Labs 的 [ego-browser Skill v2.3.0](https://github.com/citrolabs/ego-lite/blob/v2.3.0/skills/ego-browser/SKILL.md)。接口清单来自本机 Windows 版 `ego-browser skill` 运行指南 v2.3.1 和同一浏览器的 `nodejs help()`。入口 Skill 和运行指南分别维护，见[官方版本说明](https://github.com/citrolabs/ego-lite/blob/main/docs/ego-browser-skill-command.md)。

本次 MCP 修订把多个原生操作组合进现有 18 个工具。[批量操作指南](workflows.md)说明跨页字段引用、按行处理、框架、只读并发和导出。这些扩展从 `2.3.0-mcp.1` 开始提供。

每个原生方法或属性列一行。实机表示本机 Ego Lite 上验证了代表性路径，未穷举所有参数、网站或 CDP 命令。模拟表示仅在隔离测试中覆盖该项。原生受限表示真实调用返回不支持。

运行 `npm run check:api` 对照本机帮助。运行 `npm test` 验证映射入口和执行器，`npm run test:live` 运行本地网页回归。

| 原生接口 | MCP 工具 | 入口或用途 | 验证方式 |
|---|---|---|---|
| `profiles` | `ego_profiles` | 用户明确指定资料时列出，创建时传 profileId | 模拟 |
| `listTaskSpaces` | `ego_spaces` | 读取名称、ID 和归属 | 实机 |
| `createTaskSpace` | `ego_open` | 创建空间，支持 profileId（指定资料用模拟测试） | 实机 |
| `useTaskSpace` | `ego_act` | 按名称或 ID 复用空间和页面，其他页面工具也复用 | 实机 |
| `claimTaskSpace` | `ego_control` | claim、resume 和 userPage，需要用户确认 | 模拟 |
| `takeOverTaskSpace` | `ego_control` | claim、resume 和 userPage，需要用户确认 | 模拟 |
| `TaskSpace.spaceId` | `ego_act` | 按名称或 ID 复用空间和页面，其他页面工具也复用 | 实机 |
| `TaskSpace.name` | `ego_act` | 按名称或 ID 复用空间和页面，其他页面工具也复用 | 实机 |
| `TaskSpace.ownership` | `ego_act` | 按名称或 ID 复用空间和页面，其他页面工具也复用 | 实机 |
| `TaskSpace.page` | `ego_act` | 按标签复用页面，支持 switchPage 切换起始页和弹窗来源页 | 实机 |
| `TaskSpace.userPage` | `ego_control` | claim、resume 和 userPage，需要用户确认 | 模拟 |
| `TaskSpace.pages` | `ego_tabs` | pages、list、new，可直接导航新页 | 实机 |
| `TaskSpace.tabs` | `ego_tabs` | pages、list、new，可直接导航新页 | 实机 |
| `TaskSpace.newPage` | `ego_tabs` | pages、list、new，可直接导航新页。readPages 使用额外页面并发读取 | 实机 |
| `TaskSpace.waitForControl` | `ego_control` | handOff 后默认立即返回，waitMs 可在同一轮等待原生交还 | 模拟 |
| `TaskSpace.handOff` | `ego_control` | handOff 后默认立即返回，waitMs 可在同一轮等待原生交还 | 模拟 |
| `TaskSpace.finish` | `ego_finish` | 默认保留列表为空，可传页面标签数组或 all | 实机 |
| `TaskSpace.cdp` | `ego_cdp` | scope=task，以当前页面的 Target.getTargetInfo 验证 | 实机 |
| `Page.label` | `ego_info` | 页面身份、视口和滚动状态。跨轮不要保存 targetId | 实机 |
| `Page.spaceId` | `ego_info` | 页面身份、视口和滚动状态。跨轮不要保存 targetId | 实机 |
| `Page.openedBy` | `ego_info` | 页面身份、视口和滚动状态。跨轮不要保存 targetId | 实机 |
| `Page.targetId` | `ego_info` | 页面身份、视口和滚动状态。跨轮不要保存 targetId | 实机 |
| `Page.goto` | `ego_act` | goto、reload。ego_open 和 ego_tabs 也可导航 | 实机 |
| `Page.reload` | `ego_act` | goto、reload。ego_open 和 ego_tabs 也可导航 | 实机 |
| `Page.snapshot` | `ego_snapshot` | 视口、全页、子树、iframe、分页。的条件与采集可用 root 读取子树文字 | 实机 |
| `Page.screenshot` | `ego_screenshot` | 内联 PNG、裁剪、整页、保存到文件 | 实机 |
| `Page.url` | `ego_info` | 页面身份、视口和滚动状态。跨轮不要保存 targetId | 实机 |
| `Page.waitForURL` | `ego_act` | waitForURL 支持精确、glob 和正则。自定义判断用 waitForFunction | 实机 |
| `Page.waitForEvent` | `ego_act` | popup 预先监听并切换页面。下载由 ego_download 预先监听。支持 click、dblclick 和 press 触发 | 实机 |
| `Download.page` | `ego_download` | 来源页、地址、建议文件名、落盘和失败检查均在同一轮完成 | 实机 |
| `Download.url` | `ego_download` | 来源页、地址、建议文件名、落盘和失败检查均在同一轮完成 | 实机 |
| `Download.suggestedFilename` | `ego_download` | 来源页、地址、建议文件名、落盘和失败检查均在同一轮完成 | 实机 |
| `Download.saveAs` | `ego_download` | 来源页、地址、建议文件名、落盘和失败检查均在同一轮完成 | 实机 |
| `Download.path` | `ego_download` | discard 等待临时文件并清理，临时路径不会作为永久文件交给用户 | 实机 |
| `Download.failure` | `ego_download` | 来源页、地址、建议文件名、落盘和失败检查均在同一轮完成 | 实机 |
| `Download.cancel` | `ego_download` | cancel 在当前 Windows 运行时返回 EGO_CANCEL_UNAVAILABLE，不会报告已取消 | 原生受限 |
| `Download.delete` | `ego_download` | discard 等待临时文件并清理，临时路径不会作为永久文件交给用户 | 实机 |
| `Page.waitForTimeout` | `ego_act` | waitForTimeout 仅保留兼容入口，日常按条件等待 | 模拟 |
| `Page.title` | `ego_info` | 页面身份、视口和滚动状态。跨轮不要保存 targetId | 实机 |
| `Page.info` | `ego_info` | 页面身份、视口和滚动状态。跨轮不要保存 targetId | 实机 |
| `Page.acceptDialog` | `ego_act` | acceptDialog，可带 text | 实机 |
| `Page.dismissDialog` | `ego_act` | dismissDialog | 实机 |
| `Page.evaluate` | `ego_evaluate` | 表达式或带一个 JSON 参数的网页函数。`ego_act` 也用固定函数读取分支条件、页码、同源框架与采集数据 | 实机 |
| `Page.waitForFunction` | `ego_act` | waitForFunction，可带 arg、polling 和 timeout。循环用它等待页面进度变化 | 实机 |
| `Page.fetch` | `ego_fetch` | 网页上下文请求、JSON、二进制保存。ego_act 的 fetch 步骤可用 GET 读 JSON 行 | 实机 |
| `Page.cdp` | `ego_cdp` | commands、trigger、after 和 events 同轮执行，按事件名过滤 | 实机 |
| `Page.waitForSelector` | `ego_act` | waitForSelector、waitForLoadState | 实机 |
| `Page.waitForLoadState` | `ego_act` | waitForSelector、waitForLoadState | 实机 |
| `Page.events` | `ego_cdp` | commands、trigger、after 和 events 同轮执行，按事件名过滤 | 实机 |
| `Page.click` | `ego_act` | click，也可用 ego_form 的 submit | 实机 |
| `Page.dblclick` | `ego_act` | dblclick、hover、drag | 实机 |
| `Page.hover` | `ego_act` | dblclick、hover、drag | 实机 |
| `Page.dragAndDrop` | `ego_act` | dblclick、hover、drag | 实机 |
| `Page.fill` | `ego_act` | fill、select、focus，表单批量填写可用 ego_form | 实机 |
| `Page.selectOption` | `ego_act` | fill、select、focus，表单批量填写可用 ego_form | 实机 |
| `Page.focus` | `ego_act` | fill、select、focus，表单批量填写可用 ego_form | 实机 |
| `Page.press` | `ego_act` | press 并指定 target | 实机 |
| `Page.setInputFiles` | `ego_upload` | 直接设置 input，或 chooser=true 预先监听文件选择器及多选状态。可指定触发动作 | 实机 |
| `Page.waitForFileChooser` | `ego_upload` | 直接设置 input，或 chooser=true 预先监听文件选择器及多选状态 | 实机 |
| `FileChooser.isMultiple` | `ego_upload` | 直接设置 input，或 chooser=true 预先监听文件选择器及多选状态 | 实机 |
| `FileChooser.setFiles` | `ego_upload` | 直接设置 input，或 chooser=true 预先监听文件选择器及多选状态 | 实机 |
| `Page.close` | `ego_tabs` | close 只会关闭指定助手标签页 | 实机 |
| `Page.mouse.click` | `ego_act` | mouseClick、wheel，坐标为 CSS 像素 | 实机 |
| `Page.mouse.move` | `ego_act` | mouseMove、mouseDown、mouseUp，同轮完成 | 实机 |
| `Page.mouse.down` | `ego_act` | mouseMove、mouseDown、mouseUp，同轮完成 | 实机 |
| `Page.mouse.up` | `ego_act` | mouseMove、mouseDown、mouseUp，同轮完成 | 实机 |
| `Page.mouse.wheel` | `ego_act` | mouseClick、wheel，坐标为 CSS 像素 | 实机 |
| `Page.keyboard.down` | `ego_act` | keyDown、keyUp、不指定 target 的 press | 实机 |
| `Page.keyboard.up` | `ego_act` | keyDown、keyUp、不指定 target 的 press | 实机 |
| `Page.keyboard.press` | `ego_act` | keyDown、keyUp、不指定 target 的 press | 实机 |
| `Page.keyboard.type` | `ego_act` | type、insertText、paste（可带 html） | 实机 |
| `Page.keyboard.insertText` | `ego_act` | type、insertText、paste（可带 html） | 实机 |
| `Page.keyboard.paste` | `ego_act` | paste 支持 text 和 html，避免触碰真实剪贴板，采用模拟测试 | 模拟 |
