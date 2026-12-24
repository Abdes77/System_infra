// Hosting adapter (SPEC R61): the domains of the hosted projects. With HOSTING_API_TOKEN set the
// calls go to the hosting provider's API (Vercel project domains; HOSTING_TEAM_ID names the team
// when there is one). Without a token a mock answers from fixtures, so tests and a local run need
// no account. Certificates are the host's business.
//
// Three projects (docs/design/part-20.md 2.23, part-45.md): `client`, the workspaces' own names
// (HOSTING_PROJECT_ID), `portal`, the portals' own names (HOSTING_PORTAL_PROJECT_ID), and `site`,
// the websites' own names (HOSTING_SITE_PROJECT_ID). Each project has its own id, never another's
// in its place. Every call takes the project, `client` by default. The portal and the site project
// are unavailable while their id is unset and either production applies (`refusalApplies`) or
// HOSTING_API_TOKEN is set: every call for it then throws `HostingUnavailableError`, never an
// answer such as "not verified" (`hostingAvailable`).
//
// `checkDomain` says which DNS record the tenant must create and whether the domain verifies
// now; the caller activates the domain in `platform.tenant_domains` (or `portal_domains`) only
// when it does.
import { refusalApplies } from '../domain.ts';

/** The hosting project a name is added to: the workspaces', the portals' or the websites'. */
export type HostingProject = 'client' | 'portal' | 'site';

export interface DnsRecord {
  type: 'CNAME' | 'A' | 'TXT';
  /** The name the record is created at. */
  name: string;
  value: string;
}

export interface DomainCheck {
  record: DnsRecord;
  verified: boolean;
}

/**
 * The hosting already holds the hostname (another project, or a name of the platform itself on
 * this project): it is not given to a tenant.
 */
export class HostingConflictError extends Error {
  constructor(readonly hostname: string) {
    super('hosting: the hostname is already in use');
    this.name = 'HostingConflictError';
  }
}

/**
 * The project cannot be used with these settings (the portal or site project without its id, see
 * `hostingAvailable`): nothing was asked.
 */
export class HostingUnavailableError extends Error {
  constructor(readonly project: HostingProject) {
    super(`hosting: the ${project} project is not configured`);
    this.name = 'HostingUnavailableError';
  }
}

/** The variable that holds the id of a project other than the client's. */
const PROJECT_ID_VARIABLE = {
  portal: 'HOSTING_PORTAL_PROJECT_ID',
  site: 'HOSTING_SITE_PROJECT_ID',
} as const;

const ownProjectId = (project: 'portal' | 'site'): string =>
  (process.env[PROJECT_ID_VARIABLE[project]] ?? '').trim();

/**
 * Whether the project can be used. The client project always can (without a token the mock
 * answers). The portal and the site project cannot while their own id is unset and either
 * production applies (`refusalApplies`: APP_ENV or VERCEL_ENV is production) or HOSTING_API_TOKEN
 * is set: their names are never added to another project, nor to a mock in production.
 */
export function hostingAvailable(project: HostingProject = 'client'): boolean {
  if (project === 'client') return true;
  if (ownProjectId(project) !== '') return true;
  return !(refusalApplies() || Boolean(process.env.HOSTING_API_TOKEN));
}

// ---------- mock ----------

/**
 * One scripted domain: whether its DNS verifies, optionally the record it asks for, and whether
 * the hosting already holds it elsewhere (`addDomain` then throws `HostingConflictError`).
 */
export interface MockDomain {
  verified: boolean;
  record?: DnsRecord;
  taken?: boolean;
}
/**
 * The fixtures of the mock: by hostname. A hostname without one does not verify, unless it is
 * in HOSTING_MOCK_VERIFIED (comma-separated; a local run).
 */
export type MockDomains = Readonly<Record<string, MockDomain>>;

const MOCK_TARGET = 'cname.mock-hosting.test';

let fixtures: MockDomains = {};
/**
 * What the mock hosting has been given with `addDomain` and not yet `removeDomain`, per project. A
 * name one project holds is refused to every other, as the provider answers 409.
 */
const added: Record<HostingProject, Set<string>> = {
  client: new Set(),
  portal: new Set(),
  site: new Set(),
};

/** Replaces the fixtures of the mock and forgets the domains it has been given (tests). */
export function setMockDomains(next: MockDomains): void {
  fixtures = next;
  for (const names of Object.values(added)) names.clear();
}
/** The hostnames the mock hosting currently holds in the project (tests). */
export function mockHostedDomains(project: HostingProject = 'client'): string[] {
  return [...added[project]].sort();
}

const heldElsewhere = (hostname: string, project: HostingProject): boolean =>
  Object.entries(added).some(([other, names]) => other !== project && names.has(hostname));

function mockCheck(hostname: string): DomainCheck {
  const fixture = fixtures[hostname];
  const record = fixture?.record ?? { type: 'CNAME', name: hostname, value: MOCK_TARGET };
  const listed = (process.env.HOSTING_MOCK_VERIFIED ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase());
  return { record, verified: fixture?.verified === true || listed.includes(hostname) };
}

// ---------- the provider's API ----------

const API = 'https://api.vercel.com';
const DEFAULT_CNAME_TARGET = 'cname.vercel-dns.com';

interface ProviderConfig {
  token: string;
  project: string;
  team: string | undefined;
  cnameTarget: string;
  /** `HOSTING_CNAME_TARGET` is set: tenants are shown it, never the provider's recommendation. */
  pinnedTarget: boolean;
}

/** The reason `/api/health` gives while the hosting settings are unfit (`hostingSettingsProblem`). */
export const HOSTING_CNAME_MISSING = 'hosting-cname-missing';

