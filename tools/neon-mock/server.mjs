// tools/neon-mock: a local stand-in for the parts of Neon's API v2 that the Neon source of
// `packages/server-admin/src/restore/neon.ts` calls (exports from a branch, docs/design/part-11.md
// 2.13; T11FS08), so the branch path is built and tested without a Neon account. Plain Node
// `http`, no dependency, everything in memory.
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
// Every project exists on first use with its default branch `main`.
// Control (JSON, for tests and scripts; no key needed):
//   GET  /_mock/branches                     every branch of every project
//   POST /_mock/branches {project, name, created_at?, current_state?}   plants a branch
//   POST /_mock/config {readyAfter}          reads a new branch needs to become ready (from 1)
//   GET  /_mock/calls                        `METHOD path` of every Neon call so far (no header)
//   POST /_mock/reset                        forgets every project, branch and call
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The port `node tools/neon-mock/server.mjs` listens on by default. */
export const DEFAULT_PORT = 12113;
/** The path of Neon's API v2 under the stand-in's address. */
export const API_PATH = '/api/v2';

const ID = /^[a-z0-9-]{1,60}$/;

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

/**
 * Starts the stand-in. Options: `port` (0: any free port), `endpointHost`, `readyAfter`.
 * Answers `{ url, apiUrl, port, close() }`.
 */
export async function startNeonMock(options = {}) {
  const endpointHost = options.endpointHost ?? localAdminHost();
  let readyAfter = options.readyAfter ?? 2;
  /** project id → { branches: Map, endpoints: Map } */
  const projects = new Map();
  const calls = [];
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
      region_id: 'aws-eu-central-1',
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

  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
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
      projects.clear();
      calls.length = 0;
      return json(res, 200, {});
    }
    return json(res, 404, { message: 'not found' });
  }

  function neon(req, res, url, body) {
    const parts = url.pathname.slice(API_PATH.length).split('/').filter(Boolean);
    if (parts[0] !== 'projects' || !parts[1] || !ID.test(parts[1])) {
      return neonError(res, 404, 'not found');
    }
    const project = projectOf(parts[1]);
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
      if (url.pathname.startsWith('/_mock/')) return control(req, res, url.pathname, body);
      if (url.pathname !== API_PATH && !url.pathname.startsWith(`${API_PATH}/`)) {
        return neonError(res, 404, 'not found');
      }
      // Neon refuses a call without a key; the header itself is never kept or printed.
      const auth = req.headers.authorization;
      if (typeof auth !== 'string' || !/^Bearer \S+$/.test(auth)) {
        return neonError(res, 401, 'authentication required');
      }
      calls.push(`${req.method} ${url.pathname}${url.search}`);
      return neon(req, res, url, body);
    } catch {
      return neonError(res, 500, 'stand-in error');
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
    close: () =>
      new Promise((done) => {
        server.closeAllConnections?.();
        server.close(() => done());
      }),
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
  const stop = () => mock.close().then(() => process.exit(0));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop);
}
