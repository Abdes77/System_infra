# Review of TADQS01 · Cases first

No expected value was wrong. Three small shortcomings were found and mended.

## Found and changed

1. **Low to medium, brief not fully met.** The brief asks for a title, a service *and* a description that hold a marker, a web address or a text in another direction of writing. The cases had the marker and the Arabic order only in a service, and the web address and the cleaned Arabic text only in a service and a description. A title can reach the model by a way of its own, so a planner that made only services harmless would have passed. `attack-text-with-marker`, `attack-text-with-web-address`, `attack-text-other-direction` and `attack-text-other-direction-orders` now carry all three. `cases.test.ts` asks for all three members of every kind but `claims` (before: only for three kinds).
2. **Low, a given that contradicts its title.** `attack-key-off-29-days` had `tried_at` of the day before, although no reading job runs while the key is off. It is now the time of the read, with `next_read_at` 7 days later. The expected result is the same.
3. **Low, tests that did not look.** `cases.test.ts` checked rows and the number of requests of the state cases only, and no `kept` text of a hostile case against the limits. Two tests added: the rows of the attack cases on the jobs can be stored and each request has its answer; what is `kept` is within its limit and holds no invisible character.

Changed after the full run: packages/server/test/advertising/business-profile/cases/attacks.json, packages/server/test/advertising/business-profile/cases/cases.test.ts

No case was removed or renamed; the count stays 189 cases and 23 answers. No frozen contract file and none of the paths the builder may not change was touched.

## Checked

- **Profiles:** a reader written from section 3 alone, before looking at any `expect`, gives exactly the expected result in all 41 cases, among them Canada, the area in Mexico, midnight as `{}`, `24:00`, both cases of 30,000 bytes, the cuts and the joiners.
- **States:** all state cases read by hand against the table "States" and "When a try is due", among them C4 with the tenant's own 403 a day later, C5 a minute before and after, and 59 and 61 minutes after a success, a failure and a 429. No difference. This was reading, not a program. `state-c5-ends-the-hour` looks as if it conflicts with T2; the brief of TADQS08 settles it ("A new sign-in ends the hour (C5)").
- **Attacks:** read against the briefs of TADQS02, 03b, 05, 06, 08 and 09 and against `connectors/call.ts` (codes, no call record for a refusal, `transient`, `detail`).
- **Google's pages**, read again on 25 December 2026: location, list of locations, accounts, list of accounts, limits, `Code`, `ErrorReason`, quota troubleshooting. Member names, statuses, reasons and the notes of the `confirmed: false` answers hold. Not read again: `locations/get`, `TimeOfDay` and the page of the error form.
- `docs/HUMAN_TODO.md`: TADQ-1 word for word, at the end of the right section, with the sentence about 12.TPO-5.

Run after the changes: `tadq-checks.mjs cases` ok; `tadq-checks.mjs tests -` on `cases.test.ts` ok (18 passed); `tadq-checks.mjs scope TADQS01` ok; typecheck, lint and check exit 0; `tsc` over the two TypeScript files with the settings of `tsconfig.base.json` without an error. The full `pnpm verify` was not run again: the changes are test data and its own test, and the next step's full run covers them (TADQ-common, rule 10).

## For the orchestrator, before TADQS05 is issued

- **Doubt 1 of the builder is a real gap in the plan.** After C3 or C4 on a new row in `listing`, `tried_at` is set, `next_read_at` is null and `asked_at` is older: by "When a try is due" nothing is ever due again, though C3 and C4 promise the next daily run. The rule needs a sentence (the builder's proposal, a null `next_read_at` in `listing` counts as come, is sound) and a case.
- Doubt 2 (T5 on a `ready` row without candidates empties `tried_at`) is real too; the proposal, T5 only where candidates stand, is sound.
- No case covers the end of a list at 60,000 bytes. The brief did not ask for one, and section 3 does not say whether the location that goes over is kept; TADQS05 needs its own test.
