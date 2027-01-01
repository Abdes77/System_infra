// Host `neon`: every tenant database is a Neon project of its own, `erp-<id>`, with PostgreSQL 16
// in the region of `regions.ts`. The calls follow Neon's public API v2 (the OpenAPI file of
// `@neondatabase/api-client` 2.7.3) and go through the one client of `neon-api.ts`.
//
// A project costs money from the moment it is made, so there is never a second one for an id: the
// stored reference is used first, then a project of the exact name is adopted, and only a complete
// list without one leads to a `POST`, which is never repeated. Two runs at once with one id are
// kept apart by the caller's lock.
import type { Env } from '../env.ts';
import {
  checkDatabaseId,
  type HostAdapter,
  HostError,
  type HostOptions,
  LOOPBACK_HOSTS,
  type ProviderRef,
} from './index.ts';
import {
  NEON_ID,
  NeonApiError,
  type NeonClient,
  neonClient,
  neonEndpointHost,
  neonPages,
  neonUntil,
} from './neon-api.ts';
import { neonRegion } from './regions.ts';

const PG_VERSION = 16;
/** The names every project is made with, so a found project's are known. */
const DATABASE = 'erp';
const OWNER_ROLE = 'erp_owner';
/** 30 days: Neon's default is one day, docs/plan/COSTS.md counts on 30. */
const HISTORY_SECONDS = 2_592_000;
const SUSPEND_SECONDS = 300;
/** Never suspend; 0 would mean Neon's default. */
const NEVER = -1;
const POLL_MS = 1_000;
/** How Neon refuses what the plan does not allow. */
const PLAN_REFUSALS = [400, 403, 422];

interface NeonRef extends ProviderRef {
  projectId: string;
  branchId: string;
  endpointId: string;
  database: string;
  role: string;
}

interface Project {
  id: string;
  name: string;
  region_id?: unknown;
  pg_version?: unknown;
}

/** A project just made: its reference, and what only the creation's answer says. */
interface Made {
  ref: NeonRef;
  uri?: unknown;
  poolerHost?: unknown;
}

const failed = (sentence: string, status?: number): HostError =>
  new HostError('failed', sentence, { status });

const objectOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const isId = (value: unknown): value is string => typeof value === 'string' && NEON_ID.test(value);

function projectOf(value: unknown): Project {
  const project = objectOf(value);
  if (!isId(project.id) || typeof project.name !== 'string') {
    throw failed('Neon answered without a project');
  }
  return project as unknown as Project;
}

/** Whether the same read or delete can succeed a moment later: a locked project, or a fault. */
const isPassing = (error: unknown): error is HostError =>
  error instanceof HostError &&
  error.status !== undefined &&
  (error.status === 423 || error.status >= 500);

/** The shared client of the environment's key, with every error a `HostError`. */
function hostClient(env: Env, options: HostOptions): NeonClient {
  try {
    const client = neonClient({
      apiKey: env.NEON_API_KEY ?? '',
      apiUrl: env.NEON_API_URL,
      fetch: options.fetch,
    });
    return {
      local: client.local,
      call: async (method, path, what, body, accept) => {
        await options.beforeCall?.();
        try {
          return await client.call(method, path, what, body, accept);
        } catch (error) {
          const { status } = error as NeonApiError;
          throw failed(`Neon ${what}: ${status === undefined ? 'no' : 'no usable'} answer`, status);
        }
      },
    };
  } catch (error) {
    if (error instanceof NeonApiError) throw new HostError('config', error.message);
    throw error;
  }
}

