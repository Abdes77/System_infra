No changes needed.

# Review of TS6CS07: the queue finds its databases and credentials in the registry

Changed frozen contract file, reviewed: `docs/contracts/tenancy.md`. Only the clauses the brief names changed: §1.7, one added sentence, and §3, one new row. §1.8 is unchanged. The `- CONTRACT` line and the recorded hash match (`pnpm check`, `contract TS6CS07`).

## What I checked

**Which role obtains which credential.** Tried with SQL on the test platform, with two temporary rows (removed again), each holding a credential for five roles:
- `erp_client` and `erp_admin` get the `dispatch` row and nothing else. A database of kind `restore` and an injected id answer null.
- `erp_dispatch` is refused on the schema.
- Neither app role can read `platform.database_credentials`, take the owner's role or make temporary objects to shadow the tables. The body names its tables with their schema, and `pg_temp` is last.

**What SQL as `erp_client` gains.** A ciphertext that opens only with `DATABASE_SECRET_KEYS`, bound to its database and role. The row CF-TS6C-3 says this correctly, and also what follows when the keys leak too.

**The code**, read in full:
- registry.ts: cache keys (reader's platform URL, id, role, key ring), what is remembered as unusable, and a platform error against a credential error.
- queue.ts: the environment first; the second try only for a sealed credential that the tenant database refused; the cleanup of a pg-boss that did not start; the loops with `oneTenant`.
- An unreadable URL passed to pg-boss: its error does not show the URL or the password (tried with three URLs).
- capacity.ts and `endPool`.

**The tests.** I broke the code in twelve places, one at a time, and ran `dispatch.test.ts`; all is restored. Eleven were caught. The twelfth changes only the role `databaseSizeBytes` names for the second try after a refused password. The pool, and so the role of the statement, is tested; that second try is not. Minor, left.

**Commands**
- `ts6c-checks.mjs cases`, `migrations` and `contract` for TS6CS07: ok; the new test file takes 1.1 s.
- `pnpm db:migrate`, twice each for the default, `multi` and `split`: exit 0.
- `pnpm test:contract packages/db/test/contract`: 1520 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `packages/db/test`, with `registry-worker.test.ts` and `client-functions.test.ts` of the isolation folder: 3229 passed, 0 failed.
- Not run: the full `pnpm verify` (section 4 of the common file) and `pnpm kpi:k1 --gate` (the gate runs it).

## Known gap, not closed here

**Medium, for TS6CS08 and TS6CS15.** A worker started after a database was retired still serves that database when `DISPATCH_TENANT_DATABASE_URL_<ID>` names it, as `shared`. This holds for a retired restored copy too, so `dispatch-restore:` and `dispatch-states:` are proven only for databases not yet retired, or retired while the process runs. The cause is `databases_list`, which is frozen and leaves out retired rows; the brief names no clause to change it. The builder reported it and recorded it in `docs/DECISIONS.md`.
- Until it is closed, the operator must remove that variable when a database is retired. No runbook says so yet; TS6CS15 writes the operator's text.
- Closing it needs a platform function that tells retired ids.

**Low, for TS6CS15.** `docs/HOWTO.md`, "Until TS6C the worker reaches only databases named by `DISPATCH_TENANT_DATABASE_URL_<ID>`", and its list of credentials to store (without `dispatch`) are out of date once TS6CS08 is in.
