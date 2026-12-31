STATUS: DONE

# TVSP2S06c · Flaky tests with a known cause, and two slow imports

The three known flaky tests are repaired at their cause, and so are two more files that meet the same feed lock. The JSON Schemas are out of `rpc.ts`: 0.21 s less per fresh context. `react-email` stays as it was: loading it later saves 0.26 s, but it would let the answer time of a password reset tell whether an address is known.

`pnpm verify` passed in 831.3 s (57,616 tests passed, 48 skipped, 0 failed).

## Flaky tests

Flaky: packages/db/test/feed-roles.test.ts: a `pg_dump` of the same database (a restore test's capture) reads every part of `feed_part` for longer than the 1 s `feed.expire()` waits -> on 55P03 alone the read and the call are undone to a savepoint and made again, no new turn after 2.5 s; the case's own hold is 6 round trips instead of 12; provoked: a second session holding a read lock on all parts for 1.7 s, again and again, failed before (3 of 3 runs), passes now (3 of 3, and 5 of 5 with a 3 s hold)
Flaky: packages/db/test/change-feed-read.test.ts: the same lock, in its `expireFeed` case -> the call is made again on 55P03 alone (`packages/db/test/feed-lock.ts`); provoked: the same session, failed before (3 of 3), passes now (3 of 3, and 5 of 5 with 3 s)
Flaky: packages/server/test/feed/expire-job.test.ts: the same lock, in the case with the real `feed.expire()` -> a run that logs 55P03 gets its next turn, with a new cursor and memory; provoked: the same session with a 3 s hold and rows in the parts ahead, failed before (1 of 5; the other 4 met the lock with less than a second or so left), passes now (8 of 8; 3 of them alone, waiting 1.0 to 1.2 s)
Flaky: packages/server-admin/test/plans/billing-policies.test.ts: another file adds or removes a plan between the two reads of `default` -> every other field compared whole; a plan of this file must be listed before and after, and a plan no longer listed must no longer exist; provoked: a session adding and removing plans every 4 ms, failed before (3 of 3), passes now (3 of 3)
Flaky: packages/db/test/isolation-probe.test.ts: a restore capture copied the planted table with its owner and grants, so the scratch role could not be dropped -> the defects are planted in a database of this file's own, a copy of the scratch template, so no capture ever sees a scratch role; provoked: `captureFakeSnapshot` in a loop beside the file, failed before (1 of 3, `role "isoprobe_erp_test_owner" cannot be dropped`), passes now (3 of 3)

**Who holds the feed parts.** I sampled `pg_locks` every 0.1 s in two runs: one before the change (database, server, server-admin, permissions and tools suites, without its first minutes) and the verify run after it. Every hold over 1 s was a `pg_dump`: 9 in each run, up to 1.7 s before and 2.2 s after. No test's own hold was seen over 0.25 s.

**What still fails**
- A lock that stays (12 s hold): `feed-roles` and `expire-job` fail with 55P03 after 4.0 and 3.0 s.
- `feed.expire()` left out of the first call: `feed-roles` fails, naming the four parts not truncated.
- A part that is not ahead given a new file: `feed-roles` fails with "change_log_s05 truncated".
- A save that moves the plan `standard` to another policy, and one that deletes this file's plan: `billing-policies` fails both times.

**A killed run.** After `kill -9` in the middle of `isolation-probe`, its five roles and its copy were left. The next run passed and left neither.

Assertion reworded: packages/server-admin/test/plans/billing-policies.test.ts: expect(res.data).toEqual(before) => expect(fieldsAfter).toEqual(fieldsBefore), with expect(plansBefore).toContain(own), expect(plansAfter).toContain(own) and no missing plan that still exists

## Imports

`packages/server/src/testing.ts` imported alone in a fresh context on an idle machine, median of the runs after one warm-up.

Import rpc.ts: 2.10 s -> 1.89 s, kept
Import react-email: 1.95 s -> 1.69 s, dropped

- **rpc.ts.** Ten runs each, taken alternately (old 1.92 to 2.19 s, new 1.81 to 2.06 s). Only the import and the filling of `METAS` changed; it is now also exported, for its test.
  - Each meta is a `structuredClone`, so a function in one still stops the start.
  - Unlike `contractToJson`, it keeps the order of a meta's keys and keys that are `undefined`. No reader here or on `origin/main` sees either: all read named keys and compare with `undefined`.
  - The new `packages/server/test/request-path/procedure-metas.test.ts` compares both maps: same paths in the same order, `toStrictEqual` metas.
- **react-email.** Five runs eager, ten lazy; the mail tests passed with it. It was dropped for its answer time. I bundled the sign-in code into one file with esbuild, as the hosted function is, and asked for password resets in five new processes each way:

| Reset for | Loaded at once (today) | Loaded when a mail is built |
| --- | --- | --- |
| an unknown address | 6 to 8 ms | 7 to 9 ms |
| a known address, first mail of the process | 26 to 30 ms | 217 to 233 ms |
| a known address, later mails | 9 to 14 ms | 8 to 13 ms |

That code is mailed to known addresses only, and loading the package blocks the process before the answer leaves. `packages/server/src/emails/` is unchanged.

## Done when

- `report-lines.mjs TVSP2S06c …`: `report TVSP2S06c ok: 9 files changed by the step, 1 product, 6 sensitive`
- `guards.mjs`, `loosening.mjs` (`flags 0 -> 0`), `scripts.mjs`, `layout-frozen.mjs`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `step-files.mjs TVSP2S06c <the seven files>`: `step-files ok: 9 files, 90 tests (0 skipped) in 16.8 s`. With `--split` (extra): 6 files, 52 tests, ok.
- `pnpm check:deploy-build`: `deploy-build ok: 3 function(s) built, scanned and served`.
- `sensitive-k.mjs --always`: `sensitive-k ok: K1 and K2 at target, coverage not below the measured one`.
- `under-load.mjs --runs 20` on "feed.expire() as erp_client keeps today…": `20/20 passed, max 248 ms, median 153 ms`.
- `pnpm verify`: `verify: ok in 831.3 s`, from a clean database.
- `docs/DECISIONS.md` ends with five `- TVSP2S06c:` lines.
- `node autobuild/checks/clean-db.mjs` ran last, before this report.

Changed product files: packages/server/src/middleware/rpc.ts
Changed sensitive files: packages/server/src/middleware/rpc.ts, packages/server/test/request-path/procedure-metas.test.ts, packages/db/test/feed-lock.ts, packages/db/test/feed-roles.test.ts, packages/db/test/change-feed-read.test.ts, packages/db/test/isolation-probe.test.ts

Deviations:
- `change-feed-read.test.ts` and `expire-job.test.ts` are not named as flaky in the brief. They have the same cause and are in the folders this step owns.
- In `feed-roles`, "that one call again" also repeats the read before it: undoing the try gives up the case's own locks, so it holds no part while it waits.
- `isolation-probe` changes a little more than the scratch roles: `probe()` and `asSuperuser` now take the address of the copy. Clearing the roles out of a capture would have changed another file's database.
- Rule 14: no search was needed, nothing was copied.

Skipped: none.

For the chain session: Fable owed: | TVSP2 | TVSP2S06c (review) | independent review of how `METAS` is filled in the request path of sign-in and permissions (done on opus at high) | `packages/server/src/middleware/rpc.ts`, `packages/server/test/request-path/procedure-metas.test.ts` |

For the chain session:
1. **The same feed lock in chain A's files.** `packages/server/test/isolation/changes.test.ts` calls `feed.expire()` with no second turn, so it can fail with 55P03 whenever a capture runs beside it. The brief names `definer-temp-types.test.ts` too. `pastFeedReaders` of `packages/db/test/feed-lock.ts` would serve them.
2. **`packages/server-admin/src/gate.ts`** builds all JSON Schemas the same way (about 0.05 s by the brief; not measured again).
3. **Security finding, already there today.** The first password reset for a known address in a new process takes about 20 ms longer than one for an unknown address, because the first mail is rendered before the answer leaves (`packages/server/src/auth/after-answer.ts` starts the work at once). Small, and only once per process. If that work started after the answer, `react-email` could be loaded late as well.
4. **Eight failures in my run before any change**: seven 5 s timeouts and one retry state, in `queue`, `files/procedures`, `email-senders`, `calendly-sync`, `templates` and `upgrades`. All passed in the verify run after the change. I did not look for the cause; I was running small commands beside that run.
5. **Merging main into `isolation-probe.test.ts`.** Main ends all tenant pools after each case, so the `tenantPool(…).close()` line in `probe()` can go; the `env` of the probe and of `tenantPool` must stay.
6. **Slow end of a split run.** Twice in 22 split runs of these files Vitest printed "close timed out after 10000ms" after all tests had passed (the one of the two whose exit I read was 0). It did not come back in the last 10 runs with my versions, nor in 10 with the old ones. The same message is in a log of TVSP2S06, so I left it.
