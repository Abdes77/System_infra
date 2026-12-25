# TIMPL1S05: Leaving and restoring

## Outcome

Tests prove that deleting a workspace deletes its offers and leaves the profiles, and that restoring a workspace changes neither, so a restore never brings a withdrawn text back.

Track TIMPL1 builds the shelf of learned import profiles: a workspace offers how the columns of a file
map to fields, staff publish it as a profile that names no workspace, and any workspace may then read
it. The platform tables are shared between workspaces, so **nothing of one workspace's data may reach
another through them**. Nothing calls the functions until a later track (TIMPL). `docs/design/part-40-changes.md`
is "the design"; decisions L3 to L9 are its section 6.

## Read

- The design: L9 and "One line each" in section 7.
- `packages/server-admin/src/procedures/delete.ts` and `src/restore/outside.ts`: **both lines are there since S03.** If one is missing, `STATUS: BLOCKED`.
- `packages/server-admin/test/export-delete/export-delete.test.ts`, the case "deletes the inbox routes of the tenant (TINBS01) and keeps those of B" and its helpers.
- `packages/server-admin/test/intake-profiles/support.ts` (S02's helpers: use them, write no second copy).
- `packages/server-admin/test/restore/support.ts` (`seedRestoreTenant`, `backdateTenant`, `fakeSource`, `restoreKit`) and how `other-tenants.test.ts` runs a whole restore.

## Build

`packages/server-admin/test/intake-profiles/leaving.test.ts`. Offers are made with `platform_api.intake_profile_offer` as `erp_client`, profiles through `staff.intakeProfiles.publish`. Each text carries its own planted word; "in no row" is `rowsHolding(word)` of
`support.ts`. The file removes the profiles it made, by id.

| Title starts with | At least | Input | Expected |
| --- | --- | --- | --- |
| `deleting:` | 3 | A has an open, a published, a rejected and a withdrawn offer, B one open and one behind the same profile as A; `deleteTenant(A)`. Then B withdraws its offer behind that profile | no row of A; both rows of B unchanged; the profile of A is still published with its text and still answered by signature; after B's withdrawal the profile is `withdrawn`. The deletion of a workspace with no offer works as before |
| `restoring:` | 2 | A: an open and a published offer, a restore to a point before they were made; the same as a dry run | every row of `platform.intake_profile_offers` and `platform.intake_profiles`, of A and B, is byte for byte as before |
| `case 25:` | 1 | A offers, staff publish, a restore point is taken, A withdraws, A is restored to that point | the offer stays `withdrawn`, the profile too; the planted word is in no row of the platform |

These tests should pass at once. To know that they can fail, take each of the two lines out for one run of this file, note in the report which titles failed, and put the line back.
Do that before the full run.

If a case of `packages/server-admin/test/intake-profiles/attack.test.ts` is itself wrong, correct it without weakening it and list it under `Attack cases changed:`; else `none`. Anything else that is wrong (the platform half in
`packages/server`, the functions, the procedures): `STATUS: BLOCKED` with its place.

## Do not change

- `packages/intake` (another track's unmerged work): no change and no stand-in of it. If something is
  missing or wrong there, report `STATUS: BLOCKED` with the exact name.
- Frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`). No frozen clause changes in
  this track; if one seems needed, stop and report `STATUS: BLOCKED`.
- The plan, the briefs, `autobuild/steps/` and every build tool.
- The restore engine, `export.ts`, every existing test. No timeout, retry or sleep.

## Decision to write

- After a deletion the profile stays published with no offer behind it (L9: it holds nothing of the workspace); only a later withdrawal of another workspace's offer can take it back.

## Working on this machine

- `pg_ctlcluster 16 main start` first (safe to repeat).
- Your gate, printed: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPL1S05').checks)console.log(c.cmd||c)"`.
  First run `node autobuild/steps/timpl1-checks.mjs static` (typecheck, lint and check side by side) and your own test files. Never two test runs at once: they share one database.
- Then the full run, once, in the background (17 to 30 minutes):
  `mkdir -p .tmp/timpl1 && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpl1/TIMPL1S05.log 2>&1 &`, and wait with
  `timeout 240 sh -c 'until tail -n 1 .tmp/timpl1/TIMPL1S05.log | grep -q "^exit "; do sleep 5; done'`, repeated. Right after it ends, before any other verify command (it empties
  the folder): `cp .tmp/verify/vitest.json .tmp/timpl1/TIMPL1S05-verify.json`. The gate reads that copy **and** the log. Report line: `Verify: exit 0`, alone on its line; also `Verify time: <s> s`.
  **Any change of code after the run began needs a new full run**, a comment or a format too: the gate compares the files' times with it. The report and `docs/` may still change.
- A failing test outside your work: run its file alone. If it passes, run the full verify again and note it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never skip, retry, loosen or raise a limit.
- A report line this brief names is **one line that starts at column 0** with the given words and goes on after the colon: no list sign, no bold, no line break; for example `Attack cases changed: none`.
- Decisions: lines at the end of `docs/DECISIONS.md` under `## Final build, track TIMPL1` (make the heading if it is not there), each `- TIMPL1S05: ...`. Change no line of another track.
- No commit, no push. Under `autobuild/` write only your report.

## For the reviewer

- You changed no code: do **not** run the full verify; the builder's run stands. Run the step's own checks (the gate, printed as above) and say so.
- You changed code, or a test: run the full verify as above when you are done, keep its log and JSON under the same names (they replace the builder's), and write `Verify after the review: <result>, <s> s` in your report. The gate fails without it.
- Confirm that `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing. List changed frozen files (none expected).

## Done when

- `leaving.test.ts` passes with every title of the table, and the report shows it failing without each line.
- `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/restore` passes.
- The report has `Attack cases changed:`; the decision is written; typecheck, lint, check pass; `Verify: exit 0`.
