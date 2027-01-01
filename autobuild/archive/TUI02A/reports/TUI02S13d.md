STATUS: DONE

Verify: GitHub
Verify seconds: GitHub, 1,689 (run 53086794187)

The code is c4d9233538 (the branch with main a2562ec47d); this step changes documents and records only. GitHub's run
53086794187 on that commit is green (every job; `deploy` and `migrate` skipped). Local commands ran on this tree, one at
a time under the machine's lock, but for two: `frozen.mjs --reviewed` and `e2e-gate.mjs --reviewed` ran at 04:04 UTC,
before main a2562ec47d was merged in (04:11). The check after the merge (`verify.mjs --only check`) says again
`frozen ok: 54 frozen files match the manifest`; the two with `--reviewed` are asked again by the gate.

## Done when

- `pnpm kpi:k1 --gate`: exit 0 in 328 s; `K1: 0 leaks (5087 cases, 0 failed; tenant tables covered 170 of 170; tenant
  procedures covered 383 of 383; tenant jobs covered 86 of 86)`. Over 240 s: the full reading is given.
- `pnpm kpi:k2 --gate`: exit 0 in 103 s; `K2: 100% (28115 of 28115 matrix cases pass, 0 fail ...)`.
- `K6_STEP=TUI02S13d pnpm kpi:k6 --gate`: exit 0 in 159 s; `navigation p95 88.2 ms ... shell 349.49 kB gzip; target met`.
- `tools/perf/access-viewers.ts`: exit 0; `KU2G_RESULT {"p95Ms":577.8,"p50Ms":519}`.
- `pnpm test:pwa`: exit 0; `19 passed (59.3s)`.
- `pnpm accept:run --only test:a11y --strict`: exit 0; `pass 478.3 s test:a11y`.
- `node tools/accept/run.mjs --floor --raise`, then `--floor`: exit 1, naming only `test:e2e: result is fail, not pass`.
- `node tools/checks/frozen.mjs --reviewed`: exit 0; `frozen ok: 54 frozen files match the manifest and are reviewed`.
- `node tools/checks/e2e-gate.mjs --reviewed`: exit 0; `e2e-gate ok: 0 recorded exceptions are reviewed`.
- `node autobuild/steps/tui02-checks.mjs absent`: exit 0; `nothing in 1312 files leads to "Check access" or "Who can see this?"`.
- `node tools/checks/findings.mjs --report`: exit 0; `findings ok`.
- `node tools/verify.mjs --only check`: exit 0; `verify: ok in 153.0 s`.
- The two heading checks: both pass.
- `node autobuild/steps/tui02-checks.mjs fable TUI02S13c`: asked by the gate, on the committed state.
- Rows of TUI02S13d in `docs/KPI_LOG.md`: one each for K1, K2, K6 and KU2a to KU2g; KU2d says "target missed".

Deviations:

- `test:e2e` has no local pass within its 2,400 s. This step tried it once, on f5172ef4ba, and it was stopped there (board
  order 1186: not run again). The proof is GitHub's run 53086794187: `browser (1)` 85 passed, `browser (2)` 128, `browser (3)` 97, 310 in
  all; `second-factor` 12, `portal` 61, `e2e` green.
- Earlier readings on f5172ef4ba are replaced. K6 navigation p95 180.4 ms does not count: other checks ran on the machine
  beside it; on the quiet machine on c4d9233538 it read 97 ms (the session's run) and 88.2 ms (this step's).
- `test:pwa` was red once on f5172ef4ba ("sales never loads the builder chunk", in main since bundle 22). The helper was
  renamed to `can-open-builder.ts` (`docs/DECISIONS.md`; gone again since bundle 23, see below); the test is unchanged.

Requirements:

The test files were opened or their cases listed and held against the wording of `autobuild/SPEC.md`. "Green" means
GitHub's run 53086794187 on c4d9233538 (its `tests` jobs and browser jobs).

