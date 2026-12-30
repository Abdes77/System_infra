// The question behind a gated job (`gated`, registry.ts; T15US05a, repair of KINB9): does the tenant
// of a pointer lack the job's feature? Asked at dispatch only and of the platform only
// (`tenant_runtime`): no tenant table is read, and nothing is asked again when the jobs run, which
// take the dispatcher's answer from their data (`without`, `@erp/db/queue`).
//
// An answer is never kept: the feature may have been switched on a moment ago, and the pass asks
// after it claimed its pointers, so an event saved after the switch always finds the feature.
//
// `tenant_runtime` cannot be cancelled and shares the 4 platform connections of its role with the
// whole process, so few are open at once, and a tenant whose question was given up is not asked
// again while that one is open. With two such questions open nobody is asked: the platform is
// slow then, not a tenant. Whoever is not asked, or not in time, is a doubt: the job is queued.
import { currentDbRole, platformApi } from '@erp/db';

/** How long the tenants of one pass are asked, in milliseconds. */
export const GATE_LIMIT_MS = 1_000;
const AT_ONCE = 2;

/** The tenants whose question was given up and is still open. */
const givenUp = new Set<string>();

/** One tenant's answer: true when it is known to lack the feature. */
export type Lacks = (feature: string) => boolean;
/** The answers of one pass, filled in as they come. */
export interface GateAnswers {
  /** Each tenant whose answer, or doubt, is there. */
  readonly known: ReadonlyMap<string, Lacks>;
  /** Resolves at the next answer; at once when every tenant has one. */
  next(): Promise<void>;
}
const doubt: Lacks = () => false;

async function read(tenantId: string): Promise<Lacks> {
  try {
    const runtime = await platformApi(currentDbRole()).tenant_runtime(tenantId);
    // A tenant that is gone or closed is the runner's to judge.
    if (!runtime || runtime.status === 'closed') return doubt;
    const features = new Set(runtime.features);
    return (feature) => !features.has(feature);
  } catch {
    return doubt;
  }
}

/**
 * Asks at once and returns at once; `known` holds each tenant as soon as its answer comes, and every
 * tenant of `tenantIds` after `limitMs` at the latest. Nothing throws.
 */
export function askTenants(tenantIds: Iterable<string>, limitMs = GATE_LIMIT_MS): GateAnswers {
  const waiting = new Set(tenantIds);
  const underWay = new Set<string>();
  const known = new Map<string, Lacks>();
  let over = waiting.size === 0;
  let wake = () => {};

  const answer = (tenantId: string, lacks: Lacks) => {
    if (!waiting.delete(tenantId)) return;
    known.set(tenantId, lacks);
    if (waiting.size === 0) end();
    wake();
  };
  const end = () => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    for (const tenantId of underWay) givenUp.add(tenantId);
    for (const tenantId of [...waiting]) answer(tenantId, doubt);
  };
  const timer = setTimeout(end, limitMs);
  if (over) clearTimeout(timer);

  // One iterator for all workers: each takes the next tenant nobody took.
  const next = [...waiting][Symbol.iterator]();
  const worker = async () => {
    for (const tenantId of next) {
      if (over) return;
      if (givenUp.size >= AT_ONCE || givenUp.has(tenantId)) {
        answer(tenantId, doubt);
        continue;
      }
      underWay.add(tenantId);
      const lacks = await read(tenantId);
      underWay.delete(tenantId);
      givenUp.delete(tenantId);
      answer(tenantId, lacks);
    }
  };
  for (let i = 0; i < AT_ONCE; i++) void worker();

  return {
    known,
    next: () =>
      over
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            wake = resolve;
          }),
  };
}
