STATUS: DONE

(The builder wrote BLOCKED for the one item below. The track session read the two lines, found nothing loosened, and named the file in the
"Owns" of TADIS09b; `tadi-checks.mjs scope` passes since.)

Only one item is open, and a builder may not close it: `node autobuild/steps/tadi-checks.mjs scope` exits 1 with
`packages/db/test/write-path/exports.test.ts is owned by no step of the plan`. The code, the tests, the documents and the full verify
are done. What is needed: `packages/db/test/write-path/exports.test.ts` in the "Owns" of a brief of the plan (rule 11 forbids a builder to edit
briefs). Nothing else has to be built or run again: `autobuild/` is no part of the verify's code.

That test lists by design every function `@erp/db` exports and every file of `packages/db/src` that opens a transaction, "a new one must be
reviewed here". The brief asks for one of each, so without the two lines the full verify is red (it was, see below), and with them the
scope check is. Keeping the function or the file out of the test's sight would have gone round a check, so it was not done.

Verify: exit 0 (3436 s)

2,512 test files and 111,526 tests passed; 34 files and 63 tests are skipped by the repository's own settings. An earlier full run ended in exit 1 after 3306 s with exactly two
red tests, both in `exports.test.ts` for the reason above. No code changed after the green run.

## Done when

1. **Two writers at once**: holds. `npx vitest run packages/server/test/page-fields-lock.test.ts`: two processes, one as `client` with `leadgen`,
   one as `admin` with `feed`, a Page that has `messages`, 10 rounds, all three fields at the end and never two writers between read
   and write. The unlocked variant stands beside it: the Page answers no read until both have asked, so one field is lost every time (3 rounds).
   **Lock taken out by hand** (the call of `pg_advisory_xact_lock` replaced by a plain `select`, the rest left): "with the lock no field is lost" went red in the
   first round, `expected [ 'feed', 'messages' ] to deeply equal [ 'feed', 'leadgen', 'messages' ]`. Then put back; the green runs came after.
