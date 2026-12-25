STATUS: DONE

TWEMS07 Acceptance. No code, test or tool changed. Changed: `docs/KPI_LOG.md` (two rows), `docs/acceptance/suites.json` (written by `pnpm accept:run`), `docs/DECISIONS.md` (one line).

Verify: exit 0
Whole suite: 1562 files, 58596 tests (58546 passed, 0 failed, 50 skipped), 1232 s; typecheck, lint and check ok (`node autobuild/steps/twem-checks.mjs verify TWEMS07`, record `.tmp/twem/TWEMS07.json`)
KW1: 459 of 459 cases, target met (`node autobuild/steps/twem-checks.mjs code TWEMS06`: "459 tests in 11 files", fake and TINB2's real routes; the count includes the bundle test). The kept report of the full run holds the same 459 in 11 files, and `code TWEMS07` passes on it.
KW2: 5638 bytes gzip of 15360, target met (`pnpm build:widget`)
Not verified: no real browser ran the client or the built script; no real website or second origin; the browser suite (`pnpm test:e2e`) is not run until closing
Copied files: none in this step. In the track (each with its `THIRD_PARTY.md` row): `packages/inbox-widget-client/src/{store,transport,input,client,messages}.ts`, `tools/build/widget.mjs`, `tools/build/test/widget.test.ts`
Owed at closing: pnpm test:e2e, once, before the pull request
Deploy: nothing

Done when:
- `Verify: exit 0` and `Whole suite:`: above.
- `node tools/checks/kpi-log.mjs KW1` -> "kpi-log ok: row for KW1"; `KW2` -> "kpi-log ok: row for KW2"; both rows say "target met".
- `node autobuild/steps/twem-checks.mjs code TWEMS07` -> "code TWEMS07 ok", exit 0 (KW1 from the kept report; `e2e/` unchanged by the track; no importer of `@erp/inbox-widget-client` under `apps/` or another package's `src/`; no frozen contract changed).
- `pnpm accept:run --only check:selftest --strict` -> "pass 29.9 s check:selftest", exit 0.
- `node tools/checks/frozen.mjs --reviewed` -> "frozen ok: 53 frozen files match the manifest and are reviewed"; `node tools/checks/e2e-gate.mjs --reviewed` -> "e2e-gate ok: 0 recorded exceptions are reviewed". The clone is not shallow.

Open, carried over from TWEMS06: F-TWEM-1 (low), a session revoked before its first good messages call leaves a page on another site `reconnecting` for up to 12 hours.

Deviations: none.
Skipped: the browser suite, owed at closing (decision D12).
