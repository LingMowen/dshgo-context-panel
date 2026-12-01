# Context panel: maintainable implementation round

Goal: finish one plugin-only P0–P4 implementation and verification round. Keep seven content sections, v1 fallback, native controls and a shared data model. The approved compact redesign uses Overview / Trend / More navigation with five More accordion groups. Host P5 defects stay out of scope. Never delete engine context or user sessions, alter the live profile, or claim physical-device checks from previews.

## Design and contracts

- `config.js`: normalize finite integer display/storage limits centrally; export frozen defaults. maxNodes bounds the event slice scanned, maxKeptTurns bounds plotted/retained calls, maxArchiveNodes bounds optional numeric archive records, maxCommandChars bounds displayed strings. These limits affect this plugin only.
- `collect.js`: prefer final message usage, deduplicate chunk/attempt settlement by turn and step, composite turn/step grouping, per-session compaction state with bounded retention. Unknown values stay unknown.
- `index.js`: take one event snapshot per read. Session-keyed native preferences; stateless Web options. Register optional prompt prefix/suffix with managed systemPrompt.section at deployment persona orders, interpolate=false.
- `archive.js`: opt-in bounded atomic JSON snapshot of numeric per-session call summaries. Explicit absolute archivePath required; no implicit DSH_HOME path. No prompt/tool arguments, no inferred identity. Validate records, bounded file read, deduplicate stable call ids, visible load/write errors, UTC-independent rolling 7/30-day insight totals. Disposal flushes pending writes.
- `view.js` / `web/client.js`: same insight object in fleet tab, responsive native trend lists in place of clipping four-column table, unknown pressure not shown as zero/free. Web preferences retained in component only, stale requests ignored, hash parsing bounded.

## Execution

1. [x] Inspect baseline, host contracts and test harness; baseline tests 42/42.
2. [x] Preserve baseline in .work/round-20261201/baseline (no Git repository: use file copies instead of worktree/commit).
3. [x] RED: regressions for numeric formatting, dedup, grouping, invalid pressure, compaction isolation, config limits, origin checks and request-local Web switches.
4. [x] GREEN: implement adapter/state/config fixes, run full suite.
5. [x] RED/GREEN: prompt registration and archive opt-in/retention/restart/corruption/error tests; integrate fleet insights.
6. [x] Responsive/native payload and Web rendering checks at narrow/wide widths; preserve physical-device validation as unverified unless hardware available.
7. [x] Independent review, full tests, plugin-kit --load, syntax checks; update both READMEs and HANDOFF with measured evidence and remaining limitations.

Commands: bundled Node --test test/*.test.js; node ../dsh-Go/sdk/plugin-kit/bin/check.mjs . --load; node --check web/client.js. Use only the sibling host SDK in read-only mode. No new runtime dependencies.

Review focus: cross-session leakage; duplicate or unbounded usage; archive concurrency/recovery; false provenance; native schema budgets <=120 components/depth8/32KiB; stale Web responses; configurable limits never touch model context. Final evidence belongs in docs/verification-2026-12-01.md.
