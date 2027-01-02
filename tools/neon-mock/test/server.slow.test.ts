// The Neon stand-in's project calls (TS6BS04): every call of them with its refusals, a local
// database behind each created project that the answered URI reaches, the faults for tests, and
// that T11F's branch calls work as before and start no `psql`. It creates databases, so it is a
// slow file: `ERP_SLOW_TESTS=1 pnpm test tools/neon-mock/test/server.slow.test.ts`.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { psql, superuser } from '../../db/lib.mjs';
import { DEFAULT_PORT, startNeonMock } from '../server.mjs';

// The real calls, counted: `psql` starts with `spawnSync` (tools/db/lib.mjs).
vi.mock('node:child_process', { spy: true });

type Mock = Awaited<ReturnType<typeof startNeonMock>>;
// biome-ignore lint/suspicious/noExplicitAny: the answers are JSON of many shapes.
type Json = any;

const SERVER = fileURLToPath(new URL('../server.mjs', import.meta.url));

let mock: Mock;
/** Every database a stand-in of this file made: none may be left at the end. */
const made: string[] = [];

async function call(
  method: string,
  path: string,
  body?: unknown,
  at: Mock = mock,
  key = 'any-key',
): Promise<{ status: number; body: Json }> {
  const response = await fetch(`${at.apiUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const project = (more: Record<string, unknown> = {}) => ({
  project: {
    name: 'erp-tenant',
    region_id: 'aws-eu-central-1',
    pg_version: 16,
    history_retention_seconds: 604_800,
    default_endpoint_settings: { suspend_timeout_seconds: 300 },
    branch: { database_name: 'erp', role_name: 'erp_owner' },
    ...more,
  },
});

async function create(more: Record<string, unknown> = {}, at: Mock = mock): Promise<Json> {
  const answer = await call('POST', '/projects', project(more), at);
  expect(answer.status, JSON.stringify(answer.body)).toBe(201);
  made.push(answer.body.databases[0].name);
  return answer.body;
}

const exists = (database: string): boolean =>
  psql(`select count(*) from pg_database where datname = '${database}'`) === '1';

/** `select current_database(), current_user` over the URI, as a client of the project would. */
function reach(uri: string): string {
  const run = spawnSync(
    'psql',
    ['-X', '-At', '-c', 'select current_database(), current_user', uri],
    {
      encoding: 'utf8',
    },
  );
  expect(run.status, run.stderr).toBe(0);
  return run.stdout.trim();
}

beforeAll(async () => {
  mock = await startNeonMock({ port: 0 });
});
afterEach(async () => {
  await fetch(`${mock.url}/_mock/reset`, { method: 'POST' });
});
afterAll(async () => {
  await mock?.close();
  expect(made.filter(exists)).toEqual([]);
});

describe('the Neon stand-in creates projects with a database (TS6BS04)', {
  timeout: 60_000,
}, () => {
  it('POST /projects answers the project, its branch, endpoint and a URI that reaches its database', async () => {
    const answer = await create();
    expect(answer.project).toMatchObject({
      name: 'erp-tenant',
      region_id: 'aws-eu-central-1',
      pg_version: 16,
      history_retention_seconds: 604_800,
      default_endpoint_settings: { suspend_timeout_seconds: 300 },
    });
    expect(answer.project.id).toMatch(/^[a-z]+-[a-z]+-\d{8}$/);
    expect(answer.project.created_at).toBe(answer.project.updated_at);
    expect(answer.branch).toMatchObject({ name: 'main', current_state: 'init', default: true });
    expect(answer.endpoints).toHaveLength(1);
    expect(answer.endpoints[0]).toMatchObject({
      type: 'read_write',
      branch_id: answer.branch.id,
      host: mock.endpointHost,
    });
    expect(answer.operations.length).toBeGreaterThan(0);

    const database = answer.databases[0].name;
    expect(database).toMatch(/^erp_neon_\d+_[0-9a-f]+$/);
    expect(answer.roles[0]).toMatchObject({ name: superuser.name, password: superuser.password });
    const [first] = answer.connection_uris;
    expect(first.connection_parameters).toEqual({
      database,
      password: superuser.password,
      role: superuser.name,
      host: mock.endpointHost,
      pooler_host: mock.endpointHost,
    });
    expect(reach(first.connection_uri)).toBe(`${database}|${superuser.name}`);
    expect(
      psql(`select pg_get_userbyid(datdba) from pg_database where datname = '${database}'`),
    ).toBe('erp_migrator');
    expect(mock.projects()).toEqual([{ ...answer.project, database }]);
  });

  it('refuses a region, version, suspend time or history that Neon refuses, and creates nothing', async () => {
    const refused = [
      { region_id: 'aws-ca-central-1' },
      { pg_version: 13 },
      { pg_version: 19 },
      { default_endpoint_settings: { suspend_timeout_seconds: -2 } },
      { default_endpoint_settings: { suspend_timeout_seconds: 59 } },
      { default_endpoint_settings: { suspend_timeout_seconds: 604_801 } },
      { history_retention_seconds: -1 },
      { history_retention_seconds: 2_592_001 },
    ];
    for (const more of refused) {
      const answer = await call('POST', '/projects', project(more));
      expect(answer.status, JSON.stringify(more)).toBe(400);
    }
    expect(mock.projects()).toEqual([]);
    for (const suspend of [-1, 0, 60, 604_800]) {
      await create({ default_endpoint_settings: { suspend_timeout_seconds: suspend } });
    }
    await create({ pg_version: 14, history_retention_seconds: 0 });
    await create({ pg_version: 18, history_retention_seconds: 2_592_000 });
  });

  it('refuses a history over maxHistorySeconds', async () => {
    const limited = await startNeonMock({ port: 0, maxHistorySeconds: 21_600 });
    try {
      const over = await call(
        'POST',
        '/projects',
        project({ history_retention_seconds: 21_601 }),
        limited,
      );
      expect(over.status).toBe(400);
      const answer = await create({ history_retention_seconds: 21_600 }, limited);
      expect(answer.project.history_retention_seconds).toBe(21_600);
      // Not named: the default stays within the limit.
      const unnamed = await create({ history_retention_seconds: undefined }, limited);
      expect(unnamed.project.history_retention_seconds).toBe(21_600);
    } finally {
      await limited.close();
    }
  });

  it('GET /projects finds both of two projects of one name, by name or by id', async () => {
    const one = await create({ name: 'twin' });
    const two = await create({ name: 'twin' });
    await create({ name: 'other' });
    expect(one.project.id).not.toBe(two.project.id);
    const ids = [one.project.id, two.project.id].sort();
    const found = await call('GET', '/projects?search=twin&limit=400');
    expect(found.status).toBe(200);
    expect(found.body.projects.map((p: Json) => p.id)).toEqual(ids);
    expect(found.body.unavailable_project_ids).toBeUndefined();
    const byId = await call('GET', `/projects?search=${one.project.id}`);
    expect(byId.body.projects).toEqual([one.project]);
    const none = await call('GET', '/projects?search=nothing-of-this-name');
    expect(none.body.projects).toEqual([]);
  });

  it('GET /projects pages with limit and cursor, also when a listed project is deleted', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await create()).project.id);
    ids.sort();
    const first = await call('GET', '/projects?limit=2');
    expect(first.body.projects.map((p: Json) => p.id)).toEqual(ids.slice(0, 2));
    expect(first.body.pagination.cursor).toBe(ids[1]);
    await call('DELETE', `/projects/${ids[1]}`);
    const next = await call('GET', `/projects?limit=2&cursor=${first.body.pagination.cursor}`);
    expect(next.body.projects.map((p: Json) => p.id)).toEqual(ids.slice(2));
    const end = await call('GET', `/projects?limit=2&cursor=${next.body.pagination.cursor}`);
    expect(end.body.projects).toEqual([]);
    for (const limit of [0, 401]) {
      expect((await call('GET', `/projects?limit=${limit}`)).status).toBe(400);
    }
  });

  it('hideProjects leaves the projects out of the next answers and names them unavailable', async () => {
    const { project: created } = await create();
    mock.hideProjects(2);
    for (let i = 0; i < 2; i++) {
      const hidden = await call('GET', '/projects?search=erp-tenant');
      expect(hidden.body.projects).toEqual([]);
      expect(hidden.body.unavailable_project_ids).toEqual([created.id]);
    }
    const after = await call('GET', '/projects?search=erp-tenant');
    expect(after.body.projects).toEqual([created]);
  });

  it('answers the project, its endpoints and its connection URI for requested or real names', async () => {
    const { project: created, databases } = await create();
    const at = `/projects/${created.id}`;
    expect((await call('GET', at)).body).toEqual({ project: created });
    const endpoints = await call('GET', `${at}/endpoints`);
    expect(endpoints.status).toBe(200);
    expect(endpoints.body.endpoints).toHaveLength(1);
    const database = databases[0].name;
    for (const query of [
      'database_name=erp&role_name=erp_owner&pooled=true',
      `database_name=${database}&role_name=${superuser.name}&pooled=false`,
    ]) {
      const answer = await call('GET', `${at}/connection_uri?${query}`);
      expect(answer.status).toBe(200);
      expect(reach(answer.body.uri)).toBe(`${database}|${superuser.name}`);
    }
    for (const query of [
      'database_name=other&role_name=erp_owner',
      'database_name=erp&role_name=x',
    ]) {
      expect((await call('GET', `${at}/connection_uri?${query}`)).status).toBe(404);
    }
  });

  it('DELETE drops the database, and the id never comes back', async () => {
    const { project: created, databases } = await create();
    const database = databases[0].name;
    expect(exists(database)).toBe(true);
    const at = `/projects/${created.id}`;
    const deleted = await call('DELETE', at);
    expect(deleted).toEqual({ status: 200, body: { project: created } });
    expect(exists(database)).toBe(false);
    for (const [method, path] of [
      ['GET', at],
      ['DELETE', at],
      ['GET', `${at}/branches`],
      ['GET', `${at}/endpoints`],
      ['GET', at],
    ] as const) {
      expect((await call(method, path)).status, `${method} ${path}`).toBe(404);
    }
    expect((await call('GET', '/projects')).body.projects).toEqual([]);
    expect(mock.projects()).toEqual([]);
  });

  it('makes the branch of a created project ready on the readyAfter-th read', async () => {
    const slow = await startNeonMock({ port: 0, readyAfter: 3 });
    try {
      const answer = await create({}, slow);
      const at = `/projects/${answer.project.id}`;
      for (const state of ['init', 'init', 'ready']) {
        const read = await call('GET', `${at}/branches/${answer.branch.id}`, undefined, slow);
        expect(read.body.branch.current_state).toBe(state);
        const [endpoint] = (await call('GET', `${at}/endpoints`, undefined, slow)).body.endpoints;
        expect(endpoint.current_state).toBe(state === 'ready' ? 'active' : 'init');
        expect(endpoint.region_id).toBe('aws-eu-central-1');
      }
    } finally {
      await slow.close();
    }
  });

  it('makes, reads and deletes a branch on a created project, without a database of its own', async () => {
    const { project: created } = await create();
    const at = `/projects/${created.id}/branches`;
    // The databases of the server are not counted: another test file's stand-in makes some too.
    expect(spawnSync).toHaveBeenCalled();
    vi.mocked(spawnSync).mockClear();
    const branch = await call('POST', at, {
      branch: { name: 'erp-export-1' },
      endpoints: [{ type: 'read_only' }],
    });
    expect(branch.status).toBe(201);
    expect(branch.body.endpoints[0].host).toBe(mock.endpointHost);
    const id = branch.body.branch.id;
    expect((await call('GET', `${at}/${id}`)).body.branch.name).toBe('erp-export-1');
    expect((await call('GET', `${at}/${id}`)).body.branch.current_state).toBe('ready');
    expect((await call('GET', `${at}?search=erp-export`)).body.branches).toHaveLength(1);
    expect((await call('DELETE', `${at}/${id}`)).status).toBe(200);
    expect((await call('GET', `${at}/${id}`)).status).toBe(404);
    expect(spawnSync).not.toHaveBeenCalled();
  });

  it('fail answers the next calls with the status and changes nothing', async () => {
    mock.fail(423, 2);
    for (let i = 0; i < 2; i++) {
      const locked = await call('POST', '/projects', project());
      expect(locked).toEqual({ status: 423, body: { code: '', message: 'project is locked' } });
    }
    expect(mock.projects()).toEqual([]);
    await create();
    mock.fail(503, 1);
    expect((await call('GET', '/projects')).status).toBe(503);
    expect((await call('GET', '/projects')).status).toBe(200);
  });

  it('keeps method, path and body of every Neon call and never a header', async () => {
    await call(
      'POST',
      '/projects',
      project({ region_id: 'aws-ca-central-1' }),
      mock,
      'secret-key-1',
    );
    await call('GET', '/projects?search=x', undefined, mock, 'secret-key-1');
    expect(mock.requests).toEqual([
      {
        method: 'POST',
        path: '/api/v2/projects',
        body: project({ region_id: 'aws-ca-central-1' }),
      },
      { method: 'GET', path: '/api/v2/projects?search=x', body: undefined },
    ]);
    expect(JSON.stringify(mock.requests)).not.toContain('secret-key-1');
  });

  it('refuses another key when one is given, and accepts any key when none is', async () => {
    const keyed = await startNeonMock({ port: 0, apiKey: 'right-key' });
    try {
      expect((await call('GET', '/projects', undefined, keyed, 'wrong-key')).status).toBe(401);
      expect((await call('POST', '/projects', project(), keyed, 'wrong-key')).status).toBe(401);
      expect(keyed.projects()).toEqual([]);
      expect((await call('GET', '/projects', undefined, keyed, 'right-key')).status).toBe(200);
    } finally {
      await keyed.close();
    }
    expect((await call('GET', '/projects', undefined, mock, 'some-key')).status).toBe(200);
    expect((await fetch(`${mock.apiUrl}/projects`)).status).toBe(401);
  });

  it('reset and close drop every database the stand-in made', async () => {
    const own = await startNeonMock({ port: 0 });
    const reset = (await create({}, own)).databases[0].name;
    await fetch(`${own.url}/_mock/reset`, { method: 'POST' });
    expect(exists(reset)).toBe(false);
    expect(own.requests).toEqual([]);
    const closed = [
      (await create({}, own)).databases[0].name,
      (await create({}, own)).databases[0].name,
    ];
    const kept = (await create()).databases[0].name;
    await own.close();
    expect(closed.filter(exists)).toEqual([]);
    // Another stand-in's database stays.
    expect(exists(kept)).toBe(true);
  });

  it('drops leftovers older than an hour at the first creation, and no younger one', async () => {
    const old = `erp_neon_${Math.floor(Date.now() / 1000) - 7200}_0000feed`;
    const young = `erp_neon_${Math.floor(Date.now() / 1000) - 60}_0000feed`;
    made.push(old, young);
    psql(`create database "${young}" template template0`);
    // Last: the first creation of another file's stand-in drops it too.
    psql(`create database "${old}" template template0`);
    const own = await startNeonMock({ port: 0 });
    try {
      expect(exists(old)).toBe(true);
      await create({}, own);
      expect(exists(old)).toBe(false);
      expect(exists(young)).toBe(true);
    } finally {
      await own.close();
      psql(`drop database if exists "${young}"`);
    }
  });

  it('leaves an id nobody created as T11F had it, and starts no psql for it', async () => {
    // `psql` and `runuser` of the command line stand-in are traps that leave a mark.
    const folder = mkdtempSync(join(tmpdir(), 'neon-mock-'));
    const mark = join(folder, 'started');
    for (const name of ['psql', 'runuser']) {
      writeFileSync(join(folder, name), `#!/bin/sh\necho x >> '${mark}'\nexit 1\n`);
      chmodSync(join(folder, name), 0o755);
    }
    const child = spawn(process.execPath, [SERVER, '--port', '0'], {
      // Who is not root starts psql by its full path, past the trap, unless a cluster is named
      // (`psqlCommandName` of tools/db/lib.mjs). The trap never gets as far as the cluster.
      env: { ...process.env, PATH: `${folder}:${process.env.PATH}`, PGCLUSTER: '16/main' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    try {
      const [line] = await once(child.stdout, 'data');
      const apiUrl = /NEON_API_URL=(\S+)/.exec(String(line))?.[1] as string;
      const at = { apiUrl } as Mock;
      const id = 'restless-cell-39913324';
      expect((await call('GET', `/projects/${id}`, undefined, at)).body).toEqual({
        project: { id, name: id, history_retention_seconds: 86_400 },
      });
      const branches = await call('GET', `/projects/${id}/branches`, undefined, at);
      expect(branches.body.branches).toMatchObject([{ name: 'main', current_state: 'ready' }]);
      for (const path of ['endpoints', 'connection_uri?database_name=a&role_name=b']) {
        expect((await call('GET', `/projects/${id}/${path}`, undefined, at)).status).toBe(404);
      }
      expect((await call('DELETE', `/projects/${id}`, undefined, at)).status).toBe(404);
      expect((await call('GET', '/projects', undefined, at)).body.projects).toEqual([]);
      expect(existsSync(mark)).toBe(false);
      // The trap does catch a psql: a creation starts one.
      expect((await call('POST', '/projects', project(), at)).status).toBe(500);
      expect(existsSync(mark)).toBe(true);
    } finally {
      child.kill('SIGTERM');
      await once(child, 'exit');
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('listens on 127.0.0.1 only', async () => {
    expect(DEFAULT_PORT).toBe(12113);
    expect(new URL(mock.url).hostname).toBe('127.0.0.1');
    const others = Object.values(networkInterfaces())
      .flatMap((list) => list ?? [])
      .filter((a) => a.family === 'IPv4' && !a.internal)
      .map((a) => a.address);
    for (const host of ['::1', ...others]) {
      const outcome = await new Promise<string>((done) => {
        const socket = connect({ host, port: mock.port, timeout: 2000 });
        socket.once('connect', () => {
          socket.destroy();
          done('open');
        });
        socket.once('error', () => done('refused'));
        socket.once('timeout', () => {
          socket.destroy();
          done('refused');
        });
      });
      expect(outcome, host).toBe('refused');
    }
  });
});
