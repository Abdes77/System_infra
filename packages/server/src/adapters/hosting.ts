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
// Regions (docs/design/part-31.md 2.17): every region with a deployment of its own has its own
// projects, HOSTING_PROJECT_ID_<REGION>, HOSTING_PORTAL_PROJECT_ID_<REGION> and
// HOSTING_SITE_PROJECT_ID_<REGION>; `hostingFor` reaches them. The names without a region stand for
// this deployment's region (`appRegion`) only, never for another one: a region without its own id,
// or with the id of one of this deployment's own projects, is unavailable there, as above.
// `addDomain`, `checkDomain`, `removeDomain` and `hostingAvailable` mean this deployment's region.
// A request to the provider ends after 10 s.
//
// `checkDomain` says which DNS record the tenant must create and whether the domain verifies
// now; the caller activates the domain in `platform.tenant_domains` (or `portal_domains`) only
// when it does.
import { appRegion } from '@erp/db';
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
 * The project of a region cannot be used with these settings (no project id for it, see
 * `ProjectHosting.available`): nothing was asked.
 */
export class HostingUnavailableError extends Error {
  constructor(
    readonly project: HostingProject,
    readonly region: string = appRegion(),
  ) {
    super(`hosting: the ${project} project of region ${region} is not configured`);
    this.name = 'HostingUnavailableError';
  }
}

/** The variable that holds the id of each project; with `_<REGION>` behind it, the region's own. */
const PROJECT_ID_VARIABLE = {
  client: 'HOSTING_PROJECT_ID',
  portal: 'HOSTING_PORTAL_PROJECT_ID',
  site: 'HOSTING_SITE_PROJECT_ID',
} as const satisfies Record<HostingProject, string>;

/** The hosting project of one region, as `hostingFor` gives it. */
export interface ProjectHosting {
  /** Whether the project can be used; when not, every other call throws `HostingUnavailableError`. */
  available(): boolean;
  /** Registers the hostname with the project; returns the record to create. */
  add(hostname: string): Promise<DomainCheck>;
  /** The record to create and whether the domain verifies now. */
  check(hostname: string): Promise<DomainCheck>;
  /** Takes the hostname off the project; a hostname it does not hold is not an error. */
  remove(hostname: string): Promise<void>;
  /** Whether this project itself holds the name. */
  holds(hostname: string): Promise<boolean>;
}

/**
 * The id the variables give: the region's own variable; when that is empty and the region is this
 * deployment's, the variable without a region. Empty: none.
 */
function namedProjectId(region: string, project: HostingProject): string {
  const name = PROJECT_ID_VARIABLE[project];
  const own = (process.env[`${name}_${region.toUpperCase()}`] ?? '').trim();
  if (own !== '' || region !== appRegion()) return own;
  return (process.env[name] ?? '').trim();
}

/**
 * The project's id at the provider. Empty: none. An id given for another region that is one of this
 * deployment's own projects is a mistake in the settings and counts as none: that region's names
 * would land on, and be removed from, this region's project.
 */
function projectId(region: string, project: HostingProject): string {
  const id = namedProjectId(region, project);
  const here = appRegion();
  if (region === here) return id;
  const own: HostingProject[] = ['client', 'portal', 'site'];
  return own.some((one) => id === namedProjectId(here, one)) ? '' : id;
}

/**
 * This deployment's client project always can be used (without a token the mock answers); its
 * portal and its site project cannot without an id while production applies (`refusalApplies`: APP_ENV
 * or VERCEL_ENV is production) or HOSTING_API_TOKEN is set: their names are never added to another
 * project, nor to a mock in production. A project of another region needs its id as soon as
 * a token is set or production applies, and in production a token too: a mock there would report a
 * name as added to a project nothing asked.
 */
function projectAvailable(region: string, project: HostingProject): boolean {
  const here = region === appRegion();
  if (here && project === 'client') return true;
  const token = Boolean(process.env.HOSTING_API_TOKEN);
  if (projectId(region, project) === '') return !(refusalApplies() || token);
  return here || token || !refusalApplies();
}

