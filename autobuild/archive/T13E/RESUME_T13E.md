# Track T13E: where the run stands at the owner's pause (19 Dec 2026, until 24 Dec 21:00 GMT)

- Steps done: T13ES01, T13ES02a, T13ES02, T13ES03a (rescue of T13ES03), T13ES04 (5 of 10).
- T13ES05 is at `rescue` after four gates that failed only on the 1,000 s `pnpm verify` limit
  (attempt 1 also had two real test failures, fixed in attempt 2). Its full work is in the working
  tree and saved as `autobuild/failed/T13ES05.wip.patch` (all code, tests, report and DECISIONS
  lines; apply with `git apply autobuild/failed/T13ES05.wip.patch` if the tree was lost).
- Planned rescue (same as T13ES03 -> T13ES03a, owner rule of 18 Dec): replan T13ES05 into
  T13ES05a that restores the work, `skip_verify` true, gate checks typecheck, lint, check, the
  step's tests (packages/server-admin/test, packages/api-contract-admin/test, apps/admin/test),
  the owner check; keep its independent opus/high review. Then consider the same gate form for
  T13ES06 and T13ES07, with an unlimited full `pnpm verify` run before closing (on this 4-CPU
  container main's own suite now takes about 1,095 s).
- Before each gate: rebuild the local erp_test (drop, `pnpm db:setup`,
  `pnpm db:migrate --target test`) and set fsync, synchronous_commit and full_page_writes off on
  the local cluster (environment only; no test or limit changed). DECISIONS line to add at closing.
- Known flaky outside the track: packages/server/test/isolation/oauth.test.ts "TOAU attack 1"
  failed once under load in the T13ES04 gate (FINDINGS line to add at closing).
