# 上下文面板：2026-12-01 本轮验收

## 结论与边界

插件侧一轮实现、回归、独立审阅整改和文档收尾已完成。上一轮测试 **72/72**；紧凑原生布局改版后为 **75/75**；加入内置价目与按模型计费后为 **87/87**；接入真实事件源、事件统计与命令排行后为 **101/101**。SDK 加载与客户端语法均 exit 0，实际 Web 客户端的 fixture 浏览器检查 **28/28**、页面错误 0。实体手机与实时宿主 Web 外观没有验证；本报告不把 fixture、SDK 或历史隔离引擎证据等同于真机通过。

本轮没有修改只读宿主 dsh-Go、当前用户 profile 或用户会话，没有发布或安装到当前 profile，没有新增运行时依赖。目录没有 Git 仓库，使用基线副本和 [SHA-256 变更清单](changes-2026-12-01.json) 保留审阅入口。

## 已交付的变化

| 变化 | 实际行为与维护理由 |
| --- | --- |
| 会话隔离 | 原生偏好和压缩状态按 session 隔离并限制数量；Web 选项请求级生效，客户端忽略陈旧响应 |
| 统计修正 | 终态覆盖同 turn/step 的 provisional 样本；缺失 turn 不合并；工具别名去重；未知 usage 不伪造为零；中断标记 partial |
| 压力与标签 | 区分真实空闲和未分类占用；输出上限与请求上限采用不同标签 |
| 真实配置边界 | 所有展示/保留数量配置接入实际数据流，零值边界有效，Unicode 按码点裁剪；不会裁剪引擎上下文 |
| 提示词扩展 | 可选字面量前后缀，通过宿主管理的 section 与部署顺序注册；空白默认不注册 |
| 数值归档 | 默认关闭，要求绝对路径；校验与 8 MiB 上限、30 天/条数保留、哈希键、并发合并、原子替换、错误可见 |
| 归档锁 | 保留活锁和废弃锁，分别报告 BUSY/ABANDONED，避免自动清锁的 TOCTOU；停写后人工恢复步骤已记录 |
| 七页与兼容 | 原生趋势明细改为列表；v1/v2 都显示洞察；Web 横向标签、键盘/ARIA、44px 操作目标、窄屏布局 |
| Web 渲染修复 | 修复工厂提前 return 导致样式初始化不可达的实际渲染失败；保留无构建经典客户端 |
| 可复现资料 | 双语 README、重写交接、完成计划、浏览器脚本、新目录截图和变更清单 |

## 本次原生布局改版

在保持七页数据接口、动作 ID 和 v1 兼容视图不变的前提下，v2 原生面板改为紧凑监控层级：主导航只保留“概览 / 趋势 / 更多”，五个低频页嵌入“更多”；概览突出占用、剩余和最近输入，分区与模型详情默认收起；趋势先显示图表，两个筛选归入默认收起的“趋势设置”。此改动只触及插件 view tree 与文案密度，不修改只读 dsh-Go 宿主。

## 用量计费估算（0.1.2）

归档启用后，编队页按模型汇总 7/30 天费用。价目来源与口径：

- 内置 `lib/prices.js` 共 **167 条**、**10 家厂商**（Alibaba 29、Anthropic 14、DeepSeek 3、Google 23、MiniMax 8、Mistral 20、Moonshot 6、OpenAI 39、xAI 7、Zhipu 18），单位 USD / 1M tokens，抓取日期 2026-12-01。
- DeepSeek 三行改用官方峰谷两档价（`deepseek-flash` 与 `deepseek-v4-flash` 相同，`deepseek-v4-pro` 独立），其余厂商单档。
- 聚合源 `https://models.dev/api.json` 的 DeepSeek 数字与官方页一致（0.15 / 0.6 / 0.003 与 0.66 / 1.98 / 0.022），因此用它补齐其他厂商；Claude 与 OpenAI 官方定价页在该网络环境分别被地区限制与 403 拦截，**没有手抄**。
- 未知模型显示「未计价」，`priced: false`、`vendor: null`；旧版无模型字段的归档记录归入「未知模型」，不猜测。

