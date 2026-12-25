# TUP5, hand-over (written again at every closed step)

Written: 24 December 2026, after TUP5S08. Branch `claude/final-build-tup5`. Session `session_01Mqro99PJznzbAJRwRLe4tm`, chain D (chain session `session_01Mqro95Ett8VU4D2ZEMwCTN`).

## Where it stands
- Closed and reviewed: S01 (e7d170c42), S02 (4b322514b), S03 (the commit "TUP5S03: review"), S04 (a1ef03543), S05 (c1e1a53e6), S05a (45ba0d4c7), S06 (e6fcd9f85), S07 (8a18aa38a), S08 (the commit "TUP5S08: review"). 14 steps in `autobuild/plan.json`; S10 (switch screens) was added before S09.
- `main` f7bb759b8 merged after S02 (aaffa6cca), 2e056ed73 after S08 (cb441ab8a); each brief ends with a note on what that changed.
- Next: S08a, S10, S09, S09a, S09b, one after another.
- Unreviewed: the hand-made part of cb441ab8a (apps/client/src/api.ts, packages/runtime/src/data/index.ts): S08a's reviewer and S09 read it.

## Rulings, and where they are built
- The switch screens are this track's: S10. Staff page: a route of its own in apps/admin wired like main's pages. "When TUI19 is in main, the entry moves to views/care/nav.ts right after Alerts, and the switch uses ConfirmCare (views/care/confirm.tsx)"; whichever track lands second does it. Also goes into the pull request.
- S10's brief holds the form rule (an untouched save changes nothing; a missing member is not "none").
- `docs/DECISIONS.md` records with the spec's line: `offFor` 400 ids, the sweep's 12 s, `MOVE_POLICIES` not in main (S03, S07; S09b checks).
- KUP13's verdict rests on `interactive` and `automation`; the wait on `bulk` is reported as a number.
- No agent on Fable. S09 writes the owed review into `autobuild/FABLE_OWED.md`.

- Two users of one browser (order 387): what the client keeps is keyed by the user id; the runtime's own gap is repaired in main since cb441ab8a.

## Owed to others
- Chain session: the reviewed commits of `markPersonal` (S02) and `forgetPersonal`, `forgetPersonalIn` (S07), for TUP1 to TUP4 and T12I.
- `markPersonal` is the FIRST write of every change of a part, else it can deadlock with forgetting.

- TUP1 draws a part only when `me.features` holds its key too (two processes can disagree about the stop for seconds).

## Not verified
- `pnpm test:e2e`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` and every KUP: first measured in S08a and S09a.

## Traps
- A full `pnpm verify` takes about 39 minutes here; nothing runs beside it.
- Seen once: a connection of packages/server-admin/test/playbooks/work.test.ts hangs in sign-in and the cleanup of tools/backup/test/heartbeat.test.ts and packages/db/test/tenant/for-each-tenant.test.ts times out. Both pass alone. Also packages/records/test/totals-tenant-parallel.test.ts ("runs with parallel workers", no parallel worker free). Told to the chain session.
- Seen once: packages/server/test/background/totals-plan.test.ts:508 (TS9B), `created: 1` for 2; green on the rerun.
- A key planted in `STANDARD_PLAN` stays in `erp_test` after the code is restored (S02's report has the delete).
- The gate issues the next step at once. To change the plan or merge `main`: `ab.mjs pause <reason>` BEFORE the review's gate, then the gate, the work, `ab.mjs replan`, `ab.mjs resume`.
- S08's second try, if any, runs on opus, high.
- Merge `main` between S09 and S09a too.

- `frozen.mjs --reviewed` is red in a shallow clone: `git fetch --unshallow` first.

- Pull request 184 makes K1 stricter: a platform or auth table with `tenant_id`, `organization_id` or `reference_id` needs an entry in `readFingerprint` (world.ts) or a reason in `NOT_COMPARED` (whole.ts). `platform.personal_switch` has no such column. Never take a table out of the fingerprint.
- `pnpm kpi:k1 --gate` took 303 s here after the merge (suite limit 240 s): S09a measures it against main.

## Go on
`git checkout claude/final-build-tup5 && git pull`, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `node autobuild/ab.mjs takeover`, then `autobuild/ORCHESTRATOR.md`, "The loop".
