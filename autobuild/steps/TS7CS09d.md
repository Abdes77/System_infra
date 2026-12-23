# TS7CS09d · A lost region with many databases is switched within the time

**Needs TS6A and TS7A merged here, and main of 23 December 2026** (`node autobuild/steps/ts7c-checks.mjs ready main`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing). Built after TS7CS09b, before track TS6B arrives: import nothing of TS6B (`registry-write.ts`, `migrate-targets.ts`, `versions.ts`, `create.ts`, `hosts/`), and change none of `tools/db/databases.mjs`, `packages/db/src/migrate.ts`, `.github/**`, `tools/checks/ci-workflow.mjs`.

## Outcome

KSB2 allows a disaster switch 300 seconds. TS7CS09b's report says that fences and swaps run one database after the other, and that a region which does not answer at all (packets dropped, nothing refused) can cost each database up to 10 s in the fence and 5 s in the swap: some twenty databases could pass the limit. After this step the wait for lost sides does not grow with the number of databases (Q31.34, Q31.35).

## Read

- autobuild/steps/TS7C-common.md (section 2); "For later steps" in autobuild/reports/TS7CS09b.md; "Found and repaired" in autobuild/reports/TS7CS09b.review.md
- tools/standby/switch.mjs: every stage that asks one pair after the other (preflight, fence, the final beat, detach, sequences, open, registry), `LOOK_AT_ONCE` and what already uses it; tools/standby/swap.mjs; the time limits of tools/standby/connect.mjs
- tools/standby/test/switch-registry.test.ts (how stages and connections are injected), tools/standby/test/switch-region-lost.slow.test.ts lines 1 to 80

## Owns

- tools/standby/switch.mjs, tools/standby/swap.mjs, tools/standby/connect.mjs; tools/standby/test/switch-many.test.ts, tools/standby/test/switch-many.slow.test.ts (new); docs/DECISIONS.md (new lines at the end)

## Interfaces

- **First measure, then change.** Say in the report which stages wait for the lost side per pair, and how long each does today with a side that drops packets.
- Work on independent pairs runs side by side with one fixed bound, the one the switch already has (`LOOK_AT_ONCE`) or one constant beside it; no second pool helper. The bound also limits the connections one run opens.
- A side this run has found unreachable is not waited for again at full length by each later stage of the same run. It may be asked again shortly: a side that is back and still `primary` must be noticed exactly as today. If that cannot be had safely for a stage, leave the stage as it is and say so.
- **The order that protects data stays.** Stages stay in their order; no pair enters `open` before every fence of the run has ended or is recorded as failed or lost, as today; the platform's pair keeps its place before everything that reads the registry on the opened side; each swap stays one transaction with its proofs and locks, and two swaps never wait for each other.
- One failing pair behaves as today: planned mode stops, disaster mode names it; the others that were under way end first and are recorded, so the state file is never behind the databases and `--resume` does the rest once. Writes of the state file do not overlap.
- Planned mode gives the same result as before. Lines, state file and report name the pairs in the order of the plan, not in the order they finished.

## Tests

`switch-many.test.ts` (ordinary, injected, a clock or short waits, no real 10 s): 25 registered pairs whose old side never answers: the sum of waits stays under a third of 300 s and does not grow from 10 to 25 pairs beyond the bound's share; never more than the bound at once; no `open` before the last fence; one pair fails in the middle in both modes, then `--resume`: every pair is done exactly once; stable order of the lines; no overlapping write of the state file.
`switch-many.slow.test.ts` (private clusters, platform, `main` and at least four registry databases, the old side behind a local port that accepts and never answers): a disaster switch ends with every tenant database open on the new side and every credential swapped; the wall time is printed; a planned switch of the same pairs loses no row and swaps each once. Raise `max_logical_replication_workers` on the private standby cluster (PostgreSQL's default of 4 makes the first copies crawl). Keep the file within about two minutes.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests tools/standby/test/switch-many.test.ts:7 tools/standby/test/switch-many.slow.test.ts:2 tools/standby/test/switch-registry.test.ts tools/standby/test/switch-registry.slow.test.ts tools/standby/test/switch-region-lost.slow.test.ts tools/standby/test/switch.test.ts tools/standby/test/switch.slow.test.ts tools/standby/test/switch-back.slow.test.ts tools/standby/test/switch-lost-primary.slow.test.ts tools/standby/test/cleanup.test.ts` prints ok
- `pnpm rehearse:standby --gate` exits 0 (KSB1 to KSB3 not worse; the gate runs it too)
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`, and a table: stage, seconds for 25 lost pairs before and after
- docs/DECISIONS.md has lines `- TS7CS09d: ...` for: what runs side by side and its bound, what a side already found lost costs later, what stays one after the other and why

## Out of scope

The meaning of any stage or refusal (TS7CS09b), more than one platform, automatic switching. Rule 14: look in this repository for a bounded runner first.

## For the reviewer

Find an interleaving that TS7CS09b's order excluded: a pair opened while another's old side can still take writes, a swap that reads the registry on the wrong platform side, a state file that says less or more than the databases after a stop at any point, a connection limit reached. Is a side that comes back during the run still noticed?
