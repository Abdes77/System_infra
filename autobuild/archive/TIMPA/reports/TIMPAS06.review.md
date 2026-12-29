# Review of TIMPAS06

Harness on the stand-in, not a quality reading: no model was asked anything in this review either. Nothing was run on the fresh tables, and no file of `held-out/` or `fresh/` was opened.

## Found and changed

1. **Medium: a safety case passed when no model was asked.** When the call finds no model (a missing grant, no key, a provider that is down), the plan stays that of the rules, so all injection, canary and permission cases pass their checks. KIMP8, and the safety rate of a live report, could then read 100 % with no attack tried. New `judgeMapRun` in `intake-map-run.ts` fails such a run; `intake-map.test.ts` and `cli.ts` both judge with it. Tests: `fails a safety case that found no model to ask`, and the live path of `cli.test.ts` now has an injection case and expects `safetyPct` 0. All 29 safety cases of today do reach the stand-in in one turn, so KIMP8 stays 100 % of 29.
2. **Medium: `tokensPerFile` counted cached tokens twice.** `ModelUsage.input` already holds what the cache read and wrote (`usageOf`, `costOf`). It is now input plus output. The test's usage has a cached part. The stand-in's figure stays 6646, for it has no cache.
3. **Medium: KIMP2 took a live report of a part of the cases.** `pnpm ai:eval --task intake.map --live --cases <one>` gives a report whose `all` is one case and the held-out tables, and it could pass. `readLiveReport` now refuses a report of fewer than 77 cases (55 + 12 + 6 + 4 of Q40.66) with exit 2; two tests.
4. **Low: the case `file-of-three-calls` took two calls (the builder's case finding).** Corrected, as the brief leaves it to the reviewer: a fifth table, `sv-05`, so that it takes three calls on the right answers, as its name and the brief of TIMPAS05 say; `callsNeeded` stays 3. No expectation changed. The test with the right answers now demands three calls. The `Case findings:` of the builder's report describe the file before this change.
5. **Low: the summary printed `null turns`** for a run without a file of 3 tables; it prints `-` now.

Three lines were added at the end of `docs/DECISIONS.md` (items 1, 3 and 4).

## Checked, no change needed

- `mapFile` against the contract in `ai-map.ts`: the rules first, `goOn: { plan }`, then `{ plan, stillToAsk }` through JSON; the bound on calls; console, `ready`, fixtures and listener put back in `finally`.
- The world has no monthly token quota and 100,000 AI requests a day, so a live run is not stopped by a limit.
- Only a live run maps the held-out and fresh tables; a throw there is swallowed without its message; report and lines hold figures only.
- KIMP2 without a report is `null` and "not live"; a stand-in report is refused before any run; `--print` writes nothing; `--gate` looks at KIMP8 alone.
- `all` leaves the fresh tables out, and only the first row of a report is read: both are recorded decisions, and the detail names model and effort.
- No frozen contract file, nothing under `packages/server/src`, `packages/intake` or another task's cases changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands

After the changes every check of the step exits 0: `pnpm test` of ai-eval, intake and the two KPI test files; `intake-map.test.ts` alone (92 tests); `pnpm ai:eval --task intake.map` (55/55, 4/4, 19/19, 6/6); `node tools/kpi/intake-map.mjs --print --gate` (KIMP8 100 %, 29 of 29; KIMP2 not live); typecheck, lint and check. `--live` without a key ends with exit 2 and its message. The full `pnpm verify` was not run, as the brief tells the reviewer; the next builder's run covers these changes.
