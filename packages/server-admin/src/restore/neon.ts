// The Neon restore source (docs/design/part-38.md §2.3 `neon`, §8; TRST1S04): a restore reads a
// branch of the Neon project made at the restore point. Per Neon project one branch
// `erp-restore-<run id>` at `parent_timestamp = at` with one read-only endpoint (and an expiry 24
// hours ahead), waited for until ready; every database of the project answers the override
// `{ host: <endpoint host> }` (database names and roles are those of the parent). `close` and
// `sweep` delete the branches; `sweep` touches `erp-restore-*` branches only.
//
// The calls follow Neon's public API v2 (the OpenAPI description published in
// `@neondatabase/api-client` 2.7.3, read to confirm the paths and fields; not a dependency).
// The key goes only in the `Authorization` header, only to the host of `apiUrl`; redirects are
// refused. Errors carry a code and the HTTP status at most: never the key, a URL or a body.
// The ref holds project, branch and endpoint ids only, never a host or a URL.
//
// Exports (docs/design/part-11.md 2.13; T11FS08) use the same source with `branchPrefix`
// `erp-export-`: their `open`, `close` and `sweep` touch `erp-export-*` branches only, an `open`
// without `at` makes the branch from the head, and an `open` with `readyWithinMs` keeps a branch
// that is not ready within that time and throws `RestoreSourceNotReadyError` (with the ids made
// so far), so the next slice waits again. A loopback `http` API (a local stand-in,
// `tools/neon-mock`) outside production may answer an endpoint host equal to the host of the
// configured admin database URL (the snapshot host rule's own configured host); any other host
// that is not Neon's is refused.
import { registerSnapshotHostSuffix, type SnapshotOverride, snapshotPlatformDb } from '@erp/db';
import {
  PLATFORM_DATABASE,
  type RestoreSource,
  RestoreSourceError,
  RestoreSourceNotReadyError,
  type RestoreSourceRef,
} from './source.ts';

/** Neon's API (design 2.3): the default of `NEON_API_URL`. */
export const NEON_API_URL = 'https://console.neon.tech/api/v2';

/** The suffix every Neon endpoint host ends with; registered for the snapshot host rule. */
export const NEON_HOST_SUFFIX = '.neon.tech';

/** The name prefix of every branch a restore makes; `sweep` deletes nothing else. */
export const NEON_BRANCH_PREFIX = 'erp-restore-';

/** What a `branchPrefix` may be: lower-case letters, digits and `-`, ending with `-`. */
const BRANCH_PREFIX = /^[a-z][a-z0-9-]{0,30}-$/;

/** Whether the process runs in production: a loopback stand-in host is then refused. */
const inProduction = (): boolean =>
  ['NODE_ENV', 'APP_ENV', 'VERCEL_ENV'].some(
    (name) => (process.env[name] ?? '').trim().toLowerCase() === 'production',
  );

/**
 * Whether `host` is the host of the configured admin database URL, by the snapshot host rule of
 * `@erp/db` (which composes the URL; no URL is read here). Only asked for a host that is not
 * Neon's, behind a loopback stand-in outside production; no connection is made.
 */
function configuredAdminHost(host: string): boolean {
  try {
    snapshotPlatformDb({ host });
    return true;
  } catch {
    // A refused host (`SnapshotError`) or no configured URL: not the configured host.
    return false;
  }
}

/** How long a branch lives at most when Neon accepts an expiry (design 2.3). */
const EXPIRY_MS = 24 * 60 * 60 * 1000;
/** Neon's id pattern (projects, branches, endpoints). */
const NEON_ID = /^[a-z0-9-]{1,60}$/;
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATABASE_ID = /^[a-z0-9_]{1,63}$/;
const HOST_NAME =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;
/** HTTP 423: Neon refuses a change while another operation of the project runs. */
const LOCKED = 423;

