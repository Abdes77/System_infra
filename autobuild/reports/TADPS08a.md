STATUS: DONE

# TADPS08a · [free] Pauses, and the last running ad

`policies/pause.ts` holds `planPauses`; `test/advertising/policies/pause.test.ts` has 24 tests.

## Done when

1. Every day case with `"step": "TADPS08a"` passes with its `expect.findings` as input: `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/pause.test.ts`, block "every day case of the pauses", all passed; `dayCases('TADPS08a')` is read whole and checked to hold more than 10.
2. 2,000 generated trees in which everything is wasteful: same run, "never take the last thing a campaign can show, on the first day or after" passed (about 0.5 s). Three days are decided per tree on the tree the earlier days left; each `last_ad` row is checked to be one that would leave nothing. Attack cases A-21, A-22 and A-23 run in the same file.
3. The test file passes: `Test Files 1 passed (1)`, `Tests 24 passed (24)`, `tadp-checks tests: ok`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. `tadp-checks.mjs scope`: ok. `free`: ok. `frozen`: `613 cases compared with 6c7632481`, ok. `attacks --step TADPS08a`: `attack cases: 98, asked for 3`, ok.
5. `node autobuild/steps/tadp-checks.mjs save TADPS08a`:

Verify: exit 0 in 1216 s (1562 test files)

Rule 14: nothing searched and nothing taken; the pause order and the last running ad are rules of this product. Used what exists: `paramsOf` (format.ts), `findingsOf` and `judgeable` (tests only), the day types and the case helpers.

Provides:
- `planPauses(input: DayInput, findings: readonly Finding[]): DayDecision[]` in `policies/pause.ts`. Reads only `stop_waste` and `stop_wasteful_keywords` findings that hold. Returns the pauses (by rule order, then id), then the `last_ad` rows (alarm `rule_last_ad`, no proposal; by rule order, then id). `figures` are the finding's numbers (6 decimals) and texts; booleans and null are left out.
- For TADPS07c: an object whose pause is in flight must be handed as not active (see Deviations).

Deviations: none from the brief. Three choices are recorded in docs/DECISIONS.md (lines `TADPS08a`): no rows for findings beyond `maxPerDay`; an object with an open change counts as what is there (case DW-14), so an in-flight pause must reach `planPauses` as not active; a campaign that could already show nothing gets `last_ad`.

Skipped: none.

Size: 89 lines of code, 255 of tests (wc -l); cases not counted.
