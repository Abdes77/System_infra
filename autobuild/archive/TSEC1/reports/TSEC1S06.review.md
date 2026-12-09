No changes needed.

What I checked (diff 8b86a741..2f597144):

- `STEP_ID` in `tools/checks/findings.mjs` is now `^(P\d{2}|T[A-Z]{0,3}\d{1,2}[A-Z]?)S\d{2,3}[a-z]*$`. Evaluated
  `isStepId`: `TSEC1S04`, `TFR1S01` true; `T001S03`, `T01S3`, `p00S10`, `T01AS05A`, `S091` still false; four letters
  (`TABCD1S01`) and three digits (`TSEC123S01`) false. Both comments name the two new ids; no other rule of the file
  changed.
- `tools/checks/test/findings/findings.test.ts`: both accepting lists gained `TSEC1S04` and `TFR1S01`; the refused list
  is unchanged. Nothing was weakened.
- `docs/security/findings.json` / `findings.lock.json`: only F-17 and F-18 were added; no earlier entry changed. F-17 is
  `high`, step `TSEC1S04`, `closedBy` `packages/server/test/isolation/definer-temp-types.test.ts`, whose header names
  F-17. The four `where` files exist. The `fix` matches `autobuild/SPEC.md` "The finding", QSEC1.1 and QSEC1.2, and the
  two `0090` migrations (`pg_catalog, platform, pg_temp` on the platform database and `pg_catalog, pg_temp` on the tenant
  database, with type names qualified). Both `0095_revoke_temp_from_public.sql` files exist, so F-18 is correctly present:
  `low`, `open`, no `closedBy`, and its reason cites `docs/HUMAN_TODO.md item 3.1`. That item has the
  `(TSEC1) REVOKE TEMPORARY ...` sub-line from TSEC1S05. The lock entries carry the same id, step, severity and fix.
- `docs/BUILD_REPORT.md`: only the `- Security:` line and the two table rows changed, as `--report --write` writes them.
- No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed. No file was copied, so
  `THIRD_PARTY.md` needs nothing.

Observation, not changed (low; the brief forbids it here): the sentence above the table in `docs/BUILD_REPORT.md`,
"Two are open, F-01 (high) and F-02 ...", was written by another track. It is now incomplete because F-18 is also open.
The brief says to leave those sentences as they are. TSEC1S08 (the track's section of the build report) should mention
F-18 there or next to it.

Commands run:
- `node tools/checks/findings.mjs --schema`, `--closed TSEC1S04` and `--report`: all three exit 0.
- `pnpm test tools/checks/test/findings`: 41 passed.
- `pnpm verify`: `verify: ok`, exit 0 (Test Files 359 passed | 7 skipped; Tests 10510 passed | 13 skipped).
