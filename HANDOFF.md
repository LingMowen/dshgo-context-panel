# 交接文档 · dshgo-context-panel

更新：2026-12-01。本轮插件侧实现、紧凑原生布局改版与验证已完成；实体手机与实时宿主 Web 外观仍未验证。完整证据见 [本轮验收](docs/verification-2026-12-01.md)，操作与配置见 [中文说明](README.md) / [English](README.en.md)。此前版本保存在 `.work/round-20261201/baseline/HANDOFF.md`。

## 1. 项目和范围

独立 Node ESM 插件，同时提供 dsh-Go 原生 panel/composer strip 与经典 React Web 客户端。七页内容为概览、趋势、工具、文件、事件、压缩、编队；v2 主导航收为概览/趋势/更多，低频五页嵌套在更多内；两种客户端消费同一份 `contextData()`。

- 本目录没有 Git 仓库；本轮使用基线副本和 SHA-256 变更清单保留可审阅记录，没有初始化仓库或创建提交。
- 只读参考：`F:/编程/dsh/dshgo/hub/dsh-Go/`。宿主源码、用户 profile、用户会话没有修改。
- 插件展示/存储上限不会删除引擎上下文。
- 本轮未安装到当前用户 profile，也未发布。

## 2. 保留的设计决策

1. **插件实现，宿主只读**：既有 `dshGo`、`webServer` 与 `systemPrompt` 契约足以承载本轮能力。
2. **默认 v2，明确旧能力才回退 v1**：v2 主导航为概览/趋势/更多，更多中以 accordion 收纳工具/文件/事件/压缩/编队；v1 使用顺序长列表兜底。两种视图均显示归档状态与洞察。
3. **共用数据，分别呈现**：宿主原生组件有固定样式和预算；Web 使用 React 自适应布局。数字、来源和统计口径集中在采集层与 `contextData()`。
4. **会话隔离**：原生偏好和压缩状态按 session 保存并限制数量；Web 参数只作用于当前请求，客户端保存自己的会话偏好。
5. **来源明确，未知保持未知**：投影 → tokenMeter → 最近完整调用估算；无法证明的 usage 不伪造为 0。中断调用标记 partial。
6. **归档显式开启和选址**：`archiveEnabled: true` 且提供绝对 `archivePath` 才落盘，避免默认路径跨 profile 混用。默认无磁盘写入。
7. **废弃锁保守处理**：不自动删除旧锁。检查后删除存在 TOCTOU，会让两个写者同时进入；因此报告错误并要求停写后人工恢复。
8. **依赖保持简单**：新增能力只用 Node 内置模块，不增加运行时依赖。

## 3. 模块职责

| 模块 | 职责 |
| --- | --- |
| `lib/config.js` | 冻结默认值、有限整数边界、Unicode 裁剪、有界偏好映射 |
| `lib/collect.js` | 服务适配、usage 样本结算/去重、趋势、工具/文件/事件、会话压缩状态 |
| `lib/session-events.js` | 会话事件源：`sessionPersistence` 冷读 + `session/event` 增量、按 `seq` 去重、按 `maxNodes×8` 与 `maxSessions` 设界；保留 `snapshotEvents()` 兜底 |
| `lib/index.js` | 单次有界事件快照，panel/strip 注册、刷新、偏好、归档与提示词接线 |
| `lib/view.js` | 公共 `contextData()`、v2/v1 声明、strip 与摘要 |
| `lib/prompts.js` | 可选字面量 `systemPrompt.section`，采用宿主部署前后缀顺序 |
| `lib/archive.js` | 数值记录验证、滚动 7/30 天统计、合并、原子持久化 |
| `lib/archive-lock.js` | 写者互斥、锁所有权、保守恢复 |
| `lib/prices.js` | 内置价目表：10 家厂商 167 条，USD / 1M tokens；DeepSeek 用官方峰谷两档 |
| `lib/pricing.js` | 模型前缀匹配、峰谷判定、缓存抵扣与费用估算，支持配置覆盖 |
| `lib/web-panel.js` | 两条只读 Web 路由、同源检查、请求级选项 |
| `web/client.js` | 经典脚本客户端，七页、排序、ARIA、键盘与竞态处理 |
| `test/` | 数据口径、边界、并发、视图绑定与客户端契约回归 |
| `preview/browser-verify.mjs` | Playwright skill runner 输入，实际客户端与公共数据 fixture 渲染 |
| `preview/native-verify.mjs` | Flutter PluginView 预览输入，展开目标“更多”分组后逐页生成明暗主题截图 |

清单实际键名为 `dshGo` 和 `dsh`；原生注入为 `ctx.inject(['dshGo'], …)`，不是 `DSHGo`。Web 的 `sidebar.panellist` 与 `main` 使用相同插件 id：`DSHgo-context-panel`。

## 4. 数据口径

- 每次当前会话读取只取一份 `snapshotEvents()`，先按 `maxNodes` 截尾，再交给各采集器；`maxNodes=0` 完全跳过事件读取。宿主生成完整快照的成本不由插件控制。
- 终态 message/attempt 使用有效 usage；同一 turn/step 的终态取代 provisional chunk，不抹除其他 step。缺少 turn 的样本保持独立；输入含实际提供的 cache read/write 桶。
- `reported` 可证明字段存在时接受显式 0；旧式归一化的 0 缺少存在性证据时省略样本。
- 分区缺失显示未知。可计算的已占压力差额单列“未分类”；空闲由窗口减压力得出，不能把未分类当空闲。
- `maxOutputTokens`/`maxTokens` 显示“输出 token 上限”；只有 `requestTokenLimit` 时显示“请求 token 上限”。内部兼容字段 `requestLimit` 通过 `requestLimitKind` 说明来源。
- 文件活动来自可识别的工具参数与路径摘要，不代表完整文件审计；工具消息别名按调用 id 去重。
- 归档只观察启用后收到的有效终态事件，没有全历史回填；7/30 天统计受保留数量及 30 天期限影响，文案明确为“观察到的调用”。
- 归档最多附带一个模型标识（截断 64 码点）用于按模型计价；它是标识，不含对话文本、工具参数或文件内容。

