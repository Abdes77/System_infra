# TAS8S01 · The gate: one place for the checks stage, feature, grant and quota

## Outcome

Every procedure of the client API is checked in `packages/server/src/middleware/rpc.ts` (`rpcStage`, function
`afterState`) and nowhere else. The assistant will run the same procedures inside the server, so it needs the same
checks. After this step they stand in one function, `gateProcedure` in `packages/server/src/middleware/gate.ts`;
`rpcStage` calls it, and TAS8S06 calls it for the assistant. **Nothing changes for a request**: same checks, same
order, same answers, same number of database reads.

The order today, which stays: (1) `stageRefusal(meta, runtime.billing.stage)`; (2) the feature key
(`runtime.features.includes(meta.feature)`, else `NOT_FOUND`); (3) the access of the member is built (`withAccess`,
or for `meta.access === 'lazy'` only `ctx.buildAccess` is set); (4) `meta.grant` with `holdsAnyGrant`, else
`FORBIDDEN`; (5) `meta.quota` with `quotaRefusal`, else `QUOTA_EXCEEDED` with its data. (1), (2) and (5) apply only
with a tenant.

```ts
// packages/server/src/middleware/gate.ts
export type GateRefusal = {
  code: 'NOT_FOUND' | 'TENANT_LOCKED' | 'TENANT_READ_ONLY' | 'FORBIDDEN' | 'QUOTA_EXCEEDED';
  data?: unknown;
};
export interface GateDeps {
  holdsGrant?: (ctx: RequestContext, grant: string) => Promise<boolean>; // default `holdsGrant` of ../context.ts
  /** Builds the access between feature and grant; absent: `ctx` already carries it (the assistant). */
  access?: (ctx: RequestContext) => Promise<RequestContext>;
}
export async function gateProcedure(ctx: RequestContext, meta: ProcedureMeta, deps?: GateDeps): Promise<GateRefusal | null>;
/** Stage, feature and grant from `ctx` alone, without the quota (which asks the platform database). */
export function passesGate(ctx: RequestContext, meta: ProcedureMeta): boolean;
```

- The gate reads the tenant's state from `ctx.runtime`; a context with a tenant and without `runtime` is
  `NOT_FOUND`. `rpcStage` keeps what is not part of the gate: session, host and scope test, rate limits, front door,
  `runtime.status !== 'active'`, the `TenantBusyError` answers, the router call. The gate does not judge the address
  (scope `app`, `public`, lazy access); say so in its head comment, because its callers must.
- After the gate `rpcStage` hands the handler the context with the access that `deps.access` built (capture it in the
  callback). A refusal before (3) must build no access.
- `holdsAnyGrant` stays importable from `middleware/rpc.ts` (a test imports it there); move it to `gate.ts` and
  re-export it. Avoid an import cycle between `rpc.ts` and `gate.ts`.
- `passesGate` and `gateProcedure` share the code of stage, feature and grant, so they cannot drift.
- `reportable` (private in `rpc.ts`) moves to `middleware/errors.ts` and is exported: TAS8S06 reports errors by the same rule.
- The portal has its own request path (`packages/server/src/portal/rpc.ts`) and stays as it is.

## Read

- `packages/server/src/middleware/rpc.ts` (whole), `middleware/stage.ts`, `middleware/context.ts`
- `packages/server/src/context.ts` from `withAccess` to the end; `packages/server/src/limits/quota.ts` (`quotaRefusal`)
- `packages/server/test/request-path/grant-check.test.ts`, `packages/server/test/procedures/support.ts` (`crmWorkspace`,
  four roles: admin, sales, viewer, limited)

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/src/middleware/gate.ts` (new), `packages/server/src/middleware/rpc.ts`, `middleware/errors.ts` (one function)
- `packages/server/test/assistant/gate.test.ts` (new folder; TAS8's tests live there)

## Do not change

- Any test under `packages/server/test/request-path`, `billing-stage`, `limits`, `permissions`: they prove that nothing
  changed, so they pass as they are. Frozen contract files.

## Tests to write (`gate.test.ts`)

- Order: with several reasons to refuse at once, the first of (1) to (5) answers (table of pairs); with a refusal in (1)
  or (2) `deps.access` was not called; without a refusal it was called once and the handler got its result.
- Each refusal's code and data; an empty grant list refuses; `lockExempt` passes a shut stage; a context without tenant
  skips (1), (2) and (5).
- `passesGate` equals `gateProcedure(...) === null` for every procedure of the contract with scope `tenant` and normal
  access, for the four roles of `crmWorkspace`, feature on and off, stage `ok`, `restricted` and `shut`, with no quota set.
- A lazy procedure through `rpcStage` still builds no access before its handler asks.

## Done when

- first: `git rev-parse --is-shallow-repository` prints `false` and `git rev-parse origin/main` works (the comparison with `main` and
  the frozen check need the history). Repair: `git fetch --unshallow origin`, then `git fetch origin main:refs/remotes/origin/main`
- `pnpm test packages/server/test/request-path packages/server/test/billing-stage packages/server/test/limits packages/server/test/permissions`
  passes with no file of those folders changed (`git status --porcelain` on them prints nothing)
- `pnpm test packages/server/test/assistant/gate.test.ts` passes
- `rpc.ts` holds none of the four checks itself any more; the head comment of `rpc.ts` says where they are
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S01.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S01.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
This changes permissions. Compare the old `afterState` (`git show origin/main:packages/server/src/middleware/rpc.ts`) with the new pair line by line: order, codes, data, `runtime.locked` never read, quota only
with a tenant, no second load of the access, no context without `db` or `limits` reaching a handler, lazy access unchanged.

## Out of scope

- `runAction`, `findActions` (TAS8S06); any change of a procedure's `meta`; the portal.
