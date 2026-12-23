// tools/neon-mock: a local stand-in for the parts of Neon's API v2 that the Neon source of
// `packages/server-admin/src/restore/neon.ts` calls (exports from a branch, docs/design/part-11.md
// 2.13; T11FS08), so the branch path is built and tested without a Neon account, and for the calls
// that create and delete a project (TS6BS04), each with a local database behind it. Plain Node
// `http`, no dependency, the state in memory.
//
//   node tools/neon-mock/server.mjs [--port 12113] [--endpoint-host <host>] [--ready-after <reads>]
//
// Listens on 127.0.0.1 only and prints its port and API URL (`NEON_API_URL`). Every Neon call
// needs an `Authorization` header (401 without one); the header is never printed or kept.
// Answers have the shapes of `packages/server-admin/test/restore/fixtures/neon/*.json`:
//   GET    /api/v2/projects/:project                          { project } (retention 1 day)
//   GET    /api/v2/projects/:project/branches?search=&limit=   { branches, pagination }
//   POST   /api/v2/projects/:project/branches                 { branch, endpoints, operations, ... }
//          (body `{ branch: { name, parent_timestamp?, expires_at? }, endpoints: [{ type }] }`)
//   GET    /api/v2/projects/:project/branches/:branch          { branch }
//   GET    /api/v2/projects/:project/branches/:branch/endpoints   { endpoints }
//   DELETE /api/v2/projects/:project/branches/:branch          { branch, operations }; else 404
//   POST   /api/v2/projects/:project/endpoints                 { endpoint, operations }
//   GET    /api/v2/projects/:project/endpoints/:endpoint       { endpoint }
// A new branch is `init` and becomes `ready` on its `readyAfter`-th read (default the second);
// its endpoints are `init` until then and `active` after. Every endpoint's host is the host of the
// local admin database URL (`--endpoint-host`, else that of ADMIN_PLATFORM_DATABASE_URL or
// PLATFORM_DATABASE_URL, else `localhost`), so the snapshot reads reach the local database.
// A project nobody created exists on first use with its default branch `main`.
// Projects (created ones only):
//   POST   /api/v2/projects                                   { project, branch, endpoints, roles,
//          databases, operations, connection_uris }
//   GET    /api/v2/projects?search=&limit=&cursor=            { projects, pagination,
//          unavailable_project_ids? }
//   GET    /api/v2/projects/:project                          { project }; 404 once deleted
//   GET    /api/v2/projects/:project/endpoints                { endpoints }
//   GET    /api/v2/projects/:project/connection_uri?database_name=&role_name=&pooled=   { uri }
//   DELETE /api/v2/projects/:project                          { project }; the database is dropped
// The database of a created project is `erp_neon_<unix seconds>_<hex>`, made with `psql` as the
// local superuser; the answers give that database and the role `local_superuser` with its local
// password. `psql` is loaded and started only once a project is created. `close()` and
// `/_mock/reset` drop the databases this server made.
// Control (JSON, for tests and scripts; no key needed):
//   GET  /_mock/branches                     every branch of every project
//   POST /_mock/branches {project, name, created_at?, current_state?}   plants a branch
//   POST /_mock/config {readyAfter}          reads a new branch needs to become ready (from 1)
//   GET  /_mock/calls                        `METHOD path` of every Neon call so far (no header)
//   POST /_mock/reset                        forgets every project, branch and call
import { randomBytes, randomInt } from 'node:crypto';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The port `node tools/neon-mock/server.mjs` listens on by default. */
export const DEFAULT_PORT = 12113;
/** The path of Neon's API v2 under the stand-in's address. */
export const API_PATH = '/api/v2';

const ID = /^[a-z0-9-]{1,60}$/;

const REGIONS = new Set([
  'aws-us-east-1',
  'aws-us-east-2',
  'aws-us-west-2',
  'aws-eu-central-1',
  'aws-eu-west-2',
  'aws-ap-southeast-1',
  'aws-ap-southeast-2',
  'aws-sa-east-1',
  'azure-eastus2',
  'azure-westus3',
  'azure-gwc',
]);
/** The longest history Neon keeps, in seconds (30 days). */
const MAX_HISTORY_SECONDS = 2_592_000;
const DATABASE_PREFIX = 'erp_neon_';
const DATABASE = /^erp_neon_(\d+)_[0-9a-f]+$/;
/** A database or role name a caller may ask for; it is only compared, never put into SQL. */
const NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,62}$/;
const WORDS = 'amber bold calm cold dawn fancy gentle late lucky muddy quiet royal shy wild'.split(
  ' ',
);
const NOUNS = 'bird brook cloud field forest hill lake moon pond rain river salad star wave'.split(
  ' ',
);

