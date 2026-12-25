# TADPS08a review · [free] Pauses, and the last running ad

`policies/pause.ts` is right as built and was not changed. I added three tests and one finding for a later step.

Changed after the full run: packages/server/test/advertising/policies/pause.test.ts

## Problems found

1. **Medium, for TADPS07c, not mendable here: a pause that is not finished can cost the last ad on the next day.** `planPauses` counts an active object with an open change as what is there. The frozen case DW-14 asks this, and `DayInput` does not say what kind of change is open. Suppose group 1 is paused on Monday and that pause is still open on Tuesday. If `readDay` hands group 1 as active, Tuesday may pause group 2, and the campaign shows nothing. `readDay` must hand an object with an unfinished pause as `active: false`. The builder saw this and wrote it in `docs/DECISIONS.md`, but neither the brief of TADPS07c nor its "Read" list leads there. I added it as `TADP-F3` in `autobuild/FINDINGS.md`. **The brief of TADPS07c needs this line and a test over two days.**
2. **Low, tests: the places per rule and the order of the `last_ad` rows were not proven.** I made 13 deliberate faults in `pause.ts`, one at a time, and three passed all 24 tests: keywords taking the limit of the ad groups, fixed limits instead of the tenant's `maxPerDay`, and `last_ad` rows not sorted by id. The three new tests cover these; all 13 faults now fail. The code itself passed the new tests unchanged.

## Checked, nothing to change

- **Each pause allowed alone, both together leaving nothing** (asked for by the brief): two groups, two keywords of one group, and a group with the keyword of the other group. The less certain one is `last_ad` each time.
- **The rule itself**: ad and keyword in the same group, rejected ads, search and not search, objects of a person, and no keyword row under a group paused today.
- **The 2,000 trees**: the test has its own check of what can be shown, runs three days per tree, and checks that each `last_ad` was needed.
- **The builder's three decisions** in `docs/DECISIONS.md`: they fit the spec and the cases.
- **Scope, secrets, licences**: pure code, no new package, nothing copied, no stub, and no frozen contract file changed.

## Commands, after the last code change

- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/pause.test.ts`: 27 passed, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. `typecheck` does not read this package's tests, so I ran `tsc` over `pause.test.ts` with a temporary config (removed): no error.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen`, `attacks --step TADPS08a`: ok.
- The full `pnpm verify` was not run (contract section 1). `TADPS08a.verify.json` records the builder's run, which is older than the new tests.
