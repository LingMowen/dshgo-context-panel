# 面板预览与复现

当前原生 v2 面板主导航为概览、趋势、更多；更多中包含工具、文件、事件、压缩、编队五个折叠分组。v1 使用顺序长列表。两种视图均消费公共 `contextData()`，真实统计逻辑集中在采集层。

## 最新原生截图

- [浅色：概览 / 趋势 / 编队](native-round-20261201-1796102785850/native-overview-trend-fleet-light.png)
- [深色：概览 / 趋势 / 编队](native-round-20261201-1796102785850/native-overview-trend-fleet-dark.png)
- [320px、1.3 倍字号趋势](native-round-20261201-1796102785850/trend-zh-320-scale13-light.png)
- [逐图机器诊断](native-round-20261201-1796102785850/native-verification.json)

最终一批共 9 组条件、18 张明暗图，无致命诊断。它们来自 App 的 Flutter `PluginView`，但不是实体手机、实际点击或实时宿主连接验证。宿主折线仍显示负刻度；本轮保持宿主只读。

## 原生渲染

在插件根目录运行：

```powershell
node ./preview/native-verify.mjs
```

需要已准备的 Flutter 和 App checkout。可用 `DSHGO_PREVIEW_CHECKOUT`、`DSHGO_PREVIEW_FLUTTER`、`DSH_TEST_FONT_DIR` 覆盖环境，默认使用已有 ASCII 路径副本，避免中文路径 shaderc 问题。每轮创建新的输入/输出目录，旧图保留。预览时会前置目标页，并展开正在截图的“更多”分组；产品默认仍全收起。此方式仅检查渲染，不会触发插件动作。strip 是纯数据，代理视图不代表真实输入框状态条。

## 单独导出 JSON

```powershell
node ./preview/export.mjs
```

默认写入新的 `preview/export-<timestamp>/`。可用 `DSHGO_PREVIEW_EXPORT_OUT` 指定尚不存在的目录。输出包含当前 v2/v1、双语数据、七个可渲染的逐页变体以及 strip 代理。目标分组只在导出副本中前置/展开，主视图不受影响。SDK renderer 的 `--out` 同样必须使用不存在的新目录。

## Web 浏览器验证

```powershell
node "$env:USERPROFILE/.agents/skills/playwright/run.js" ./preview/browser-verify.mjs
```

使用 Playwright/Edge、实际 Web 客户端和公共数据 fixture，覆盖四组宽度/语言/主题组合 × 七页，以及键盘、请求竞态和偏好保持。它不等于实时宿主路由验证。完整边界和命令结果见 [验收报告](../docs/verification-2026-12-01.md)。
