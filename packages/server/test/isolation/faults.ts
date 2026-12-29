// The planted leaks of the K1 self-test (tools/kpi/k1-selftest.mjs), selected by the variable
// K1_FAULT. Only the harness plants them, and only here: no product file reads the variable or
// offers a switch that turns a check off (the self-test searches apps/ and packages/*/src).
//
//   policy      the database URLs point at the scratch copy K1_SCRATCH_DATABASE, in which the
//               harness dropped the policy of the record tables (`records_v2`, the table of the
//               split layout the suite's tenants use, and `records`) and turned their row
//               security off
//   membership  the request path takes a session on its host's tenant without asking whether
//               the user is a member (module mock of src/middleware/session.ts)
//   handoff     a hand-off is redeemed on whatever host it arrives at (module mock of
//               src/routes/handoff.ts)
//   workspace-host  on the staff workspace's host the request path takes a session without
//               comparing the host it was issued on: read as the client deployment's instance
//               reads it, and checked as on any other tenant host (module mock of
//               src/middleware/session.ts)
//
// The test files that build the app mock the two modules through `sessionModule` and
// `handoffModule`; without the matching fault both return the real module unchanged. This file
// imports nothing of the product at load, so the URLs are moved before any module reads them.
import { createHash } from 'node:crypto';
import type * as SessionModule from '../../src/middleware/session.ts';
import type * as HandoffModule from '../../src/routes/handoff.ts';

export const FAULTS = ['policy', 'membership', 'handoff', 'workspace-host'] as const;
export type Fault = (typeof FAULTS)[number];

export const fault: Fault | null = (() => {
  const value = process.env.K1_FAULT ?? '';
  if (value === '') return null;
  if (!(FAULTS as readonly string[]).includes(value)) {
    throw new Error(`K1_FAULT must be one of ${FAULTS.join(', ')}, not "${value}"`);
  }
  return value as Fault;
})();

/** Database URL variables whose database is the test database are moved to the scratch copy. */
if (fault === 'policy') {
  const scratch = process.env.K1_SCRATCH_DATABASE ?? '';
  if (!/^[a-z_][a-z0-9_]*$/.test(scratch)) {
    throw new Error('K1_FAULT=policy needs K1_SCRATCH_DATABASE, the scratch copy to use');
  }
  for (const [name, value] of Object.entries(process.env)) {
    if (!name.endsWith('DATABASE_URL') && !/DATABASE_URL_[A-Z0-9_]+$/.test(name)) continue;
    if (!value) continue;
    const url = new URL(value);
    if (url.pathname === '/erp_test') {
      url.pathname = `/${scratch}`;
      process.env[name] = url.toString();
    }
  }
}

/**
 * src/middleware/session.ts, with the membership check skipped under `membership`, and the
 * comparison of the session's host on a workspace host skipped under `workspace-host`.
 */
export async function sessionModule(real: typeof SessionModule): Promise<typeof SessionModule> {
  if (fault === 'workspace-host') {
    const { createAuth } = await import('../../src/auth/index.ts');
    // The workspace app's instance hides a session of another host as well (its get-session
    // hook), so the fault reads the session through the shared instance, which compares no host.
    const authenticate: typeof real.authenticate = (request, host, requestId, auth, features) =>
      host.workspace
        ? real.authenticate(
            request,
            { ...host, workspace: false },
            requestId,
            createAuth(),
            features,
          )
        : real.authenticate(request, host, requestId, auth, features);
    return { ...real, authenticate };
  }
  if (fault !== 'membership') return real;
  const { createAuth, getSession } = await import('../../src/auth/index.ts');
  const authenticate: typeof real.authenticate = async (request, host, requestId, auth) => {
    const session = await getSession(request, auth ?? createAuth());
    if (!session || session.tenantId !== (host.tenant?.id ?? null)) {
      return { ok: false, status: 'UNAUTHENTICATED' };
    }
    return {
      ok: true,
      session,
      user: { id: session.userId, email: session.email, name: '' },
      actor: { userId: session.userId, staffId: session.supportStaffId, requestId },
    };
  };
  return { ...real, authenticate };
}

/** src/routes/handoff.ts, redeeming on any host under `handoff`. */
export async function handoffModule(real: typeof HandoffModule): Promise<typeof HandoffModule> {
  if (fault !== 'handoff') return real;
  const { createHandoffSession } = await import('../../src/auth/index.ts');
  const { platformApi } = await import('@erp/db');
  const handoffRoute: typeof real.handoffRoute = {
    name: 'handoff',
    stage: 'host',
    mount(app) {
      app.get('/api/handoff/redeem', async (c) => {
        const tenant = c.get('host').tenant;
        const token = c.req.query('token') ?? '';
        const hash = createHash('sha256').update(token, 'utf8').digest('hex');
        const handoff = tenant ? await platformApi().handoff_redeem(hash) : null;
        if (!tenant || !handoff) return c.json({ code: 'NOT_FOUND' }, 404);
        const session = await createHandoffSession(
          handoff.userId,
          tenant.id,
          handoff.id,
          tenant.host,
        );
        const headers = new Headers({ location: '/' });
        headers.append('set-cookie', session.setCookie);
        return new Response(null, { status: 302, headers });
      });
    },
  };
  return { ...real, handoffRoute };
}