/** The host of the local admin database URL from the environment, else `localhost`. */
export function localAdminHost(env = process.env) {
  for (const name of ['ADMIN_PLATFORM_DATABASE_URL', 'PLATFORM_DATABASE_URL']) {
    const value = env[name];
    if (!value) continue;
    try {
      const host = new URL(value).hostname;
      if (host) return host.replace(/^\[(.*)\]$/, '$1');
    } catch {
      // Not a URL: the next name.
    }
  }
  return 'localhost';
}

/** The port of the local admin database URL from the environment, else PGPORT, else 5432. */
function localAdminPort(env = process.env) {
  for (const name of ['ADMIN_PLATFORM_DATABASE_URL', 'PLATFORM_DATABASE_URL']) {
    const value = env[name];
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.hostname) return Number(url.port || 5432);
    } catch {
      // Not a URL: the next name.
    }
  }
  return Number(env.PGPORT || 5432);
}

/**
 * Starts the stand-in. Options: `port` (0: any free port), `endpointHost`, `readyAfter`, `apiKey`
 * (given: any other key is refused; not given: any key passes), `maxHistorySeconds`.
 * Answers `{ url, apiUrl, port, endpointHost, projects(), requests, fail(), hideProjects(),
 * close() }`.
 */
export async function startNeonMock(options = {}) {
  const endpointHost = options.endpointHost ?? localAdminHost();
  let readyAfter = options.readyAfter ?? 2;
  const maxHistory = options.maxHistorySeconds ?? MAX_HISTORY_SECONDS;
  /** project id → { branches: Map, endpoints: Map, created?: the facts of a created project } */
  const projects = new Map();
  /** Ids of deleted projects: none comes back to life. */
  const gone = new Set();
  const calls = [];
  /** Method, path and body of every Neon call; never a header. */
  const requests = [];
  let failure = { status: 0, times: 0 };
  let hidden = 0;
  /** tools/db/lib.mjs, loaded at the first project creation: before it, no `psql` starts. */
  let db;
  let swept = false;
  let closed = false;
  let counter = 0;
  const nextId = (kind) => `${kind}-mock-${String(++counter).padStart(6, '0')}`;
  const isoNow = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

  function projectOf(id) {
    let project = projects.get(id);
    if (!project) {
      project = { id, branches: new Map(), endpoints: new Map() };
      const main = {
        id: nextId('br'),
        project_id: id,
        name: 'main',
        current_state: 'ready',
        created_at: '2026-01-05T09:00:00Z',
        updated_at: '2026-01-05T09:00:00Z',
        default: true,
        protected: false,
        reads: 0,
        readyAfter: 0,
      };
      project.branches.set(main.id, main);
      projects.set(id, project);
    }
    return project;
  }

  const branchJson = (b) => ({
    id: b.id,
    project_id: b.project_id,
    ...(b.parent_id ? { parent_id: b.parent_id } : {}),
    ...(b.parent_timestamp ? { parent_timestamp: b.parent_timestamp } : {}),
    name: b.name,
    current_state: b.current_state,
    ...(b.current_state === 'init' ? { pending_state: 'ready' } : {}),
    created_at: b.created_at,
    updated_at: b.updated_at ?? b.created_at,
    ...(b.expires_at ? { expires_at: b.expires_at } : {}),
    default: b.default === true,
    protected: b.protected === true,
  });

  function endpointJson(project, e) {
    const branch = project.branches.get(e.branch_id);
    const active = branch?.current_state === 'ready';
    return {
      host: endpointHost,
      id: e.id,
      project_id: project.id,
      branch_id: e.branch_id,
      region_id: project.created?.region_id ?? 'aws-eu-central-1',
      type: e.type,
      current_state: active ? 'active' : 'init',
      ...(active ? {} : { pending_state: 'active' }),
    };
  }

  function makeEndpoint(project, branchId, type) {
    const e = { id: nextId('ep'), branch_id: branchId, type };
    project.endpoints.set(e.id, e);
    return e;
  }

  function plantBranch(project, input) {
    const b = {
      id: nextId('br'),
      project_id: project.id,
      parent_id: [...project.branches.values()].find((x) => x.default)?.id,
      parent_timestamp: input.parent_timestamp,
      name: input.name,
      current_state: input.current_state ?? 'init',
      created_at: input.created_at ?? isoNow(),
      expires_at: input.expires_at,
      default: false,
      protected: false,
      reads: 0,
      readyAfter,
    };
    project.branches.set(b.id, b);
    return b;
  }

  const dropDatabase = (name) => db.psql(`drop database if exists "${name}" with (force)`);

  /** Drops the databases of the prefix that another run left behind more than an hour ago. */
  function dropLeftovers() {
    const before = Date.now() / 1000 - 3600;
    for (const name of db.psql('select datname from pg_database').split('\n')) {
      const made = DATABASE.exec(name);
      if (made && Number(made[1]) < before) dropDatabase(name);
    }
  }

  /** Drops the database of every created project; tries all before it reports a failure. */
  function dropDatabases() {
    let failed;
    for (const project of projects.values()) {
      if (!project.created) continue;
      try {
        dropDatabase(project.created.database);
      } catch (error) {
        failed = error;
      }
    }
    if (failed) throw failed;
  }

  const projectJson = (project) => {
    const { database, requested, ...fields } = project.created;
    return { id: project.id, ...fields };
  };
  const createdProjects = () => [...projects.values()].filter((p) => p.created);

  function newProjectId() {
    const pick = (list) => list[randomInt(list.length)];
    let id;
    do {
      id = `${pick(WORDS)}-${pick(NOUNS)}-${String(randomInt(100_000_000)).padStart(8, '0')}`;
    } while (projects.has(id) || gone.has(id));
    return id;
  }

  const connectionUri = (database) => {
    const { name, password } = db.superuser;
    const host = endpointHost.includes(':') ? `[${endpointHost}]` : endpointHost;
    return `postgresql://${name}:${password}@${host}:${localAdminPort()}/${database}`;
  };

  /** The settings of `POST /projects`, or `{ error }` with what Neon would refuse. */
  function projectInput(input) {
    if (typeof input !== 'object' || input === null) return { error: 'project is required' };
    const region = input.region_id ?? 'aws-us-east-2';
    if (!REGIONS.has(region)) return { error: 'region_id is not a region' };
    const version = input.pg_version ?? 17;
    if (!Number.isInteger(version) || version < 14 || version > 18) {
      return { error: 'pg_version is not supported' };
    }
    const suspend = input.default_endpoint_settings?.suspend_timeout_seconds ?? 0;
    const allowed = suspend === -1 || suspend === 0 || (suspend >= 60 && suspend <= 604_800);
    if (!Number.isInteger(suspend) || !allowed) {
      return { error: 'suspend_timeout_seconds is out of range' };
    }
    const history = input.history_retention_seconds ?? Math.min(86_400, maxHistory);
    const limit = Math.min(MAX_HISTORY_SECONDS, maxHistory);
    if (!Number.isInteger(history) || history < 0 || history > limit) {
      return { error: `history_retention_seconds must be 0 to ${limit}` };
    }
    const name = input.name;
    if (name !== undefined && (typeof name !== 'string' || name.length > 256)) {
      return { error: 'name is not a name' };
    }
    const database = input.branch?.database_name ?? 'neondb';
    const role = input.branch?.role_name ?? 'neondb_owner';
    for (const value of [database, role]) {
      if (typeof value !== 'string' || !NAME.test(value)) {
        return { error: 'database_name or role_name is not a name' };
      }
    }
    return { region, version, suspend, history, name, database, role };
  }

  async function createProject(res, body) {
    const input = projectInput(body?.project);
    if (input.error) return neonError(res, 400, input.error);
    db ??= await import('../db/lib.mjs');
    // No `await` from here on: a database is made and recorded in one turn, so `close()` sees it.
    if (closed) return neonError(res, 500, 'stand-in closed');
    if (!swept) {
      dropLeftovers();
      swept = true;
    }
    const database = `${DATABASE_PREFIX}${Math.floor(Date.now() / 1000)}_${randomBytes(6).toString('hex')}`;
    db.psql(`create database "${database}" owner erp_migrator template template0`);

    const id = newProjectId();
    const now = isoNow();
    const project = {
      id,
      branches: new Map(),
      endpoints: new Map(),
      created: {
        name: input.name ?? id,
        region_id: input.region,
        pg_version: input.version,
        history_retention_seconds: input.history,
        default_endpoint_settings: { suspend_timeout_seconds: input.suspend },
        created_at: now,
        updated_at: now,
        database,
        requested: { database: input.database, role: input.role },
      },
    };
    projects.set(id, project);
    const main = {
      id: nextId('br'),
      project_id: id,
      name: 'main',
      current_state: 'init',
      created_at: now,
      default: true,
      protected: false,
      reads: 0,
      readyAfter,
    };
    project.branches.set(main.id, main);
    const endpoint = makeEndpoint(project, main.id, 'read_write');

    const { name: role, password } = db.superuser;
    return json(res, 201, {
      project: projectJson(project),
      branch: branchJson(main),
      endpoints: [endpointJson(project, endpoint)],
      roles: [{ branch_id: main.id, name: role, password, protected: false }],
      databases: [{ branch_id: main.id, name: database, owner_name: role }],
      operations: [
        { id: nextId('op'), action: 'create_timeline', status: 'running' },
        { id: nextId('op'), action: 'start_compute', status: 'scheduling' },
      ],
      connection_uris: [
        {
          connection_uri: connectionUri(database),
          connection_parameters: {
            database,
            password,
            role,
            host: endpointHost,
            pooler_host: endpointHost,
          },
        },
      ],
    });
  }

  function listProjects(res, url) {
    const limit = Number(url.searchParams.get('limit') ?? 10);
    if (!Number.isInteger(limit) || limit < 1 || limit > 400) {
      return neonError(res, 400, 'limit must be 1 to 400');
    }
    const search = url.searchParams.get('search') ?? '';
    const cursor = url.searchParams.get('cursor') ?? '';
    // Ordered by id, so a cursor keeps its place when its project is deleted between two pages.
    const found = createdProjects()
      .map(projectJson)
      .filter((p) => p.name.includes(search) || p.id.includes(search))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .filter((p) => p.id > cursor);
    if (hidden > 0) {
      hidden -= 1;
      return json(res, 200, {
        projects: [],
        pagination: { cursor },
        ...(found.length ? { unavailable_project_ids: found.map((p) => p.id) } : {}),
      });
    }
    const page = found.slice(0, limit);
    return json(res, 200, {
      projects: page,
      pagination: { cursor: page.at(-1)?.id ?? cursor },
    });
  }

  /** The calls only a created project has; `undefined` when the call is none of them. */
  function createdCall(req, res, url, project) {
    const [, , what, id] = url.pathname.slice(API_PATH.length).split('/').filter(Boolean);
    if (id !== undefined) return undefined;
    if (what === undefined && req.method === 'GET') {
      return json(res, 200, { project: projectJson(project) });
    }
    if (what === undefined && req.method === 'DELETE') {
      dropDatabase(project.created.database);
      projects.delete(project.id);
      gone.add(project.id);
      return json(res, 200, { project: projectJson(project) });
    }
    if (what === 'endpoints' && req.method === 'GET') {
      const list = [...project.endpoints.values()].map((e) => endpointJson(project, e));
      return json(res, 200, { endpoints: list });
    }
    if (what === 'connection_uri' && req.method === 'GET') {
      const database = url.searchParams.get('database_name');
      const role = url.searchParams.get('role_name');
      if (!database || !role) {
        return neonError(res, 400, 'database_name and role_name are required');
      }
      const { requested, database: made } = project.created;
      if (database !== requested.database && database !== made) {
        return neonError(res, 404, 'database not found');
      }
      if (role !== requested.role && role !== db.superuser.name) {
        return neonError(res, 404, 'role not found');
      }
      return json(res, 200, { uri: connectionUri(made) });
    }
    return undefined;
  }

  /** Sends the answer; `true` tells a caller that the call is answered. */
  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
    return true;
  };
  const neonError = (res, status, message) => json(res, status, { code: '', message });

  async function bodyOf(req) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 1024 * 1024) throw new Error('body too large');
      chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    return text ? JSON.parse(text) : {};
  }

  function control(req, res, path, body) {
    if (req.method === 'GET' && path === '/_mock/branches') {
      const out = [];
      for (const project of projects.values()) {
        for (const b of project.branches.values()) out.push(branchJson(b));
      }
      return json(res, 200, { branches: out });
    }
    if (req.method === 'POST' && path === '/_mock/branches') {
      if (typeof body.project !== 'string' || !ID.test(body.project) || !body.name) {
        return json(res, 400, { message: 'project and name are needed' });
      }
      if (gone.has(body.project)) return json(res, 404, { message: 'project not found' });
      const b = plantBranch(projectOf(body.project), {
        name: String(body.name),
        created_at: body.created_at,
        current_state: body.current_state ?? 'ready',
      });
      return json(res, 201, { branch: branchJson(b) });
    }
    if (req.method === 'POST' && path === '/_mock/config') {
      const n = Number(body.readyAfter);
      if (!Number.isSafeInteger(n) || n < 1) return json(res, 400, { message: 'readyAfter >= 1' });
      readyAfter = n;
      return json(res, 200, { readyAfter });
    }
    if (req.method === 'GET' && path === '/_mock/calls') return json(res, 200, { calls });
    if (req.method === 'POST' && path === '/_mock/reset') {
      dropDatabases();
      projects.clear();
      gone.clear();
      calls.length = 0;
      requests.length = 0;
      failure = { status: 0, times: 0 };
      hidden = 0;
      return json(res, 200, {});
    }
    return json(res, 404, { message: 'not found' });
  }

  function neon(req, res, url, body) {
    const parts = url.pathname.slice(API_PATH.length).split('/').filter(Boolean);
    if (parts[0] === 'projects' && parts.length === 1) {
      if (req.method === 'GET') return listProjects(res, url);
      if (req.method === 'POST') return createProject(res, body);
    }
    if (parts[0] !== 'projects' || !parts[1] || !ID.test(parts[1]) || gone.has(parts[1])) {
      return neonError(res, 404, 'not found');
    }
    const project = projectOf(parts[1]);
    if (project.created) {
      const answered = createdCall(req, res, url, project);
      if (answered !== undefined) return answered;
    }
    const [, , what, id, sub] = parts;
    const method = req.method;

    if (method === 'GET' && what === undefined) {
      return json(res, 200, {
        project: { id: project.id, name: project.id, history_retention_seconds: 86_400 },
      });
    }
    if (what === 'branches' && id === undefined) {
      if (method === 'GET') {
        const search = url.searchParams.get('search') ?? '';
        const limit = Math.min(Number(url.searchParams.get('limit') ?? 100) || 100, 10_000);
        const list = [...project.branches.values()]
          .filter((b) => !search || b.name.includes(search) || b.id.includes(search))
          .slice(0, limit);
        return json(res, 200, { branches: list.map(branchJson), pagination: {} });
      }
      if (method === 'POST') {
        const name = body?.branch?.name;
        if (typeof name !== 'string' || name === '') {
          return neonError(res, 400, 'branch name is required');
        }
        const parent = body.branch.parent_timestamp;
        if (parent !== undefined && Number.isNaN(Date.parse(parent))) {
          return neonError(res, 400, 'parent_timestamp is not a time');
        }
        const b = plantBranch(project, {
          name,
          parent_timestamp: parent,
          expires_at: body.branch.expires_at,
        });
        const endpoints = (Array.isArray(body.endpoints) ? body.endpoints : []).map((e) =>
          endpointJson(project, makeEndpoint(project, b.id, e?.type ?? 'read_write')),
        );
        return json(res, 201, {
          branch: branchJson(b),
          endpoints,
          operations: [
            { id: nextId('op'), action: 'create_branch', status: 'running' },
            { id: nextId('op'), action: 'start_compute', status: 'scheduling' },
          ],
          roles: [{ name: 'erp_admin', password: 'neon-mock-role-password' }],
          databases: [{ name: 'erp_platform', owner_name: 'erp_admin' }],
          connection_uris: endpoints.map((e) => ({
            connection_uri: `postgresql://erp_admin:neon-mock-role-password@${e.host}/erp_platform`,
          })),
        });
      }
    }
    if (what === 'branches' && id !== undefined) {
      const b = project.branches.get(id);
      if (!b) return neonError(res, 404, 'branch not found');
      if (method === 'GET' && sub === undefined) {
        b.reads += 1;
        if (b.current_state === 'init' && b.reads >= b.readyAfter) b.current_state = 'ready';
        return json(res, 200, { branch: branchJson(b) });
      }
      if (method === 'GET' && sub === 'endpoints') {
        const list = [...project.endpoints.values()].filter((e) => e.branch_id === b.id);
        return json(res, 200, { endpoints: list.map((e) => endpointJson(project, e)) });
      }
      if (method === 'DELETE' && sub === undefined) {
        if (b.default || b.protected) return neonError(res, 400, 'cannot delete this branch');
        project.branches.delete(b.id);
        for (const e of [...project.endpoints.values()]) {
          if (e.branch_id === b.id) project.endpoints.delete(e.id);
        }
        return json(res, 200, {
          branch: branchJson(b),
          operations: [{ id: nextId('op'), action: 'delete_timeline', status: 'running' }],
        });
      }
    }
    if (what === 'endpoints' && id === undefined && method === 'POST') {
      const branchId = body?.endpoint?.branch_id;
      if (!project.branches.has(branchId)) return neonError(res, 404, 'branch not found');
      const e = makeEndpoint(project, branchId, body.endpoint.type ?? 'read_write');
      return json(res, 201, {
        endpoint: endpointJson(project, e),
        operations: [{ id: nextId('op'), action: 'start_compute', status: 'scheduling' }],
      });
    }
    if (what === 'endpoints' && id !== undefined && method === 'GET' && sub === undefined) {
      const e = project.endpoints.get(id);
      if (!e) return neonError(res, 404, 'endpoint not found');
      return json(res, 200, { endpoint: endpointJson(project, e) });
    }
    return neonError(res, 404, 'not found');
  }

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const body = req.method === 'POST' ? await bodyOf(req) : {};
      if (url.pathname.startsWith('/_mock/')) {
        control(req, res, url.pathname, body);
        return;
      }
      if (url.pathname !== API_PATH && !url.pathname.startsWith(`${API_PATH}/`)) {
        return neonError(res, 404, 'not found');
      }
      // Neon refuses a call without a key; the header itself is never kept or printed.
      const auth = req.headers.authorization;
      const wrong = options.apiKey !== undefined && auth !== `Bearer ${options.apiKey}`;
      if (typeof auth !== 'string' || !/^Bearer \S+$/.test(auth) || wrong) {
        neonError(res, 401, 'authentication required');
        return;
      }
      const path = `${url.pathname}${url.search}`;
      calls.push(`${req.method} ${path}`);
      requests.push({
        method: req.method,
        path,
        body: req.method === 'POST' ? body : undefined,
      });
      if (failure.times > 0) {
        failure.times -= 1;
        neonError(res, failure.status, failure.status === 423 ? 'project is locked' : 'failed');
        return;
      }
      await neon(req, res, url, body);
    } catch {
      neonError(res, 500, 'stand-in error');
    }
  });

  // Loopback only: a connection to any other address of the machine is refused.
  const host = '127.0.0.1';
  await new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(options.port ?? DEFAULT_PORT, host, done);
  });
  const { port } = server.address();
  const url = `http://${host}:${port}`;
  return {
    url,
    /** What `NEON_API_URL` is set to. */
    apiUrl: `${url}${API_PATH}`,
    port,
    endpointHost,
    /** The created projects that are not deleted, each with the name of its database. */
    projects: () =>
      createdProjects().map((p) => ({ ...projectJson(p), database: p.created.database })),
    requests,
    /** The next `times` Neon calls answer `status`. */
    fail: (status, times = 1) => {
      failure = { status, times };
    },
    /** The next `times` project lists leave the projects out and name them as unavailable. */
    hideProjects: (times = 1) => {
      hidden = times;
    },
    close: async () => {
      closed = true;
      try {
        dropDatabases();
        projects.clear();
      } finally {
        await new Promise((done) => {
          server.closeAllConnections?.();
          server.close(() => done());
        });
      }
    },
  };
}

function argOf(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const readyAfter = argOf(argv, '--ready-after');
  const mock = await startNeonMock({
    port: Number(argOf(argv, '--port') ?? DEFAULT_PORT),
    endpointHost: argOf(argv, '--endpoint-host'),
    readyAfter: readyAfter === undefined ? undefined : Number(readyAfter),
  });
  console.log(`neon-mock: listening on port ${mock.port}; NEON_API_URL=${mock.apiUrl}`);
  const stop = () =>
    mock.close().then(
      () => process.exit(0),
      (error) => {
        console.error(`neon-mock: ${error.message}`);
        process.exit(1);
      },
    );
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
}
