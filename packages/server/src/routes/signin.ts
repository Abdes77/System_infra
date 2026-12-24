// `GET /api/signin/options` (docs/design/part-05.md 4.5): what a sign-in page may offer, asked
// before anyone is signed in. On a tenant host it answers for that tenant; on the platform address
// for the platform, and with `?workspace=<host>` it also lists what that workspace accepts (the
// parameter is ignored on a tenant host; an unknown or closed workspace gives `workspace: null`).
// The answer holds nothing a visitor of the workspace's own sign-in page could not see: its name,
// its address, its id and the methods its page offers. On a workspace's own host `sso` names its
// active single sign-on connections (docs/design/part-12.md 4.3): id, name and protocol only.
import { getTenantDb, normaliseHost } from '@erp/db';
import {
  type ClientAuth,
  deployedMethods,
  getSession,
  handoffPolicyFor,
  policyOf,
  type SigninDeps,
  signinDeps,
} from '../auth/index.ts';
import { platformOrigin } from '../auth/instance.ts';
import { platformAppHost, resolveWorkspace } from '../domain.ts';
import type { HostInfo } from '../middleware/context.ts';
import { activeConnections, SSO_METHOD, type SsoProtocolName } from '../sso/connections.ts';
import { ownTenant } from './sso.ts';
import type { RouteModule } from './types.ts';

export const SIGNIN_OPTIONS_PATH = '/api/signin/options';

/** The longest hostname the `workspace` parameter may name. */
const HOST_MAX_LENGTH = 253;

export interface SigninOptions {
  /** What this page offers and accepts. */
  methods: string[];
  /**
   * With `workspace` on the platform address: what that workspace accepts; otherwise null, as for
   * a workspace of another region whose own policy only its own address can read.
   */
  workspaceMethods: string[] | null;
  /** The host's own policy. */
  secondFactor: 'optional' | 'required';
  /** Whether the host's policy offers "Stay signed in". */
  remember: boolean;
  /** Whether an authenticator (`totp`) is deployed. */
  authenticator: boolean;
  platformUrl: string;
  platformDomain: string;
  workspace: { tenantId: string; host: string; name: string } | null;
  /** The session this browser has on this host: none, enrolment-only (`pending`) or full. */
  session: 'none' | 'pending' | 'full';
  /** The active single sign-on connections of this workspace; empty on the platform address. */
  sso: { id: string; name: string; protocol: SsoProtocolName }[];
}

/** The active workspace a `workspace` parameter names, with its tenant's region, or null. */
async function namedWorkspace(value: string | undefined) {
  const host = normaliseHost(value ?? '');
  if (host === '' || host.length > HOST_MAX_LENGTH) return null;
  const ref = await resolveWorkspace(host);
  if (ref?.status !== 'active') return null;
  return { workspace: { tenantId: ref.tenantId, host, name: ref.name }, region: ref.region };
}

/** The session state of the request on its own host (a session of another host counts as none). */
async function sessionState(
  request: Request,
  host: HostInfo,
  auth: ClientAuth | undefined,
): Promise<SigninOptions['session']> {
  const session = await getSession(request, auth);
  if (!session || session.tenantId !== (host.tenant?.id ?? null)) return 'none';
  return session.pending === 'second-factor' ? 'pending' : 'full';
}

/** The connections a sign-in may start with here (`GET /api/sso/start`). */
async function ssoOptions(
  host: HostInfo,
  methods: readonly string[],
): Promise<SigninOptions['sso']> {
  // The policy accepts `sso` exactly while the tenant holds the key and has an active connection.
  if (!methods.includes(SSO_METHOD)) return [];
  const tenant = await ownTenant(host);
  if (!tenant) return [];
  const connections = await activeConnections(getTenantDb(tenant.id));
  return connections.map(({ id, name, protocol }) => ({ id, name, protocol }));
}

/** The answer of the route for a request on `host`. */
export async function signinOptions(
  request: Request,
  host: HostInfo,
  auth: ClientAuth | undefined,
  deps: SigninDeps = signinDeps(auth),
): Promise<SigninOptions> {
  const deployed = deployedMethods(process.env, deps.builtMethods);
  const { policy } = await policyOf(host.tenant?.id ?? null, deps);
  let workspace: SigninOptions['workspace'] = null;
  let workspaceMethods: string[] | null = null;
  if (host.tenant) {
    workspace = { tenantId: host.tenant.id, host: host.hostname, name: host.tenant.name };
  } else {
    const named = await namedWorkspace(new URL(request.url).searchParams.get('workspace') ?? '');
    if (named) {
      workspace = named.workspace;
      const accepted = await handoffPolicyFor(workspace.tenantId, named.region, auth);
      workspaceMethods = accepted?.policy.methods ?? null;
    }
  }
  return {
    methods: policy.methods,
    workspaceMethods,
    secondFactor: policy.secondFactor,
    remember: policy.rememberIdleSeconds !== null,
    authenticator: deployed.includes('totp'),
    platformUrl: platformOrigin(),
    platformDomain: platformAppHost('localhost'),
    workspace,
    session: await sessionState(request, host, auth),
    sso: await ssoOptions(host, policy.methods),
  };
}

export const signinOptionsRoute: RouteModule = {
  name: 'signin-options',
  stage: 'host',
  mount(app, deps) {
    const auth = deps?.auth;
    app.get(SIGNIN_OPTIONS_PATH, async (c) => {
      const options = await signinOptions(c.req.raw, c.get('host'), auth);
      return c.json(options, 200, { 'cache-control': 'no-store' });
    });
  },
};