/** The calls of one `create` or `remove`. */
function neonProjects(options: HostOptions) {
  const client = hostClient(options.env ?? process.env, options);
  const timeoutMs = options.readyTimeoutMs ?? 120_000;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  /**
   * Repeats a read or a delete until it answers a value, through `isPassing` errors. At its limit
   * it throws the last of those errors, else `failed` with `notDone`. Never used for a `POST`.
   */
  async function patiently<T>(notDone: string, step: () => Promise<T | undefined>): Promise<T> {
    let last: HostError | undefined;
    const limits = {
      timeoutMs,
      pollMs: POLL_MS,
      now: Date.now,
      sleep,
      onTimeout: () => last ?? failed(notDone),
    };
    return await neonUntil(notDone, limits, async () => {
      last = undefined;
      try {
        return await step();
      } catch (error) {
        if (!isPassing(error)) throw error;
        last = error;
        return undefined;
      }
    });
  }

  const get = async (path: string, what: string) =>
    objectOf((await client.call('GET', path, what)).json);

  return {
    local: client.local,

    /** The project of a stored id; null when Neon answers this key that there is none. */
    async byId(projectId: string): Promise<Project | null> {
      if (!isId(projectId)) {
        throw new HostError('mismatch', 'the stored reference of this id names no Neon project');
      }
      return await patiently('Neon get project: no answer', async () => {
        const path = `projects/${projectId}`;
        const answer = await client.call('GET', path, 'get project', undefined, [404]);
        return answer.status === 404 ? null : projectOf(objectOf(answer.json).project);
      });
    },

    /** The one project of exactly this name; null only when a complete list holds none. */
    async byName(name: string): Promise<Project | null> {
      const notDone = 'Neon list projects: the list stayed incomplete';
      const projects = await patiently(notDone, async () => {
        let unavailable = false;
        let cut = false;
        const items = await neonPages(
          client,
          'projects',
          { search: name, limit: '400' },
          'list projects',
          (json) => {
            const { projects, pagination, unavailable_project_ids: ids } = objectOf(json);
            if (!Array.isArray(projects)) throw failed('Neon list projects: no projects');
            if (listOf(ids).length > 0) unavailable = true;
            const { cursor } = objectOf(pagination);
            return {
              items: projects.map(projectOf),
              next: typeof cursor === 'string' ? cursor : undefined,
            };
          },
          () => {
            cut = true;
          },
        );
        if (unavailable) return undefined;
        if (cut) throw failed('Neon list projects: the list ended before its last page');
        return items;
      });
      const found = new Map(projects.filter((p) => p.name === name).map((p) => [p.id, p]));
      if (found.size > 1) {
        throw new HostError('mismatch', `Neon has more than one project named ${name}`);
      }
      return [...found.values()][0] ?? null;
    },

    async make(name: string, regionId: string, suspendSeconds: number): Promise<Made> {
      const { status, json } = await client.call(
        'POST',
        'projects',
        'create project',
        {
          project: {
            name,
            region_id: regionId,
            pg_version: PG_VERSION,
            history_retention_seconds: options.historySeconds ?? HISTORY_SECONDS,
            default_endpoint_settings: { suspend_timeout_seconds: suspendSeconds },
            branch: { database_name: DATABASE, role_name: OWNER_ROLE },
            store_passwords: true,
          },
        },
        PLAN_REFUSALS,
      );
      if (PLAN_REFUSALS.includes(status)) {
        throw failed(
          "Neon refused the project: check the plan's restore history (30 days needed) and project limit",
          status,
        );
      }
      const answer = objectOf(json);
      const connection = objectOf(listOf(answer.connection_uris)[0]);
      return {
        ref: {
          projectId: projectOf(answer.project).id,
          ...readWriteEndpoint(answer.endpoints),
          database: DATABASE,
          role: OWNER_ROLE,
        },
        uri: connection.connection_uri,
        poolerHost: objectOf(connection.connection_parameters).pooler_host,
      };
    },

    /** The reference of a project that exists, completed from what is stored. */
    async refOf(projectId: string, stored: ProviderRef): Promise<NeonRef> {
      const { branchId, endpointId, database = DATABASE, role = OWNER_ROLE } = stored;
      const ids =
        isId(branchId) && isId(endpointId)
          ? { branchId, endpointId }
          : await patiently('Neon list endpoints: no answer', async () =>
              readWriteEndpoint(
                (await get(`projects/${projectId}/endpoints`, 'list endpoints')).endpoints,
              ),
            );
      return { projectId, ...ids, database, role };
    },

    async waitReady({ projectId, branchId, endpointId }: NeonRef): Promise<void> {
      const seconds = Math.round(timeoutMs / 1000);
      await patiently(`the Neon project was not ready within ${seconds} s`, async () => {
        const branch = await get(`projects/${projectId}/branches/${branchId}`, 'get branch');
        if (objectOf(branch.branch).current_state !== 'ready') return undefined;
        const compute = await get(`projects/${projectId}/endpoints/${endpointId}`, 'get endpoint');
        const state = objectOf(compute.endpoint).current_state;
        return state === 'active' || state === 'idle' ? true : undefined;
      });
    },

    async connectionUri({ projectId, database, role }: NeonRef): Promise<unknown> {
      const query = new URLSearchParams({
        database_name: database,
        role_name: role,
        pooled: 'false',
      });
      return await patiently('Neon get connection URI: no answer', async () => {
        const path = `projects/${projectId}/connection_uri?${query}`;
        return (await get(path, 'get connection URI')).uri ?? null;
      });
    },

    async remove(projectId: string): Promise<void> {
      await patiently('Neon delete project: no answer', async () => {
        await client.call('DELETE', `projects/${projectId}`, 'delete project', undefined, [404]);
        return true;
      });
    },
  };
}

/** The ids of the one endpoint that writes; restores and exports add read-only ones. */
function readWriteEndpoint(endpoints: unknown): { branchId: string; endpointId: string } {
  const [endpoint, second] = listOf(endpoints)
    .map(objectOf)
    .filter((e) => e.type === 'read_write');
  if (second) {
    throw new HostError('mismatch', 'the Neon project has more than one read-write endpoint');
  }
  if (!isId(endpoint?.id) || !isId(endpoint.branch_id)) {
    throw failed('Neon answered no read-write endpoint of the project');
  }
  return { branchId: endpoint.branch_id, endpointId: endpoint.id };
}

