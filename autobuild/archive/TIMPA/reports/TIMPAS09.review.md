# TIMPAS09 · review

Three faults in the new section of `docs/ARCHITECTURE.md`, all corrected there. No other file of the step needed a change. No code, test or frozen contract file was changed.

## Found and changed

1. **Medium: the caller's contract left out a case.** The section said that an empty `stillToAsk` means done. `proposeWithModel` also returns an empty list when nobody could be asked: the feature is off, the credit or allowance is used up, or no model is available (`notAsked` in `ai-map.ts`; SPEC Q40.64). TIMPS1 would have stored `[]` after a short outage, and the AI would never have been asked about that file again. The section now says so, that `dropped` holds `not_asked` for each table, and that a caller asks again later with `goOn: { plan }` without the list.
2. **Low: usage.** A turn for which the provider reports no output is counted at its estimate plus the whole output limit (`no_output` in `failureOf`). The section named only the estimate.
3. **Low: names.** The `samples` value `none` is the setting's value `names` (`part-40-core.md` 4.4), which HUMAN_TODO uses. The table now connects the two.

**For the chain session:** point 1 belongs with what TIMPS1 gets. The builder's report says only "`[]` means done".

## Checked and right

- KIMP8 (30 of 30), KIMP2 "not live", every figure of the fresh tables, the calls per file and the ceiling (368 of 369): the same when run again.
- Cost per file: measured again with a temporary test, removed afterwards: 20 files, 1.65 requests (at most 2), 21,723 characters (at most 29,179). The same.
- 85 cases: 55 quality, 20 injection, 6 canary, 4 permission.
- The limits, constants, order of the checks, what each `samples` value sends, the fallback model's second request and both `check` marks agree with the code.
- The open header forms: `Price 1000`, `Sales MN`, `SEK/1000`, `5M SEK` and `Price in euro` are still read as plain amounts; `MEUR` and `Tkr` are questions.
- No sentence calls a stand-in figure quality. No line of an earlier document was removed.

## Not run again

- `pnpm verify`: only documents changed. The builder's log ends with `exit 0`.
- K6: not measured again. The rows, `kpi.json` and the quoted figures of `origin/main` (70.3 ms, 319.91 kB) agree.

`docs/acceptance/suites.json` has new times from my run of `accept:run`; all three entries pass.

Ran: every check of this step in `autobuild/plan.json` after the change, all passed (the one on this report ran before the report existed); `node tools/kpi/intake-map.mjs --print`; the fresh and ceiling tests; the temporary cost and header test.

Read: the brief; the step's diff; the builder's report; `ai-map.ts`, `ai-map-request.ts`, `ai-map-open.ts`, `ai-map-types.ts` and `ai-map-util.ts`; the types and codes of `ai-map-answer.ts`; `ai/usage.ts`, `ai/tasks.ts`; the evaluation's run and figures files; SPEC Q40.63 to Q40.66; `part-40-core.md` 4.4 and 5.2; the reports of TIMPAS08C1 and TIMPAS08D; the DECISIONS lines of TIMPAS08 to TIMPAS09.
