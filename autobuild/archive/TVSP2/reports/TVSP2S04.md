STATUS: DONE

# TVSP2S04 · Independent review of the client API entry change (apps/client/server/index.ts)

Reviewed: `git diff 55d0838b -- apps/client/server/index.ts` (the plan commit to HEAD), the one commit touching it: 3d1cd28b "TVSP2S03: The tests seen failing on GitHub (implies, tenant-restore cli, request-path) repaired by cause and proven under load" (41364a6c, "TVSP2S03: review", does not touch the file). Judged from the diff, the file, `packages/db/src/role-safety.ts`, `packages/db/src/env.ts` (`commandEnv`), the "role safety" section of `request-path.test.ts` and the importers. I formed this verdict without reading TVSP2S03's report.

## What the change does

The static imports of `@erp/server` and `@erp/server/adapters` became `await import(...)` after a top-level `if (isEntry) await refuseUnsafeDbRole();`. The refusal block moved unchanged out of `start` into `refuseUnsafeDbRole()`. The rest of `start` became `listen(port)`. As entry, the module runs `listen(PORT)` at its end, and `start(port)` still runs `refuseUnsafeDbRole()` and then `listen(port)`. `import type { RouteModule }` is erased at compile time.

## Findings (in the order of RULES.md, "Rules for reviewers", 2)

1. **The refusal: sound.** I checked it by running the entry and comparing the file at 55d0838b, run from a temporary copy that I removed afterwards, with the file at HEAD. The test harness started the entry the same way the tests and `tools/rehearse/upgrade.mjs` do (`node --import tsx`), with a module-resolve hook that logs each resolution of `@erp/server*`. Results:
   - `unsafeDbEnv('superuser')`: both versions print `client API refuses to start: unsafe database role (superuser)` and exit 1. The old version resolved `@erp/server` and `@erp/server/adapters`. The new version resolves **neither**.
   - `unsafeDbEnv('owner')`: both print `... (owns-tenant-table)` and exit 1. New: server never resolved.
   - Missing DB env (`DbEnvError`): both print the same `String(error)` message and exit 1. New: server never resolved.
   - Started like `tools/dev/stack.mjs` does (`tsx --tsconfig tools/dev/tsconfig.json`) with the superuser URLs: `client API refuses to start: unsafe database role (superuser)`, exit 1.
   - Safe role (port 3911): both print `client API listening on 3911`. Both answer the same three requests: `/api/health` 200 `{"ok":true}`, `/api/branding/colors` 404 on an unknown host, an unknown route 404. Both exit 0 after SIGTERM, which runs `shutdown`. Order in the new file: role check, then load the server, build the app (`createApp` with `routes` and `brandingColors`), egress check (`assertEgressConfig`), `serve`, the signal handlers. The old order was the same except that loading and building came before the role check.
   - Invalid `EGRESS_BLOCKED_HOSTS`: both print `client API refuses to start: EGRESS_BLOCKED_HOSTS: invalid host pattern "*."` and exit 1.
   - No path creates the app or a pool before the check. The only modules loaded statically are `node:http` (type only), `node:url`, `@erp/db` and `@hono/node-server`, which were also loaded before the check in the old file. The only connection opened before the check is the check's own connection inside `assertSafeDbRole`.
   - No path skips the check. `isEntry` is one constant that guards both the check and `listen`. `process.exit(1)` inside the awaited function stops evaluation before the dynamic imports. `start()` still checks first. `isEntry` is the old condition (`argv[1]` set and equal to the module URL). The added `?? ''` only satisfies the type checker.
2. **Exports and importers: sound.** The exports are unchanged in name, type and meaning: `brandingColors`, `app` (still built at module evaluation), `start`, `SHUTDOWN_GRACE_MS` and `shutdown`. `listen` and `refuseUnsafeDbRole` are not exported.
   - When the file is imported rather than run, `isEntry` is false: no check, no `process.exit`, no listen, which matches the old behaviour. The module already had top-level await (the old `await start(...)`), so importers already treated it as an async module.
   - Vitest `vi.mock` of `@erp/server` internals (theme-public, workspace) still applies, because the dynamic imports go through the same runner. `vi.resetModules()` followed by a fresh import (workspace.test.ts) still rebuilds `app` under the stubbed env.
   - one-reporter's `callOf('...', 'createApp')` finds the first `createApp(`, which is still the `createApp({ routes: [...routes, brandingColors] })` call. The destructuring is `createApp,`, not a call.
   - `apps/client/server/hosted.ts` imports `app`. I bundled it with the real build (`buildFunctions({ app: 'client', functionsOnly: true })` into the scratchpad). esbuild inlined both dynamic imports (no `import("@erp...` left in the bundle), and the bundle loads with a function as its default export.
   - Import evaluation order changed in one way: `@hono/node-server` now runs before `@erp/server`. In the installed version (2.1.11) its global overrides happen only when `getRequestListener`/`serve` is called, not at import, so this has no effect.
   - The importers' tests pass (below).
