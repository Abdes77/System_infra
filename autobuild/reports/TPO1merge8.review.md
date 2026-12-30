# TPO1, eighth merge of main (c504fa1d67): independent review

30 December 2026. Reviewed: the merge commit ce847ac2d0 (parents ff4057916b, this track, and c504fa1d67, main; common commit
5656e4d24a). The reviewer did not see it being made.

**Verdict: the merge is sound; one thing of ours had to follow main and is repaired (finding 1, tests alone, not committed, not yet run).**
Nothing of either side is lost, doubled or out of order. By reading and static checks only.

## Findings

| # | Severity | Finding | What was done |
| --- | --- | --- | --- |
| 1 | medium, tests | `packages/db/test/post-costs-lock.ts` is a copy of the lock main has just repaired. Its second holder waited inside `pg_advisory_lock`, so it kept its snapshot, and every index a file builds concurrently waited for it: main names this as the cause of a red `trials/lock-order.test.ts`. It had no end to its wait, and a failing cleanup kept the lock in a reused worker | `withPostCosts` is `holdLock` now, same key, same emptying at both ends. `packages/db/test/post-costs.test.ts` and `packages/server-admin/test/posts/costs.test.ts` give it back in a `finally`. No case and no assertion was changed |
| 2 | high if done so, for the steps ahead | `tpo1-s06c` stands on an **older** state of group 4 (775bb9a33d). `git diff claude/final-build-tpo1-c-g4 tpo1-s06c` therefore also takes back later repairs: the pacing helper and `namesFile` in `uploads.test.ts`, two cases of `fake.test.ts`, the rows of the wires in `docs/ARCHITECTURE.md`, lines of `RUN.md` and TPO1S08b, the count baseline, four reports | not to be applied as one diff. Take only its four commits cca9a9c6fe, bb37358a7d, 8c3b12c9a9, 22d8c00f7d. Tried in memory with 775bb9a33d as the base: no conflict on group 4, 15 files, none of them undone |
| 3 | medium, for TPO1S06 | `packages/server/test/posts/channels.test.ts` (on `tpo1-s06c`) falls into the trap repaired in `uploads.test.ts`: a new pace scope does not reset the share of a company (`platform.ads_pace_tenants`), so each further request to LinkedIn waits for the next second, and most cases have only the 5 s of the default. By reading | left, it is not in this merge. Delete the rows of the file's companies there too, as `newScope` of `uploads.test.ts` does; no limit raised |
| 4 | low | `docs/DECISIONS.md` conflicts when group 4 is put on this merge (the only conflict): main added two sections at the end, where group 4 adds its lines | keep both. Put ours before `## TADY-F8`, where their context is, or under this track's heading; behind main's last section they would stand under a foreign heading |

## 1. The files both sides changed

- Eight files. For each, the lines this track adds and takes away against the common commit are the same, in the same order, as the merge has against
  main, and the other way round. Files only one side changed are that side's.
- `no-record-data.test.ts`: both imports stand once, in order. `owned` comes from `own-tenants.ts` now, the old copy is gone, `REFUSED_POSTS` and
  `posts.status` are whole. Our procedures do not ask for the list of active tenants, so "narrowed twice" still holds.
- `lock-order.test.ts`: our rows, our case of `posts.switch` and main's new order of the meter are in different cases.
- `testing.ts`: `posts.*` off, and `waitForLock` for the design pack.

## 2. What git does not show

- **Limiter.** This track has no signed route and no use of `failedAuthLimiter`, whose `keyByHost` must be given now. `app.ts` is changed neither by this track nor by the steps ahead. The way back of a
  sign-in is under no changed row.
- **Restore.** `post_channels` is `keep`, the tables of the platform are in `RESTORE_OUTSIDE`: nothing to add. The new step ends links of the portal
  alone and takes its rows last, after the records lock; it meets none of our locks.
- **Lock order of the steps ahead.** `answer.ts` and `connect.ts`: the connection, its OAuth row, the company's lock, the channels. Main changed none of these paths.
- **Locks in tests.** `moved.test.ts` and `repairs.test.ts` use `withManagerRows`, whose name and form stay; nothing that can fail on the database stands before their release. The wait
  in `post-costs.test.ts` for `BEFORE_MIDNIGHT` is the case itself and short. Group 4 and the two steps after it hold no session lock.
- **Files.** Group 4 and main share `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` and `pnpm-lock.yaml`; the first and the last merge by themselves and right. None of the three files of finding 1 is changed by the steps ahead.
- **Browser tests.** Main changed nothing under `e2e/`: `BEFORE` stays 262.

## 3. Frozen files

Changed by this review: none. In the merge against main: `docs/contracts/tenancy.md` and `packages/db/test/contract/platform-api.test.ts`, this track's own
texts, unchanged by the merge and reviewed earlier. Main brought none. The manifest fits all 54 files.

## Tests to run with the database, once it is free

- `packages/db/test/{post-costs,ads-managers,hold-lock}.test.ts` and `packages/server-admin/test/posts/costs.test.ts`, together (finding 1)
- `packages/server-admin/test/`: `trials/lock-order`, `overrides/no-record-data`, `upgrades/upgrades`, `restore/swap`, `restore/portal-links`, `restore/outside`, `posts/switch`
- `packages/server/test/`: `connectors/send/moved`, `connectors/send/repairs`, `request-path/route-limiter`, `request-path/signed-route-limits`, `isolation/advertising-transport`

Open points: the tests above are owed; the repair of finding 1 has not run.
Open points: whether the restore of a whole database brings back a removed channel or a consent taken back since, as main found for public links and other credentials (T20D-F10, T20D-F11). By the kind of restore it must; no runbook line names it.
For Fable: the last open point: decide whether channels are stopped by hand before such a database serves anybody, as `pnpm portal:end-links` does for links, before TPO2 sends.
Plan changes needed: TPO1S06: finding 3. The hand-through of TPO1S06 and TPO1S06c: finding 2.
Plan changes needed: TPO1S11: "holds `withPostCosts()` from `beforeAll` to `afterAll`" gets "released in a `finally`" (finding 1).
Plan changes needed: TPO1S21, "What the tracks after this one must know": notices of Meta that come through `POST /api/inbox/hooks/meta` are covered. A signed address of its own, where one sender posts for every tenant, needs its line in `except` and, only if the provider proves the address first, a row in `SIGNED_ROUTE_LIMITS` (docs/HOWTO.md). The point on whole databases belongs into the same list.
Verify: not run, reading only, with `git show --remerge-diff`, a comparison of both sides' changed lines for the eight files, `git merge-tree` for the steps ahead, `biome check` on the three changed files (exit 0) and `node tools/checks/frozen.mjs` (exit 0). No type check of the three changed test files.
