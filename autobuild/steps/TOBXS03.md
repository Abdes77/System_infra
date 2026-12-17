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

Not ported (`docs/DECISIONS.md`, section "Final build, track TOBX"): the source's
`developmentSwitchCheck`, `emergencyReadinessCheck`, the check names with sentences, its
`warn` level, `readinessBody`, `authorizedForDetails`, `mayReadDetails`. This answer is codes
only, and the facts come from the platform's existing code (TOBXS04). Nothing on main does this
yet. A reviewer treats a duplicate implementation of existing code as a MUST finding.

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
  /** Seconds the oldest ready job of a work queue, or the oldest due pointer, has waited; null when unknown. */
  queueLagSeconds: number | null;
  /** Open job failures (jobs that died after their last attempt); null when unknown. */
  deadJobs: number | null;
  /** Names of required settings that are missing (never values); [] when complete. */
  missingConfiguration: readonly string[];
}
export interface ReadinessLimits { queueLagSeconds: number; deadJobs: number }
export const READINESS_LIMITS: Readonly<ReadinessLimits> = { queueLagSeconds: 600, deadJobs: 100 };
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
- Exactly 600 s and exactly 100 are within the limits.
- `codes` follow the order of `READINESS_CODES`.
- `ready` is `codes.length === 0`.

**The cache:** the source's behaviour, unchanged:
- one evaluation serves every call within `ttlMs` (default `READINESS_CACHE_MS`), including the
  calls that arrive while it runs;
- an evaluation that rejects is not kept;
- a clock that goes backwards starts a new evaluation.

**Tests** in `packages/server/test/health/readiness.test.ts` (new folder). The file is KX1's
specification, frozen for TOBXS04:
- all good is ready with no code;
- each fact failing alone gives `ready: false` and exactly its code, one test per code;
- the limits' edges, 600 and 100 ready, 601 and 101 not;
- `null` facts give no code;
- every fact failing gives all codes in order (the database code first);
- `limits` passed explicitly are honoured;
- the source's "evaluates once for all requests of a few seconds, and again after that" case,
  ported with a counting `evaluate` in place of its `evaluateReadiness(facts())`;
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
  (`READINESS_CACHE_MS`, `createReadinessCache`)
- `/home/user/abdes77/customer-support/apps/web/src/server/health/readiness.test.ts`, the last
  case; `/home/user/abdes77/customer-support/packages/observability/src/observability.test.ts`,
  block `describe("readiness rules")`
- `THIRD_PARTY.md`, lines 1 to 12 and 45 to 47

## Owns

- `packages/server/src/health/readiness.ts` (new)
- `packages/server/test/health/readiness.test.ts` (new)
- `THIRD_PARTY.md` (two rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/server/src/routes/**`, `middleware/**`, `adapters/**`, `app.ts`, `domain.ts`: the
  route and the fact gathering are TOBXS04's.
- `packages/server/test/request-path/**`, `test/isolation/**`, `test/security/**`, and `apps`,
  `tools`, `e2e`.

## Interfaces

- Provides the contract above, unchanged in name and shape, to TOBXS04 (`health/facts.ts`, the
  route) and TOBXS06 (the runbook's code table).

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/server/test/health/readiness.test.ts` passes (`pg_ctlcluster 16 main start`
  first: the node test project's global setup needs the database).
- Check 2 of this step in `autobuild/plan.json` (a `tsx --eval` of every rule, the edges, `null`
  facts, the order, the constants and the cache) exits 0.
- `packages/server/src/health/readiness.ts` has no `import` line (check 3).
- Only the two owned code files changed (check 4); both THIRD_PARTY rows exist;
  `pnpm check:licences` passes.

## Out of scope

- Gathering facts, the route, its K1 case (TOBXS04).
- Thresholds as settings: the limits are constants (decided by default).
