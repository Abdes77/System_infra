// `GET /api/health`: answers on every hostname, before any tenant is resolved. It checks the
// domain settings (`domainSettingsProblem`: 503 `tenant-domain-invalid`) and that the process
// connects with a safe database role (assertSafeDbRole), cached for 60 s.
import { assertSafeDbRole, UnsafeDbRoleError } from '@erp/db';
import { domainSettingsProblem, TENANT_DOMAIN_INVALID } from '../domain.ts';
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

export const healthRoute: RouteModule = {
  name: 'health',
  stage: 'open',
  mount(app) {
    // Per app, so two apps in one process (tests) never share an answer.
    let cached: { key: string; at: number; outcome: Outcome } | undefined;
    app.get('/api/health', async (c) => {
      if (domainSettingsProblem() !== null) {
        return c.json({ ok: false, reason: TENANT_DOMAIN_INVALID }, 503);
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
      return c.json(cached.outcome, cached.outcome.ok ? 200 : 503);
    });
  },
};
