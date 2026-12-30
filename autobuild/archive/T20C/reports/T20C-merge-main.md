STATUS: DONE

# T20C: merge of main (24 December 2026)

Branch `t20c-merge-prep`: HEAD a503f53ed (T20C finished), MERGE_HEAD dcf8366bc (main), base 3d3529be0.
The merge is uncommitted; everything is staged. 22 files were in conflict.

## Code files in conflict

| File | T20C | Main | Settled |
| --- | --- | --- | --- |
| `packages/server/src/portal/signin.ts` | codes issued are counted by their events too; a cap refusal of the write and a NUL address answer like nobody; one challenge id made before the first read | TS6A: start and verify are one write transaction for everybody, the lookup is in `authorize`, every error waits for the floor | main's shape, T20C's repairs inside it: the id is made before the transaction, a NUL address is refused in `authorize`, `ISSUED` is counted in `issue` under the locks, `TenantBusyError` answers like nobody |
| `packages/server/src/portal/app.ts` | the request buckets, `portalUsageStage`, the stages `portalRateStage` and `portalShutStage`, headers on `TENANT_BUSY` | `TENANT_MOVING`, `SERVICE_UNAVAILABLE` and the mismatch log line in `onError` | both; `withRate` sets the headers on `TENANT_BUSY` and `TENANT_MOVING` |
| `packages/server/src/portal/rpc.ts` | charges `rate.portal` after the session read | `procedureErrors`, `withPortalAccess`, `withRetryAfter` | both: session, charge, state, feature, stage, access, handler |
| `packages/server/src/procedures/portal-users.ts` | the ceiling under one advisory lock, `countPortalUsers` | portal roles under the lock of role assignments | both, in the lock order main's T20BS06a lines name: roles, portal users, the user's row |
| `packages/server/src/limits/quota.ts` | `reached`, `ceilingRefusal` | `void over(...)` | T20C's function with main's `void` |
| `packages/config/src/fair-use.ts` | `portal.users`, `portal.links` | five other keys | all keys, main's first |
| `packages/api-contract/src/contract/portal-users.ts` | `QUOTA_EXCEEDED` in the text | role issues in the text | both; the ceiling comes after the checks |

Merged without a conflict and read against both sides: `portal/state.ts` (one change, below), `portal/rate.ts`,
`portal/usage.ts`, `portal/index.ts`, `procedures/limits.ts`, `.env.example`; `docs/RUNBOOK.md` (a sentence on the
sign-in at the cap added), `tools/kpi/limits-child.ts` and `tools/kpi/limits.mjs` (a comment said no portal procedure
has a quota; `portal.records.create` has one now). `portalUsers.invite` is still the one place that adds a portal user.

## Changes of behaviour

1. **Sign-in at the database cap (against main).** Main answered `429 TENANT_BUSY` to everybody. Now each start answers
   `{ challengeId }` and each verify `CODE_INVALID`, also for an unknown address. Main's property (one answer for all)
   holds. Reason: a known address's transactions wait for its rows with the tenant's places taken, so a burst would
   meet the 429 sooner for a portal user. Cost, as in T20C: a right code may be called wrong once; no try is counted.
2. **The same (against T20C).** An unknown address on a full tenant got `TENANT_BUSY` from the first read. That read no
   longer exists, so it gets the ordinary answer too.
3. **A NUL address (against T20C)** goes through the transaction, so in a move it gets `503 TENANT_MOVING` like all others.
4. **`503 TENANT_MOVING` of the gate's settings read** is charged once and carries the rate headers, as `TENANT_BUSY`
   there. An empty bucket answers `429 RATE_LIMITED` instead. New for both sides.
5. **`503 SERVICE_UNAVAILABLE` of that read** stays uncharged, as the 500 it was in T20C: whether the portal is on is not known.
6. **Every T20B procedure** is charged to the tenant and to the visitor, before the access is loaded.
7. **`portalUsers.invite`**: a refused role is told before a full tenant.
8. Against main, from T20C as built: a 402 of a shut tenant is counted in usage and charged; every charged portal
   answer carries `RateLimit-*` headers.

