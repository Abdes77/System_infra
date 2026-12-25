# TIMPL1R1: Repairs after the reading on the stronger model

The run is closed and archived; this is one closing step of repairs, asked for by the chain session on
24 December 2026 after an independent reading ("may merge after repairs"). It found no way for one
workspace to read, change or withdraw another's offers and none to publish without `intake.profiles`.
`main` is **not** merged in this step.

## Read

`docs/ARCHITECTURE.md` "The shelf of learned import profiles (track TIMPL1)"; `docs/design/part-40-changes.md` section 6 (L3 to L9)
and 7; migrations `4030`, `4031`, `4032`; `packages/server-admin/src/procedures/delete.ts`; `packages/server-admin/src/restore/outside.ts`;
`packages/server-admin/src/procedures/intake-profiles.ts`; `packages/db/src/migrate.ts` (`concurrentIndex`, `runStatement`);
the tests under `packages/server-admin/test/intake-profiles/` and `packages/db/test/intake-profiles-tables.test.ts`.

## Repair

- **M1 (must).** `4032` says `create index concurrently` without `if not exists`: the migrator finds and drops a half-built index only for
  files written with those words. Add them. `packages/db/test/migrate/invalid-index.test.ts` covers the half-built case: read it, change nothing
  of its timing; if it has a list of real migration files, add `4032` there, else prove in one of this track's own test files that the text of
  `4032` is recognised (a half-built index of that name is dropped and built again). Take the instruction to drop it by hand out of
  `docs/BUILD_REPORT.md`, this track's section. `1100` and `1101` have the same fault and are not this track's: do not touch them.
- **S1.** The text a workspace gave leaves with the workspace. Today `deleteTenant` deletes its offers and leaves a profile published with that
  workspace's text, which nobody can remove. Before the offers are deleted, apply the existing withdrawal rule (the same function,
  `platform_api.intake_profile_withdraw`, no copy of it) to each published offer of that workspace: the profile is withdrawn with its body
  unless a published offer of another workspace holds it with the very same text. Check the lock order of the whole deletion against the shelf's
  lock and the tenant row, in both directions and with two deletions at once, and prove with a test that there is no ring. Write the order in a comment.
  L9 changes with it. The tests that assert the profile "stays" after a deletion change because the rule changes: name each in the report under
  `Attack cases changed:` with the old and the new assertion. Tests to have: the only offerer deleted, profile withdrawn and text gone; two offerers with the same text, one
  deleted, profile stays; the deleted workspace restored from a backup, nothing is published again by itself. Correct every sentence that states the old rule:
  the design (L9 and its table), ARCHITECTURE, RUNBOOK, THREAT_MODEL (this track's rows), BUILD_REPORT, code comments. The report says what a workspace that uses such a profile by signature sees afterwards.
- **S2 (no code).** The four platform functions have no caller in product code yet. Write into the report, and into the spec of the track that will call them
  (`autobuild/specs/TIMPL/SPEC.md` if it is there, as a short section at its end), the five things only that caller can prove: the server passes the session's own tenant; no offer in a support session; the
  header is checked as the file has it; the sharing setting is obeyed; the offer id comes from `newId()`.
- **N3.** `intake_profile_withdraw` holds the lock of the whole shelf while it waits for the tenant row, without a limit. Bound the wait (a local
  `lock_timeout`, put back afterwards) and answer a named error, in the catalogue of codes, that means "try again". Look at `packages/server-admin/src/auth/managers.ts` for how this repository already does it. A deletion that meets it must
  fail whole and cleanly, never half done. Also bound the argument of `intake_profiles_by_signature`: the number of members and the length of each, by the limits that exist (20 signatures, 64 hexadecimal characters), and test beyond them.
- **N5.** The staff list of offers filters by state and sorts without an index: add one in the same concurrent form with `if not exists`, and prove by the plan that it is used; or write in one line why the table stays small.
- **N6.** The seeded case "every order of leaving" in `review.test.ts` gets a title that says what it proves.
- **N7.** `docs/acceptance/suites.json` records `verify` as failed on time. After the last full verify record the fresh result through `accept:run`, never by hand. If it runs out of its 1,000 s again, that stays recorded and the report says so: never raise the limit.
- **N1, N4 (notes only).** N1, in the design: signatures and the name of a profile outlive a withdrawal; "text gone" means the body and the unfamiliar headers. N4, one line in `autobuild/FINDINGS.md`: the limit of 1,000 offers a workspace never resets.

## How

- Changes of functions and new indexes go into **new** migration files, `4033` and on, additive; only `4032` is edited in place (it ran on no database but this container's own). An edited file is refused where it ran: rebuild
  this container's own `erp_dev` and `erp_test` only, as `autobuild/archive/TIMPL1/steps/TIMPL1S06.md` ("Working on this machine") says. A concurrent index is a file of its own.
- A replaced function keeps everything of the version before it: owner, `search_path`, rights, checks and their order. Show the difference between the two texts in the report.
- Write a failing test first for M1, S1 and N3, and say in the report that it failed.
- `Deploy:` in the build report names every migration of the track in the end, `no variable`, and no step by hand.
- One line in `docs/DECISIONS.md` under `## Final build, track TIMPL1` for each decision, each `- TIMPL1R1: ...`; the one for S1 gives the old rule, the new rule and why: a deleted customer's text must not stay published with no way to remove it.
- Nothing under `packages/intake`, no frozen contract file, nothing under another track's name, no build tool. No limit raised, no test weakened.
- No commit, no push, no message to any session.

## Verify

- `pnpm typecheck`, `pnpm lint`, `pnpm check`, side by side; then the track's own tests and those of `delete`, `restore`, `migrate` and the isolation inputs.
- After the last change of code: with no test and no server running, drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate --target test`; then one full `pnpm verify` with nothing beside it, log `.tmp/timpl1/TIMPL1R1.log`; then `pnpm kpi:k1 --gate`;
  then `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed`. Report lines at column 0: `Verify: exit 0`, `Verify time: <s> s`, `K1:`, `Attack cases changed:`, `Deploy:`.
- Report: `autobuild/archive/TIMPL1/reports/TIMPL1R1.md`, first line `STATUS: DONE` or `STATUS: BLOCKED`; a section for each repair above.
