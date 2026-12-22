# TOBXS03 · Readiness rules: the pure verdict and the evaluation cache

## Outcome

`packages/server/src/health/readiness.ts` (new folder) turns readiness facts into a verdict: ready
or not, and the codes of the facts that fail. It also holds the cache that lets one evaluation
answer a process for 15 s. The module is pure: no import at all, no I/O, no clock of its own.
TOBXS04 gathers the facts and serves `GET /api/health/ready` from it. Its tests are KX1's rules:
each failing fact gives its code and "not ready"; all good gives "ready" with no code.

**Reuse before port.** Ported from the source:
- `summarize` (any failing check makes the deployment not ready), from
  `packages/observability/src/readiness.ts`;
- `createReadinessCache` and `READINESS_CACHE_MS`, from `apps/web/src/server/health/readiness.ts`.

Not ported (`docs/DECISIONS.md`, section "Final build, track TOBX"): `developmentSwitchCheck`,
`emergencyReadinessCheck`, the check sentences, the `warn` level; who may see the codes is the
route's concern (TOBXS04). Nothing on main does this yet. A reviewer treats a duplicate
implementation of existing code as a MUST finding.

**The contract, exactly** (TOBXS04 and the plan's checks rely on these names):

```ts
export const READINESS_CODES = [
  'database-unavailable', 'database-role-unsafe', 'migrations-pending',
  'queue-lag', 'jobs-dead', 'configuration-missing',
] as const;
export type ReadinessCode = (typeof READINESS_CODES)[number];

export interface ReadinessFacts {
  /** 'ok' when the client role is safe and the database answered. */
  database: 'ok' | 'unavailable' | 'role-unsafe';
  /** Migration files not applied; null when this process cannot read them. */
  migrationsPending: number | null;
  /** Seconds the oldest ready job of a client work queue, or the oldest due pointer, has waited; null when unknown. */
  queueLagSeconds: number | null;
  /** Open job failures of the last hour outside the staff queue (jobs that died after their last attempt); null when unknown. */
  deadJobs: number | null;
  /** Names of required settings that are missing (never values); [] when complete. */
  missingConfiguration: readonly string[];
}
export interface ReadinessLimits { queueLagSeconds: number; deadJobs: number }
export const READINESS_LIMITS: Readonly<ReadinessLimits> = { queueLagSeconds: 600, deadJobs: 50 };
export interface ReadinessVerdict { ready: boolean; codes: ReadinessCode[] }
export function readinessVerdict(facts: ReadinessFacts, limits?: ReadinessLimits): ReadinessVerdict;
export const READINESS_CACHE_MS = 15_000;
export function createReadinessCache<T>(options: {
  evaluate: () => Promise<T>; now: () => number; ttlMs?: number;
}): () => Promise<T>;
```

**Rules:**

| Fact | Code |
| --- | --- |
| `database` `unavailable` | `database-unavailable` |
| `database` `role-unsafe` | `database-role-unsafe` |
| `migrationsPending > 0` | `migrations-pending` |
| `queueLagSeconds > limits.queueLagSeconds` | `queue-lag` |
| `deadJobs > limits.deadJobs` | `jobs-dead` |
| `missingConfiguration.length > 0` | `configuration-missing` |

- A `null` fact gives no code: the process could not read it.
- Exactly 600 s and exactly 50 are within the limits.
- `codes` follow the order of `READINESS_CODES`.
- `ready` is `codes.length === 0`.

**The cache:** the source's behaviour, with one addition:
- one evaluation serves every call within `ttlMs` (default `READINESS_CACHE_MS`), including the
  calls that arrive while it runs;
- added: while an evaluation is pending, no second one starts, even after `ttlMs` (a slow
  database must not pile up gatherings); the pending one is returned;
- an evaluation that rejects is not kept: the next call evaluates again;
- a clock that goes backwards starts a new evaluation (unless one is pending).

**Tests** in `packages/server/test/health/readiness.test.ts` (new folder). The file is KX1's
specification, frozen for TOBXS04:
- all good is ready with no code;
- each fact failing alone gives `ready: false` and exactly its code, one test per code;
- the limits' edges, 600 and 50 ready, 601 and 51 not;
- `null` facts give no code;
- every fact failing gives all codes in order (the database code first);
- `limits` passed explicitly are honoured;
- the source's "evaluates once for all requests of a few seconds, and again after that" case,
  ported with a counting `evaluate` in place of its `evaluateReadiness(facts())`;
- a pending evaluation is not started twice after `ttlMs`; a clock going backwards evaluates
  again;
- the source's `summarize` cases, adapted: a failing fact makes the verdict not ready.

**THIRD_PARTY.md:** rows for `packages/server/src/health/readiness.ts` and the test file:
- source `https://github.com/Abdes77/customer-support branch claude/autobuild,
  packages/observability/src/readiness.ts and apps/web/src/server/health/readiness.ts`
  (and the two test files);
- commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`;
- `owner's own code`;
- the changes.

## Read

- `/home/user/abdes77/customer-support/packages/observability/src/readiness.ts` (`summarize`)
- `/home/user/abdes77/customer-support/apps/web/src/server/health/readiness.ts`, lines 238 to 274
- `/home/user/abdes77/customer-support/apps/web/src/server/health/readiness.test.ts`, the last
  case; `/home/user/abdes77/customer-support/packages/observability/src/observability.test.ts`,
  block `describe("readiness rules")`
- `THIRD_PARTY.md`, lines 1 to 12 and 45 to 47 (row shape)

## Owns

- `packages/server/src/health/readiness.ts` (new)
- `packages/server/test/health/readiness.test.ts` (new)
- `THIRD_PARTY.md` (two rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/src/routes/**`, `middleware/**`, `adapters/**`, `app.ts`, `domain.ts`: the
  route and the fact gathering are TOBXS04's.
- `packages/server/test/request-path/**`, `test/isolation/**`, `test/security/**`, `apps`, `tools`, `e2e`.

## Interfaces

- Provides the contract above, unchanged, to TOBXS04 (facts, route) and TOBXS06 (the runbook).

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/server/test/health/readiness.test.ts` passes (`pg_ctlcluster 16 main start`
  first: the node test project's global setup needs the database).
- Check 2 of this step in `autobuild/plan.json` exits 0. It is a `tsx --eval` of:
  - every rule, the edges, `null` facts, the order and the constants;
  - the cache: one evaluation within 15 s; a new one after 15 s; a clock going backwards
    evaluates again; no second evaluation while one is pending; a rejected evaluation is not
    kept.
- `packages/server/src/health/readiness.ts` has no `import` line (check 3).
- Only the two owned code files changed (check 4); both THIRD_PARTY rows exist;
  `pnpm check:licences` passes.

## Out of scope

- Gathering facts, the route, its K1 case (TOBXS04); limits as settings (they are constants).
