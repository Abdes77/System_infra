# TAS8S01 review

The gate is right: I found no defect in the product code. The only change is one added test. The check that failed after the first review is **not repaired by cause**: it passes now, but it can fail again (next section).

## The failed check: open, and it can come back

`packages/server/test/request-path/request-path.test.ts`, "a locked tenant answers 402 on every procedure except those marked lockExempt", passed its 5 s limit.

**Cause.** The case sends one real signed-in request for each of the 214 procedures, one after another, at about 17 ms each. It therefore grows with every new procedure. `autobuild/FINDINGS.md` already names it (22 December 2026, T13F, pull request 106).

**Neither this step nor the first review made it slower.** Times of the case on this container:

| What ran | Times | Over 5 s |
|---|---|---|
| The file alone, source files of the base commit | 4.67, 4.67, 4.36 s | 0 of 3 |
| The file alone, this step | 4.96, 4.64, 4.34 s | 0 of 3 |
| The step's gate command, this step | 4.81, 4.81, **5.01**, 4.97, 3.97, 4.49, 4.66 s | 1 of 7 |

The gate's own two runs before this review also failed, at 5.01 and 5.00 s.

**Looked for and not found:** waste to remove. A CPU profile has no hot spot. The sign-in lookups take 0.2 to 0.6 ms each in the test database once warm, and a `vacuum analyze` of the local `erp_test` changed nothing.

**Why it is not repaired here.**

- The repair is in the test file: split the procedures over several cases, keep every procedure, raise no limit. The brief freezes that folder and asks that no file in it changes.
- A longer global limit would loosen a check.
- `ALONE_FILES` in `vitest.config.ts` is outside this step, and would not be enough: alone, the case still reached 4.96 s.

**Needed:** a step or repair batch that may edit `request-path.test.ts`. TAS8 steps that add procedures make the case slower. Until then, a red gate with only this timeout says nothing about the step.

## Problems found

1. **Minor, missing test (found by the first review; kept).** `docs/DECISIONS.md` says the gate reads features and limits from `ctx.runtime`, not from the copies `ctx.features` and `ctx.limits`. No test held that, and TAS8S06 will call the gate with a context it makes itself. Added to `packages/server/test/assistant/gate.test.ts`: "reads features and limits from the state of the tenant, never from the copies beside it". I changed `gate.ts` to read `ctx.limits`, then `ctx.features`: each time only this test failed. `gate.ts` was put back.
2. **Note, not changed.** `docs/ARCHITECTURE.md` (the `ProcedureMeta.grant` line) still names `middleware/rpc.ts` for `holdsAnyGrant`. The import still works through the re-export; the builder's report says the same.

## What was checked

Old `afterState` against the new `rpc.ts` and `gate.ts`:

- **Order, codes and data** are the same: stage, feature, access, grant, quota.
- **`runtime.locked`** is never read.
- **The quota** is asked only with a tenant, and last. On the request path `ctx.limits` and `ctx.runtime.limits` are the same object.
- **The access** is built once, after stage and feature, and the handler gets that same context. A refusal by stage or feature builds none.
- **Lazy access** is unchanged: nothing is built before the handler asks.
- **`db`, `features` and `limits`** are now set before stage and feature. `getTenantDb` only makes a handle, so this adds no database read.
- **An inactive tenant** is still refused in `rpc.ts`, before the gate.
- **`passesGate` and `gateProcedure`** share the stage, feature and grant rules.
- **Import cycle:** none between `rpc.ts` and `gate.ts`. The portal's request path is untouched.
- **Rules:** no stubs, no copied files, no secrets, no frozen contract file changed.

## Commands

- The step's gate command (four folders and `gate.test.ts`): 7 runs, 6 with exit 0 (456 of 456 tests) and 1 with exit 1 (the timeout above). The last 4 runs passed.
- `pnpm test packages/server/test/assistant/gate.test.ts`: 32 of 32.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0; `selftest ok: 203 fixtures of 37 checks`.
- `git status --porcelain` on the four frozen folders: prints nothing. The clone is not shallow and `origin/main` resolves.
- No full `pnpm verify`: the brief asks for one only when the review changed product code, and it did not.