function checkName(project: Project, name: string): void {
  if (project.name !== name) {
    throw new HostError('mismatch', `the stored project is not named ${name}`);
  }
}

/** The owner's URL from Neon's answer, rebuilt from its checked parts. */
function ownerUrlOf(uri: unknown, local: boolean): { host: string; ownerUrl: string } {
  let url: URL;
  try {
    url = new URL(String(uri));
  } catch {
    throw failed('Neon answered no usable connection URI');
  }
  const host = neonEndpointHost(url.hostname, local);
  if (!host) throw failed('Neon answered a database host that is not a Neon host');
  if (host.includes('-pooler')) throw failed('Neon answered a pooler as the direct host');
  const postgres = url.protocol === 'postgres:' || url.protocol === 'postgresql:';
  if (!postgres || !url.username || !url.password || url.pathname.length < 2) {
    throw failed('Neon answered no usable connection URI');
  }
  url.hostname = host;
  // Without a port the driver would take PGPORT.
  if (!url.port) url.port = '5432';
  // The driver sends a parameter it does not know to the server, as a setting.
  const kept = new URLSearchParams();
  // Neon's certificates are publicly signed; with `require` the driver accepts any certificate.
  const sslmode = LOOPBACK_HOSTS.has(host) ? url.searchParams.get('sslmode') : 'verify-full';
  if (sslmode) kept.set('sslmode', sslmode);
  const binding = url.searchParams.get('channel_binding');
  if (binding) kept.set('channel_binding', binding);
  url.search = kept.toString();
  url.hash = '';
  return { host, ownerUrl: url.href };
}

/** The pooler Neon named, else the direct host with `-pooler` after its first label. */
function poolerHostOf(given: unknown, directHost: string, local: boolean): string {
  if (given === undefined) {
    return LOOPBACK_HOSTS.has(directHost) ? directHost : directHost.replace('.', '-pooler.');
  }
  const host = neonEndpointHost(given, local);
  if (!host) throw failed('Neon answered a pooler host that is not a Neon host');
  return host;
}

/** The project of the stored reference, else the one of the exact name; null when there is none. */
async function existing(
  neon: ReturnType<typeof neonProjects>,
  id: string,
  { projectId }: ProviderRef,
): Promise<Project | null> {
  const name = `erp-${id}`;
  const project = projectId === undefined ? await neon.byName(name) : await neon.byId(projectId);
  if (project) checkName(project, name);
  return project;
}

export function neonHost(options: HostOptions): HostAdapter {
  return {
    host: 'neon',
    checkRegion(region) {
      neonRegion(region);
    },
    async create({ id, kind, region, providerRef, saveRef }) {
      checkDatabaseId(id);
      const regionId = neonRegion(region);
      const name = `erp-${id}`;
      const neon = neonProjects(options);

      const stored = providerRef.projectId;
      const project = stored === undefined ? await neon.byName(name) : await neon.byId(stored);
      let made: Made;
      if (project) {
        checkName(project, name);
        if (project.region_id !== regionId || project.pg_version !== PG_VERSION) {
          throw new HostError(
            'mismatch',
            `the Neon project of this id is not PostgreSQL ${PG_VERSION} in ${regionId}`,
          );
        }
        // The ids of an earlier project say nothing about one found by its name.
        const known = stored === undefined ? {} : providerRef;
        made = { ref: await neon.refOf(project.id, known) };
      } else if (stored !== undefined) {
        throw failed('the stored project is gone', 404);
      } else {
        made = await neon.make(name, regionId, kind === 'shared' ? NEVER : SUSPEND_SECONDS);
      }

      await saveRef(made.ref);
      await neon.waitReady(made.ref);
      const uri = made.uri ?? (await neon.connectionUri(made.ref));
      const { host, ownerUrl } = ownerUrlOf(uri, neon.local);
      const poolerHost = poolerHostOf(made.poolerHost, host, neon.local);
      return { ownerUrl, poolerHost, providerRef: made.ref };
    },
    async find({ id, providerRef }) {
      checkDatabaseId(id);
      const neon = neonProjects(options);
      const project = await existing(neon, id, providerRef);
      if (!project) return null;
      const ref = await neon.refOf(project.id, providerRef.projectId ? providerRef : {});
      await neon.waitReady(ref);
      const { ownerUrl } = ownerUrlOf(await neon.connectionUri(ref), neon.local);
      return { ownerUrl, providerRef: ref };
    },
    async remove({ id, providerRef, beforeDelete }) {
      checkDatabaseId(id);
      const neon = neonProjects(options);
      const project = await existing(neon, id, providerRef);
      if (!project) return;
      await beforeDelete?.(project.id);
      await neon.remove(project.id);
    },
  };
}
