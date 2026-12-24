Two sentences of `docs/HOWTO.md` did not match the code and are corrected. No code and no test changed.

## Found and changed

Both in `docs/HOWTO.md`, "Say that your module uses a connection":

1. **What `names` receives** (medium: T09F's registration will be written from it). It said `names` gets the
   body. `configUse` also hands it a stored patch that applies no more and, where the loader refuses the
   configuration, a patch or a whole stored entry of unreadable kind (`stalePatches`, `storedObjects` in
   `packages/server/src/connectors/uses.ts`). A `names` that reads only a body misses those uses without an
   error. The section now says so, and that the key may be null.
2. **Why `connector_calls` is an exception** (low). It said its rows go with the connection.
   `removeConnection` (`packages/server/src/connectors/store.ts`) deletes only `integration_oauth`; call
   records stay until the cleanup job. Corrected.

## For the orchestrator, not changed here

- **"Ready" item 3 of `TIMPDWS05.md` is incomplete** (medium). For `data_source` it names two forms, a body
  with `connectionKey` and a patch with `set['/connectionKey']`. There is a third: a whole stored entry (its
  `body` or `patch` inside) when the kind cannot be read. `names` must judge it too, with a case.
- **The owed line is not in `autobuild/FABLE_OWED.md` yet**, though BUILD_REPORT points there for TIMPDWS04.
  The brief of TIMPDWS04 gives the copying to the orchestrator; the line is in
  `autobuild/reports/TIMPDWS04.md`, line 11.
- The comment above `CONNECTION_USE_EXCEPTIONS` in `uses.ts` has the same wrong reason as finding 2 ("they go
  with the connection"). `packages/**` is frozen for this step; correct it when T09F's kinds are registered.

## Checked without a finding

- ARCHITECTURE, HOWTO and BUILD_REPORT against `uses.ts`, `records-import.ts`, `csv-import.ts` and
  `connections.remove`, apart from the above.
- Readings against what the commands wrote: `suites.json` and `accept.log` (verify stopped at 1,001.1 s,
  selftest 40.8 s), `verify-own.log` (exit 0 in 1,674 s, 55,660 tests passed, the import file 31, `KLOST` 0
  and 0), the K1, K2 and K3 logs, `kpi.json`, `KPI_LOG.md`, and the K3 comparison quoted from TIMPDWS04.
- T09F at b6675860b, not in `main` (1071cf86f): the table, migration 0950, the `connectionKey` member, the
  place of our guard in `writeRow`, the test list with its two missing files, and the conflicts of a trial
  `git merge-tree` match the report.
- No deleted file outside the archive; no frozen contract file changed; no file copied.

## Commands run

- After the edits: `timpdw-checks.mjs docs` and `untouched`: ok; `findings.mjs --report`: ok;
  `node tools/verify.mjs --only check`: exit 0 in 90.9 s.
- Not run, as the brief tells the reviewer: `pnpm verify`, `accept:run` and the KPIs.