`test/pricing.test.js` 6 项（峰谷边界、最长前缀匹配、厂商覆盖、缓存抵扣与峰时价格、未知模型、配置覆盖）与 `test/cost.test.js` 6 项（谷价落盘、峰时翻倍、未收录、旧文件兼容、覆盖输出价、模型名截断）全部通过；计算示例：`deepseek-v4-pro` 输入 150（缓存 50）+ 输出 10 在谷时为 0.0000869 USD，峰时翻倍。

## 真实事件源与统计（0.1.3）

此前所有页签的数据都依赖 `session.snapshotEvents()`，而该方法只存在于测试替身：宿主 SDK 类型与真实会话记录里都没有它，因此在真实宿主下事件、工具、文件、压缩会为空。此轮改为真实通道：

- 新模块 `lib/session-events.js`：`sessionPersistence.open(id,'read')` → `read(0)` → `close()` 冷读一次历史，之后由 `session/event` 增量追加；按 `seq` 去重合并；冷读期间到达的实时事件不丢；按 `maxNodes × 8`（下限 200、上限 20000）与 `maxSessions`（上限 32）设界并 LRU 淘汰；保留 `snapshotEvents()` 作为测试/旧桥兜底。
- 真实事件形状来自只读解码一份 73 MB 会话记录（46365 帧 / 81266 事件），只统计字段名，未输出任何正文：`step/start`、`assistant/message`（含 `usage` 与 `stream[].time`）、`tool/call`（`callId`/`name`/JSON `arguments`）、`tool/result`（`message.toolCallId`、`meta.opsShell.exitCode`）、`request/header`（153 个工具定义，**没有任何 token 字段**）、`request/context`、`compaction/summary`（`shadowedTokenCount`）。
- 由此新增可精确计算并已在界面呈现的指标：全会话轮次/步骤/请求/工具调用/命令/压缩次数与压缩遮蔽 token；首 token 平均耗时、生成时长、工具总耗时；命令排行与退出码。
- 新增 `test/session-events.test.js` 6 项与 `test/real-events.test.js` 8 项，全部通过；全量 **101/101**，`node --check` 干净，fixture 浏览器检查仍 **28/28**、页面错误 0。
- 仍然只能近似或无法对齐的部分：`system`/`tools` 没有 token 明细，占用环继续使用引擎给出的整体分区值，不按字符数反推；实体设备、真实宿主 Web 外观、真实点击仍未验证。

## 最终执行结果

以下命令在插件根目录执行，均为本轮最终源码上的结果：

| 验证 | 命令/范围 | 结果 |
| --- | --- | --- |
| 单元与回归 | `node --test test/*.test.js` | 75 tests / 75 pass / 0 fail，约 4.8 秒 |
| 客户端语法 | `node --check web/client.js` | exit 0 |
| 插件 SDK | `node ../dsh-Go/sdk/plugin-kit/bin/check.mjs . --load` | exit 0；1 strip、1 panel；2 个宿主半侧；中英文与两个落点共 4 组视图均能显示 |
| SDK 提示 | 颜色对比度 | 每组 11 条对比度自动校正提示，无致命诊断 |
| 浏览器 | Edge/Chromium，实际 `web/client.js` + `contextData()` fixture | 28 组检查通过；文档横向溢出 0；pageerror 0 |
| 浏览器交互 | 键盘、快速切换会话、陈旧响应、刷新偏好、全部会话 | 全部通过 |
| 原生 Flutter | App `PluginView`，9 个页面/尺寸/语言组合 × 明暗主题 | 18 张图；0 致命视图错误；报告中的 scroll extent 均为 0；宿主未连接、未触发真实动作 |
| 原生契约 | v1/v2、中英文绑定、结构、预算 | 包含在 75 项测试中；≤120 组件/depth 8/32 KiB |

