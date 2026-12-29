// `GET /api/health`: answers on every hostname, before any tenant is resolved. It checks the
// settings (`settingsRefusal`: 503 `deploy-mode-invalid`, `tenant-domain-invalid`,
// `hosting-cname-missing`, `ai-task-overrides-invalid` or `app-region-invalid`; in a regional
// deployment also `database-keys-missing`: it reaches its databases through their sealed
// credentials only, and without a key of DATABASE_SECRET_KEYS every tenant request fails) and that
// the process connects with a safe database role (assertSafeDbRole), cached for 60 s, and asks the
// database (`select 1`, `pingDb`) on every call, so an outage shows at once. A healthy answer names
// the region the deployment serves: `200 {"ok":true,"region":"eu"}`; the switch-over compares it
// with its target's (tools/standby/hosting.mjs).
//
// `GET /api/health/ready`: answers on every hostname without a session, `200 {"status":"ready"}`
// or `503 {"status":"not_ready"}`; the holder of `CRON_SECRET` also gets the codes of the
// verdict (`{"status":…,"codes":[…]}`), and `"notes":[…]` beside them when there is something to
// say that is no fault: `jobs-by-cron`, `dispatch-login-left` (docs/RUNBOOK.md, "Readiness"). One evaluation of the facts (`health/facts.ts`) serves
// the app for 15 s. Never cached by anyone else, never a tenant row, a secret or a variable name.
import {
  appRegion,
  assertSafeDbRole,
  isRegionalDeployment,
  loadSecretKeys,
  pingDb,
  UnsafeDbRoleError,
} from '@erp/db';
import { settingsRefusal } from '../domain.ts';
import { gatherReadinessFacts } from '../health/facts.ts';
import {
  createReadinessCache,
  type ReadinessFacts,
  type ReadinessVerdict,
  readinessVerdict,
} from '../health/readiness.ts';
import { givenSecret, secretMatches } from './cron-secret.ts';
import type { RouteModule } from './types.ts';

export const HEALTH_TTL_MS = 60_000;

type Outcome = { ok: true } | { ok: false; reason: string };

/** The environment the client role connects with: a change of it is a new check. */
const connectionKey = (): string =>
  Object.entries(process.env)
    .filter(([name]) => /^CLIENT_.*DATABASE_URL/.test(name))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, value]) => `${name}=${value}`)
    .join('\n');

/** Whether this regional deployment has no key that could open a credential of its databases. */
function databaseKeysMissing(): boolean {
  if (!isRegionalDeployment()) return false;
  try {
    return loadSecretKeys().length === 0;
  } catch {
    // Malformed: it opens nothing either. The error would name the entry; the reason is enough.
    return true;
  }
}

/** The health route with its own `ping` (default: `select 1` as the client role). */
export function healthRouteWith(ping: () => Promise<void> = () => pingDb('client')): RouteModule {
  return {
    name: 'health',
    stage: 'open',
    mount(app) {
      // Per app, so two apps in one process (tests) never share an answer.
      let cached: { key: string; at: number; outcome: Outcome } | undefined;
      // Requests that arrive while a ping is in flight share it.
      let inFlight: Promise<void> | undefined;
      const sharedPing = (): Promise<void> => {
        if (!inFlight) {
          const p = Promise.resolve()
            .then(ping)
            .finally(() => {
              if (inFlight === p) inFlight = undefined;
            });
          inFlight = p;
        }
        return inFlight;
      };
      app.get('/api/health', async (c) => {
        const refusal = settingsRefusal();
        if (refusal !== null) return c.json({ ok: false, reason: refusal.reason }, 503);
        if (databaseKeysMissing()) {
          return c.json({ ok: false, reason: 'database-keys-missing' }, 503);
        }
        const key = connectionKey();
        if (!cached || cached.key !== key || Date.now() - cached.at >= HEALTH_TTL_MS) {
          try {
            await assertSafeDbRole('client');
            cached = { key, at: Date.now(), outcome: { ok: true } };
          } catch (error) {
            if (!(error instanceof UnsafeDbRoleError)) {
              // The database cannot be reached: not cached, so the next call asks again.
              return c.json({ ok: false, reason: 'database-unavailable' }, 503);
            }
            cached = { key, at: Date.now(), outcome: { ok: false, reason: error.reason } };
          }
        }
        // An unsafe role answers its own reason; no ping is made.
        if (!cached.outcome.ok) return c.json(cached.outcome, 503);
        try {
          await sharedPing();
        } catch {
          return c.json({ ok: false, reason: 'database-unavailable' }, 503);
        }
        return c.json({ ...cached.outcome, region: appRegion() }, 200);
      });
    },
  };
}

export const healthRoute: RouteModule = healthRouteWith();

/** The readiness route with its own `gather` and clock (defaults: the real facts, `Date.now`). */
export function readinessRouteWith(
  gather: () => Promise<ReadinessFacts> = () => gatherReadinessFacts(),
  now: () => number = Date.now,
): RouteModule {
  return {
    name: 'health-ready',
    stage: 'open',
    mount(app) {
      // Per app, so two apps in one process (tests) never share an answer.
      const verdict = createReadinessCache<ReadinessVerdict>({
        evaluate: async () => readinessVerdict(await gather()),
        now,
      });
      app.get('/api/health/ready', async (c) => {
        const { ready, ...said } = await verdict();
        const status = ready ? 'ready' : 'not_ready';
        const holder = secretMatches(givenSecret((name) => c.req.header(name)));
        c.header('cache-control', 'no-store');
        return c.json(holder ? { status, ...said } : { status }, ready ? 200 : 503);
      });
    },
  };
}
