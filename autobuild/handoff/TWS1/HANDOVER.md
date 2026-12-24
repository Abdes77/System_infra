# Hand-over of track TWS1 (the server of sites)

Branch `claude/final-build-tws1`. Written again at every closed step; this file and the branch are enough to go on.

## Where it stands (24 December 2026, 15:07 UTC)

Closed (built, reviewed, each with a full `pnpm verify` that ended with exit 0): S01, S02, S03, S03b, S04, S05, 6 of 18. Next: the merge below, then S06. The last full run, of S05's review: exit 0 in 2,771 s, 76,374 tests passed. That review repaired a deadlock between a withdrawal of consent and an erasure of the same person.

## What comes next

1. Now, between S05 and S06 (the run is paused for it: `node autobuild/ab.mjs resume` afterwards; replan the briefs first): merge `origin/main` (holds TWS7) and, ONLY if the steps S06 to S12 need are closed AND reviewed there, the head of `origin/claude/final-build-tws18` (its `autobuild/state.json`). Needed there and closed with a review at 18d94bb5c: TWS18S01, S03, S11b, S12. TWS18 as a whole is not finished (S13c to S16 open, among them the second review of the door). Name the steps and the commit in a DECISIONS line. If they are not closed: stop, push, report "S01 to S05 done, waits for TWS18" to the chain session, with what was verified. Chain A, the owner of TWS18, is away until 29 December 2026, 16:00 UTC.
2. Before S06: every path of the `protect` lists of S06 to S12 must exist (`git ls-files`); nine came only with TWS7 and TWS18.

## Rulings of the chain session, not yet built

- **`sites.core` stays off for everyone until tenant migrations 3811 to 3814 are in main TOGETHER** (board order 259; 3814 alone closes nothing). Reason: `tenant_fn.restore_swap` lets the database role `erp_admin` plant a yes (`autobuild/reports/TWS1S02.review.md`, item 1). Write it into the `Deploy:` line and `docs/HUMAN_TODO.md` (S13b); S12 tries the attack again after that merge. The repair is on `claude/final-build-ts10b` (25ceee8d2). TWS1 does not repair it: a 45xx migration would undo theirs.
- Screens (order 79): no new rows in `autobuild/UI_DEFERRED.md` and no screen of its own here; the reports list the screens the track owes, the chain session places them. The briefs of S09 and S13b still say UI_DEFERRED: correct them at the replan after S05.
- `Verify: exit 0` stays the gate of every step. Another wording for S01 was offered and withdrawn; the permission system refused that change of the gate.
- Reviews (24 December): the reviewer runs the step's tests, tries to break the code, follows each new function to all callers and lists what was run and read. A review that ran nothing is done again.
- One full verify may be shared by steps that own different files, each reviewed (order 159), only where the gate takes it unchanged.
- Never change a file TWS7 or TWS18 owns; a fault there goes to the chain session in one message.

## Merge of main, still owed (main was 0255113b2 on 24 December, 14:38 UTC)

- Between two steps, a real merge commit. Lists keep both sides; `tools/contract-frozen.json` and the CONTRACT lines too, then `pnpm contract:record`.
- For each file that was in conflict: `git diff origin/main HEAD -- <file>`; explain or put back every removed line of main (order 250).
- `fingerprint` in `packages/server/test/isolation/world.ts` is main's, whole (order 255, 270). TWS1S01 added a `platform.site_domains` entry inside it and a seeded name for each tenant: keep the seed; how the entry fits main's `whole.ts` is to be settled with the chain session.
- Main brings: a lint rule for promises nobody waits for, `if not exists` for concurrent indexes, a self-rebuilding test database, a new `autobuild/ab.mjs` ("nothing decided" means: run the same gate again), the input `calendarBusy`, `leadIsTheirs()`, `packages/server/src/connectors/uses.ts`.
- Pull request 184 (order 338): `whole.ts` refuses a platform or auth table with a tenant column that is neither in `readFingerprint` nor, with a reason, in `NOT_COMPARED`. Ours: `platform.site_domains`, in the fingerprint; never take it out.
- After it: typecheck, lint, check, both `--reviewed` checks. `pnpm kpi:k1` only with `--gate`. `report.mjs` was red on main itself for the line `kpi:k1:selftest`.

## Owed to others

- Chain D: "ready" message with `Deploy:` line; the memory of the client app (`siteImages.add` decodes pictures there, about 1 GB), in S13b.
- TWS9: it asks (tenant, hostname); S03 exports `isActiveSiteAddress`. Whichever track lands second writes the line in `tenant-payments/seams.ts`. Until then payments refuse every return address.
- T12I, TWS3, TWS8, TWS10, TWS2, TWS17: `autobuild/reports/TWS1S05.md` and `.review.md`, "For the chain session": the order of the erasure's lines and of the locks.
- Fable review of tenant isolation and permissions: S12 writes the line in `autobuild/FABLE_OWED.md`.

## Not verified

- K1, K2, K4, KWS4 to KWS7 and `pnpm test:e2e` have not been run on this branch (S11 to S13).
- S03: a removed site name can show for up to 90 s (30 s here, 60 s in the network): exactly KWS6's limit.
- S03b, by its builder: restore-stage calls have no time limit, snapshot pools are not counted, a network failure was not tested.

## Traps

- Before a full `pnpm verify` (about 42 minutes, nothing beside it): drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate`; run `apps/client/test/page-data-settings.test.tsx` alone until green (cold cache turns all 12 cases red). A run across midnight UTC turned one test red.
- `inbox/ai/kpi.test.ts` KINB9 (limit 8,000 ms) reads 6,940 to 8,220 ms here: red in two full runs of this track, the code of the track is not in it.
- S07 and S09: `SiteDomainMissingError` is a fault of the settings, not of the person.
- Seen red by chance: `schedule.test.ts` "TSCH attack 10", `prune-test-tenants.test.ts` at 120 s. Run alone, note, run the full verify again; never loosen a test.
- Frozen tests are not touched; `sql-isolation.test.ts` came from f0d00218c, the reviewed repair (main has it).
- The pull request goes through the lane: after "ready" no merge of main and no push until the chain session writes "at the head, merge main". A track never merges its own.

## To go on

`pnpm install --frozen-lockfile; pg_ctlcluster 16 main start; pnpm db:setup; pnpm db:migrate`, then `node autobuild/ab.mjs takeover`, then the loop of `autobuild/ORCHESTRATOR.md`. Chain session: `session_01Mqro95Ett8VU4D2ZEMwCTN`. Check-in of this session: `trig_01J1i1Dav3FfqHP6aX54D4ZC`.
