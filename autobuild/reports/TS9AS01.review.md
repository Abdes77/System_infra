# Review of TS9AS01: the reporting option of getTenantDb

No changes needed.

## Frozen contract files changed by this step

- `/home/user/System_infra/docs/contracts/tenancy.md`: §4.1 has one added sentence, which is the design part-32 §6 row TS9A sentence, word for word. §9 has four added rows (From: TS9AS01): `poolProbe(..., opts?)`, `reportingStandInEnv`, `setReportingProbeForTests` and `endReportingPools`. The manifest `tools/contract-frozen.json` was updated by `pnpm contract:record`. The CONTRACT record line is in `docs/DECISIONS.md`, with clause `§4.1 (one sentence added); §9 (rows added)`. `tenant-context.test.ts` was not changed.

## What I checked

- **Pool choice** (`routeOf`, `tenant-db.ts`):
  - Only the tenant's own database id is looked up in `loadReportingUrls`.
  - A role other than `client` never calls `reportingRoute` and opens no reporting pool.
  - The read uses the URL that was checked, not a URL read again later.
  - There is no reporting pool when the copy is unusable or not configured.
- **One prologue:**
  - A reporting read goes through the same `inTenantTransaction` with a `TxRoute` (pool, statement ms, source and asOf). There is still exactly one `.begin(` in `tenant-db.ts`.
  - The deadline cancels through the driver's own `query.cancel()` on the copy's connection, not through a pool of the primary, so it also works against a real replica.
  - The prologue runs nothing that a hot standby would refuse: the advisory lock is taken only on writes.
- **Read-only:**
  - `runWriteTransaction` refuses a handle with the option before `inTenantTransaction`, so there is no platform lookup and no statement.
  - Every write path in `packages/db/src` (`commitChange`, `runOutboxTransaction`: `markEventDone`, `settleEvents`, `failEvent`, the command-log sweep) goes through `runWriteTransaction`. No other code reaches the handle's context.
- **`reportingState`** (`reporting.ts`):
  - The identity is proven before the lag: `unsafeReason(url, 'client')` (exported internally, not from `index.ts`, so its query is not copied), `current_user` and `current_database()` against the primary's `erp_client` pool, and `system_identifier` compared when readable.
  - The identity proof also runs when a test probe is set.
  - The lag logic follows design 2.13: not in recovery, caught up, behind with a replay time, and behind without one.
  - The max lag and the statement limit are parsed at call time with defaults.
  - There is a 2 s limit through `Promise.race`, and every rejection is caught, so it never rejects.
  - The cache is 10 s per database id and URL. Setting or clearing the probe empties it.
  - No URL appears in any result, error or log.
- **Reuse (rule 15):** the step reuses `inTenantTransaction`, `poolOfUrl`, `databaseIdOf`, `urlsNamed`, `poolProbe` and `unsafeReason`, and `statementTimeoutMs` is generalised through `positiveIntegerOr`. I found no duplicate implementation and `snapshot.ts` is untouched. The four DECISIONS lines the brief requires are present.
- **Tests:** `packages/db/test/reporting.test.ts` covers every case of the brief with real assertions and nothing mocked away:
  - pools are told apart by `application_name`;
  - the no-tenant-left case uses the real backend pid found among all ten pool connections;
  - the no-write case counts audit and outbox rows.

  The `exports.test.ts` change only adds `reportingState`, with its TS9AS01 comment. `.env.example` has the three variables and the `_<ID>` comment line, each starting with "client and the workers".
- **Licences:** nothing was copied, so `THIRD_PARTY.md` needs no new row.

## Commands run

- `pnpm test packages/db/test/reporting.test.ts`: 12 passed.
- `pnpm test:contract packages/db/test/contract`: 7 files, 1501 tests passed.
- `node tools/checks/frozen.mjs`: `frozen ok: 52 frozen files match the manifest`.
- `pnpm verify`: `EXIT 0`, real time 13m30s (after `prune-test-tenants --all`).

## Notes for later steps (not defects of this step)

These are out of scope here (S02), as the brief says: the `reporting.fallback` log line and the single rerun on a recovery conflict. The identity result is kept for the process, as the brief allows, so a misconfigured URL needs a restart once it is corrected.
