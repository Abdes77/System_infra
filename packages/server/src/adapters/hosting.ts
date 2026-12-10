// Hosting adapter (SPEC R61): the domains of the hosted client project. With HOSTING_API_TOKEN
// set the calls go to the hosting provider's API (Vercel project domains; HOSTING_PROJECT_ID
// names the project, HOSTING_TEAM_ID the team when there is one). Without a token a mock answers
// from fixtures, so tests and a local run need no account. Certificates are the host's business.
//
// `checkDomain` says which DNS record the tenant must create and whether the domain verifies
// now; the caller activates the domain in `platform.tenant_domains` only when it does.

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
/** What the mock hosting has been given with `addDomain` and not yet `removeDomain`. */
const added = new Set<string>();

/** Replaces the fixtures of the mock and forgets the domains it has been given (tests). */
export function setMockDomains(next: MockDomains): void {
  fixtures = next;
  added.clear();
}
/** The hostnames the mock hosting currently holds (tests). */
export function mockHostedDomains(): string[] {
  return [...added].sort();
}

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

function providerConfig(): ProviderConfig | null {
  const token = process.env.HOSTING_API_TOKEN;
  if (!token) return null;
  const project = process.env.HOSTING_PROJECT_ID;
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
export async function addDomain(hostname: string): Promise<DomainCheck> {
  const cfg = providerConfig();
  if (!cfg) {
    if (fixtures[hostname]?.taken === true) throw new HostingConflictError(hostname);
    added.add(hostname);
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
export async function checkDomain(hostname: string): Promise<DomainCheck> {
  const cfg = providerConfig();
  return cfg ? providerCheck(cfg, hostname) : mockCheck(hostname);
}

/** Takes the hostname off the hosting project; a hostname it does not hold is not an error. */
export async function removeDomain(hostname: string): Promise<void> {
  const cfg = providerConfig();
  if (!cfg) {
    added.delete(hostname);
    return;
  }
  const result = await call(cfg, 'DELETE', projectPath(cfg, hostname));
  if (result.status >= 400 && result.status !== 404) {
    throw new Error(`hosting: the provider answered ${result.status}`);
  }
}