浏览器矩阵为 **320 中文浅色 / 390 英文深色 / 768 中文深色 / 1280 英文浅色 × 七页**。这是四组组合，不宣称覆盖所有宽度×语言×主题的全排列。

最新浏览器产物：

- [机器可读结果](../preview/round-20261201-1796108917277/web-verification.json)
- [320px 中文趋势](../preview/round-20261201-1796108917277/320-zh-light-1.png)
- [390px 英文编队、归档与按模型计费](../preview/round-20261201-1796108917277/390-en-dark-6.png)

复跑浏览器：

```powershell
node "$env:USERPROFILE/.agents/skills/playwright/run.js" ./preview/browser-verify.mjs
```

脚本是 Playwright skill runner 输入，需已安装 Playwright/Edge，并可下载测试用 React 18.3.1 UMD。默认输出带时间戳的新目录，旧截图保留。

原生截图对照（390px 概览 / 趋势 / 更多；“更多”预览时临时展开编队组，编队页含按模型计费卡）：

- [浅色总览图](../preview/native-round-20261201-1796124221860/native-overview-trend-fleet-light.png)
- [深色总览图](../preview/native-round-20261201-1796124221860/native-overview-trend-fleet-dark.png)
- [320px、1.3 倍字号趋势（浅色）](../preview/native-round-20261201-1796124221860/trend-zh-320-scale13-light.png)
- [完整机器诊断（9 组 / 18 主题图）](../preview/native-round-20261201-1796124221860/native-verification.json)

复跑原生 Flutter PluginView 截图：

```powershell
node ./preview/native-verify.mjs
```

需准备好 ASCII 路径下的 App 预览 checkout 与 Flutter；脚本为每轮新建唯一输入/输出目录并拒绝覆盖旧图。

## 回归与审阅记录

基线 42 项测试通过。本轮先对 usage、隔离、边界、同源、归档/提示词、显示等问题观察失败，再逐项实现；原实现增加到 72 项，本次紧凑布局再增加 3 项，最终为 75 项。最后新增的模型标签测试先观察到 `requestLimitKind` 缺失失败，修正采集与双语标签后通过。

复用一个只读 reviewer，没有重复派发实现代理。已整改审阅发现的归档并发合并、废弃锁删除竞态、未知 usage、跨 step 结算、原生/Web 偏好以及 v1 归档绑定问题。关键并发场景用真实临时文件系统验证；没有以无限模拟通过替代文件行为。

使用的技能包括 dsh-doc、brainstorming、frontend-design、writing-plans、executing-plans、test-driven-development、responsive-design、playwright、requesting-code-review、verification-before-completion；执行结果以命令输出为依据。

## 运维与后续验证

- 归档默认关闭；启用时使用独立绝对路径。统计是保留窗口中观察到的有效调用，不是完整历史账本，不回填旧会话。
- 活锁等待约 4 秒；废弃锁报告 `ARCHIVE_ABANDONED` 并保留。停用所有同路径写者后再人工检查/删除锁并重试；不自动删除用户文件。
- 多实例共享文件可串行合并，但各实例没有跨进程推送刷新。
- 实体手机安装、真实触摸交互与 strip 实际显示仍未验证；Flutter PluginView 预览只检查宿主渲染组件，不连接运行中的宿主会话。实时宿主 Web 的最终外观/数据联动同样待验证。
- 宿主折线负刻度、原生标签折行和 v1 trailing 截断仍属宿主/设备侧待确认事项。历史 Flutter preview 的 strip 是代理视图，不能作为实际 strip 证据。

维护入口：[交接](../HANDOFF.md)、[中文配置与复跑](../README.md)、[English](../README.en.md)、[完成计划](superpowers/plans/2026-12-01-maintainable-round.md)。