| Id | Proved by | Result |
| --- | --- | --- |
| QU02.1 | `e2e/access-rules.spec.ts` (choose, read, filter, archive), `packages/blocks/test/unit-picker.test.tsx`, `packages/blocks/test/list/unit-filter.test.tsx` | green; covered. The field widgets ask only for `org.units`; what the role editor keeps and shows without `access.rules` is in `packages/builder/test/roles-editor/reach-picker.test.tsx` (added by the review of TUI02S13c) |
| QU02.2 | `packages/builder/test/roles-editor/reach-picker.test.tsx`, `reach.test.ts`, `named-actions.test.tsx` | green; covered |
| QU02.3 | `packages/builder/test/condition/kept.test.tsx`, `incomplete.test.tsx`, `editor.test.tsx`, `packages/builder/test/roles-editor/unfinished.test.tsx`, `kept-rules.test.tsx`, `packages/builder/test/schema-editor/field-unit.test.tsx` | green; covered. TUI05's filter and the roles for customers use the editor; TUI04's workflow conditions are formulas and do not |
| QU02.4 | `e2e/access-scopes.spec.ts`, `apps/admin/test/tenant-plan.test.tsx`, `e2e/admin/overrides.spec.ts` | green; covered |
| QU02.5 | `packages/builder/test/schema-editor/field-tags.test.tsx`, `packages/builder/test/roles-editor/tag-rules.test.tsx`, `packages/server/test/procedures/builder-access-tags.test.ts` | green; covered |
| QU02.6 | `packages/builder/test/roles-editor/named-actions.test.tsx`, `refusals.test.tsx`, `apps/client/test/members-refusals.test.tsx`, `packages/runtime/test/print/export-pdf.test.tsx`, `e2e/access-rules.spec.ts` | green; covered |
| QU02.7 | none | not in this part (the server's `access.explain` is there) |
| QU02.8 | `packages/server/test/procedures/access-viewers.test.ts`, `access-viewers-worlds.test.ts` | not in this part; the server's half is there (green) |
| QU02.9 | `apps/client/test/network-page.test.tsx`, `e2e/network.spec.ts`, `packages/server/test/network/procedures.test.ts` | green; covered |
| QU02.10 | `apps/client/test/audit-page.test.tsx`, `e2e/audit-log.spec.ts`, `packages/server/test/procedures/audit-export.test.ts` | green; covered |
| QU02.11 | `e2e/a11y/access.spec.ts` (English and `ar-XB`), `e2e/a11y/admin.spec.ts` (plan tab), `e2e/access-closed.spec.ts`, the page tests above | green; holds for the unit picker and filter, field editor, role editor, member's roles dialog, Network, Audit log and the plan tab. The review of TUI02S13c added the audit log's loading and keyboard cases (`apps/client/test/audit-page.test.tsx`, `e2e/audit-log.spec.ts`). No real screen reader was used |
| QU02.12 | `autobuild/reports/TUI02S13c.md`, this report | holds for the first part (review of TUI02S13c on Fable; `tui02-checks fable TUI02S13c` is asked by the gate); the second part is open |

Pictures:

In `autobuild/reports/TUI02-screens/`, each as `<name>-desktop.jpg` and `<name>-phone.jpg`. They were last
taken by the whole browser run of TUI02S13c's last gate, on the code of c4d9233538 (23 of the 36 files changed then). So
they are older than bundle 23: the refusal in `member-roles-refusal` has one more sentence since. This step took none.

| Files | What is on it |
| --- | --- |
| `unit-field` | the form of a new deal with a unit typed into "Unit" and the matching unit offered below it |
| `unit-filter` | the list of deals filtered by one unit, one deal with the unit's name; the filter's lines are closely packed |
| `field-editor-unit` | a new field "Branch" of the type "Unit", with "A new record starts with the creator's unit" ticked |
| `field-editor-tags` | a phone field tagged "Personal data" and "salary_data", with the sentence that Sales will no longer see it |
| `role-reach` | "Read: Companies" set to the records of my units and the units below, with what somebody without a unit sees |
| `role-condition` | a condition with one unfinished line, and that it is not stored yet |
| `role-condition-kept` | a rule made elsewhere, said in words, with "Replace this rule" |
| `role-tags` | the question before a tag rule is loosened: the role would see "Phone" again |
| `role-export` | "Export (CSV and PDF)" set to "Not allowed" while reading stays "Every record" |
| `role-refusal` | a refused publish, said at the top, at the role in the list and above its form |
| `member-roles-refusal` | the dialog of a member's roles, with the refusal under the role "Admin" |
| `network` | a saved list of two ranges, the own address and "The list is saved" |
| `network-warning` | the question "Apply this list?" with what the list will do |
| `network-refused` | a list without the own address, refused in words, nothing saved |
| `audit-log` | the log filtered by person and action, one entry open with the value before and after |
| `audit-log-export` | the export dialog: days, format, the filters taken over |
| `audit-log-empty` | "Nothing matches these filters." with "Clear filters" |
| `plan-roles-per-user` | the staff app's limits table with "Roles per user": default 200, override 250 |

On the phone pictures of `field-editor-tags` and `unit-filter` a table is cut at the right edge of the screen; in
`unit-field` the open list of units covers the heading below.

Browser seconds (GitHub's browser jobs, run 53086794187): access-rules 36.2, access-scopes 14.6, access-closed 23.1,
network 3.7, audit-log 40.6, a11y/access 46.6, org-units 18.5, a11y/org-units 11.8; together 195.1 s.
First load: 349.49 kB gzip against main a2562ec47d's 349.11 kB (`MEASURED`): +0.38 kB of the 3 kB allowed, under 350 kB.
Viewers page: p95 577.8 ms, p50 519 ms (at most 2,000 ms).
Room: `test:e2e` stopped at its limit of 2,400 s on this machine, so no reading of its room; `test:a11y` 478.3 s of its
566 s (`tools/accept/suites.json`). `minPassed` of `test:e2e` is not raised.
Not met: KU2d (in part) and `test:e2e` inside its 2,400 s on one machine.
- `test:e2e` on one machine: stopped at 2,400 s (test 302 had passed in the record by then, none seen failing in its
  end); the proof that every test passes is GitHub's run 53086794187 on c4d9233538: browser (1) to (3), second-factor,
  portal and e2e green. Missed on time, never a pass.
- KU2d in part: the files 195.1 s of 220 s; `test:e2e` not inside its 2,400 s on this machine.
Not in it: the page "Check access", the list "Who can see this?" and its button on a record. They come with the second pull request.

Checked: looked up in the code of this tree: the page files and `export const entry` (`apps/client/src/screens/`); the two
`registerShellEntries` calls with key, address, feature and grant (`procedures/signin.ts`, `audit.ts`); feature keys
(`packages/config/src/features.ts`); the procedures' grant and key (`contract/access.ts`) and that no client, block or
builder file calls `access.*`; the editor's props and types (`condition/`), `OFFERED`, `MEMBER_VARIABLES` and the catalog
keys; the sentences of the network page (`en.json`) and of its support mode; each test file named above exists. 
After the merge of main the texts were held against `docs/DECISIONS.md`, "TUI02, merge of main ...", and the review of
TUI02S13c.

Deploy: nothing beyond the normal release. `git diff a2562ec47d c4d9233538` (against origin/main): no migration, no
online step, no new environment variable, `.env.example` unchanged, no new start-up check. It adds the feature key
`access.tags` (off), two entries of Settings registered at start, and changes the frozen
`docs/contracts/configuration.md` (§2.3, §2.8, §7.15; record lines in `docs/DECISIONS.md`).

Skipped: no live check that needs an account or a key. Not done by this step: a second local `test:e2e` (order 1186), new
pictures.

For the chain session:

- Requests of the spec, read again on main a41261b5da. TUI01 part B answered (5), the sign-in page names the network as
  the reason, and (6), `/settings/sign-in` links to `/settings/network`. Of (4) the general answer to `SIGNIN_REQUIRED`
  is there (a window over the page); open is that the network page drops its own sentence and button. Still open: TUI09:
  `<RecordAccessButton>` (second part). TUI10: printed pages and CSV files show a unit's
  id. Whoever sets plans: `org.units`, `access.rules`, `access.tags`, `signin.network`, `audit.log` (and
  `access.explain` for the second part).
- `pnpm test:pwa` runs in no GitHub job.
- Small things left for TUI02S16 are listed in `autobuild/handoff/TUI02/left-for-S16.md`.
- The lines `NOT FROM BLOCKS` below: part 60's list `tools/checks/blocks-first-allow.json` is in main now and names the
  builder, the members page, Network and the audit log.
- NOT FROM BLOCKS: role editor, field editor, version history (address `/builder`): editors that part 60 keeps as code
- NOT FROM BLOCKS: members page (`/settings/members`): coded before the rule, only its refusals change here
- NOT FROM BLOCKS: `/settings/network`: a list with its own guard, version and warning, which the settings registry cannot hold; part 60 converts it
- NOT FROM BLOCKS: `/settings/audit-log`: the block list reads records only; part 60 converts it (audit.entries)
- NOT FROM BLOCKS: staff app, plan tab (the Plan tab of a workspace): coded before the rule, one row added; TBLK11 converts the staff app
- The review of TUI02S13c was planned and done on Fable (`autobuild/reports/TUI02S13c.review.md`); nothing is owed
  on Fable for the first part. The joins with bundles 21, 22 and 23 and with main a2562ec47d have reviews of their own.

## After the readings

Every number above is of c4d9233538. Since then:

- Bundle 23 of chain F (523eda7cf8) was joined; the first part landed in `main` with it (a41261b5da; GitHub's run 53103477868,
  green in every job). `canOpenBuilder` lives in `apps/client/src/page-data.ts`; `can-open-builder.ts` is gone.
- The branch is that `main` plus documents and files of `autobuild/`; no code differs. First load 327.82 kB in three builds (`MEASURED`, `docs/DECISIONS.md`).
- `docs/acceptance/suites.json` has other tracks' readings of `test:e2e` now (290 passed). It is no reading of this step.
- The last gate of TUI02S13c ran `pnpm test:e2e` whole on the code of c4d9233538: 310 passed in 37.9 minutes, with 3,600 s
  allowed. It is not a reading against the 2,400 s: the miss above stays.
- The step's checks were changed by board order 1186 (`docs/DECISIONS.md`, "TUI02S13d, its checks").
- This step's gate reads K1, K2, K6, `test:pwa` and `test:a11y` once more on this tree. What it writes into
  `docs/KPI_LOG.md`, `autobuild/kpi.json` and `docs/acceptance/suites.json` is later than every number above.

Red before green: 53109306669 tests (6): cut off by GitHub at the job's limit of 30 minutes, twice (attempts 1 and 2), no test red. Both times 540 of the 541 test files had passed; the last one, `packages/server/test/images/memory.test.ts`, always runs alone at the end and was not reached. The files took about 1.5 times as long as in bundle 23's run on the same code (median of the files over 3 s), where the job needed 20 minutes.

What the last whole run holds: GitHub runs a pull request as joined with `main` at the time of the push. Every run after 1 January 2027, 10:20 UTC therefore tests this step's code together with bundle 24 (954aa3f539) or a later main, which holds the second part as well. The gate's own checks run on this branch alone.

Red before green: 53124834007 tests (3): `packages/permissions/test/opened-fields.test.ts:194` took 5.5 s against its limit of 5 s, in attempt 2 and again in attempt 3 (20,574 other tests of the job passed both times). It goes through every mix of a few rules in one piece, which GitHub's slower machines do not finish in time. The test is main's (bundle 24), not on this branch, and repaired in main by 2e026384a0, which splits it into four parts; this run was joined with main before that. Hence a new run, joined with the repaired main. Attempt 1 was cancelled by the chain session to free machines.
Red before green: 53124834007 tests (7): `packages/server/test/totals/request.test.ts:200` waits 20 s for the feed of changes, which an open transaction of another test file holds back (attempt 2; all 29,253 tests that ran passed, this file's setup did not end; green in attempt 3). Known in `main` (board order 1459, which has the job run once more); the keeper's repair, cb2d6b6c9b, changes only the test and was not in `main` at 1 January 2027, 13:00 UTC.