## 5. 配置、归档和恢复

完整默认值和范围以 `lib/config.js` 为准，双语 README 有对照表。零上限在允许的字段上确实生效，不会因 `slice(-0)` 读回全部日志。

归档要求版本 1 数值记录，session 和事件键均哈希化；不保存会话文本、工具参数或文件内容。读取/写入上限 8 MiB，最多 20000 条；校验失败保留原文件并显示错误。写入在独占 `.lock` 内合并磁盘记录，写临时文件、同步并 rename；修订号防止异步写入期间新事件被误标为已保存。

- `ARCHIVE_BUSY`：存活或无法确认的锁；最多等待约 4 秒，不自动删锁。
- `ARCHIVE_ABANDONED`：确认原写者已不存在，仍保留锁，避免竞争删除。
- 恢复：停止使用同一路径的全部归档写者，检查后人工移除对应 `.lock`，再重试。
- 多实例共享路径可串行合并；各实例的界面不是跨进程推送同步，需后续读取/写入或重载刷新。
- 计费：`insights().cost` 按模型汇总 7/30 天费用，页面上是「更多 → 编队」的四至五行明细；归档未启用时只提示需要归档。
- 价目：`pricingPeak` 决定按调用时刻自动分峰谷还是固定一档，`pricingModels` 覆盖单字段，`pricingCurrency` 只改显示币种（内置价目本身是 USD）。
- 口径：缓存命中量按 `min(cacheRead, input)` 计价，其余输入按未命中价，输出单独计价；未收录模型显示「未计价」而不猜价。数字是估算，不是账单。

## 6. 运行与验证

在插件目录执行：

```powershell
node --test test/*.test.js
node --check web/client.js
node ../dsh-Go/sdk/plugin-kit/bin/check.mjs . --load
node "$env:USERPROFILE/.agents/skills/playwright/run.js" ./preview/browser-verify.mjs
```

最后一条使用已安装的 Playwright skill runner 与 Edge，需能获取测试用 React 18.3.1 UMD。脚本是 runner 输入，不是直接运行的 ESM；输出目录默认带时间戳，每轮独立。可用 `DSHGO_CONTEXT_PANEL_ROOT`、`DSHGO_CONTEXT_PANEL_OUT` 指定根目录和新的输出位置。

本轮验收：75/75 单元/回归测试；客户端语法 exit 0；SDK `--load` exit 0；浏览器 28 个页面/尺寸组合通过，另验证键盘、陈旧响应、会话选择与偏好。Flutter PluginView 预览 9 组/18 张主题图，无致命诊断且 scroll extent 为 0；仅表示离线原生渲染，不表示连接宿主或真机点击。最终命令结果与截图路径见验收报告。SDK 的对比度自动校正提示仍保留，不等于测试失败。

历史隔离引擎加载证据仅证明路由和 boot 载荷接入；不冒充本轮实时宿主外观验证。复跑引擎使用独立 `DSH_HOME`（既有 `E:/dev/DSHgo-webcheck`、profile `webcheck`、端口 6997），不可改当前用户 profile。

## 7. 预览与宿主限制

- 原生七页共用一份 payload，预算合计 ≤120 组件、depth ≤8、32 KiB，绑定与预算均由测试覆盖。
- 趋势明细已从四列表格改为列表，避开窄屏缓存列裁剪；v2 主导航和低频内容也已收紧，避免七项标签在首屏占满多行。宿主折线负刻度、原生标签文字缩放折行、v1 trailing 截断仍需实体设备确认或单独宿主评审。
- badge/tag 文案绑定的宿主校验兼容问题使用 text 节点绕开。
- strip 是数据，由 App 绘制；`view-strip-*.json` 只是预览代理。
- 既有 Flutter 预览在中文路径出现 shaderc 错误；可使用已有 ASCII 副本 `E:/dev/_preview_repo/DSH-Go` 与测试字体 `E:/dev/_preview_repo/test-fonts`。SDK `--out` 必须选不存在的目录。
- 历史 PNG 在 `E:/dev/preview-out/DSHgo-context-*` 与项目 `preview/sheets*`；本轮新产物独立保存，旧图未覆盖。

本次紧凑布局的原生截图证据写入 `docs/verification-2026-12-01.md`；原生预览脚本会为每轮生成新的 `preview/native-round-<stamp>/`，不覆盖旧图。

最终原生截图与逐图机器诊断见 `preview/native-round-20261201-1796102785850/` 及 [验收报告](docs/verification-2026-12-01.md)。预览会展开正在截图的“更多”分组；产品默认 `expanded:false` 仍为全折叠。

## 8. 后续工作

1. 实体手机安装，验证七页、触摸、文字缩放、状态条和原生图表。
2. 在隔离 profile 中打开真实宿主 Web，验证实时数据、路由与外观联动。
3. 如需修宿主图表/组件，另行审阅 dsh-Go 变更；当前只读边界保持。

展示边界、会话隔离、可选提示词、数值归档和洞察已实现，不应重新列为等待宿主支持的功能。后续修改从公共数据契约与回归测试开始。
