STATUS: DONE

# TS6A: repair of review findings F1, F2 and F3 (on 9b907688, not committed)

No frozen contract file changed, no assertion was removed or loosened, no migration, no new export.

## F1: the portal sign-in told whether an address is a portal user

**Reproduced.** The new cases of packages/server/test/portal/tenant-moving.test.ts ran against the
old code first: 5 of the 6 new cases failed. Under `read_only` an unknown address got 200; under
`moved`, `incoming` and `restored` the start's 503 skipped the time floor (for every address); a
start did not wait for a move's lock when nobody was behind the address. As the review measured.

**Changed** (packages/server/src/portal/signin.ts; comments in portal/routes/signin.ts). The start
and the verify are now exactly one write transaction for every well-formed request: the lookup of
the address or the challenge moved from a read of its own into the `authorize` of the `commitChange`
that was there already. With nobody to write for, the transaction is rolled back. The start's floor
now also holds for an error. Nothing was added to packages/db.

**Why it is enough.** `hosting.enter(..., write)` runs before the lookup, so each refusal comes
before anything is known about the address. A separate gate transaction (the brief's first idea)
would leave a gap between the gate and the write. Here both hold one shared hosting lock, which a
move takes exclusively before it sets the state, so the state cannot change between them. The cap on
database work (`TENANT_BUSY`) had the same shape (a known address took two places in turn, an
unknown one took one); it is now the same single place for both. That follows from the code; it has
no test of its own.

**Tests.** Six requests (start: unknown, known, known over its limit; verify: invented challenge,
real one with the right and with the wrong code) under `read_only`, `restored`, `incoming` and
`moved`: same status, body and headers (all but the request id), one wait of the floor each, nothing
written, nothing reported; malformed requests stay 400. The change in between: the test holds the
move's exclusive lock, waits until the request is blocked on it, sets `read_only`, commits: the same
503 for all six. After the window the refused challenge still signs in with all its tries. The
existing portal tests (limits, floor, concurrency, audit) pass unchanged.

**What still differs, not repaired.** A known address waits for the tenant's settings row lock and an
unknown one does not: under heavy contention it answers later, and past the 5 s transaction limit
with a 500. This was so before and is an accepted residual risk; docs/THREAT_MODEL.md now names the
500 too. A throwaway write transaction per unknown address is slightly more work than the read was.

**Member sign-in: no such split, nothing changed.** Measured through the whole `createApp` with a
throwaway test (removed) for a known and an unknown address in the five states (none, `read_only`,
`restored`, `incoming`, `moved`) and three set-ups (no key; `signin.policy`; `signin.methods` and
`signin.policy` with the password deployed). Routes: send code, code wrong and right, password wrong
and right, reset asked, reset with a wrong code. Status and body were the same for known and unknown
everywhere, but for the right password, which is a proof in itself. `read_only` changes no answer.
With the password deployed the refused states answer 503 before the address is looked at. Times were
not compared.

**Seen on the way, another defect, not repaired:** with `signin.policy` and only the emailed code
deployed, the RIGHT code under `restored`, `incoming` or `moved` answers the sign-in library's own
500 with an empty body, no `Retry-After` and no report, instead of `TENANT_MOVING` (`policyOf` in the
session hook, packages/server/src/auth/signin-hooks.ts:288). Known and unknown addresses alike, so it
tells nothing. It belongs with finding 9(a) of the merge review (TS6D).

**Staff sign-in:** packages/server-admin/src/auth calls neither `getTenantDb` nor `commitChange`, so
no tenant database is touched (read, not measured).

## F2: tests that depended on run order

**Reproduced** on dropped `erp_multi_*` databases. One more file than the finding names:
packages/db/test/registry/sealed-path.test.ts (the coordinator's second container found it too).

| Files, each run on freshly dropped multi databases | Before | After |
| --- | --- | --- |
| hosting/attempts.test.ts alone | 4 of 4 failed | 4 passed |
| hosting/retry.test.ts alone | 5 of 6 failed | 6 passed |
| both together | 9 of 10 failed | 10 passed |
| registry/sealed-path.test.ts alone | 2 of 10 failed (flag) | 10 passed |
| migrate/multi.test.ts alone | 3 passed | 4 passed (one case added) |
| tools/db databases.test.ts and local-env.test.ts | 27 passed | 41 passed, with global-setup.test.ts |
| whole folders packages/db/test/hosting and packages/db/test/registry | not run | 15 files, 169 passed |
| sealed-path first, then migrate/multi | not run | 10, then 4 passed |
| migrate/multi first, then sealed-path | not run | 4, then 10 passed |

**Changed.** `prepareMultiTarget` in tools/db/global-setup.mjs, after the migration of `multi`:
registers `b` (an existing row is kept) and sets the run's `logs` flag on `erp_multi_a` and
`erp_multi_b`. No failing test file had to change. migrate/multi.test.ts got a case that pins both.
Those are all the files that use the target.

## F3: the hourly look at the dated parts

**Reproduced.** The extended case of packages/server-admin/test/cron/parts.test.ts failed on the old
code (`no admin connection is configured` for a database only the registry knows).

**Changed** (packages/server-admin/src/lifecycle/parts-tick.ts). While the registry cannot be read,
such an id is logged as skipped with `the registry could not be read` and its cursor is not set; the
next call looks again. An id that truly has no connection behaves as before. The test proves the
reason, the unset cursor, and that the next call in the same hour looks at that database only.
Consequence: during a registry fault that log line comes at every call; the error report stays
throttled (10 minutes).

## Documents

docs/THREAT_MODEL.md (the enumeration row, the residual risk, and the correction after the TS6A
line), docs/ARCHITECTURE.md (portal code flow, the cron look), docs/RUNBOOK.md (the two `skipped`
reasons), docs/HOWTO.md (target `multi`), docs/DECISIONS.md (one line per finding).

## Commands

| Command | Result |
| --- | --- |
| portal, request-path, auth, db hosting, registry, migrate, tenant-work, server-admin cron, tools/db, isolation portal and hosting | 92 files, 1045 passed |
| portal, request-path, auth, db hosting, registry, migrate, server-admin cron, global-setup under `ERP_TEST_ENV=split` | 82 files, 899 passed |
| migrate/multi.test.ts under `LOGS_TEST_FLAG=v2` | 4 passed |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `pnpm kpi:k1 --gate` | 0 leaks, 2526 cases, 0 failed; autobuild/kpi.json and docs/KPI_LOG.md unchanged |
| `pnpm verify`, whole, begun on freshly dropped multi databases | exit 0 in 1,496.5 s: 57,811 passed, 48 skipped |

The coordinator's addition to F2 came while the verify ran. The repair already had the form it asks
for, so nothing changed and the verify was not stopped; the runs of the whole folders and of both
orders came after it. After the verify only this report was written.

## Not verified

- `pnpm test:e2e`, `pnpm test:a11y`, a whole `pnpm test:split`, a hosted database, a real move (none
  exists yet).
- Response times of the portal sign-in on the real clock under load; the floor is proven through the
  injected wait.
- F1 touches sign-in: CLAUDE.md asks for an independent review that did not see this work.
