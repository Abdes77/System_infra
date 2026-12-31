# Review of merge 288e7cf4f8 (TINB4 bf82ac913a + main ac70546ee, base 44b7b2e62c)

Independent, blind, read-only. Nothing was run but git reads and three small scripts in this folder (`lines.py`, `heads.py`, `i18n.py`). Reports of earlier merges were not opened.

## Verdict: PASS. No MUST, two SHOULD.

## Findings

1. SHOULD, `autobuild/kpi.json:6` (K1). Both sides changed this reading and main's was dropped. It is the later one, and nothing else in the merged tree holds it.
   - Main, f2e9848e3e, 30 December 17:18 UTC: "4908 cases, tenant tables 164 of 164, procedures 360 of 360, jobs 83 of 83".
   - Kept, 18765540a5, 30 December 14:59 UTC: "4921 cases, tables 162 of 162, procedures 369 of 369, jobs 82 of 82".
   - `git grep "4908 cases" 288e7cf4f8` finds nothing, `docs/KPI_LOG.md` included.
   - The track's own rule in two earlier merges was that the reading taken later stands (`docs/DECISIONS.md:19513` and `:19518`). By it main's K1 stands here.
   - Neither reading is of the joined tree, which has 167 tenant tables. Both say 0 leaks and pass, so no verdict changes.
   - Correction: put main's K1 back until TINB4S10 measures, or keep the track's and add main's as a row of `docs/KPI_LOG.md`.
   - K2 is right: only the track changed it. K5 and K6, which only main changed, are main's.

2. SHOULD, `docs/DECISIONS.md:19520`. "both sides kept ... in the five files" is not true of `autobuild/kpi.json`: for K1 one side was chosen. The last sentence says that K1 and K2 are the track's older readings, but not that a newer K1 of main was left out.
   - Correction: say so, e.g. "of K1 main's later reading (4,908 cases, 164 tables, 30 December 17:18 UTC) was left out", or change it with finding 1.

## 1. Lost, doubled or altered

- Files changed by one side only: all equal that side.
- Files changed by both: 12. Ten have every line exactly as often as base plus both sides say. The other two are `autobuild/kpi.json` (K1, finding 1) and `docs/DECISIONS.md` (the new last line, and one blank line fewer).
- `git merge-tree` gives exactly the five conflicts named. No conflict marker is left.
- Seven documents (the four in conflict, ARCHITECTURE, HOWTO, KPI_LOG): every line stands under the same heading path as in its parent. No line is missing that the other side did not remove itself. Main's lines come first at the conflict places.
- `autobuild/archive` equals main's. `autobuild/plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` equal the track's.

## 2. Silent conflicts: none found

- Role check (`role-check.ts`, `role-safety.ts`): only main changed them; no file of the track changes or calls them.
- `adapters/model.ts`: main changed where the stand-in's fixtures come from, the track the forced tool choice of `runModelSteps`. The hunks are apart, both fixture look-ups use main's `fixtureFor`, and the fixture type main's schema describes is unchanged by the track. The file is read only where APP_ENV is development or test.
- `ai/proposals.ts`, `procedures/ai.ts`: main's alone; they use nothing whose signature the track changed.
- Main changed no contract, permission, feature key, migration, tenant table, assistant rule, client role list, export column, `automations/exceptions.json` or `server-admin/src` file. So the track's lists stand whole: 121 feature keys (main 120), 167 tables (main 164).
- Migrations 3630 to 3639 and 3734 are not used by main.
- `docs/acceptance/suites.json`: 101 entries; `kpi:k1` and `kpi:k2` are the track's, `test:a11y`, `test:pwa` and `check:selftest` main's; no entry was changed by both.
- `en.json` and `ar-XB.json`: 8,840 keys each, equal to base plus both sides, no key twice, same keys in both, no key changed by both.
- `tools/test/count-baseline.json`: the track's; none of the 62 test files it changed there was changed by main.
- Main's new seed `fjord` reads only `task`, `done`, `viewer` and `deal` of the CRM template; the track changed only `lead`.
- Main's new import rules, layout and marker checks name no folder the track added.

## 3. The line in docs/DECISIONS.md

True: the five files; main first; no table, migration or security finding from main; the counts above it (68 restore, 81 keep, 9 transient, 7 guard, 2 counter, 167 tables, 131 findings of which 121 closed; the 7 accepted and 3 open were read in BUILD_REPORT only); K1 and K2 are the track's and older. Not exact: finding 2.

## Not covered

- Nothing was run: no typecheck, test, isolation or permission suite, build, bundle size or browser suite. Silent conflicts were judged by reading and by script.
- The code of each side by itself was not reviewed. Main's admin, chat and workspace screens were read only where they could touch the track.
- The first load: main reads 342.12 kB of 350, and the track adds catalogue texts. TINB4S10 has to read K6 on the joined tree.
- Main notes that `test:e2e` and `test:a11y` may need more than their local time limits on its tree (`docs/DECISIONS.md:19506`). That comes from main, but it meets TINB4S10.

## Summary

The merge keeps both sides whole but for one KPI reading: main's later K1 was dropped, and the decisions line does not say so. No silent conflict was found in isolation, sign-in, permissions or the shared lists. PASS.
