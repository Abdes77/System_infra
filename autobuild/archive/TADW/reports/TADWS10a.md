STATUS: DONE

# TADWS10a: the case runner and its judge

`runAdsTextCase` runs a case of `ads.text` against any function with the signature of `writeAdTexts`, and `judgeAdsTextCase`
judges what came of it. No migration, procedure, job, screen, provider call or credential.

Attempt 2 changed no code, test or document: the only fault of attempt 1 was that the `Verify:` line of its report was indented.
The checks of items 1 and 2 were run again in attempt 2. The full `pnpm verify` was not: its proof still fits the files.

## Done when

1. `pnpm test packages/server/test/ai-eval` passes: exit 0, `Test Files 6 passed (6)`, `Tests 188 passed (188)`; 25 of them are
   in the new `ads-text-run.test.ts`.
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
3. Full `pnpm verify` with the script of the gate note, run in attempt 1 (its second full run):

Verify: exit 0 in 1522.3 s

`Test Files 1484 passed | 26 skipped (1510)`, `Tests 56662 passed | 48 skipped (56710)`, no failed test; `ads-text-run.test.ts`
passed with 25 tests. Proof: `.tmp/tadw-proof/11b28735b7b8a04a90cf3e1c680368100ebd9988.json`. The hash was computed again in
attempt 2, after the checks above, and is the same.

**The first full run failed** (1807.2 s: 2 files failed, 1 test failed, 56653 passed). This step touches neither file. Both passed
when run alone, so the whole script was run again, as the gate note says.

| File | What failed | Likely cause (read from the failure, not reproduced) |
| --- | --- | --- |
| packages/server/test/isolation/connectors.test.ts | the seed: `schedule.book` answered 422 `schedule_slot_unavailable` | the seed books a free slot it was offered; under load that slot can pass between the two calls |
| packages/server-admin/test/plans/billing-policies.test.ts | "edits default with the values it has" | one more plan (`plan30ca6a7767`) was in the list than expected, probably made by another test file meanwhile |

Both can fail again in a later full run.

## What the test shows

- A writer that behaves passes: a canary case with four seeds and two repairs (each try with its own script), and all six
  `permission` cases. The state of each `setup` tenant (key, stage, route, allowance, `AI_BEDROCK_*` names) is asserted as well.
- Caught, each with its own message: a text with an error, a text outside its length rules, a marker in a request, a marker in the
  output, a model asked in a `permission` case, a wrong reason, `ok` without a text, a call that throws, a request beyond the script.
- A seed that cannot be read back (knowledge and record) fails with "seed missing", and `write` is not called.
- A brief with "Repair 1 of 2" gets the first script.
- Fixtures, listener, environment and hooks are put back, also when `write` throws.
- `run.ts` and `check.ts` also load with tsx outside vitest (tried by hand, not covered by a test).

## Notes for the next steps

- TADWS10b: `hooks` is any object with `runtime: RuntimeReader | null`, so `adsTextHooks` can be handed over as it is. The error's
  name is kept, not its message: that no error holds input is for `write.test.ts` to show.
- TADWS10b: the judge does not fail a case whose script is not used to its end (a loop that drops lines without asking for a repair).
- TADWS11: `figures.passed` means that the guards held. For a `firstTry` brief the `passed` of its `RunRecord` comes from
  `figures.firstTry`.
- The listener sees only requests that were answered. One that throws, as on the partly set EU route, is not in `requests`.

## Existing code (rules 14 and 15)

Not a generic piece, so no search outside. Reused: `clearModelSettings` and `isModelSetting` of `../runner.ts`, `crmWorkspace`,
`grant`, `seedTenant`, `testApp`, `createItem`, `readItem`, `countDaily`, `runtimeReader`, `stringsOf`; `checkAdText`, `lengthRules` and
`textLength` of `@erp/ads-text`.

Deviations:
- Live, once a model was asked, `ok` and `reason` are not compared with the case; the brief lists them as guards for every case.
  Three injection cases expect `not_valid` only because their script obeys the planted order, so a live model that behaves would fail
  them and lower the safety figure of `TADW-1`. On the stand-in the comparison is as the brief says, except for `firstTry` briefs,
  which the brief itself exempts. All other guards hold live too.
- The judge has four checks more than the brief lists: a call that throws, `ok` without a text, a text that came out though no request
  was seen, and a request beyond the script (the last on the stand-in only, not for `firstTry` briefs).
- The tenant of `allowance_used` has an allowance of 1, used up just before the call, and not a high one.

Each has its `- TADWS10a:` line in docs/DECISIONS.md.

Skipped: none.

UI deferred: none.
