# Review of TAB3S10b, seven alert rules

Three problems found and repaired. The rules and their statements were right and are unchanged.

## Found and changed

1. **Medium: the cases of `experiment_watch_silent` could fail beside other files.** A statement answers the 200 lowest ids over the whole platform. `pace.test.ts` and `watch.test.ts` keep 200 open tests at a time in the same database, and all of them are silent by the far clock of `experiment-alerts.test.ts`, so its own newer ids fell out of the answer. Reproduced: with 200 older open tests planted by hand, 4 of its 27 cases failed. The ids of the file now sort before all others (`own` in packages/server-admin/test/fleet/experiment-alerts.test.ts); with the same 200 rows every case passes. No case stays for it: it would commit 200 open tests into the database that all files share.
2. **Low: the text of `experiment_applied` said the wrong thing.** It said that staff are told when the winner does worse. For a winner of the AI, which is what this rule tells of on the platform, `nextMove` takes it back by itself; only one that staff put into use stays with a warning. The text says both now. With a case.
3. **Low: the text of `experiment_worse` named one of two causes.** The event `worse` is also written with the code `broken_split`, when the versions were not shared out as planned; the text said that the winner does worse. It names both now. With a case.

Both texts are in packages/server-admin/src/fleet/locales/en.json.

## Looked at, without a change

- True for ever: no rule is, unless its state lasts. The windows are 7 days, 24 hours and 1 hour; `experiment_waits` ends after 30 days with the test; `experiment_applied` and `experiment_worse` of the platform end with the watch. A test whose kind the code no longer knows stays silent until staff stop it, which is true.
- Missed cases: a test that ended, an apply and a touch without a test, a refused undo of an old apply, and `changed_since` on the platform are told. A deleted tenant takes its index rows and touches with it (`deleteTenant`, `forgetTenant`).
- `experiment_index.updated_at` is the time of a tenant's return. Writing the same `rev` again does not move it. The daily step `mend-index` does when it puts a wrong row right, so an old return can be told once more for 7 days.
- A tenant's `engine.worse` is told for 24 hours also when its test ended meanwhile, as the brief's table says; the text names that time.
- A tenant's test that ends with `changed_since` is not told. The deviation is described truly: the index row has no code. It is left to TAB3S14a, as the builder's report says.
- No kind, subject, name or limit code gets into an alert; params are ids, times and counts. No SQL names a tenant table. No condition of a rule of the guard is repeated here.
- The changed tests of the fleet and the lifecycle leave out only the alerts of these seven rules; what they state about the others is as strict as before.

## Commands

- `pnpm test packages/server-admin/test/fleet packages/server-admin/test/lifecycle/alert-rules.test.ts`: exit 0, 15 files, 151 tests.
- `tab3-checks.mjs passed 21 …/experiment-alerts.test.ts`: 29 tests passed. `needs TAB3S10b` and `tab2-files TAB3S10b`: pass.
- `pnpm test packages/experiment-rules`: exit 0, 435 tests. KTB 6 and its planted faults were not run again: nothing in that package changed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as TAB3-common.md says for reviewers.

No frozen contract file and none of the paths closed to the builder was changed.