2. **Tests of each rule**: hold. `npx vitest run packages/db/test/platform-lock.test.ts packages/server/test/page-fields-lock.test.ts
   packages/db/test/write-path/exports.test.ts`: 36 passed in 24 s (the step's own two files: 28 tests, 15 to 17 s together).
   - `platform-lock.test.ts`: busy after the wait and `run` not called; two names side by side; the bound of 4 and `platformApi()` 12 times at once with every place taken;
     callers of one name in one place; a call inside a call; `stands` after `pg_terminate_backend`; the value after a lost connection; free after a throw and after the hold;
     a refused port, wrong password, missing database, broken URL and a server that never answers (no URL, password or name in any member of the error); the roles.
   - `page-fields-lock.test.ts`: `confirm()` after `pg_terminate_backend`, with 19.9 s left, after time went by, after the hold; free after `SIGKILL` of the child, and after `SIGSTOP` (a hung process, freed by the database); a bad id.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
4. `node autobuild/steps/tadi-checks.mjs scope`: **exit 1**, see the top. It passed before the two lines in `exports.test.ts`. With `TADIS21` as argument it also says `no step TADIS21`, because the step is not in `plan.json`.
5. Full verify: exit 0, the line above.
6. This report has the labels asked for.

Rule 14: no package was searched for: the lock is one call of PostgreSQL through the installed `postgres` driver, and the rest is the platform's own rules. Used from the repository: `platformUrlOf`, `commandEnv`, `assertNotDispatch`, `currentDbRole`, `JSON_TYPES`; in tests `withConn`. `scrubUrlError` was looked at and not used: it does not reach the driver's `parameters` (the Page id) or the `input` of an invalid URL, so the error takes the code only.

Provides:
- `packages/server/src/page-fields-lock.ts` (import by path; not in the index of `@erp/server`)
  - `withPageFieldsLock<T>(pageId: string, run: (held: HeldPage) => Promise<T>, opts?: { waitMs?: number }): Promise<PageFieldsLock<T>>`
  - `HeldPage { confirm(): Promise<void>; signal: AbortSignal }`, `PageFieldsLock<T>`, `PageLockLostError`, `PAGE_WRITE_LEFT_MS`, `PAGE_FIELDS_LOCK_PREFIX`
  - for tests only: `pageFieldsLockTimed(pageId, run, { waitMs?, holdMs?, writeLeftMs? })`
- `@erp/db`: `withPlatformLock<T>(name: string, run: (held: HeldPlatformLock) => Promise<T>, opts?: PlatformLockOptions): Promise<PlatformLockResult<T>>`,
  `HeldPlatformLock { stands(leftMs?: number): Promise<boolean>; signal: AbortSignal }`, `PlatformLockOptions { waitMs?, holdMs?, role?, env? }`, `PlatformLockResult<T>`, `PlatformLockError { code, severity?, syscall? }`

Key space: `platform.page_fields:<Page id>`, through `hashtextextended(..., 0)` in the one-key (bigint) form. A search for `pg_advisory` in `packages/`, `tools/` and the migrations finds no other key that begins like this and no other use of `page_fields`. Taken on the platform database:
- one key, by `hashtextextended`: `auth.verification:`, `auth.subscription:attach:`, `platform.hostname:`, `platform.trial_uses:email:`, `platform.trial_uses:ip:`, `platform.experiments:`, `platform.staff_read:`, `platform.templates:seed:`, `erp:migrate:<schema>`, `erp:finder`, `erp:standby:migrate`, `erp-fleet-seed`
- one key, by `hashtext` (32 bits wide): `platform.knowledge_playbooks:generating`, `platform.knowledge_playbooks:publish:`, `trial_offer_plan:`, `trial_offer_code:`, `tenant_restore_auth:`
- one key, fixed numbers: 7310028786351826534 (staff changes), 6006000060 (tests of the design pack)
- two keys, a space of its own in PostgreSQL: 1105 and 1106 (credits), 0x7e57 (upkeep of the test databases), random pairs of the standby check

Where platform and tenant tables stand in one database, the tenants' locks share the space too (`tenant.…`, `erp.records:`, `erp.totals:`, `inbox.…`, `ads_lead:` and others). All have another beginning, and all but `ads_lead:` and the owner's runs name a tenant; `ads_lead:` is followed by a key of a person. So no key is ours on purpose. Two different texts can only meet by a chance collision of the hash, and then one waits.

Shared between tenants: the 64-bit hash of `platform.page_fields:<Page id>`, in the lock table of the platform database while the lock is held or waited for, and nothing else. No tenant id is an argument, no table is read or written, no log line is made, and the refusal is the same whoever holds the lock.
- What a tenant can learn: that somebody, itself included, works on a Page at that moment, and only for a Page id it can already bring to this function. The callers have to take care that this is only a Page the tenant has proved.
- What it can do: delay. One hold is 45 s at most (about 47 s when the process hangs); the other one gets `busy` after its own wait of 10 s (30 s at most) and tries again. Nothing puts an order on those who wait beyond PostgreSQL's queue, so a tenant that could make callers take the same lock again and again could delay for longer: the callers' own limits on repeats have to prevent it.
- In one process it can delay writers of other Pages too, through the 4 places; one Page takes one place at most.

For the reviewer:
- **A write after the lock was lost.** `confirm()` narrows it and cannot exclude it: a connection that breaks between `confirm()` and the end of the write lets the next one in. Meta's list has no version to compare, so this rest stays. A caller whose request limit is not under 20 s widens it.
- **After the hold** `run` is not cut off; it goes on without the lock, its requests ended by `signal` and `confirm()` refusing.
- **Connections**: at most 4 per process beside the 4 of its platform pool, so 4 times the number of processes. Each open lock keeps one server connection of the pooler for its whole hold.
- **Pooler**: all is in one transaction and set with `set local`. No pooler is installed here (`pgbouncer` is not on this machine), so this is by reading, not by a test.

Deviations:
- `packages/db/test/write-path/exports.test.ts` is not under "Owns" and is changed: two entries with their reason (`withPlatformLock`, `platform-lock.ts`), nothing removed or loosened. Earlier steps did the same (`docs/DECISIONS.md`, T06CS11a, TS10AS06).
- A platform database that gives no connection within the wait throws `CONNECT_TIMEOUT` when at least half of the wait was left for it, and is `busy` otherwise. The brief says both "over the limit: busy" and "cannot be reached: throws".
- `confirm()` also moves `idle_in_transaction_session_timeout` to what is left plus 2 s; else that limit would count anew from each question.
- Places: callers of one Page share one place of the process; the brief asks only for a bound.

Skipped: none.
