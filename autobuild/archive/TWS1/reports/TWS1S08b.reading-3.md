# TWS1S08b: third independent reading of health.ts (reading only, 30 December 2026)

Written by the coordinator from the reader's hand-back. Verdict: keep as it is; no blocking or high fault. The reader changed nothing; the diff had the same hash before and after.

Open, all low, for a later step (none changes the green full verify):

1. A role check that hangs after signing in is never retried: `unsafeReason` has no limit on its query, and `checking` (health.ts) and `running` (role-safety.ts) hand the same promise to all. Pages went out after 1.08 s under the owner role. Repair in packages/db/src/role-safety.ts: `lookAt` passes a limit (for example 10_000) to `unsafeReason`, with a test against a server that goes silent after sign-in. A file of main: the keeper's.
2. Early answers under an unsafe role can be kept by the network (max-age 60, stale-if-error 600) when the check takes over 1 s or just failed. Known and accepted: without the keep headers one dead database would switch off caching for every website. Every tenant query seen names `tenant_id` itself.
3. `/api/health` has no limit of its own: a hung database is a timeout for a monitor, not a 503.
4. A clock set back stops the retries (`requestsAskFrom` uses `Date.now()`): `performance.now()` at both places, start at `Number.NEGATIVE_INFINITY`; the retry test then fakes `performance` too.
5. `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `POSTGRES_URL`, `PGPASSWORD` are not refused as foreign; a hosting database integration may set them with the owner role. They could stand in secrets.json under "operators".
6. No test fixes the two times: `expect([ROLE_WAIT_MS, ROLE_RETRY_MS]).toEqual([1_000, 1_000])`.

Held: races (30 first requests under the owner role: all 503), a dead database (one check at a time, no unhandled rejection), waiting cannot be started by a visitor once the role is safe, the 503 says nothing, a right website project is 200. With the repaired role-safety.ts of bundle 17 health.ts is right too. Of 16 deliberately broken versions 14 turned the tests red; the two others are item 6.
Ran: 4 files, 42 tests passed; 5 probes and 14 cases on the built function. Not reached: superuser and BYPASSRLS roles on the built function, the North American region, a real hosted freeze, TLS.