export interface NeonSourceOptions {
  /** Neon's API, `https://console.neon.tech/api/v2` by default. */
  apiUrl?: string;
  /** The platform's Neon API key (a secret). */
  apiKey: string;
  /** The Neon project of a database id (`platform`, `main`, another tenant database), if any. */
  projectIdFor: (databaseId: string) => string | undefined;
  /** Every project `sweep` and `window` look at; by default the platform's. */
  projectIds?: () => readonly string[];
  /** Injected for tests; `globalThis.fetch` by default. */
  fetch?: typeof fetch;
  /** How long `open` waits for a branch and its endpoint to be ready (default 120 s). */
  readyTimeoutMs?: number;
  /** Pause between two readiness polls (default 1 s). */
  pollMs?: number;
  /** How long one call to Neon may take, answer included (default 30 s). */
  callTimeoutMs?: number;
  /** Injected for tests. */
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  /**
   * The name prefix of the branches this source makes, closes and sweeps (default
   * `erp-restore-`; an export's is `erp-export-`).
   */
  branchPrefix?: string;
}

interface NeonBranch {
  id: string;
  name: string;
  current_state?: string;
  created_at?: string;
  default?: boolean;
  protected?: boolean;
}

interface NeonEndpoint {
  id: string;
  host?: string;
  type?: string;
  current_state?: string;
}

const failed = (what: string, status?: number): RestoreSourceError =>
  new RestoreSourceError(
    'source_failed',
    status === undefined ? `Neon ${what}: no answer` : `Neon ${what}: HTTP ${status}`,
  );

const unavailable = (why: string): RestoreSourceError =>
  new RestoreSourceError('source_unavailable', why);

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

function asBranch(x: unknown, what: string): NeonBranch {
  if (
    !isObject(x) ||
    typeof x.id !== 'string' ||
    !NEON_ID.test(x.id) ||
    typeof x.name !== 'string'
  ) {
    throw new RestoreSourceError('source_failed', `Neon ${what}: no branch in the answer`);
  }
  return x as unknown as NeonBranch;
}

function asEndpoint(x: unknown, what: string): NeonEndpoint {
  if (!isObject(x) || typeof x.id !== 'string' || !NEON_ID.test(x.id)) {
    throw new RestoreSourceError('source_failed', `Neon ${what}: no endpoint in the answer`);
  }
  return x as unknown as NeonEndpoint;
}

/**
 * The endpoint's host when it is a Neon endpoint host, or, behind a loopback stand-in
 * (`standIn`) outside production, the host of the configured admin database URL; otherwise the
 * answer is refused.
 */
function neonHost(endpoint: NeonEndpoint, what: string, standIn = false): string {
  const host = typeof endpoint.host === 'string' ? endpoint.host.toLowerCase() : '';
  const neon =
    HOST_NAME.test(host) && host.endsWith(NEON_HOST_SUFFIX) && host !== NEON_HOST_SUFFIX.slice(1);
  const local =
    !neon && standIn && HOST_NAME.test(host) && !inProduction() && configuredAdminHost(host);
  if (!neon && !local) {
    throw new RestoreSourceError(
      'source_failed',
      `Neon ${what}: the endpoint host is not a Neon host`,
    );
  }
  return host;
}

/** Whether the checked API base is a loopback `http` stand-in. */
const isStandIn = (base: URL): boolean =>
  base.protocol === 'http:' && (base.hostname === 'localhost' || base.hostname === '127.0.0.1');

/** The checked API base: https (http only on the loopback host, a local stand-in), no credentials. */
function apiBase(apiUrl: string): URL {
  let u: URL;
  try {
    u = new URL(apiUrl);
  } catch {
    throw unavailable('NEON_API_URL is not a URL');
  }
  const loopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.username || u.password || u.search || u.hash) {
    throw unavailable('NEON_API_URL holds credentials, a query or a fragment');
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && loopback)) {
    throw unavailable('NEON_API_URL is not an https URL');
  }
  if (!u.pathname.endsWith('/')) u.pathname = `${u.pathname}/`;
  return u;
}

/** The Neon source: a restore source that can also remove a run's branches without their ref. */
export interface NeonSource extends RestoreSource {
  /**
   * Deletes the branches an `open` of this run made, found by their name in every project of
   * `projectIds`: for a caller whose `open` never answered (its process ended, or the call that
   * made the branch timed out), so that no ref names them. None found is done.
   */
  closeRun(runId: string): Promise<void>;
}

