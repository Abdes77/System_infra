STATUS: DONE

Done when:
- Three verify runs (the gate's one command, prune first, run 1 cold with TURBO_FORCE=true and the licence cache deleted): `verify run 1: 682.3 s`, `verify run 2: 704 s`, `verify run 3: 677.4 s` (log `.tmp/tvsp/s06-verify.log`), each under 1,000 s.
- `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify`: `count: 905 files, 32442 tests (30 skipped); baseline 901 files, 32377 tests (30 skipped); added 65 tests in 9 files`, exit 0.
- `node tools/checks/verify-selftest.mjs`: exit 0 (typecheck, lint, check and test each fail verify as expected).
- `pnpm accept:run --only test:split,test:legacy,check:selftest --strict`: first run test:split failed (7 tests, 5 s limit, 6 files, 683.9 s), test:legacy 131.9 s and check:selftest 15.7 s passed; `pnpm accept:run --only test:split --strict` run again alone: pass 750.4 s (flaky, noted in KVSP2's row and DECISIONS).
- `pnpm accept:run --only test:e2e --strict`: pass 2031.5 s, 184 passed; `node tools/accept/run.mjs --floor`: `accept: floor ok`.
- `node tools/test/under-load.mjs` twice: `20/20 passed, max 3302 ms, median 2321 ms` (permissions service, "union of several roles") and `20/20 passed, max 985 ms, median 681 ms` (custom-domains-safety).
- GitHub: main's latest completed `ci` run is still 48975262326 (718ef6a, 12 Dec), 1036 s, as TVSPS01 read it.
- Documents: `node autobuild/checks/s06-docs.mjs` ok, `kpi-log.mjs` KVSP1 to KVSP3 ok, no line removed from the five documents; `docs/DECISIONS.md` ends with four `- TVSPS06:` lines.

Deviations: before the first run the gate's prune step exited 1 (`left 3`: three tenants with open restore runs in the local erp_test). I dropped and rebuilt the local erp_test database (`pnpm db:setup`, `pnpm db:migrate --target test`), an environment step, no code, then reran. The `Owed reviews:` line also names `docs/DECISIONS.md` because s06-docs.mjs reads it from TVSPS02's `Changed sensitive files:` line.

Skipped: GitHub's verify job of the track's pull request (exists only at the closing; in BUILD_REPORT "Not verified:").
