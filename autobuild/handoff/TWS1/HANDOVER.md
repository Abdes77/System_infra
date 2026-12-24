# Hand-over of track TWS1 (the server of sites)

Branch `claude/final-build-tws1`. Written again at every closed step; this file and the branch are enough to go on.

## Where it stands (24 December 2026, about 09:00 UTC)

- S01, S02, S03 and S03b: built, independently reviewed, gates passed, pushed (4 of 18 when the commit "TWS1S03b: review" is on the branch; `autobuild/state.json` decides).
- Nothing is unreviewed and nothing is unpushed. S04 is issued next by the script; look at `current` in `autobuild/state.json`.

## What comes next

1. S04 domains (Sonnet, medium), S05 seams (Opus, high). Neither uses TWS7 or TWS18.
2. After S05, between two steps: merge `origin/main` (holds TWS7) and, ONLY if the steps S06 to S12 need are closed AND reviewed there, the head of `origin/claude/final-build-tws18` (its `autobuild/state.json`). Needed there: TWS18S01 (`makeTicket`, `ticketAnswer`, `doorState`) and TWS18S03 (`safePicture`); the briefs of S06 to S12 name more. Name the steps and the commit in a DECISIONS line. If they are not closed: stop, push, report "S01 to S05 done, waits for TWS18" to the chain session, with what was verified. Chain A, the owner of TWS18, is away until 29 December 2026, 16:00 UTC.
3. Before S06: every path of the `protect` lists of S06 to S12 must exist (`git ls-files`); nine came only with TWS7 and TWS18.

## Rulings of the chain session, not yet built

- **`sites.core` stays off for everyone until tenant migrations 3811 to 3814 are in main TOGETHER** (board order 259; 3814 alone closes nothing). Reason: `tenant_fn.restore_swap` lets the database role `erp_admin` plant a yes (`autobuild/reports/TWS1S02.review.md`, item 1). Write it into the `Deploy:` line and `docs/HUMAN_TODO.md` (S13b); S12 tries the attack again after that merge. The repair is on `claude/final-build-ts10b` (25ceee8d2). TWS1 does not repair it: a 45xx migration would undo theirs.
- Screens (order 79): no new rows in `autobuild/UI_DEFERRED.md` and no screen of its own here; the reports list the screens the track owes, the chain session places them. The briefs of S09 and S13b still say UI_DEFERRED: correct them at the replan after S05.
- `Verify: exit 0` stays the gate of every step. Another wording for S01 was offered and withdrawn; the permission system refused that change of the gate.
- Reviews (24 December): the reviewer runs the step's tests, tries to break the code, follows each new function to all callers and lists what was run and read. A review that ran nothing is done again.
- One full verify may be shared by steps that own different files, each reviewed (order 159), only where the gate takes it unchanged.
- Never change a file TWS7 or TWS18 owns; a fault there goes to the chain session in one message.

## Merge of main, still owed (main was cc4631227 on 24 December, 07:22 UTC)

- Between two steps, a real merge commit. Lists keep both sides; `tools/contract-frozen.json` and the CONTRACT lines too, then `pnpm contract:record`.
- For each file that was in conflict: `git diff origin/main HEAD -- <file>`; explain or put back every removed line of main (order 250).
- `fingerprint` in `packages/server/test/isolation/world.ts` is main's, whole (order 255, 270). TWS1S01 added a `platform.site_domains` entry inside it and a seeded name for each tenant: keep the seed; how the entry fits main's `whole.ts` is to be settled with the chain session.
- Main brings: a lint rule for promises nobody waits for, `if not exists` for concurrent indexes, a self-rebuilding test database, a new `autobuild/ab.mjs` ("nothing decided" means: run the same gate again), the input `calendarBusy`, `leadIsTheirs()`, `packages/server/src/connectors/uses.ts`.
- After it: typecheck, lint, check, both `--reviewed` checks. `pnpm kpi:k1` only with `--gate`. `report.mjs` was red on main itself for the line `kpi:k1:selftest`.

## Owed to others

- Chain D: "ready" message with `Deploy:` line; the memory of the client app (`siteImages.add` decodes pictures there, about 1 GB), in S13b.
- TWS9: it asks (tenant, hostname); S03 exports `isActiveSiteAddress`. Whichever track lands second writes the line in `tenant-payments/seams.ts`. Until then payments refuse every return address.
- Fable review of tenant isolation and permissions: S12 writes the line in `autobuild/FABLE_OWED.md`.

## Not verified

- K1, K2, K4, KWS4 to KWS7 and `pnpm test:e2e` have not been run on this branch (S11 to S13).
- S03: a removed site name can show for up to 90 s (30 s here, 60 s in the network): exactly KWS6's limit.
- S03b: a silent tenant database still costs up to 2 s a place (S11b measures it), and one that needs over 2 s to wake answers the first visitor with 503. Restore-stage calls have no time limit, snapshot pools are not counted, a network failure was not tested.

## Traps

- Before a full `pnpm verify` (about 42 minutes, nothing beside it): drop `erp_test`, `pnpm db:setup`, `pnpm db:migrate`; run `apps/client/test/page-data-settings.test.tsx` alone until green (cold cache turns all 12 cases red). A run across midnight UTC turned one test red.
- Seen red by chance: `schedule.test.ts` "TSCH attack 10", `prune-test-tenants.test.ts` at 120 s. Run alone, note, run the full verify again; never loosen a test.
- Frozen tests are not touched; `sql-isolation.test.ts` came from f0d00218c, the reviewed repair (main has it).
- The pull request goes through the lane: after "ready" no merge of main and no push until the chain session writes "at the head, merge main". A track never merges its own.

## To go on

`pnpm install --frozen-lockfile; pg_ctlcluster 16 main start; pnpm db:setup; pnpm db:migrate`, then `node autobuild/ab.mjs takeover`, then the loop of `autobuild/ORCHESTRATOR.md`. Chain session: `session_01Mqro95Ett8VU4D2ZEMwCTN`. Check-in of this session: `trig_01J1i1Dav3FfqHP6aX54D4ZC`.