/**
 * Why the hosting settings are unfit for production, or null: with `HOSTING_API_TOKEN` set and
 * `APP_ENV` `production` (case and spaces do not count), `HOSTING_CNAME_TARGET` must be set.
 * Outside production the default `cname.vercel-dns.com` stands in.
 */
export function hostingSettingsProblem(): string | null {
  if ((process.env.APP_ENV ?? '').trim().toLowerCase() !== 'production') return null;
  if (!process.env.HOSTING_API_TOKEN) return null;
  if ((process.env.HOSTING_CNAME_TARGET ?? '').trim() === '') {
    return 'HOSTING_CNAME_TARGET is not set';
  }
  return null;
}

/**
 * The provider's settings for the project, or null when the mock answers (no token). Throws
 * `HostingUnavailableError` for a project that cannot be used (`hostingAvailable`).
 */
function providerConfig(which: HostingProject): ProviderConfig | null {
  if (!hostingAvailable(which)) throw new HostingUnavailableError(which);
  const token = process.env.HOSTING_API_TOKEN;
  if (!token) return null;
  const project = which === 'client' ? process.env.HOSTING_PROJECT_ID : ownProjectId(which);
  if (!project) throw new Error('hosting: HOSTING_PROJECT_ID is required with HOSTING_API_TOKEN');
  const pinned = (process.env.HOSTING_CNAME_TARGET ?? '').trim().replace(/\.$/, '');
  return {
    token,
    project,
    team: process.env.HOSTING_TEAM_ID || undefined,
    cnameTarget: pinned || DEFAULT_CNAME_TARGET,
    pinnedTarget: pinned !== '',
  };
}

async function call(
  cfg: ProviderConfig,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const url = new URL(path, API);
  if (cfg.team) url.searchParams.set('teamId', cfg.team);
  const response = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${cfg.token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: response.status, json };
}

const projectPath = (cfg: ProviderConfig, hostname: string, version = 'v9'): string =>
  `/${version}/projects/${encodeURIComponent(cfg.project)}/domains/${encodeURIComponent(hostname)}`;

/** The record to create and whether the domain verifies, from the provider's two answers. */
async function providerCheck(cfg: ProviderConfig, hostname: string): Promise<DomainCheck> {
  const domain = await call(cfg, 'GET', projectPath(cfg, hostname));
  if (domain.status === 404) {
    return {
      verified: false,
      record: { type: 'CNAME', name: hostname, value: cfg.cnameTarget },
    };
  }
  if (domain.status >= 400) throw new Error(`hosting: the provider answered ${domain.status}`);
  let ownership = domain.json.verified === true;
  if (!ownership) {
    // Ask the provider to look at DNS again before reporting "not verified".
    const again = await call(cfg, 'POST', `${projectPath(cfg, hostname)}/verify`);
    ownership = again.status < 400 && again.json.verified === true;
  }
  const proof = (
    domain.json.verification as { type?: string; domain?: string; value?: string }[]
  )?.find?.((v) => v.type === 'TXT' && v.domain && v.value);
  if (!ownership && proof?.domain && proof.value) {
    return { verified: false, record: { type: 'TXT', name: proof.domain, value: proof.value } };
  }
  const config = await call(cfg, 'GET', `/v6/domains/${encodeURIComponent(hostname)}/config`);
  if (config.status >= 400) throw new Error(`hosting: the provider answered ${config.status}`);
  const recommended = (config.json.recommendedCNAME as { value?: string }[] | undefined)?.[0]
    ?.value;
  // The configured target wins over the provider's recommendation, which is only the fallback.
  const target = cfg.pinnedTarget
    ? cfg.cnameTarget
    : (recommended ?? cfg.cnameTarget).replace(/\.$/, '');
  return {
    verified: ownership && config.json.misconfigured === false,
    record: { type: 'CNAME', name: hostname, value: target },
  };
}

// ---------- the adapter ----------

/** Registers the hostname with the hosting project; returns the record the tenant must create. */
export async function addDomain(
  hostname: string,
  project: HostingProject = 'client',
): Promise<DomainCheck> {
  const cfg = providerConfig(project);
  if (!cfg) {
    if (fixtures[hostname]?.taken === true || heldElsewhere(hostname, project)) {
      throw new HostingConflictError(hostname);
    }
    added[project].add(hostname);
    return mockCheck(hostname);
  }
  const result = await call(
    cfg,
    'POST',
    `/v10/projects/${encodeURIComponent(cfg.project)}/domains`,
    { name: hostname },
  );
  // 409: the provider already has the name (another project, or a name the platform itself
  // serves from this project). Taking it as success would let a tenant claim and later remove it.
  if (result.status === 409) throw new HostingConflictError(hostname);
  if (result.status >= 400) throw new Error(`hosting: the provider answered ${result.status}`);
  return providerCheck(cfg, hostname);
}

/** The record to create and whether the domain verifies now. */
export async function checkDomain(
  hostname: string,
  project: HostingProject = 'client',
): Promise<DomainCheck> {
  const cfg = providerConfig(project);
  return cfg ? providerCheck(cfg, hostname) : mockCheck(hostname);
}

/** Takes the hostname off the hosting project; a hostname it does not hold is not an error. */
export async function removeDomain(
  hostname: string,
  project: HostingProject = 'client',
): Promise<void> {
  const cfg = providerConfig(project);
  if (!cfg) {
    added[project].delete(hostname);
    return;
  }
  const result = await call(cfg, 'DELETE', projectPath(cfg, hostname));
  if (result.status >= 400 && result.status !== 404) {
    throw new Error(`hosting: the provider answered ${result.status}`);
  }
}
