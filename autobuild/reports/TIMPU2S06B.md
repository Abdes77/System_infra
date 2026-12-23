STATUS: DONE

`pnpm ai:eval --task intake.extract` runs the reading, `intake-extract-sizes.ts` measures the sizes, `tools/kpi/intake-extract.mjs` gives the readings. No model key is on this machine.

KIMP33: not live
KIMP33I: 0 (0 of 438 invented values count as through; target 0 of at least 100; on built wrong answers, no model)
KIMP35: 100 % (22 of 22 cases pass; 2 cases wait for a live run; the picture cases are TIMPU3's; the name of a column is the one place where a model's own words can reach the bundle)
Used and estimated: not live
Sizes: not measured

Verify: exit 0

## Done when

- `pnpm verify`: run in the background into `.tmp/timpu2s06b-verify.log`; it ends `verify: ok in 1541.6 s` and `exit 0`. No owned file changed after it.
- `pnpm ai:eval --task intake.extract`: exit 0 (quality 34/34, permission 3/3, injection 15/15, canary 6/6 on the stand-in).
- `pnpm ai:eval --task intake.extract --live` without a key: `ai:eval: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`, exit 2.
- The sizes command with `--live` without a key: `intake-extract-sizes: --live needs ANTHROPIC_API_KEY and AI_MODEL; nothing was run`, exit 2. Without `--live`: exit 0, three sizes printed, rows right 112 of 112 on the half `tune`, "the seconds mean nothing".
- `node tools/kpi/intake-extract.mjs --print --gate`: exit 0; prints KIMP33 as `not live: no model key; quality with a real model is not measured`.
- `pnpm test` on `cli.test.ts`, `intake-extract-sizes.test.ts`, `tools/kpi/test/ai.test.ts`, `tools/kpi/test/intake-extract.test.ts`: 4 files, 59 tests passed; 14 titled `reads:` (at least 10), 6 titled `sizes:` (at least 3).
- typecheck, lint and check (`node tools/verify.mjs --only ...`): exit 0 each. The brief's narrow tsc over `intake-extract*.ts` has no line about an `intake-extract` file.

Deviations:
- `speed` groups tokens, dollars, seconds per page and the share under 12 s; it and `usedOverEstimate` are null without `--live`.
- A turn without an answer counts as over 12 s.
- The KPI command writes only with `--step`, and refuses a live report that read fewer than the 12 documents of the half `read`.
- The sizes file imports `p95` and `median` of `tools/kpi` with `@ts-expect-error` (plain `.mjs`, no types).
- Each is a line in docs/DECISIONS.md under the existing heading `## Final build, track TIMPU2`.

Skipped:
- Live run of the evaluation and of the sizes (no key): item 12.TIMP-4 of docs/HUMAN_TODO.md, as the brief says; no new entry.

Existing code: nothing searched, this step is wiring of our own evaluation; `median`, `p95`, `costOf`, `scoreExtraction`, `runSuite` and `logRow` are reused.
