# Context panel · `dshgo-context-panel`

A standalone DSH plugin that shows context occupancy, breakdown, trends, tool/file activity, events, compaction history, and the live session fleet in both dsh-Go's native UI and DSH Web. Both routes share `lib/collect.js` and `contextData()`; the read-only `dsh-Go` reference repository is not modified.

## Screenshots

Overview highlights context occupancy and remaining capacity; Trend shows model-call usage; More groups tools, files, events, compaction, and the session fleet.

### Light theme

![Go native light theme: Overview, Trend, and Fleet](https://raw.githubusercontent.com/LingMowen/dshgo-context-panel/26042c4bc65761c46356415844a92aa3dc8eeaba/preview/native-round-20261201-1796102785850/native-overview-trend-fleet-light.png)

### Dark theme

![Go native dark theme: Overview, Trend, and Fleet](https://raw.githubusercontent.com/LingMowen/dshgo-context-panel/26042c4bc65761c46356415844a92aa3dc8eeaba/preview/native-round-20261201-1796102785850/native-overview-trend-fleet-dark.png)

These screenshots use fixture data rendered offline by the actual Flutter `PluginView`, showing the current compact native layout. Physical-device and connected-host interactions remain unverified.

## Features

- Composer strip: a compact status line such as `Context 63% · 632k/1M`, clipped to 24 Unicode code points.
- Native V2 panel: Overview, Trend, and More (tools/files/events/compaction/fleet) keep all seven content pages; the occupancy card leads and low-frequency details/settings start collapsed; old clients receive a V1 long-list fallback.
- Web panel: classic script client with the plugin-owned `/api/DSHgo-context-panel/data` and `/sessions` routes; narrow layouts support scrolling tabs, keyboard navigation, and ARIA tab semantics.
- Data fallback order: `sessionProjections` → `tokenMeter` → the latest complete model call. Incomplete or unproven usage is reported as unknown rather than invented zeroes.
- Optional prompt prefix/suffix: registered through the host's `systemPrompt.section`, disabled by default, ordered beside the deployment prefix/suffix, and kept literal.
- Optional numeric archive: stores only hashed session/sequence identifiers, timestamps, input/output/cache numbers, and committed flags. It never stores conversation text, tool arguments, or file contents, and exposes observed 7-day/30-day summaries.

## Install

```powershell
dsh plugin --profile web add "F:\编程\dsh\dshgo\hub\dshgo-context-panel"
dsh --profile web --port 6993 --no-open
```

The native entry appears in chat details and All features. The Web entry is the `Go Context` / `Go 上下文` sidebar row.

## Configuration

`apply(ctx, options)` accepts these plugin-side options. Every limit bounds what this plugin reads, displays, or stores; **it never deletes or trims engine context**.

| Option | Default | Range / meaning |
| --- | ---: | --- |
| `maxNodes` | 2000 | 0–20000; plugin event scan/display bound; 0 skips event reads |
| `maxKeptTurns` | 12 | 0–60; retained turn trend/model-call bound |
| `maxRequestSteps` | 12 | 0–60; step-granularity trend bound |
| `maxEvents` | 20 | 0–20; event feed bound |
| `maxFileOps` | 12 | 0–12; file activity bound |
| `maxArchiveNodes` | 5000 | archive record bound, 0–20000 |
| `maxCommandChars` | 160 | 16–240; Unicode code-point bound for names, paths, and copy |
| `maxSessions` | 128 | 1–256; in-memory session preference/compaction bound |
| `archiveEnabled` | `false` | must be explicitly `true` to write files |
| `archivePath` | `''` | required absolute path when archive is enabled; no default location |
| `promptPrefix` / `promptSuffix` | `''` | blank values register nothing; nonblank values stay literal |
| `pricingPeak` | `'auto'` | `'auto'`, `'peak'` or `'offpeak'`; auto picks the rate from each call's timestamp |
| `pricingCurrency` | `'USD'` | three-letter currency code; the shipped table is quoted in USD per 1M tokens |
| `pricingModels` | `{}` | price overrides `{ '<model prefix>': { cacheHit, cacheMiss, output } }`, each a number or `[offPeak, peak]` |

Native sorting and granularity are session-scoped. Web query choices are request-scoped and cannot mutate native defaults or leak between chats.

### Usage cost estimate

With the local archive enabled, **More → Fleet** groups observed calls by model and estimates cost: a 7-day total, four or five per-model rows, and the price source.

- The shipped table covers 10 vendors (DeepSeek, OpenAI, Anthropic, Google, Qwen/Alibaba, Mistral, Moonshot, MiniMax, xAI, Zhipu) with 167 rows, quoted in USD per 1M tokens.
- DeepSeek uses its published peak/off-peak pair: UTC 01:00–04:00 and 06:00–10:00 on weekdays are peak, every other hour is off-peak (half price). Other vendors have a single rate.
- Cached input is charged at `cacheHit`, the rest of the input at `cacheMiss`, and output separately; cached tokens above the input total are capped at the input.
- Models outside the table show as unpriced instead of being guessed; older records without a model id fall into an “Unknown model” row.
- The archive gains only a model id (clipped to 64 code points) plus numeric usage — never prompts, tool arguments or message text.
- Numbers are estimates, not a bill. The provider's invoice wins.

### Archive concurrency and recovery

The archive uses an absolute path, an 8 MiB read bound, temporary-file + `rename` replacement, and a short `.lock` lease. A writer waits for other locks; if it sees a live lock or an abandoned lock it **never unlinks it automatically**. It preserves the lock and reports `ARCHIVE_BUSY` or `ARCHIVE_ABANDONED`. After all writers have stopped, an operator can remove the lock file and retry. This conservative recovery avoids a check-then-unlink race that could admit two writers.

## Data boundaries

- `assistant/message` and `assistant/attempt` enter trends only when input/output are proven non-negative safe integers; stream chunks are provisional and terminal samples take precedence.
- Missing `contextBreakdown` buckets remain unknown; a computable pressure difference is shown separately as unclassified rather than falsely labelled free space.
- File ranking keeps only recognized path summaries and line counts; displayed text is clipped by `maxCommandChars`.
- Archive summaries are explicitly “observed calls”, not a full historical ledger; cache totals include only cache fields actually supplied by the source.
- The archive also keeps a model id (clipped to 64 code points) so costs can be grouped by model; it is an identifier, never message content.

## Layout

```text
lib/config.js       defaults, integer bounds, Unicode clipping, bounded preferences
lib/collect.js      host adapters, usage de-duplication, trends/events/files/compaction
lib/view.js         V2/V1 views, contextData, strip copy
lib/index.js        native panel/strip, refresh, session isolation, archive/prompt wiring
lib/archive.js      numeric archive, 7/30-day insights, atomic writes
lib/archive-lock.js .lock ownership and conservative recovery
lib/prompts.js      optional systemPrompt.section prefix/suffix
lib/web-panel.js    Web routes, same-origin fence, request-local switches
web/client.js       classic no-build Web client
preview/            reproducible inputs and verification artifacts
test/               unit, bounds, concurrency, Web, and client-contract tests
```

## Verification

Run from the plugin directory:

```powershell
node ..\dsh-Go\sdk\plugin-kit\bin\check.mjs . --load
node --test test/*.test.js
node --check web\client.js
```

The browser harness is `preview/browser-verify.mjs`. With Playwright and an installed Edge channel it uses fixture data from `contextData()` and the actual `web/client.js`, covering 320/390/768/1280 widths, zh/en, light/dark themes, all seven tabs, keyboard navigation, response races, and request-local preferences. It is not a live-host route test or a physical-device test. Write each run to a new timestamped `preview/round-YYYYMMDD-<timestamp>/` directory; do not overwrite existing screenshots.

The file is input for the Playwright skill runner, not a standalone ESM entry. Run:

```powershell
node "$env:USERPROFILE/.agents/skills/playwright/run.js" ./preview/browser-verify.mjs
```

This requires installed Playwright/Edge and network access to the test-only React 18.3.1 UMD files; these are not plugin runtime dependencies. See the [verification report](docs/verification-2026-12-01.md) for evidence and unverified scope.

Native Flutter layout previews use the current plugin's `contextView()` / `contextData()` and the prepared App parser. They render both themes for all seven pages, plus a 320px large-text trend and an English overview:

```powershell
node ./preview/native-verify.mjs
```

Override `DSHGO_PREVIEW_CHECKOUT`, `DSHGO_PREVIEW_FLUTTER`, and `DSH_TEST_FONT_DIR` for the prepared local renderer environment. The defaults use the existing ASCII checkout. This does not execute plugin actions, simulate a physical phone, or render real composer strip chrome.

For real-engine loading, use an isolated `DSH_HOME` and leave user profiles untouched:

```powershell
$env:ELECTRON_RUN_AS_NODE='1'; $env:DSH_HOME='E:\dev\DSHgo-webcheck'
dsh --profile webcheck --from-default-profile web --dump-config
dsh plugin --profile webcheck add <this directory> --offline
dsh --profile webcheck --port 6997 --no-open
```

## Known scope

- This round does not modify `dsh-Go`, and does not claim that a physical phone install or a real-host browser screenshot has been completed.
- Native host components may still crop the fourth narrow trend column or draw negative line-chart ticks. The plugin changes the trend detail to list rows, but host chart behavior remains a host-side issue.
- The SDK treats strips as data-only; `preview/view-strip-*.json` is a proxy for preview output, not the real strip chrome.
- `maxNodes`, `maxArchiveNodes`, and the other limits belong to this plugin; they are not context-trimming controls.
