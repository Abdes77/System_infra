# TDEPS02 review

## Problems found

1. **The startup error message named the wrong line (minor, fixed).** `firstErrorLine` in
   `tools/checks/deploy-build.mjs` took the first stderr line that contains `Error`. When the bundle
   throws while it loads, Node prints `<file>:<line>`, then the source line, a `^` marker, and then
   the error. So a top-level `throw new Error("x")` was reported as
   `does not start under plain node: throw new Error("x");` (the source line), and a thrown
   non-Error was reported as `node:internal/modules/run_main:123`. TDEPS05's runbook quotes these
   messages.
   Fix: when Node's `^` marker is there, the first non-empty line after it is the error. The old
   rules are still used when there is no marker, so `Error [ERR_MODULE_NOT_FOUND]` for
   ts-import is reported as before.
   Test: a new fixture `tools/checks/fixtures/deploy-build/startup-throw/` (`apps/x/vercel.json`,
   `apps/x/server/hosted.ts` that throws while it loads). Its `expect.txt` is
   `does not start under plain node: Error: deploy-build fixture failed at start`. The old code
   fails this fixture (it printed the `throw new Error(...)` source line); the new code passes it.

2. **A limit of the metafile scan (recorded, not changed).** A `require(x)` or `import(x)` with an
   argument that is not a string literal produces no esbuild warning and no metafile entry
   (checked with scratch fixtures: `out.warnings` is empty). `buildFunctions` builds with
   `logLevel: 'silent'`, and esbuild reports these calls only at debug level. The brief says to
   scan the metafile and not the text, and `tools/build/**` is frozen for this step. So such a
   call is caught only when it runs while the function starts or during one of the three HTTP
   calls, as the ts-import fixture shows. This is not a defect of this step.

## Checked, no change needed

- Brief items 1 to 7:
  - Root and argument handling, with `--no-build` and `--dist=` ignored.
  - `buildFunctions({ functionsOnly: true, outDir: mkdtemp })`.
  - The metafile scan: externals outside `isBuiltin` + `FUNCTION_EXTERNALS` + `pg-native` (with
    its `- TDEPS02:` reason line), `.ts`/`.tsx`/`.mts`/`.cts`, `@erp/`.
  - `unresolved @erp/ module <specifier>` from esbuild's errors.
  - The copy into `os.tmpdir()`, removed in `finally`.
  - The child runs with `--no-experimental-strip-types`. Its environment is `.env.test` plus
    `PATH` and `HOME` only, with `APP_ENV=test`, a random `CRON_SECRET`, no
    `DISPATCH_TENANT_DATABASE_URL`, and no `TENANT_SECRETS_KEYS` for the admin.
  - The 30 s timeout and kill.
  - The `Host` headers, the four expected answers, the `pg_ctlcluster` hint, KDEP1 with the
    plan.json target, and `finish`.
- Child processes:
  - A child that hangs was killed after 30 s, and no `harness.mjs` process was left afterwards.
  - A child that crashes, and a `require` left external inside `try`, are both reported.
  - Promise races cannot leave an unhandled rejection.
- Security: the parent's secrets never reach the child, and the cron secret is random on each run.
- `tools/checks/index.json` lists `deploy-build` before `selftest`.
- Nothing was copied, so no `THIRD_PARTY.md` row is needed (rule 14).
- No frozen contract file was changed.

## Commands run after the fix

- `pnpm check:deploy-build`: `deploy-build ok: 2 function(s) ... (admin 12.9 MB, client 12.6 MB; 8.1 s)`.
- `pnpm check:selftest`: all three deploy-build fixtures fail as expected;
  `selftest ok: 155 fixtures of 28 checks`.
- `pnpm check:deploy-build -- --kpi`: `KDEP1 pass (2/2)`. `autobuild/kpi.json` was restored from
  git afterwards.
- `pnpm verify`: `verify: ok`, exit 0 (Test Files 691 passed | 14 skipped).