Tenant isolation, `withPortalAccess`, the pre-commit check, the move window and the floor are main's, unchanged.

## Tests

Both sides' cases are kept. Changed because of the merge:

- `tenant-moving.test.ts`, `service-unavailable.test.ts` (main's): they compare whole answers, and
  `RateLimit-Remaining` counts down. Their app gets a bucket that stands still; no assertion changed. The first has one more address (NUL).
- `limits/status.test.ts` (main's case on `api.keys`): the two portal keys are in the expected list.
- `signin.test.ts`, `T20C attack 23`: it spied on `db.read`, which the start no longer calls. It now holds the tenant's
  hosting lock and proves that the id is older than the first read.

New: every portal procedure is charged once to tenant and visitor; `TENANT_MOVING` at the gate, the session read and the
sign-in; invitations with and without roles share the ceiling; a full cap answers every start and verify alike.
As a control I removed five parts at once (cap refusal, NUL, issued events and early id in the sign-in; charge of
`TENANT_MOVING`) and put the ceiling before the roles: attacks 8, 9, 10, 11, 22 and 23 and two of the new cases went red. All restored.

## Lists and readings

Both sides kept, main's first. `docs/BUILD_REPORT.md`: T20C's own `kpi:ai` row was left out, main has 11.
HUMAN_TODO "Portals" item 7 is main's; T20C's is item 8. No `T20C attack` number or finding id was used twice.
`docs/acceptance/k3-vs-base.json` is main's; `kpi.json` is main's plus KL3; the readings of `suites.json` are main's plus
`portal:rate`. K3 stays reported as missed in T20C's section.

Acceptance time: with `portal:rate` (40 s) the core stood at 12,634 s of 12,600; now 12,600 (extras 15,855 of 16,200).
Wall times: `egress:attacks` 9.6 and 10.3 s, limit 40 to 20 s; `check:selftest` 28.7 and 25.5 s, limit 70 to 56 s;
`portal:rate` 19.6 s (with 34 of its now 35 tests), limit unchanged.
`portal:signin` took 21.5 s of its 30 s: under it, but under 1.5 times too; no limit was raised.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate` | not read (piped) | install done in 7.3 s; setup ok; migrate ok, 51 files |
| `node tools/verify.mjs --only typecheck` | 0 | 48 of 48; 62 s, again 38 s after the last test |
| `node tools/verify.mjs --only lint` | 0 | 6,648 files; 35 s; again at the end |
| `node tools/verify.mjs --only check` | 0 | 40 checks, 214 fixtures; 102 s; again at the end |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | 0 exceptions |
| `node tools/checks/frozen.mjs --reviewed` | **1** here, 0 on a scratch commit | see Reds |
| `node tools/checks/report.mjs --extras` | **1** | see Reds |
| `pnpm test packages/config packages/api-contract packages/server tools/kpi/test tools/accept/test` | 0 | 1,080 files and 21,199 tests passed, 30 files and 52 tests skipped, 0 failed; 2,385 s |
| `pnpm test packages/server/test/portal`, after the last case | not read (piped) | 20 files, 294 tests passed; 53 s |

The long run came before one last test case was added to `signin.test.ts`; no source file changed after it.

## Reds

- `frozen.mjs --reviewed`: it looks for main's merge commits in the history of HEAD, and they are not there until this
  merge is committed. The same tree committed in a scratch clone with both parents: `frozen ok: 54 frozen files`, exit 0.
  Run it again after the commit.
- `report.mjs --extras`: eight lines (K3, `kpi:k3`, `staff-roles`, and no row for `signin:takeover`, `signin:routes`,
  `signin:existing-sessions`, `signin:library-facts`, `ai:actions`). Main alone prints the same eight. Outside the merge, not repaired.

Not run, as told: e2e, the full verify, a KPI measurement (KL3 and K1 were not measured on the merged code).

## For the reviewer, first

1. `portal/signin.ts`: points 1 to 3 above, above all the choice against `TENANT_BUSY`.
2. T20C-F7, narrowed but open: a deadlock or a wait past the transaction limit inside the write still answers 500, after
   the floor, and only a known address gets there. T20C-F8 is open as before.
3. `portal/state.ts`: the charge on `hostingRefusal`.
4. `procedures/portal-users.ts`, `invite`: the lock order and the run repeated after a publish.

Decisions: the `- T20C merge (24 December 2026):` lines at the end of `docs/DECISIONS.md`.

## Sentences for the pull request's text (track session, 24 December 2026)

- Behaviour change against main, sign-in: while a tenant is at its cap on database work, a portal sign-in start answers `{ challengeId }` and a verify `CODE_INVALID`, for everybody, where main answered `429 TENANT_BUSY`. A right code refused this way is not used up and not counted as a failed try; it works again.
- Known and not repaired here (T20C-F10): five sign-in starts by a stranger leave a portal user without a mailed code for the hour, as on main; with T20C, disabling and enabling the user no longer frees the person. The repair is a step of its own right after this pull request.
- K3 is not met: grouped total 1,170 ms against 1,000 ms on the build machine, where the start of the track missed it too; not measured again on the merged tree.

## The form that lands: no entry (track session, 25 December 2026)

Order 730: the acceptance core is full. `portal:rate` is **not in the acceptance run yet**, `tools/accept/suites.json`
and `docs/acceptance/suites.json` are main's in every entry, `minPassed` untouched. T20C ran the two files itself on this tree (04:40 UTC, 4 CPUs,
nothing else running): exit 0, 35 of 35 tests, 38.0 s right after a container start, then 18.9 and 20.1 s. The
section below is the other form, which would have paid for an entry; it is kept for its readings only. With the
38.0 s its 41 s would have been too tight.

## Acceptance time budget, the form not taken (track session, 25 December 2026)

It replaces the limits named above. The slowest recorded run counts (keeper, orders 645 and 651). Readings of 25
December: 02:10 to 02:15 UTC, on the tree with main fccd63fb6 merged, 4 CPUs, nothing else running.

| Suite | Main | Now | Slowest (s) | Limit over it | All known readings |
| --- | --- | --- | --- | --- | --- |
| `portal:rate` (new) | - | 41 | 26.8 | 1.53 | 16.9, 26.8 s (23 December, `accept:run`), 22.5 s (24 December) |
| `egress:attacks` | 40 | 25 | 16.6 | 1.51 | recorded in `docs/acceptance/suites.json` on any branch: 16.6 (22 December, the slowest), 14.6 (18 December), 7.8, 7.4, 6.8, 6.2, 2.8, 2.6 s; in reports: 3.5 s (T11DS05b), 3.4 (TKNWS12), 3.0 (T11DS05b review), 2.6 (TINBS15); T20C's merge and its review: 9.6, 10.3, 9.8, 8.5, 9.2 s; 25 December: 10.5, 10.2, 10.0 s |
| `blocks:chat` | 30 | 15 | 7.0 | 2.1 | recorded: 4.9 (24 December), 4.1, 3.6 s; in reports and here: 3.6 and 3.7 s (T13DS10), 3.8 (T13BS09), for the same folder as `S096` 4.3 (TS9A-MERGE), 4.2, 3.8, 3.7 (T09ES08), 4.2 (T11FS15b); 25 December: 7.0 (the slowest), 4.9, 4.7 s |
| `regions-messages` | 20 | 15 | 2.9 | 5.2 | recorded: 2.5 (24 December), 1.8, 1.3 s; in reports: 2.4 and 1.5 (TS7DS02), 1.6 (TS7DS03); 25 December: 2.9 (the slowest), 2.6, 2.9 s |

`check:selftest` is back at main's 70 s. Core 12,600 of 12,600 s, all 15,855 of 16,200 s.

What 0 means for the keys T20C adds (order 630, J-2): `portal.users` and `portal.links` read a 0 as their default,
1,000, like API keys and rates; `rate.portal` (T06C's) likewise as 120. No third meaning, and 0 never switches a
limit off; but staff who enter 0 to allow nobody get 1,000. Not repaired here.
