// The host `neon` against the stand-in `tools/neon-mock` (TS6BS05, docs/design/part-30.md 2.10
// stage 2), which puts a local database behind each project. A slow test: collected only with
// ERP_SLOW_TESTS=1 (vitest.config.ts). The stand-in drops its databases `erp_neon_…`.
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startNeonMock } from '../../../../tools/neon-mock/server.mjs';
import {
  type CreateInput,
  HostError,
  type HostOptions,
  hostFor,
  type ProviderRef,
} from '../../src/hosts/index.ts';

const KEY = 'neon-mock-key-SECRET';
const CASE_MS = 60_000;

let mock: Awaited<ReturnType<typeof startNeonMock>>;
beforeAll(async () => {
  mock = await startNeonMock({ port: 0, apiKey: KEY });
});
afterEach(async () => {
  await fetch(`${mock.url}/_mock/reset`, { method: 'POST' });
  await readyAfter(2);
}, CASE_MS);
afterAll(() => mock.close(), CASE_MS);

const control = (path: string, body: object) =>
  fetch(`${mock.url}/_mock/${path}`, { method: 'POST', body: JSON.stringify(body) });
const readyAfter = (reads: number) => control('config', { readyAfter: reads });

/** The host at the stand-in; it sleeps for no time, and its pauses are kept. */
function neon(options: HostOptions = {}, at = mock) {
  const slept: number[] = [];
  const host = hostFor('neon', {
    env: { NEON_API_KEY: KEY, NEON_API_URL: at.apiUrl },
    sleep: async (ms) => {
      slept.push(ms);
    },
    ...options,
  });
  const saved: ProviderRef[] = [];
  const create = (more: Partial<CreateInput> = {}) =>
    host.create({
      id: 'acme',
      kind: 'dedicated',
      region: 'eu',
      providerRef: {},
      saveRef: async (ref) => {
        saved.push(ref);
      },
      ...more,
    });
  const remove = (providerRef: ProviderRef = {}) => host.remove({ id: 'acme', providerRef });
  const find = async (providerRef: ProviderRef = {}) =>
    (await host.find?.({ id: 'acme', providerRef })) ?? null;
  return { create, find, remove, saved, slept };
}

const posts = (at = mock) => at.requests.filter((r) => r.method === 'POST');
const paths = () => mock.requests.map((r) => `${r.method} ${r.path.replace('/api/v2', '')}`);

async function refusal(run: Promise<unknown>): Promise<HostError> {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof HostError)) throw new Error('not refused with a HostError');
  expect(`${error.stack}`).not.toContain(KEY);
  return error;
}

