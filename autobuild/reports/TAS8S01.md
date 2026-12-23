STATUS: DONE

Verify: exit 0 in 1911.6 s

This is the second full run. The first run failed (exit 1 after 2022.9 s); see "The failed first run" below.

## Done when

- **History is there.** `git rev-parse --is-shallow-repository origin/main` prints `false` and `dac7efae568f63fa6d1ff9b01336f3de7ca3f215`. No repair was needed.
- **The existing folders pass unchanged.** `pnpm test packages/server/test/request-path packages/server/test/billing-stage packages/server/test/limits packages/server/test/permissions` (run together with `packages/server/test/feed/rpc-lazy.test.ts`): exit 0, `Test Files 39 passed (39)`, `Tests 429 passed (429)`. `git status --porcelain` on the four folders prints nothing.
- **The gate's tests pass.** `pnpm test packages/server/test/assistant/gate.test.ts`: `Tests 31 passed (31)`.
- **`rpc.ts` holds none of the four checks.** A search for `stageRefusal`, `features.includes`, `holdsAnyGrant` and `quotaRefusal` finds only the two re-export lines (63 and 64). The head comment says the checks stand in `gate.ts`.
- **The three phases exit 0.** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: each 0. `check` ends with `selftest ok: 203 fixtures of 37 checks`.
- **Full `pnpm verify`.** Second run: exit 0, `Test Files 1576 passed | 26 skipped (1602)`, `Tests 62281 passed | 48 skipped (62329)`. Log: `.tmp/verify-TAS8S01.log`.

## The failed first run

- Two tests of `packages/server/test/ai-eval/builder.test.ts` failed, 62279 passed. Log: `.tmp/verify-TAS8S01-run1.log`.
- "plays every step of every script" passed its 5 s limit (`Test timed out in 5000ms`). "the repair case needs its repair" then got `aiBuilder.propose failed with CONFLICT` instead of the expected issue. My reading, not proven: the timed-out test was still working on the same workspace.
- Alone, the file passes every time (13 of 13, three runs). The slow test takes 2.9 to 3.5 s with this step and 3.6 to 4.0 s with the three changed source files put back to `HEAD` (three runs each), so this step did not make it slower.
- I changed nothing between the two full runs. The test and its limit are as they were, so **it can time out again on a loaded machine**. It belongs to track T13E, and a longer limit for that one test would settle it.

## What was built

- `packages/server/src/middleware/gate.ts` (new): `gateProcedure`, `passesGate`, `GateRefusal`, `GateDeps`, and `holdsAnyGrant` moved from `rpc.ts`. Stage and feature are one private function for both; the grant is one rule for both (see Deviations). The head comment names what callers must judge themselves: address, lazy access, session, `runtime.status`, rate limits, the database cap.
- `packages/server/src/middleware/rpc.ts`: calls the gate and keeps the context `deps.access` built for the handler. `holdsAnyGrant` and `stageRefusal` stay importable from it.
- `packages/server/src/middleware/errors.ts`: `reportable`, moved and exported.
- `packages/server/test/assistant/gate.test.ts` (new). I broke the code in three ways to see whether the tests notice: the grant asked of the context without access, `some` turned into `every` in `passesGate`, and the handler not given the built access. Each made at least one test fail.

Reused, no second copy: `stageRefusal`, `quotaRefusal`, `holdsGrant`, `withAccess`, `holdsAnyGrant`, and in the tests `crmWorkspace`, `overrideFeatures`, `lockTenant`, `testApp`. No search for outside code: the step is platform-specific (rule 14).

Deviations:

- `packages/server/src/context.ts` is outside "Owns" and was changed. `passesGate` is synchronous and `holdsGrant` is a promise, so the body of `holdsGrant` became the exported synchronous `grantHeld`, and `holdsGrant` returns it. Same rule, same answers. Recorded in `docs/DECISIONS.md`.
- The gate takes the quota's limits from `ctx.runtime.limits`; the old code read `ctx.limits`. On the request path both are the same object (a test asserts it). Recorded in `docs/DECISIONS.md`.
- For a request on a tenant host, `rpcStage` now sets `features`, `limits` and `db` before stage and feature are checked, not after. `getTenantDb` only makes a handle and reads nothing, so the number of database reads is the same.
- `docs/ARCHITECTURE.md` line 4559 still names `rpc.ts` for `holdsAnyGrant`. The import still works, so I left the line as it is.

Skipped: none. No screen was left out.