3. **Errors: sound.** When loading the server fails after a passed check (I injected a resolve failure for `@erp/server`, then for `@erp/server/adapters`), both versions end the same way: Node's uncaught-error report (`triggerUncaughtException` with the error) and exit 1. The only difference is order, which is the purpose of the change: with an unsafe role and a broken server, the new file reports the role refusal where the old one reported the load error. Both exit 1.

Severity summary: no MUST, no SHOULD.
- NOTE (info): the doc comment "Refuses to run with a database role …" appears on both `refuseUnsafeDbRole` and `start`. This is harmless.
- NOTE (low, for the chain session): the "role safety" tests prove the refusal, the message and the exit, but not that `@erp/server` stays unloaded on refusal. A return to static imports would show up only as the old slowness. I added no test because the brief allows tests only for behavioural fixes and there was none.

Verdict: sound

Fable owed: | TVSP2 | TVSP2S04 | independent review (section 12): the client API entry loads the server after the role check (apps/client/server/index.ts), tenant isolation; `assertSafeDbRole('client')` runs before `@erp/server` is imported and the app built, the same refusal message and exit 1, the safe start unchanged; done on Opus at high, Fable second look owed | commits: 3d1cd28b (TVSP2S03), the TVSP2S04 commit (filled at build) |

Changed product files: none
Changed sensitive files: none

For the chain session:
- Optional hardening for a later step that may touch request-path tests: a spawn test that runs the entry with `unsafeDbEnv('superuser')` and a resolve hook (or `--trace` of module loads), and asserts that `@erp/server` is never resolved. This would guard the point of TVSP2S03 against regression.
- FINDINGS-bound note (outside this track, not repaired): with no `MIGRATOR_`/`PLATFORM_`/`DISPATCH_` URL set, `commandEnv` falls back to the local dev databases and ignores `CLIENT_*` URLs. This is by design in `@erp/db` and is the same for the role check and the app, but it is a trap for anyone who tests the refusal by setting only `CLIENT_*` variables.

## Done when

- `node autobuild/checks/report-lines.mjs TVSP2S04 'Reviewed:' 'Verdict:' 'Fable owed:'`: all three prefixes are present in this report, and `Changed product files: none` / `Changed sensitive files: none` match the change set (only `autobuild/FABLE_OWED.md` and this report changed).
- `autobuild/FABLE_OWED.md` has the line above at its end, naming `TVSP2S04`. `git diff autobuild/FABLE_OWED.md` shows one added line and nothing else.
- `pnpm typecheck`: `28 cached, 28 total`, exit 0.
- `pnpm exec vitest run packages/server/test/request-path packages/server/test/isolation/theme-public.test.ts packages/server/test/isolation/workspace.test.ts packages/server/test/workspace/host.test.ts tools/rehearse/test/switch.test.ts`: `Test Files 14 passed (14)`, `Tests 144 passed (144)`. This covers all of request-path plus the importers' tests.
- `pnpm kpi:k1 --gate && pnpm kpi:k2 --gate`: exit 0. K2: `100% (12524 of 12524 matrix cases pass, 0 fail ...)`. K1's gate passed, which the `&&` proves.
- `node autobuild/checks/guards.mjs`: `guards ok: count tool since 55d0838b9739, baseline since 269d02cd5c58; limits, CI, contracts, sensitive sources since 55d0838b9739`.
- `node autobuild/checks/scripts.mjs`: `scripts ok: 90 scripts, all but test and verify as at 55d0838b9739`.
- `pnpm verify` was not run in full. This step changed no code, test or script (only `autobuild/FABLE_OWED.md` and this report), and the brief's Done-when names the narrower commands above, which all pass.

Deviations: none. All temporary harness files (a copy of the old entry in `apps/client/server/` and scripts in `packages/server/test/request-path/`) were removed. The working tree holds only `autobuild/FABLE_OWED.md`, this report and the orchestrator's `autobuild/state.json`.

Skipped: none.

Rule 14 search: not applicable (a review, nothing generic implemented).