/** Whether this deployment's own project can be used (`projectAvailable`). */
export function hostingAvailable(project: HostingProject = 'client'): boolean {
  return projectAvailable(appRegion(), project);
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
 * What the mock hosting has been given with `addDomain` and not yet `removeDomain`, per project of
 * a region. A name one of them holds is refused to all, itself included, as the provider answers 409.
 */
const added = new Map<string, Set<string>>();

function heldBy(project: HostingProject, region: string): Set<string> {
  const key = `${project}:${region}`;
  const names = added.get(key) ?? new Set<string>();
  added.set(key, names);
  return names;
}

/** Replaces the fixtures of the mock and forgets the domains it has been given (tests). */
export function setMockDomains(next: MockDomains): void {
  fixtures = next;
  added.clear();
}
/** The hostnames the mock hosting currently holds in the project of the region (tests). */
export function mockHostedDomains(
  project: HostingProject = 'client',
  region: string = appRegion(),
): string[] {
  return [...heldBy(project, region)].sort();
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
/** A request to the provider that has not answered by then has failed. */
const PROVIDER_TIMEOUT_MS = 10_000;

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
 * The provider's settings for the project of the region, or null when the mock answers (no token).
 * Throws `HostingUnavailableError` for a project that cannot be used (`projectAvailable`).
 */
function providerConfig(region: string, which: HostingProject): ProviderConfig | null {
  if (!projectAvailable(region, which)) throw new HostingUnavailableError(which, region);
  const token = process.env.HOSTING_API_TOKEN;
  if (!token) return null;
  const project = projectId(region, which);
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
  const signal = AbortSignal.timeout(PROVIDER_TIMEOUT_MS);
  const timedOut = () => new Error('hosting: the provider did not answer in time');
  try {
    const response = await fetch(url, {
      method,
      signal,
      headers: {
        authorization: `Bearer ${cfg.token}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    // A body cut off by the timeout is no empty answer.
    if (signal.aborted) throw timedOut();
    return { status: response.status, json };
  } catch (error) {
    throw signal.aborted ? timedOut() : error;
  }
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

/**
 * The hosting project of a serving region (`client` by default): the one implementation of every
 * call to the hosting. The settings are read at each call, not here.
 */
export function hostingFor(region: string, project: HostingProject = 'client'): ProjectHosting {
  return {
    available: () => projectAvailable(region, project),

    async add(hostname) {
      const cfg = providerConfig(region, project);
      if (!cfg) {
        const own = heldBy(project, region);
        const elsewhere = [...added.values()].some((set) => set !== own && set.has(hostname));
        // A name this very project holds too: the provider's documentation has 409 for both.
        if (fixtures[hostname]?.taken === true || elsewhere || own.has(hostname)) {
          throw new HostingConflictError(hostname);
        }
        own.add(hostname);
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
    },

    async check(hostname) {
      const cfg = providerConfig(region, project);
      return cfg ? providerCheck(cfg, hostname) : mockCheck(hostname);
    },

    async remove(hostname) {
      const cfg = providerConfig(region, project);
      if (!cfg) {
        heldBy(project, region).delete(hostname);
        return;
      }
      const result = await call(cfg, 'DELETE', projectPath(cfg, hostname));
      if (result.status >= 400 && result.status !== 404) {
        throw new Error(`hosting: the provider answered ${result.status}`);
      }
    },

    async holds(hostname) {
      const cfg = providerConfig(region, project);
      if (!cfg) return heldBy(project, region).has(hostname);
      const result = await call(cfg, 'GET', projectPath(cfg, hostname));
      if (result.status === 200) return true;
      if (result.status === 404) return false;
      throw new Error(`hosting: the provider answered ${result.status}`);
    },
  };
}

/** Registers the hostname with this deployment's project; returns the record the tenant must create. */
export async function addDomain(
  hostname: string,
  project: HostingProject = 'client',
): Promise<DomainCheck> {
  return hostingFor(appRegion(), project).add(hostname);
}

/** The record to create and whether the domain verifies now. */
export async function checkDomain(
  hostname: string,
  project: HostingProject = 'client',
): Promise<DomainCheck> {
  return hostingFor(appRegion(), project).check(hostname);
}

/** Takes the hostname off this deployment's project; a hostname it does not hold is not an error. */
export async function removeDomain(
  hostname: string,
  project: HostingProject = 'client',
): Promise<void> {
  return hostingFor(appRegion(), project).remove(hostname);
}