/** A source over Neon branches. Creating it registers Neon's endpoint host suffix. */
export function neonSource(options: NeonSourceOptions): NeonSource {
  const apiKey = options.apiKey.trim();
  if (!apiKey) throw unavailable('NEON_API_KEY is not set');
  const base = apiBase(options.apiUrl?.trim() || NEON_API_URL);
  const fetchFn = options.fetch ?? globalThis.fetch;
  const readyTimeoutMs = options.readyTimeoutMs ?? 120_000;
  const pollMs = options.pollMs ?? 1_000;
  const callTimeoutMs = options.callTimeoutMs ?? 30_000;
  const now = options.now ?? (() => new Date());
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const prefix = options.branchPrefix ?? NEON_BRANCH_PREFIX;
  if (!BRANCH_PREFIX.test(prefix)) throw unavailable('the branch prefix is not a name prefix');
  const standIn = isStandIn(base);
  const hostOf = (endpoint: NeonEndpoint, what: string): string =>
    neonHost(endpoint, what, standIn);
  registerSnapshotHostSuffix(NEON_HOST_SUFFIX);

  const projectOf = (databaseId: string): string => {
    const id = options.projectIdFor(databaseId)?.trim();
    if (!id) throw unavailable(`no Neon project is configured for the database ${databaseId}`);
    if (!NEON_ID.test(id)) throw unavailable(`the Neon project id of ${databaseId} is not an id`);
    return id;
  };

  const allProjects = (): string[] => {
    const listed = options.projectIds ? options.projectIds() : [projectOf(PLATFORM_DATABASE)];
    return [...new Set(listed.map((p) => p.trim()).filter((p) => NEON_ID.test(p)))];
  };

  /** One call to Neon. `path` is relative to the API base and built from checked ids only. */
  async function call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    what: string,
    body?: unknown,
    accept: readonly number[] = [],
  ): Promise<{ status: number; json: unknown }> {
    const url = new URL(path, base);
    // The key never leaves for another host than the configured API's.
    if (url.origin !== base.origin) throw failed(what);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    // Every call is bounded, answer included: a hung connection ends as `source_failed`.
    const signal = AbortSignal.timeout(callTimeoutMs);
    let response: Response;
    try {
      response = await fetchFn(url.toString(), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal,
      });
    } catch {
      throw failed(what);
    }
    if (!response.ok && !accept.includes(response.status)) {
      await response.body?.cancel().catch(() => undefined);
      throw failed(what, response.status);
    }
    let json: unknown = null;
    if (response.ok && response.status !== 204) {
      try {
        json = await response.json();
      } catch {
        throw new RestoreSourceError(
          'source_failed',
          `Neon ${what}: HTTP ${response.status}, no JSON`,
        );
      }
    } else {
      await response.body?.cancel().catch(() => undefined);
    }
    return { status: response.status, json };
  }

  const p = (projectId: string): string => `projects/${encodeURIComponent(projectId)}`;

  /** The branches of a project whose name starts with the source's prefix (every page). */
  async function restoreBranches(projectId: string, search: string): Promise<NeonBranch[]> {
    const out: NeonBranch[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 100; page++) {
      const q = new URLSearchParams({ search, limit: '100' });
      if (cursor) q.set('cursor', cursor);
      const { json } = await call('GET', `${p(projectId)}/branches?${q}`, 'list branches');
      const list = isObject(json) && Array.isArray(json.branches) ? json.branches : null;
      if (!list) throw new RestoreSourceError('source_failed', 'Neon list branches: no branches');
      for (const b of list) {
        const branch = asBranch(b, 'list branches');
        if (branch.name.startsWith(prefix)) out.push(branch);
      }
      const next =
        isObject(json) && isObject(json.pagination) && typeof json.pagination.next === 'string'
          ? json.pagination.next
          : '';
      if (!next || list.length === 0 || next === cursor) break;
      cursor = next;
    }
    return out;
  }

  async function getEndpoint(projectId: string, endpointId: string): Promise<NeonEndpoint> {
    const { json } = await call(
      'GET',
      `${p(projectId)}/endpoints/${encodeURIComponent(endpointId)}`,
      'get endpoint',
    );
    return asEndpoint(isObject(json) ? json.endpoint : null, 'get endpoint');
  }

  /** The branch `name` of the project with a read-only endpoint, made when missing. */
  async function branchOf(
    projectId: string,
    name: string,
    at: Date | undefined,
  ): Promise<{ branch: NeonBranch; endpoint: NeonEndpoint; created: boolean }> {
    const existing = (await restoreBranches(projectId, name)).find((b) => b.name === name);
    if (existing) {
      const { json } = await call(
        'GET',
        `${p(projectId)}/branches/${encodeURIComponent(existing.id)}/endpoints`,
        'list endpoints',
      );
      const list = isObject(json) && Array.isArray(json.endpoints) ? json.endpoints : [];
      const found = list
        .map((e) => asEndpoint(e, 'list endpoints'))
        .find((e) => e.type === 'read_only');
      if (found) return { branch: existing, endpoint: found, created: false };
      const made = await call('POST', `${p(projectId)}/endpoints`, 'create endpoint', {
        endpoint: { branch_id: existing.id, type: 'read_only' },
      });
      const endpoint = asEndpoint(
        isObject(made.json) ? made.json.endpoint : null,
        'create endpoint',
      );
      return { branch: existing, endpoint, created: false };
    }
    const create = (withExpiry: boolean) =>
      call(
        'POST',
        `${p(projectId)}/branches`,
        'create branch',
        {
          branch: {
            name,
            // Without a moment the branch is made from the head of the parent.
            ...(at ? { parent_timestamp: at.toISOString() } : {}),
            ...(withExpiry
              ? {
                  expires_at: new Date(now().getTime() + EXPIRY_MS)
                    .toISOString()
                    .replace(/\.\d{3}Z$/, 'Z'),
                }
              : {}),
          },
          endpoints: [{ type: 'read_only' }],
        },
        withExpiry ? [400, 403, 422] : [],
      );
    // The expiry is in Neon's early access: a project without it refuses the field, and the
    // branch is made again without one (close and sweep still delete it).
    let made = await create(true);
    if (made.status === 400 || made.status === 403 || made.status === 422)
      made = await create(false);
    const json = isObject(made.json) ? made.json : {};
    const branch = asBranch(json.branch, 'create branch');
    const endpoints = Array.isArray(json.endpoints) ? json.endpoints : [];
    const endpoint = endpoints
      .map((e) => asEndpoint(e, 'create branch'))
      .find((e) => e.type === undefined || e.type === 'read_only');
    if (!endpoint) {
      await deleteBranch(projectId, branch.id).catch(() => undefined);
      throw new RestoreSourceError('source_failed', 'Neon create branch: no read-only endpoint');
    }
    return { branch, endpoint, created: true };
  }

  /**
   * Waits until the branch is ready and its endpoint is past `init`; bounded by `withinMs` when
   * given (then `notReady()` is thrown when it passes), else by `readyTimeoutMs`.
   */
  async function waitReady(
    projectId: string,
    branchId: string,
    endpointId: string,
    withinMs: number | undefined,
    notReady: () => Error,
  ): Promise<string> {
    const deadline = now().getTime() + (withinMs ?? readyTimeoutMs);
    for (;;) {
      const { json } = await call(
        'GET',
        `${p(projectId)}/branches/${encodeURIComponent(branchId)}`,
        'get branch',
      );
      const branch = asBranch(isObject(json) ? json.branch : null, 'get branch');
      const endpoint = await getEndpoint(projectId, endpointId);
      const ready =
        branch.current_state === 'ready' &&
        (endpoint.current_state === 'active' || endpoint.current_state === 'idle');
      if (ready) return hostOf(endpoint, 'get endpoint');
      if (now().getTime() >= deadline) {
        if (withinMs !== undefined) throw notReady();
        throw new RestoreSourceError(
          'source_failed',
          `Neon branch not ready within ${Math.round(readyTimeoutMs / 1000)} s`,
        );
      }
      await sleep(pollMs);
    }
  }

  /** Deletes a branch; an absent branch is done; waits through a locked project, bounded. */
  async function deleteBranch(projectId: string, branchId: string): Promise<void> {
    const deadline = now().getTime() + readyTimeoutMs;
    for (;;) {
      const { status } = await call(
        'DELETE',
        `${p(projectId)}/branches/${encodeURIComponent(branchId)}`,
        'delete branch',
        undefined,
        [404, LOCKED],
      );
      if (status !== LOCKED) return;
      if (now().getTime() >= deadline) throw failed('delete branch', LOCKED);
      await sleep(pollMs);
    }
  }

  /** The projects, branches and endpoints of a ref, checked. */
  function refParts(ref: RestoreSourceRef): {
    branches: [string, string][];
    endpoints: Map<string, string>;
  } {
    if (ref?.kind !== 'neon' || !isObject(ref.ids)) {
      throw unavailable('the ref is not a Neon ref');
    }
    const branches: [string, string][] = [];
    const endpoints = new Map<string, string>();
    for (const [key, value] of Object.entries(ref.ids)) {
      const [kind, project] = key.split(':');
      if (!project || !NEON_ID.test(project) || typeof value !== 'string' || !NEON_ID.test(value)) {
        throw unavailable('the Neon ref holds an id that is not an id');
      }
      if (kind === 'branch') branches.push([project, value]);
      else if (kind === 'endpoint') endpoints.set(project, value);
      else throw unavailable('the Neon ref holds an unknown id');
    }
    return { branches, endpoints };
  }

  return {
    kind: 'neon',

    async window() {
      let earliest: Date | null = null;
      for (const projectId of allProjects()) {
        const { json } = await call('GET', p(projectId), 'get project');
        const project = isObject(json) && isObject(json.project) ? json.project : null;
        const seconds = project?.history_retention_seconds;
        if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
          throw new RestoreSourceError('source_failed', 'Neon get project: no history retention');
        }
        const from = new Date(now().getTime() - seconds * 1000);
        // Every project must reach back: the window starts at the latest of their starts.
        if (!earliest || from > earliest) earliest = from;
      }
      return earliest;
    },

    async open({ runId, at, databaseIds, readyWithinMs }) {
      if (typeof runId !== 'string' || !RUN_ID.test(runId))
        throw unavailable('the run id is not a UUID');
      if (at !== undefined && (!(at instanceof Date) || Number.isNaN(at.getTime())))
        throw unavailable('no restore moment');
      if (
        readyWithinMs !== undefined &&
        (typeof readyWithinMs !== 'number' || !Number.isFinite(readyWithinMs) || readyWithinMs < 0)
      )
        throw unavailable('the wait for a ready branch is not a duration');
      const ids = [PLATFORM_DATABASE, ...databaseIds.filter((d) => d !== PLATFORM_DATABASE)];
      const projectByDatabase = new Map<string, string>();
      for (const id of ids) {
        if (!DATABASE_ID.test(id)) throw unavailable('a database id is not a database id');
        projectByDatabase.set(id, projectOf(id));
      }
      const name = `${prefix}${runId.toLowerCase()}`;
      const made: [string, string][] = [];
      const hosts = new Map<string, { host: string; endpointId: string }>();
      const refIds: Record<string, string> = {};
      try {
        for (const projectId of new Set(projectByDatabase.values())) {
          const { branch, endpoint, created } = await branchOf(projectId, name, at);
          if (created) made.push([projectId, branch.id]);
          refIds[`branch:${projectId}`] = branch.id;
          refIds[`endpoint:${projectId}`] = endpoint.id;
          const host = await waitReady(
            projectId,
            branch.id,
            endpoint.id,
            readyWithinMs,
            () =>
              new RestoreSourceNotReadyError({
                kind: 'neon',
                runId,
                databases: {},
                ids: { ...refIds },
              }),
          );
          hosts.set(projectId, { host, endpointId: endpoint.id });
        }
      } catch (error) {
        // A branch not ready within the caller's limit is kept: its ref names it.
        if (error instanceof RestoreSourceNotReadyError) throw error;
        // A half-made snapshot leaves no branch behind.
        for (const [projectId, branchId] of made) {
          await deleteBranch(projectId, branchId).catch(() => undefined);
        }
        throw error;
      }
      const overrides: Record<string, SnapshotOverride> = {};
      const databases: RestoreSourceRef['databases'] = {};
      for (const [databaseId, projectId] of projectByDatabase) {
        const h = hosts.get(projectId) as { host: string; endpointId: string };
        overrides[databaseId] = { host: h.host };
        databases[databaseId] = { hostId: h.endpointId };
      }
      return { ref: { kind: 'neon', runId, databases, ids: refIds }, overrides };
    },

    async reopen(ref) {
      const { endpoints } = refParts(ref);
      const hostByEndpoint = new Map<string, string>();
      for (const [projectId, endpointId] of endpoints) {
        hostByEndpoint.set(
          endpointId,
          hostOf(await getEndpoint(projectId, endpointId), 'get endpoint'),
        );
      }
      const overrides: Record<string, SnapshotOverride> = {};
      for (const [databaseId, entry] of Object.entries(ref.databases ?? {})) {
        const host = entry?.hostId ? hostByEndpoint.get(entry.hostId) : undefined;
        if (!host) throw unavailable('the Neon ref names an endpoint it does not hold');
        overrides[databaseId] = { host };
      }
      return overrides;
    },

    async close(ref) {
      const { branches } = refParts(ref);
      let firstError: unknown = null;
      for (const [projectId, branchId] of branches) {
        try {
          await deleteBranch(projectId, branchId);
        } catch (error) {
          firstError ??= error;
        }
      }
      if (firstError) throw firstError;
    },

    async closeRun(runId) {
      if (typeof runId !== 'string' || !RUN_ID.test(runId))
        throw unavailable('the run id is not a UUID');
      const name = `${prefix}${runId.toLowerCase()}`;
      let firstError: unknown = null;
      for (const projectId of allProjects()) {
        try {
          for (const branch of await restoreBranches(projectId, name)) {
            if (branch.name !== name || branch.default || branch.protected) continue;
            await deleteBranch(projectId, branch.id);
          }
        } catch (error) {
          firstError ??= error;
        }
      }
      if (firstError) throw firstError;
    },

    async sweep(olderThan) {
      // An invalid moment compares false with every date: refused, or every branch would go.
      if (!(olderThan instanceof Date) || Number.isNaN(olderThan.getTime()))
        throw unavailable('no sweep moment');
      let removed = 0;
      for (const projectId of allProjects()) {
        for (const branch of await restoreBranches(projectId, prefix)) {
          const created = branch.created_at ? new Date(branch.created_at) : null;
          if (!created || Number.isNaN(created.getTime()) || created >= olderThan) continue;
          if (branch.default || branch.protected) continue;
          await deleteBranch(projectId, branch.id);
          removed++;
        }
      }
      return removed;
    },
  };
}

/** The Neon project of a database id from the environment, each read by its computed name. */
export function neonProjectIdFromEnv(
  env: Record<string, string | undefined>,
): (databaseId: string) => string | undefined {
  return (databaseId) => {
    if (databaseId === PLATFORM_DATABASE || databaseId === 'main') {
      return env.NEON_PROJECT_ID?.trim() || undefined;
    }
    if (!DATABASE_ID.test(databaseId)) return undefined;
    return env[`NEON_PROJECT_ID_${databaseId.toUpperCase()}`]?.trim() || undefined;
  };
}

/** Every Neon project the environment names (`NEON_PROJECT_ID` and `NEON_PROJECT_ID_<ID>`). */
export function neonProjectIdsFromEnv(env: Record<string, string | undefined>): string[] {
  const out = new Set<string>();
  for (const name of Object.keys(env)) {
    if (name !== 'NEON_PROJECT_ID' && !/^NEON_PROJECT_ID_[A-Z0-9_]+$/.test(name)) continue;
    const value = env[name]?.trim();
    if (value) out.add(value);
  }
  return [...out];
}
