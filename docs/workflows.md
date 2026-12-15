# 从列表读详情、填写表单和导出文件

适用于 `ego-browser-mcp@2.3.0-mcp.1`，对应官方入口 Skill `2.3.0`。如果安装的是原版 `2.3.0`，请先[升级到本次修订](../README.md#从-npm-安装)。调用 `ego_help` 并传 `{"topic":"data"}` 或 `{"topic":"export"}`，可以检查正在运行的服务是否提供示例。通过 Lazy 使用时，向 `lazy_call` 传 `{"id":"ego-browser-mcp/ego_help","arguments":{"topic":"data"}}`。

| 你的目标 | 从哪里开始 |
| --- | --- |
| 从一页读取编号，到另一页填写 | [在步骤之间传值](#在步骤之间传值) |
| 从列表筛出符合条件的商品，再逐项读取规格 | [遍历和筛选](#遍历和筛选) |
| 同时打开多张独立详情页，导出数据 | [并发读取与导出](#并发读取与导出) |
| 读取嵌入页面，处理新标签或下载 | [框架、弹窗和文件](#框架弹窗和文件) |
| 每页都有“下一页”，需要一直读到末页 | [自动翻页](../README.md#条件分支和自动翻页) |

下面是完整工具调用示例。先用 `ego_open` 打开确实需要访问的网页，保留返回的 `space`。示例假定已有一个叫“目录”的空间，网址和选择器均为演示。请按实际页面替换。第一次操作前检查快照，页面变化后重新确认目标，跨页流程使用稳定选择器。成功后单独调用 `ego_finish`。

## 在步骤之间传值

下面会读取当前页的商品编号，切换到已知的查询页并填入编号，只填不提交。

```json
{
  "name": "ego_act",
  "arguments": {
    "space": "目录",
    "steps": [
      { "op": "collect", "name": "sku", "extract": "#sku", "storeOnly": true },
      { "op": "goto", "url": "https://example.org/search" },
      { "op": "fill", "target": "#query", "value": { "from": "sku", "field": "text" } }
    ]
  }
}
```

- `collect` 用 `name` 保存一批数据，后续操作用 `from` 和 `field` 读取其中一列。默认读第一行，`"row": 1` 指第二行。CSS 字符串提取的列叫 `text`。`kind: "links"` 产生 `title` 和 `url`。
- `storeOnly: true` 将中间表留在本次调用中，省去返回和导出。省略时也能按名字引用。再次写入同名集合会更新引用，已返回的采集批次仍保留。跨调用只保留浏览器空间与页面，变量在本次调用结束后释放。
- `fill` 和 `select` 的 `value`、`type`、`insertText` 和 `paste` 的 `text`、`goto` 和 `fetch` 的 `url` 都能接收字段引用。普通字符串始终按字面使用。引用缺失、空值、对象或数组会报错，未执行的步骤停止。
- 使用动态网址时，相对链接以采集页为基准，默认只允许同源 HTTP(S) 地址。向另一个站点输入采集值或访问另一站点的动态链接前，先核对用户授权，再在 `arguments` 中传 `"allowedOrigins": ["https://shop.example.org"]`。每项只填来源，包含必要的端口，不含路径和通配符。

## 遍历和筛选

下例先抓取商品链接、价格和库存。按链接去重后，只打开价格低于 500 且有货的详情页，把列表里的链接和价格附到每条详情记录上。

```json
{
  "name": "ego_act",
  "arguments": {
    "space": "目录",
    "snapshot": false,
    "steps": [
      {
        "op": "collect",
        "name": "products",
        "storeOnly": true,
        "extract": {
          "selector": ".item",
          "fields": [
            { "name": "url", "selector": "a", "attribute": "href" },
            { "name": "price", "selector": ".price" },
            { "name": "stock", "selector": ".stock" }
          ]
        }
      },
      {
        "op": "forEach",
        "from": "products",
        "uniqueBy": "url",
        "steps": [
          {
            "op": "if",
            "condition": {
              "all": [
                { "from": "item", "field": "price", "compare": "lt", "value": 500 },
                { "from": "item", "field": "stock", "compare": "gt", "value": 0 }
              ]
            },
            "then": [
              { "op": "goto", "url": { "from": "item", "field": "url" } },
              {
                "op": "collect",
                "extract": "#sku",
                "include": {
                  "url": { "from": "item", "field": "url" },
                  "price": { "from": "item", "field": "price" }
                }
              }
            ]
          }
        ]
      }
    ]
  }
}
```

在 `collected[].data.rows` 中查看结果，每条包含 `text`、`url` 和 `price`。如果希望直接保存，给 `arguments` 增加 `"saveAs": "products.csv"`。用 `include` 添加的字段不得和提取结果重名。

**控制遍历**　`forEach` 默认把当前行命名为 `item`，可用 `as` 改名。`uniqueBy` 保留每个键的第一条，`limit` 在去重后取前几条，最大 200。超过 200 行时请缩小输入或显式指定条数。`break` 结束最近一层循环。`loops` 返回实际遍历次数和重复数。`failedPath` 的步骤和遍历行号从 1 开始。

**设置条件**　`all` 需要所有子条件成立，`any` 只需一个成立，`not` 取反。支持 `eq`、`ne`、`contains` 和数值比较 `lt`、`lte`、`gt`、`gte`。上下限请用 JSON 数字。价格支持 `￥349.90`、`1,299` 等格式。无法明确解析的数值不匹配。比较页面元素时可以写 `{"selector":".price","compare":"lt","value":500}`，也可以给唯一的目标元素加 `"attribute":"data-price"`。组合条件最多嵌套 4 层、包含 24 个判断。

**从接口读取列表**　页面已有授权的 JSON 接口时，可将第一个 `collect` 换成 `{"op":"fetch","name":"products","url":"/api/catalog","path":["data","items"],"storeOnly":true}`。此步骤只发网页上下文 GET 请求，遵守浏览器跨域规则。`path` 用一组键定位对象或对象数组。请求失败、返回内容大于 100 万字符或行数超过 10000 时停止。其他方法或二进制文件请用独立的 `ego_fetch`。

## 并发读取与导出

如果已知道各页的地址，而且只需要等待和读取，优先用 `readPages`。下面的调用会保留当前页，在临时标签里读取三个详情页。

```json
{
  "name": "ego_act",
  "arguments": {
    "space": "目录",
    "saveAs": "details.jsonl",
    "steps": [
      {
        "op": "readPages",
        "urls": [
          "https://example.org/products/a",
          "https://example.org/products/b",
          "https://example.org/products/c"
        ],
        "concurrency": 3,
        "waitFor": "#sku",
        "extract": "#sku"
      }
    ]
  }
}
```

- 也可以先 `collect` 链接并指定 `name` 和 `storeOnly: true`，然后把 `urls` 换成 `"from": "products", "field": "url"`。动态链接同样受 `allowedOrigins` 限制。
- 每组最多 50 个不同网址，先按网址去重。`concurrency` 默认 3，可选 1–4，并发数还受当前空间剩余页数限制。最多同时打开 5 个页面。只在内部并发导航、等待和提取，鼠标、键盘、提交等操作仍串行执行。
- 每条结果附带 `sourceUrl`，表示请求的原始网址。`reads[].items` 按输入顺序返回状态，`index` 从 0 开始。当前组有失败时保留成功项并停止启动后面的组。程序只清理自己创建的临时页。用户接管时立即停止。
- **续跑**只支持带 `saveAs`、仅含一个 `readPages` 步骤且提供明确 `urls` 的调用。部分成功时会得到 `resume` 和 `pagesSaved`。核对页面归属、检查错误并修复原因后，在原 `arguments` 里加 `"resume": "返回的令牌"`，其余参数保持原样。服务会跳过已保存的网址，按最初的顺序生成完整文件。中间数据暂存在本机系统临时目录，成功后清理。令牌只用于本机原任务，临时目录被清理后失效。不要把它发给网站。
- 包含点击、填表、翻页等动作的任务需要先检查当前页和已完成步骤，避免重复提交。登录接管用 `ego_control`，与导出续跑相互独立。

### 保存当前页

```json
{
  "name": "ego_extract",
  "arguments": {
    "space": "目录",
    "kind": "links",
    "uniqueBy": "url",
    "saveAs": "links.csv"
  }
}
```

`ego_extract` 保存本次提取结果，`ego_act` 保存所有未设 `storeOnly` 的 `collect`、`fetch` 和 `readPages` 批次。`ego_act` 顶层 `extract` 仍单独返回最后一页的结果。请用新文件名或绝对路径，默认保存到 `EGO_OUTPUT_DIR`，未配置时为用户目录下的 `Downloads/EgoLite`。已有文件不会被覆盖。

| 返回值或格式 | 读法 |
| --- | --- |
| `savedAs`、`bytes`、`rowsWritten`、`duplicates` | 实际路径、文件大小、写入行数和去重数 |
| `uniqueBy` | 可选，按非空单列保留第一条。键缺失会报错，避免错误合并 |
| CSV | 带 UTF-8 BOM，支持逗号、双引号、多行文本。可能被表格软件识别成公式的文本会加单引号前缀 |
| JSONL | 每行一个 JSON 对象，适合程序继续处理和保留原始文本 |

普通提取默认 50 行，单次最多 200 行。导出和 `storeOnly` 会连续读取采集窗口，除非显式设置了 `limit`。单页自动读取最多 10000 行、400 万 JSON 字符。字段超过 2000 字符时会中止完整读取，防止悄悄保存截断内容。单个导出任务的暂存数据上限为 32 MiB，最多写出 10 万行，成品上限为 64 MiB，CSV 最多 256 列。大型任务请按范围拆分。

## 框架、弹窗和文件

**读 iframe**　先用 `ego_snapshot` 确认框架。视口内没有时传 `{"scope":"full_page"}` 查看整页。页面内嵌的同源框架用 `frame` 指定唯一 CSS 选择器。`selector` 再指向框架内的元素。

```json
{
  "name": "ego_act",
  "arguments": {
    "space": "目录",
    "steps": [
      {
        "op": "if",
        "condition": { "frame": "iframe#cart", "selector": ".state", "text": "有货" },
        "then": [
          { "op": "collect", "extract": { "frame": "iframe#cart", "selector": ".price" } }
        ]
      }
    ]
  }
}
```

同源访问不可用时，改用 `{"root":"@15","text":"有货"}` 匹配浏览器返回的子树快照文本，用 `{"op":"collect","extract":{"root":"@15"}}` 读取该快照。把 `@15` 换成实际引用。`root` 能看到的内容取决于浏览器提供的语义快照，不能和框架内 CSS 查询混用。框架不存在、不唯一或不可访问时，`frame` 会报错。

**在详情弹窗和原列表之间切换**　以下示例用回车打开弹窗、读取标题、关闭本次打开的弹窗并返回来源页。

```json
{
  "name": "ego_act",
  "arguments": {
    "space": "目录",
    "steps": [
      { "op": "popup", "target": "#details", "trigger": { "op": "press", "key": "Enter" } },
      { "op": "collect", "extract": "h1" },
      { "op": "closePage" }
    ]
  }
}
```

- `switchPage` 的 `page` 可填已确认的标签，如 `p2`，也可用 `start` 指向本次起始页，或 `opener` 指向当前弹窗来源页。切换前请松开按键和鼠标。
- `closePage` 默认关闭当前弹窗，可指定 `page`。只处理这批步骤用 `popup` 打开且仍属于助手的页面。嵌套弹窗从最内层开始关闭。
- `popup`、`ego_download` 和配置了 `chooser: true` 的 `ego_upload` 都会先监听事件，再对 `target` 执行动作。默认单击，也支持 `"trigger":{"op":"dblclick"}` 和 `"trigger":{"op":"press","key":"Enter"}`。已有文件输入框直接使用 `ego_upload` 的 `files`。
