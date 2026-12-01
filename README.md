# 上下文面板 · `dshgo-context-panel`

独立的 DSH 插件：在 dsh-Go 原生界面和 DSH Web 中展示当前会话的上下文占用、分区、趋势、工具/文件活动、事件、压缩历史和多会话编队。两条界面路线共用 `lib/collect.js` 与 `contextData()`，不修改只读参考仓库 `dsh-Go`。

## 界面截图

概览突出上下文占用与剩余容量；趋势展示调用用量；「更多」收纳工具、文件、事件、压缩和多会话编队。

### 浅色主题

![Go 原生浅色界面：概览、趋势与编队](https://raw.githubusercontent.com/LingMowen/dshgo-context-panel/26042c4bc65761c46356415844a92aa3dc8eeaba/preview/native-round-20261201-1796102785850/native-overview-trend-fleet-light.png)

### 深色主题

![Go 原生深色界面：概览、趋势与编队](https://raw.githubusercontent.com/LingMowen/dshgo-context-panel/26042c4bc65761c46356415844a92aa3dc8eeaba/preview/native-round-20261201-1796102785850/native-overview-trend-fleet-dark.png)

截图由实际 Flutter `PluginView` 使用示例数据离线渲染，展示当前紧凑原生布局；实体手机与连接宿主的交互仍待验证。

## 能力

- composer strip：短状态条，例如 `上下文 63% · 632k/1M`，最多 24 个 Unicode 码点。
- 原生 v2 面板：概览、趋势、更多（内含工具/文件/事件/压缩/编队）七页；主占用卡优先，低频详情和趋势设置默认收起；旧客户端自动回退 v1 长列表。
- Web 面板：经典脚本客户端，同源路由 `/api/DSHgo-context-panel/data` 与 `/sessions`，窄屏支持横向标签滚动、键盘切页、ARIA tab 语义。
- 数据退化顺序：`sessionProjections` → `tokenMeter` → 最近一次完整模型调用；不完整或无法证明的 usage 显示为未知，不伪造为零。
- 可选提示词前后缀：通过宿主 `systemPrompt.section` 注册，默认关闭，按宿主部署前缀/后缀顺序排列，文本按字面量处理。
- 可选数值归档：只保存哈希会话/序号、时间、输入/输出/cache 数值和 committed 标记，不保存对话、工具参数或文件内容；提供 7 天/30 天观察统计。
- 事件统计与命令排行：从会话事件日志直接统计轮次、步骤、请求、工具调用、命令与压缩，并给出首 token/生成/工具耗时和最近的命令及其退出码。

## 安装

```powershell
dsh plugin --profile web add "F:\编程\dsh\dshgo\hub\dshgo-context-panel"
dsh --profile web --port 6993 --no-open
```

原生入口位于会话详情的插件页和「全部功能」；Web 入口是侧栏的「Go 上下文 / Go Context」。

## 配置

`apply(ctx, options)` 接受以下插件侧配置。所有上限只限制本插件读取、展示或存储的数量，**不会删除或裁剪引擎上下文**。

| 配置 | 默认值 | 范围/说明 |
| --- | ---: | --- |
| `maxNodes` | 2000 | 0–20000；插件扫描/展示的事件上限，0 跳过事件读取 |
| `maxKeptTurns` | 12 | 0–60；保留的 turn 趋势与模型调用数 |
| `maxRequestSteps` | 12 | 0–60；step 粒度趋势点上限 |
| `maxEvents` | 20 | 0–20；事件流上限 |
| `maxFileOps` | 12 | 0–12；文件活动上限 |
| `maxArchiveNodes` | 5000 | 归档记录上限，范围 0–20000 |
| `maxCommandChars` | 160 | 16–240；工具名、路径和文案的 Unicode 码点上限 |
| `maxSessions` | 128 | 1–256；内存中的会话偏好/压缩状态上限 |
| `archiveEnabled` | `false` | 必须显式为 `true` 才落盘 |
| `archivePath` | `''` | 归档启用时必须是绝对路径；没有默认落点 |
| `promptPrefix` / `promptSuffix` | `''` | 空白不注册；非空按字面量注入 |
| `pricingPeak` | `'auto'` | `'auto'` / `'peak'` / `'offpeak'`；按调用时刻自动区分峰谷，或固定一档 |
| `pricingCurrency` | `'USD'` | 三位货币代码；内置价目本身以 USD / 1M tokens 计 |
| `pricingModels` | `{}` | 价目覆盖：`{ '<模型前缀>': { cacheHit, cacheMiss, output } }`，字段为数字或 `[谷时, 峰时]` |

原生排序和粒度偏好按 session 隔离；Web 查询参数是请求级的，不会改写原生偏好，也不会泄漏到其他会话。

### 事件统计与耗时

事件来自宿主的会话持久层：插件在有 `sessionPersistence` 时冷读一次历史（`open → read(0) → close`），之后靠 `session/event` 增量追加，并按 `seq` 去重合并；没有持久层时退回测试/旧桥的 `snapshotEvents()`，两者都没有则相关页签为空而不是编造数据。

- 「概览 → 事件统计」给出全会话的轮次、步骤、请求、工具调用、命令、压缩次数与压缩遮蔽 token，不受趋势窗口限制。
- 同一处给出首 token 平均耗时（`step/start` 到首条流式分片）、生成时长（流式分片首末差）与工具总耗时（`tool/call` 到对应 `tool/result`）。
- 「概览 → 命令排行」按调用取工具实参里的 `cmd`/`command`/`script`，配对结果里的 `exitCode` 标注退出码或失败；命令文本只在本机界面展示，不写入归档。
- 局限：宿主没有给出 `system`/`tools` 的 token 明细，占用环仍使用引擎整体给出的分区值，本插件不按字符数反推。

### 用量计费估算

开启本地归档后，「更多 → 编队」会按模型汇总并估算费用：7 天总额、按模型四至五行明细，以及价目来源说明。

- 内置价目覆盖 10 家厂商（DeepSeek、OpenAI、Anthropic、Google、Qwen/Alibaba、Mistral、Moonshot、MiniMax、xAI、Zhipu），共 167 条，单位是 USD / 1M tokens。
- DeepSeek 使用官方峰谷两档价：峰时为 UTC 01:00–04:00 与 06:00–10:00 的工作日，其余时段为谷时（半价）。其他厂商只有一档价。
- 缓存命中部分按 `cacheHit` 计价，其余输入按 `cacheMiss`，输出单独计价；缓存 token 多于输入时按输入封顶。
- 未收录模型标为「未计价」，不会猜价；没有模型标识的旧记录归入「未知模型」一行。
- 归档只多存一个模型标识（截断 64 码点）与数值用量，不含提示词、工具参数或对话正文。
- 结果是估算，不是账单；实际扣费以服务商账单为准。

### 归档并发恢复

归档使用绝对路径、8 MiB 读取上限、临时文件 + `rename` 原子替换和短时 `.lock`。归档写者遇到其他锁会等待；遇到存活锁或检测到已废弃锁时**不会自动删除**，而是保留锁并报告 `ARCHIVE_BUSY` 或 `ARCHIVE_ABANDONED`。确认没有其他写者后，再由运维手工删除对应 `.lock` 并重试，避免检查后删除造成双写者。

## 数据边界

- `assistant/message` 和 `assistant/attempt` 只有在 input/output 可证明为非负安全整数时进入趋势；流式 chunk 只作为未结算样本，终态样本优先。
- `contextBreakdown` 缺失桶显示未知；可计算的压力差额单列为「未分类」，不能误报成空闲。
- 文件排行只保留识别到的路径摘要和行数；显示文案按 `maxCommandChars` 裁剪。
- 归档洞察写明「观察到的调用」，不是全历史账本；缓存值仅统计数据中实际提供的 cache 字段。
- 归档额外保留模型标识（截断 64 码点）用于按模型计价；它是标识，不是对话内容。

## 目录与职责

```text
lib/config.js       配置默认值、整数边界、Unicode 裁剪、有界偏好
lib/collect.js      宿主服务适配、usage 去重、趋势/事件/文件/压缩采集
lib/view.js         v2/v1 视图、contextData、strip 文案
lib/index.js        原生 panel/strip、事件刷新、会话隔离、归档/提示词接线
lib/archive.js      数值归档、7/30 天洞察、原子写入
lib/archive-lock.js .lock 所有权与保守恢复
lib/prompts.js      systemPrompt.section 的可选前后缀
lib/web-panel.js    Web 路由、同源栅栏、请求级开关
web/client.js       无构建经典脚本 Web 客户端
preview/            可复现输入与截图/JSON 验证产物
test/               单元、边界、并发、Web 和客户端契约测试
```

## 校验

在插件目录执行：

```powershell
node ..\dsh-Go\sdk\plugin-kit\bin\check.mjs . --load
node --test test/*.test.js
node --check web\client.js
```

浏览器版可用 `preview/browser-verify.mjs` 通过 Playwright + 已安装 Edge 运行；它使用 `contextData()` fixture 和实际 `web/client.js`，覆盖 320/390/768/1280 宽度、zh/en、明暗主题、七页、键盘切页、请求竞态和请求级偏好。该验证不等同于真实宿主 Web 路由或实体手机验证。输出默认写入带时间戳的新目录 `preview/round-YYYYMMDD-<timestamp>/`，不能覆盖既有截图。

该文件是 Playwright skill runner 的输入，不能直接当作 ESM 执行。运行方式：

```powershell
node "$env:USERPROFILE/.agents/skills/playwright/run.js" ./preview/browser-verify.mjs
```

需要已安装 Playwright/Edge，以及测试用 React 18.3.1 UMD 的网络访问；不是插件运行时依赖。验收与未验证范围见 [本轮报告](docs/verification-2026-12-01.md)。

原生 Flutter 排版预览使用当前插件的 `contextView()` / `contextData()` 与准备好的 App 解析器，按紧凑主导航逐页输出明暗主题，额外覆盖 320px 大字号趋势和英文概览：

```powershell
node ./preview/native-verify.mjs
```

可用 `DSHGO_PREVIEW_CHECKOUT`、`DSHGO_PREVIEW_FLUTTER`、`DSH_TEST_FONT_DIR` 覆盖本机渲染环境；默认使用已有 ASCII 路径副本。它不执行插件动作，不模拟实体手机，也不把 strip 数据代理当实际输入框状态条。

真实引擎加载应使用独立 `DSH_HOME`，不要触碰用户 profile：

```powershell
$env:ELECTRON_RUN_AS_NODE='1'; $env:DSH_HOME='E:\dev\DSHgo-webcheck'
dsh --profile webcheck --from-default-profile web --dump-config
dsh plugin --profile webcheck add <本目录> --offline
dsh --profile webcheck --port 6997 --no-open
```

## 已知范围

- 本轮未修改 `dsh-Go`，也未宣称实体手机安装或真实宿主浏览器截图已完成。
- 原生宿主仍可能在窄屏裁剪表格第 4 列、折线图 y 轴负刻度；这是宿主组件行为，插件已把趋势明细改成窄屏更稳的列表行。
- strip 在 SDK 中是纯数据，`preview/view-strip-*.json` 只是代理出图，不是真实 strip 视图。
- `maxNodes`、`maxArchiveNodes` 等是插件自有边界，不是上下文裁剪旋钮。