/** `select 1` over the owner URL, with the name of the database it reached. */
async function reach(ownerUrl: string): Promise<{ one: number; database: string }> {
  const sql = postgres(ownerUrl, { max: 1, onnotice: () => {} });
  try {
    const [row] = await sql`select 1 as one, current_database()::text as database`;
    return row as { one: number; database: string };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/** A project another program made at the stand-in. */
async function foreignProject(name: string): Promise<string> {
  const response = await fetch(`${mock.apiUrl}/projects`, {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY}` },
    body: JSON.stringify({
      project: {
        name,
        region_id: 'aws-eu-central-1',
        pg_version: 16,
        branch: { database_name: 'erp', role_name: 'erp_owner' },
      },
    }),
  });
  const { project } = (await response.json()) as { project: { id: string } };
  mock.requests.length = 0;
  return project.id;
}

describe('create', () => {
  it.each([
    ['dedicated', 300],
    ['shared', -1],
  ] as const)(
    'makes a project for a %s database, which answers select 1',
    async (kind, suspend) => {
      const n = neon();
      const made = await n.create({ kind });
      expect(posts().map((r) => r.body)).toEqual([
        {
          project: {
            name: 'erp-acme',
            region_id: 'aws-eu-central-1',
            pg_version: 16,
            history_retention_seconds: 2_592_000,
            default_endpoint_settings: { suspend_timeout_seconds: suspend },
            branch: { database_name: 'erp', role_name: 'erp_owner' },
            store_passwords: true,
          },
        },
      ]);
      const [project] = mock.projects();
      expect(await reach(made.ownerUrl)).toEqual({ one: 1, database: project?.database });
      expect(made.poolerHost).toBe(mock.endpointHost);
      expect(made.providerRef).toEqual({
        projectId: project?.id,
        branchId: expect.stringMatching(/^br-/),
        endpointId: expect.stringMatching(/^ep-/),
        database: 'erp',
        role: 'erp_owner',
      });
      expect(n.saved).toEqual([made.providerRef]);
    },
    CASE_MS,
  );

  it(
    'uses the project of the stored reference, without a search',
    async () => {
      const first = await neon().create();
      mock.requests.length = 0;
      const again = neon();
      expect(await again.create({ providerRef: first.providerRef })).toEqual(first);
      expect(again.saved).toEqual([first.providerRef]);
      expect(paths()[0]).toBe(`GET /projects/${first.providerRef.projectId}`);
      expect([posts().length, mock.projects().length]).toEqual([0, 1]);
      expect((await reach(first.ownerUrl)).one).toBe(1);
    },
    CASE_MS,
  );

  it(
    'adopts the project of its name when the reference was lost, among others like it',
    async () => {
      for (const name of ['erp-acme2', 'erp-acm', 'x-erp-acme']) await foreignProject(name);
      const lost = new Error('the platform database is down');
      const saveRef = () => Promise.reject(lost);
      // What the caller's own function throws passes through, and the project is left.
      await expect(neon().create({ saveRef })).rejects.toBe(lost);
      const again = await neon().create();
      expect(paths()).toContain('GET /projects?search=erp-acme&limit=400');
      expect(posts()).toHaveLength(1);
      expect(mock.projects().filter((p) => p.name === 'erp-acme')).toEqual([
        expect.objectContaining({ id: again.providerRef.projectId }),
      ]);
      expect((await reach(again.ownerUrl)).one).toBe(1);
      expect(await neon().create({ providerRef: again.providerRef })).toEqual(again);
    },
    CASE_MS,
  );

  it(
    'asks again when the list left projects out, and goes on once it is complete',
    async () => {
      const first = await neon().create();
      mock.hideProjects(1);
      const again = neon();
      expect(await again.create()).toEqual(first);
      expect(again.slept).toEqual([1_000]);
      expect(posts()).toHaveLength(1);
    },
    CASE_MS,
  );

  it(
    'fails when the list stays incomplete, and makes no second project',
    async () => {
      await neon().create();
      mock.requests.length = 0;
      mock.hideProjects(Number.POSITIVE_INFINITY);
      const n = neon({ readyTimeoutMs: 100 });
      for (const run of [n.create, n.remove]) {
        const error = await refusal(run());
        expect([error.code, error.message]).toEqual([
          'failed',
          'Neon list projects: the list stayed incomplete',
        ]);
      }
      expect(new Set(paths())).toEqual(new Set(['GET /projects?search=erp-acme&limit=400']));
      expect([mock.requests.length > 2, n.saved, mock.projects().length]).toEqual([true, [], 1]);
    },
    CASE_MS,
  );

  it(
    'says what to check when the plan refuses the history, and takes a shorter one',
    async () => {
      const small = await startNeonMock({ port: 0, apiKey: KEY, maxHistorySeconds: 21_600 });
      try {
        const n = neon({}, small);
        const error = await refusal(n.create());
        expect([error.code, error.message]).toEqual([
          'failed',
          "Neon refused the project: check the plan's restore history (30 days needed) and project limit (HTTP status 400)",
        ]);
        expect([posts(small).length, small.projects().length, n.saved]).toEqual([1, 0, []]);
        await neon({ historySeconds: 21_600 }, small).create();
        expect(small.projects()[0]?.history_retention_seconds).toBe(21_600);
      } finally {
        await small.close();
      }
    },
    CASE_MS,
  );

  it(
    'saves the reference before it waits, and a later run goes on with it',
    async () => {
      const n = neon({ readyTimeoutMs: 0 });
      let callsAtSave = 0;
      let ref: ProviderRef = {};
      const saveRef = async (given: ProviderRef) => {
        ref = given;
        callsAtSave = mock.requests.length;
      };
      expect((await refusal(n.create({ saveRef }))).message).toBe(
        'the Neon project was not ready within 0 s',
      );
      expect(mock.requests[callsAtSave - 1]?.method).toBe('POST');
      expect(mock.requests[callsAtSave]?.path).toContain(`/branches/${ref.branchId}`);
      expect((await neon().create({ providerRef: ref })).providerRef).toEqual(ref);
      expect([posts().length, mock.projects().length]).toEqual([1, 1]);
    },
    CASE_MS,
  );

  it.each([1, 3])(
    'waits until the branch is ready, at read %i',
    async (reads) => {
      await readyAfter(reads);
      const n = neon();
      const { providerRef } = await n.create();
      const { projectId, branchId, endpointId } = providerRef;
      expect(n.slept).toEqual(Array(reads - 1).fill(1_000));
      expect(paths().filter((p) => p.endsWith(`/branches/${branchId}`))).toHaveLength(reads);
      expect(paths().at(-1)).toBe(`GET /projects/${projectId}/endpoints/${endpointId}`);
    },
    CASE_MS,
  );

  it('refuses the region ca, and an id that is none, without a request', async () => {
    const n = neon();
    expect((await refusal(n.create({ region: 'ca' }))).code).toBe('region');
    expect((await refusal(n.create({ id: 'acme-1' }))).code).toBe('name');
    expect([mock.requests, n.saved]).toEqual([[], []]);
  });

  it('says the status when the key is refused, and no more', async () => {
    const n = neon({ env: { NEON_API_KEY: 'other-key', NEON_API_URL: mock.apiUrl } });
    const error = await refusal(n.create());
    expect([error.code, error.status]).toEqual(['failed', 401]);
    expect(mock.projects()).toEqual([]);
  });
});

describe('find', () => {
  const onlyReads = () => expect(paths().filter((p) => !p.startsWith('GET'))).toEqual([]);

  it(
    'answers the owner URL of the project, by reference and by exact name, and only reads',
    async () => {
      const { ownerUrl, providerRef } = await neon().create();
      await foreignProject('erp-acme2');
      const found = { ownerUrl, providerRef };
      expect(await neon().find(providerRef)).toEqual(found);
      expect(paths()).not.toContain('GET /projects?search=erp-acme&limit=400');
      expect(await neon().find()).toEqual(found);
      expect((await reach(ownerUrl)).one).toBe(1);
      onlyReads();
      expect(mock.projects()).toHaveLength(2);
    },
    CASE_MS,
  );

  it(
    'answers null without a project, and never one of another name',
    async () => {
      const other = await foreignProject('production');
      expect(await neon().find()).toBeNull();
      expect((await refusal(neon().find({ projectId: other }))).code).toBe('mismatch');
      const { providerRef } = await neon().create();
      await neon().remove(providerRef);
      mock.requests.length = 0;
      expect(await neon().find(providerRef)).toBeNull();
      onlyReads();
    },
    CASE_MS,
  );

  it(
    'waits as long as create does, and refuses after it',
    async () => {
      await readyAfter(3);
      await foreignProject('erp-acme');
      expect((await refusal(neon({ readyTimeoutMs: 0 }).find())).message).toBe(
        'the Neon project was not ready within 0 s',
      );
      const n = neon();
      expect((await n.find())?.providerRef.database).toBe('erp');
      expect(n.slept).toEqual([1_000]);
      onlyReads();
    },
    CASE_MS,
  );
});

describe('remove', () => {
  it(
    'deletes the project through a lock, and again is done',
    async () => {
      const { providerRef, ownerUrl } = await neon().create();
      mock.requests.length = 0;
      const n = neon();
      let deletes = 0;
      const lockedFetch: typeof fetch = async (input, init) => {
        if (init?.method === 'DELETE' && ++deletes <= 2) mock.fail(423);
        return await fetch(input, init);
      };
      const through = neon({ fetch: lockedFetch });
      await through.remove(providerRef);
      expect(through.slept).toEqual([1_000, 1_000]);
      expect(paths().filter((p) => p.startsWith('DELETE'))).toHaveLength(3);
      expect(mock.projects()).toEqual([]);
      await expect(reach(ownerUrl)).rejects.toMatchObject({ code: '3D000' });
      await n.remove(providerRef);
      await n.remove();
    },
    CASE_MS,
  );

  it(
    'finds the project by its exact name without a reference',
    async () => {
      const other = await foreignProject('erp-acme2');
      await neon().create();
      await neon().remove();
      expect(mock.projects().map((p) => p.id)).toEqual([other]);
    },
    CASE_MS,
  );

  it(
    'never deletes a project of another name',
    async () => {
      const projectId = await foreignProject('production');
      const n = neon();
      expect((await refusal(n.remove({ projectId }))).code).toBe('mismatch');
      expect((await refusal(n.create({ providerRef: { projectId } }))).code).toBe('mismatch');
      await n.remove();
      expect(paths().filter((p) => !p.startsWith('GET'))).toEqual([]);
      expect(mock.projects().map((p) => p.id)).toEqual([projectId]);
    },
    CASE_MS,
  );
});
