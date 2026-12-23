# TS7CS09a · A registry pool finds the new side when the old one refuses or is gone

**Needs TS6A and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready early`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing). Track TS6B is not here yet: import nothing of it (`registry-write.ts`, `migrate-targets.ts`, `versions.ts`, `create.ts`, `hosts/`), and change none of the files it is moving or rewriting: `tools/db/databases.mjs`, `packages/db/src/migrate.ts`, `.github/**`, `tools/checks/ci-workflow.mjs`. The names below were read on 23 December 2026 in the finished code of TS6A (1d8fa6c3a) and TS7A (3e2d258fb).

## Outcome

A running process whose tenant database moved to its standby reads the credential again as soon as the old side refuses it or does not answer, instead of failing for up to 5 minutes (Q31.34 "within one registry refresh"; design 2.14 says 60 seconds, `CREDENTIAL_TTL_MS` is 5 minutes). In North America nothing is redeployed at a switch, so this is the only thing that brings those tenants back.
It is on the path of every tenant request of a registry database and needs nothing of the switch, so it is a step of its own. An independent security review reads it before the track closes.

## Read

- autobuild/steps/TS7C-common.md; packages/db/src/tenant-db.ts (`provenPool`, `isAuthFailure`, `sealedPool`, `openTenantPool`, `poolAfterAuthFailure`, their callers and comments); packages/db/src/registry.ts (`credentialOf`, `CREDENTIAL_TTL_MS`, `forgetCredential`, `setRegistryClock`); packages/db/src/connection-failure.ts (whole)
- packages/db/test/registry/pools.test.ts (the 28P01 cases), scratch.ts; packages/db/test/hosting/retry.test.ts lines 1 to 60

## Owns

- packages/db/src/tenant-db.ts, packages/db/src/registry.ts (what the re-read needs), packages/db/src/connection-failure.ts (an export; finding TS7C-F7); packages/db/test/registry/fenced.slow.test.ts (new); packages/db/test/connection-failure.test.ts (added cases); docs/DECISIONS.md (new lines at the end)

## Interfaces

Both cases only on a pool of a **sealed** URL, only before any statement of the caller has run, at most one retry per call, as `28P01` does today:
1. **A fenced side.** SQLSTATE `42501` with severity `FATAL`: the refusal of `CONNECT` while connecting. The pool and the credential are dropped, the credential is read once more. A `42501` of a statement has severity `ERROR` and stays what it is.
2. **A side that does not answer.** `ECONNREFUSED`, `ETIMEDOUT`, `EHOSTUNREACH` with `syscall` `connect`, the driver's `CONNECT_TIMEOUT`, or `57P03`, while connecting: the credential is read again, **at most once every 5 seconds per database and role** in this process (a counter by the registry's clock, not a loop), and the call is repeated only when the URL is another one. Same URL, or no answer of the platform database: the first error, unchanged, so the API still answers `SERVICE_UNAVAILABLE`. Inside a transaction `attempt.started` (set once `begin` succeeded) is the border: before it nothing ran, so there `ECONNRESET` and a closed connection count too; after it never. For a single statement outside a transaction (`tenantStatement`) only the errors of connecting count: a connection that breaks later may have carried the statement.
- Where it hooks in: `isAuthFailure` has two callers, `sealedPool` (a new pool, proven by `select 1`) and `poolAfterAuthFailure` (a warm one, from `onDatabase` and `tenantStatement`); `scrubUrlError` changes the error in place, so `code`, `severity` and `syscall` are still there. Take the codes from `connection-failure.ts` (TS7A), exported there as needed; no second list. The mark of `markInTransaction` stays as it is. The log line is `db.credential_refetch` with a `reason` (`auth`, `fenced`, `unreachable`), ids and role only.
- A pool of an environment URL is never refetched. `DATABASE_MISMATCH` and `hosting.enter` guard the new side as before. Nothing else of the tenant route changes; no request on a healthy database makes a call more than today (the round-trip test of TS6A stays green).
- **Two findings of the merge review are repaired here** (autobuild/FINDINGS.md; mark both lines "repaired in TS7CS09a"):
  - TS7C-F7: a host name with several addresses that all refuse gives an `AggregateError` with `code` and no `syscall`. `isDbUnavailable` judges its `errors`: unavailable only when every one of them is a failure to connect. Case 2 above then holds for such a host too.
  - TS7C-F2: callers that wait for one opening of a sealed pool or one credential read (`openings`, `cached`) each get their own copy of its error, with `code`, `severity` and `syscall`, so a mark made for one never changes the answer of another.

## Tests (`fenced.slow.test.ts`, scratch databases on the shared cluster, registry rows with sealed credentials)

`connect` revoked on the first database and the credential replaced by one for the second: the next transaction of `getTenantDb` reads and writes there, one refetch, also from a pool that was warm and with ten calls at once; a statement refused with `42501` is neither repeated nor refetched; an address that refuses connections and a changed credential: the next call answers from the second; the same address and an unchanged credential: the first error, and a hundred calls in 5 seconds read the credential once; an environment URL is never refetched;
a failure after `begin` is never repeated (the row counts prove it); a credential that names another tenant database is `DATABASE_MISMATCH`; two callers of one failing opening, one of them inside a started transaction: the other is still judged unavailable. In `connection-failure.test.ts`: an `AggregateError` of two refused addresses is unavailable, one with another error among them is not, one after `begin` is not.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/registry/fenced.slow.test.ts:9 packages/db/test/registry/pools.test.ts packages/db/test/registry/sealed-path.test.ts packages/db/test/hosting/retry.test.ts packages/db/test/hosting/round-trips.test.ts packages/db/test/hosting/attempts.test.ts packages/db/test/connection-failure.test.ts packages/server/test/request-path/service-unavailable.test.ts` prints ok
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`
- docs/DECISIONS.md has lines `- TS7CS09a: ...` for: the refetch after a fence, the refetch after no answer with its limit of 5 seconds, and that both depart from design 2.14 (which counts on 60 seconds)

The gate also runs `pnpm kpi:k1 --gate`; you need not.

## Out of scope

The switch and the swap (TS7CS09b); the environment's URLs. Rule 14: no search.

## For the reviewer

Can a tenant provoke either refetch, or keep the process asking the registry? Can a statement run twice? Can a pool answer from a side that was replaced?
