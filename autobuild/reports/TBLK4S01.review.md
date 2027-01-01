# Review of TBLK4S01

One small problem found and repaired. No frozen contract file and none of the paths the builder may not change was changed, by the step or by this review.

## Found

| Severity | Problem | Change |
| --- | --- | --- |
| Low | `defineBoundModule` loaded a declaration in which two settings have the same place in `write.paths` (what a copied line leaves behind). `paths` exists so that a refusal finds its field; here it would land on the wrong one, and nothing would say so. | `packages/settings-registry/src/bound.ts` refuses it with `SettingDeclarationError`; a case in `packages/settings-registry/test/bound.test.ts`; a line in `docs/DECISIONS.md`. A place inside another (`rules`, `rules.on`) stays allowed. |

## The brief's questions

- **What wrong declaration still loads?** By reading the refusals and their cases: only the one above. What this pure package cannot see (procedures, scope, effect, texts) is refused by the check `module-catalogue`, with a fixture for each fault.
- **Is a right missing or wider?** No. The five entries have feature `settings.module`, scope `tenant`, grant `customize`, effect `read` and `change`, as the `meta` of `settings.module.get` and `.set`. The six procedures TBLK4S04 will bind have only `feature`, `effect`, `scope` and `grant` in their `meta`, so an entry loses nothing of them. Every procedure path of both contracts fits the pattern for a dotted path.
- **Does anything reach `call` that is no procedure of a bound module?** Not from this step: `catalogueProcedures` adds `read` and `write` only for `keeps: 'module'` that is not retired, and `settings.module.*` is refused in a declaration. The set for today's file is empty.
- **Will TBLK2 and TBLK3 merge?** The lines in `catalogue.ts` are few and the type stands in a file of its own. `catalogue.json` was `[]` and will conflict when they add names: run `pnpm modules:catalogue` after the merge instead of merging it by hand.

## Also checked

- Server: a bound module is refused on `resolve`, `view` and `value`; `get`, `set` and `reset` answer as for an unknown module and write nothing. The message with the procedure's name does not reach the caller.
- The deviations in the builder's report are sound. The help of `user` also appears in `staff.settingPresets.modules`, because it gives the same declarations; no right or value changes.
- Changed tests: none loosened.
- No copied code, so no row for `THIRD_PARTY.md`.

## For later steps

- `own-pages.ts` and the `page` of `personal` say the same thing twice until TBLK4S09 removes the first. `docs/HOWTO.md` ("Show a module's settings") still names `own-pages.ts` and is to change with it.

## Run on the final files of the first try (31 December 2026, before main was merged)

- The step's tests and those that name `navigation.members` (settings-registry, module-registry, tools/modules, settings-module, setting presets, navigation, assistant card, setting field, client and admin forms): 29 files, 702 tests, all passed.
- `pnpm settings:docs` and `pnpm modules:catalogue`: the three generated files unchanged (`sha256sum -c`).
- `bash autobuild/steps/tblk4.sh static`: `typecheck, lint and check: green`, exit 0.
- Not run: `pnpm verify`, as the brief says (a whole run follows the review), and the browser suites (no screen changed).

## Second try (1 January 2027)

The gate refused the first try because later briefs had been edited beside it, not for a fault in the step. This time the code was compared and read, no test was run here, and nothing outside this report was changed.

- **The correction is in the code.** `HEAD` is 50d587ba4a and the working tree equals it outside `autobuild/`. `bound.ts` refuses two keys at one place, its case is in `bound.test.ts`, its line in `docs/DECISIONS.md`.
- **The merge of main (3e371e5848) changed nothing that was judged.** Of the step's files it touches two: `docs/DECISIONS.md` (no line of either side lost, no conflict mark left) and `pnpm-lock.yaml` (lines added, none removed). `packages/settings-registry`, `packages/module-registry`, `packages/server/src/settings-module`, both contracts and `tools/modules` are as they were, so the rights in the catalogue still stand beside the same `meta`. Main's new rule in `.dependency-cruiser.cjs` is about `apps/portal` only.
- **The whole run, read on GitHub:** run 53048832329 is on 50d587ba4a and ended `success` at its second attempt. In the first, `tests (4)` was red with exactly the 3 cases of `archive.test.ts`, and with it `verify`, the job that sums up the others. The step changes nothing under `packages/server-admin`. That the file is red on plain main at that hour is the track session's statement; it was not tried here.

## Whole run (added by the track session)

GitHub's run 53048832329 on 50d587ba4a (main 76bcacd23a merged). First attempt, 31 December 2026, 22:31 UTC: every job green except `tests (4)`, with 3 red cases, all in `packages/server-admin/test/lifecycle/archive.test.ts`, which is red on plain main from 22:00 to 24:00 UTC on the last day of a month (order 1297; not of this track). Only the failed job ran again after 00:03 UTC on 1 January 2027, on the same code: green, and so the whole run.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `autobuild/steps/tblk4-main-shell`
