// The Neon restore source (docs/design/part-38.md §2.3 `neon`; TRST1S04) against recorded
// answers (`fixtures/neon/`, shaped after Neon's OpenAPI description) with an injected `fetch`:
// the method, path and body of each call; waiting through a pending answer to a ready one; the
// bounded wait; close deletes; the window from the retention; sweep deletes only old
// `erp-restore-*` branches; a missing project id; an error answer gives `source_failed` with no
// key or body in the message; no request carries the key to another host; a Neon endpoint host
// passes the snapshot host rule and another host is refused. No hosted call is made.
import { readFileSync } from 'node:fs';
import { SnapshotError, snapshotPlatformDb } from '@erp/db';
import { describe, expect, it } from 'vitest';
import { neonProjectIdFromEnv, neonProjectIdsFromEnv, neonSource } from '../../src/restore/neon.ts';
import {
  PLATFORM_DATABASE,
  RestoreSourceError,
  type RestoreSourceRef,
  restoreSource,
} from '../../src/restore/source.ts';

const KEY = 'neon-test-key-SECRET-0123456789';
const API = 'https://console.neon.tech/api/v2';
const PROJECT = 'example-cell-00000000';
const OTHER_PROJECT = 'other-project-12345';
const RUN = '00000000-0000-4000-8000-000000000001';
const BRANCH = 'br-quiet-moon-a1b2c3';
const ENDPOINT = 'ep-calm-river-d4e5f6';
const HOST = 'ep-calm-river-d4e5f6.eu-central-1.aws.neon.tech';
const NOW = new Date('2026-12-10T09:00:00Z');
const AT = new Date('2026-12-10T08:50:00Z');

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/neon/${name}.json`, import.meta.url), 'utf8'));

interface Call {
  method: string;
  url: URL;
  headers: Record<string, string>;
  body: unknown;
  redirect: RequestRedirect | undefined;
}

type Answer = { status: number; json?: unknown };
type Route = (call: Call) => Answer | undefined;

/** A `fetch` that answers from `route` and records every call. */
function fakeNeon(route: Route): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      method: init?.method ?? 'GET',
      url: new URL(String(input)),
      headers: { ...((init?.headers as Record<string, string>) ?? {}) },
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      redirect: init?.redirect,
    };
    calls.push(call);
    const answer = route(call);
    if (!answer) throw new Error(`unexpected call ${call.method} ${call.url.pathname}`);
    return new Response(answer.json === undefined ? null : JSON.stringify(answer.json), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetch: fetchFn, calls };
}

const path = (call: Call): string => `${call.method} ${call.url.pathname}${call.url.search}`;

function clock(): { now: () => Date; sleep: (ms: number) => Promise<void>; slept: number[] } {
  let t = NOW.getTime();
  const slept: number[] = [];
  return {
    now: () => new Date(t),
    sleep: async (ms) => {
      slept.push(ms);
      t += ms;
    },
    slept,
  };
}

const projects = (map: Record<string, string>) => (databaseId: string) => map[databaseId];

async function codeAndMessage(p: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await p;
    return { code: 'accepted', message: '' };
  } catch (error) {
    if (error instanceof RestoreSourceError) return { code: error.code, message: error.message };
    return { code: 'other', message: String(error) };
  }
}

/** The usual open: no branch of the run yet, created pending, ready on the second poll. */
function openRoute(polls: { branch: number; endpoint: number }): Route {
  return (call) => {
    const p = path(call);
    if (p.startsWith(`GET /api/v2/projects/${PROJECT}/branches?`)) {
      return { status: 200, json: fixture('branches-empty') };
    }
    if (p === `POST /api/v2/projects/${PROJECT}/branches`) {
      return { status: 201, json: fixture('branch-created') };
    }
    if (p === `GET /api/v2/projects/${PROJECT}/branches/${BRANCH}`) {
      polls.branch++;
      return { status: 200, json: fixture(polls.branch < 2 ? 'branch-pending' : 'branch-ready') };
    }
    if (p === `GET /api/v2/projects/${PROJECT}/endpoints/${ENDPOINT}`) {
      polls.endpoint++;
      return {
        status: 200,
        json: fixture(polls.endpoint < 2 ? 'endpoint-init' : 'endpoint-ready'),
      };
    }
    if (p === `DELETE /api/v2/projects/${PROJECT}/branches/${BRANCH}`) {
      return { status: 200, json: fixture('delete-branch') };
    }
    return undefined;
  };
}

describe('neonSource', () => {
  it('opens one branch at the moment with a read-only endpoint, waiting until it is ready', async () => {
    const polls = { branch: 0, endpoint: 0 };
    const neon = fakeNeon(openRoute(polls));
    const c = clock();
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT, main: PROJECT }),
      fetch: neon.fetch,
      now: c.now,
      sleep: c.sleep,
    });
    expect(source.kind).toBe('neon');
    const { ref, overrides } = await source.open({ runId: RUN, at: AT, databaseIds: ['main'] });

    expect(neon.calls.map(path)).toEqual([
      `GET /api/v2/projects/${PROJECT}/branches?search=erp-restore-${RUN}&limit=100`,
      `POST /api/v2/projects/${PROJECT}/branches`,
      `GET /api/v2/projects/${PROJECT}/branches/${BRANCH}`,
      `GET /api/v2/projects/${PROJECT}/endpoints/${ENDPOINT}`,
      `GET /api/v2/projects/${PROJECT}/branches/${BRANCH}`,
      `GET /api/v2/projects/${PROJECT}/endpoints/${ENDPOINT}`,
    ]);
    expect(neon.calls[1]?.body).toEqual({
      branch: {
        name: `erp-restore-${RUN}`,
        parent_timestamp: '2026-12-10T08:50:00.000Z',
        expires_at: '2026-12-11T09:00:00Z',
      },
      endpoints: [{ type: 'read_only' }],
    });
    expect(neon.calls[1]?.headers['Content-Type']).toBe('application/json');
    expect(c.slept).toEqual([1000]);
    // One branch for both databases of the project; the overrides name the endpoint host only.
    expect(overrides).toEqual({ [PLATFORM_DATABASE]: { host: HOST }, main: { host: HOST } });
    expect(ref).toEqual({
      kind: 'neon',
      runId: RUN,
      databases: { [PLATFORM_DATABASE]: { hostId: ENDPOINT }, main: { hostId: ENDPOINT } },
      ids: { [`branch:${PROJECT}`]: BRANCH, [`endpoint:${PROJECT}`]: ENDPOINT },
    });
    // The ref holds ids only: no host, no URL, no key.
    expect(JSON.stringify(ref)).not.toMatch(/neon\.tech|postgres|password|SECRET/);
  });

  it('sends the key only in the Authorization header, only to the API host, never redirected', async () => {
    const polls = { branch: 1, endpoint: 1 };
    const neon = fakeNeon(openRoute(polls));
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: neon.fetch,
      sleep: async () => undefined,
    });
    await source.open({ runId: RUN, at: AT, databaseIds: [] });
    await source.close({
      kind: 'neon',
      runId: RUN,
      databases: {},
      ids: { [`branch:${PROJECT}`]: BRANCH },
    });
    expect(neon.calls.length).toBeGreaterThan(0);
    for (const call of neon.calls) {
      expect(call.url.origin).toBe('https://console.neon.tech');
      expect(call.headers.Authorization).toBe(`Bearer ${KEY}`);
      expect(call.redirect).toBe('error');
      const { Authorization: _auth, ...rest } = call.headers;
      expect(JSON.stringify(rest)).not.toContain(KEY);
      expect(call.url.toString()).not.toContain(KEY);
      expect(JSON.stringify(call.body ?? null)).not.toContain(KEY);
    }
  });

  it('refuses an API URL with credentials or without https, and an empty key', () => {
    const base = {
      projectIdFor: projects({ platform: PROJECT }),
      fetch: fakeNeon(() => undefined).fetch,
    };
    for (const apiUrl of [
      'http://console.neon.tech/api/v2',
      'https://user:pw@console.neon.tech/api/v2',
      'not a url',
    ]) {
      expect(() => neonSource({ ...base, apiKey: KEY, apiUrl }), apiUrl).toThrow(
        RestoreSourceError,
      );
    }
    expect(() => neonSource({ ...base, apiKey: ' ' })).toThrow(RestoreSourceError);
  });

  it('uses the configured API host for every call and no other', async () => {
    const polls = { branch: 1, endpoint: 1 };
    const inner = openRoute(polls);
    const neon = fakeNeon((call) =>
      call.url.host === 'neon.example.test'
        ? inner({
            ...call,
            url: new URL(call.url.toString().replace('neon.example.test', 'console.neon.tech')),
          })
        : undefined,
    );
    const source = neonSource({
      apiUrl: 'https://neon.example.test/api/v2',
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: neon.fetch,
      sleep: async () => undefined,
    });
    await source.open({ runId: RUN, at: AT, databaseIds: [] });
    expect(new Set(neon.calls.map((c) => c.url.host))).toEqual(new Set(['neon.example.test']));
  });

  it('gives up after the bounded wait with source_failed and deletes the branch it made', async () => {
    const neon = fakeNeon((call) => {
      const p = path(call);
      if (p.startsWith(`GET /api/v2/projects/${PROJECT}/branches?`)) {
        return { status: 200, json: fixture('branches-empty') };
      }
      if (p === `POST /api/v2/projects/${PROJECT}/branches`) {
        return { status: 201, json: fixture('branch-created') };
      }
      if (p === `GET /api/v2/projects/${PROJECT}/branches/${BRANCH}`) {
        return { status: 200, json: fixture('branch-pending') };
      }
      if (p === `GET /api/v2/projects/${PROJECT}/endpoints/${ENDPOINT}`) {
        return { status: 200, json: fixture('endpoint-init') };
      }
      if (p === `DELETE /api/v2/projects/${PROJECT}/branches/${BRANCH}`) {
        return { status: 200, json: fixture('delete-branch') };
      }
      return undefined;
    });
    const c = clock();
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: neon.fetch,
      readyTimeoutMs: 5_000,
      pollMs: 1_000,
      now: c.now,
      sleep: c.sleep,
    });
    const result = await codeAndMessage(source.open({ runId: RUN, at: AT, databaseIds: [] }));
    expect(result.code).toBe('source_failed');
    expect(c.slept.length).toBe(5);
    expect(neon.calls.map(path).at(-1)).toBe(
      `DELETE /api/v2/projects/${PROJECT}/branches/${BRANCH}`,
    );
  });

  it('makes the branch again without an expiry when the project refuses one', async () => {
    let posts = 0;
    const inner = openRoute({ branch: 1, endpoint: 1 });
    const neon = fakeNeon((call) => {
      if (path(call) === `POST /api/v2/projects/${PROJECT}/branches`) {
        posts++;
        if (posts === 1) return { status: 400, json: fixture('error') };
      }
      return inner(call);
    });
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: neon.fetch,
      sleep: async () => undefined,
    });
    const { overrides } = await source.open({ runId: RUN, at: AT, databaseIds: [] });
    expect(overrides[PLATFORM_DATABASE]).toEqual({ host: HOST });
    const bodies = neon.calls
      .filter((c) => c.method === 'POST')
      .map((c) => c.body as { branch: object });
    expect(bodies).toHaveLength(2);
    expect(bodies[0]?.branch).toHaveProperty('expires_at');
    expect(bodies[1]?.branch).not.toHaveProperty('expires_at');
  });

  it('reuses the run branch on a second open, and reopen gives the same overrides', async () => {
    const neon = fakeNeon((call) => {
      const p = path(call);
      if (p.startsWith(`GET /api/v2/projects/${PROJECT}/branches?`)) {
        return {
          status: 200,
          json: {
            branches: [(fixture('branch-ready') as { branch: unknown }).branch],
            pagination: {},
          },
        };
      }
      if (p === `GET /api/v2/projects/${PROJECT}/branches/${BRANCH}/endpoints`) {
        return {
          status: 200,
          json: { endpoints: [(fixture('endpoint-ready') as { endpoint: unknown }).endpoint] },
        };
      }
      if (p === `GET /api/v2/projects/${PROJECT}/branches/${BRANCH}`) {
        return { status: 200, json: fixture('branch-ready') };
      }
      if (p === `GET /api/v2/projects/${PROJECT}/endpoints/${ENDPOINT}`) {
        return { status: 200, json: fixture('endpoint-ready') };
      }
      return undefined;
    });
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT, main: PROJECT }),
      fetch: neon.fetch,
    });
    const opened = await source.open({ runId: RUN, at: AT, databaseIds: ['main'] });
    expect(neon.calls.some((c) => c.method === 'POST')).toBe(false);
    neon.calls.length = 0;
    expect(await source.reopen(opened.ref)).toEqual(opened.overrides);
    // The branch is looked at first: only the run's own copy is read.
    expect(neon.calls.map(path)).toEqual([
      `GET /api/v2/projects/${PROJECT}/branches/${BRANCH}`,
      `GET /api/v2/projects/${PROJECT}/endpoints/${ENDPOINT}`,
    ]);
  });

  it('close deletes every branch of the ref, is safe twice, and waits through a locked project', async () => {
    const deleted: string[] = [];
    let locked = 1;
    const gone = new Set<string>();
    const neon = fakeNeon((call) => {
      const look = /^GET \/api\/v2\/projects\/[^/]+\/branches\/([^/?]+)$/.exec(path(call));
      // Still named after its deletion here, so the second close meets the 404 of the deletion.
      if (look) {
        return { status: 200, json: { branch: { id: look[1], name: `erp-restore-${RUN}` } } };
      }
      const m = /^DELETE \/api\/v2\/projects\/([^/]+)\/branches\/([^/?]+)$/.exec(path(call));
      if (!m) return undefined;
      if (locked-- > 0) return { status: 423, json: fixture('error') };
      if (gone.has(m[2] as string)) return { status: 404, json: fixture('error') };
      gone.add(m[2] as string);
      deleted.push(`${m[1]}/${m[2]}`);
      return { status: 200, json: fixture('delete-branch') };
    });
    const c = clock();
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT, b: OTHER_PROJECT }),
      fetch: neon.fetch,
      now: c.now,
      sleep: c.sleep,
    });
    const ref: RestoreSourceRef = {
      kind: 'neon',
      runId: RUN,
      databases: { platform: { hostId: ENDPOINT }, b: { hostId: 'ep-other-777777' } },
      ids: {
        [`branch:${PROJECT}`]: BRANCH,
        [`endpoint:${PROJECT}`]: ENDPOINT,
        [`branch:${OTHER_PROJECT}`]: 'br-other-777777',
        [`endpoint:${OTHER_PROJECT}`]: 'ep-other-777777',
      },
    };
    await source.close(ref);
    expect(deleted).toEqual([`${PROJECT}/${BRANCH}`, `${OTHER_PROJECT}/br-other-777777`]);
    expect(c.slept).toEqual([1000]);
    await source.close(ref);
    expect(deleted).toHaveLength(2);
    // A ref that is not Neon's is refused before any call.
    const before = neon.calls.length;
    expect((await codeAndMessage(source.close({ ...ref, kind: 'fake' }))).code).toBe(
      'source_unavailable',
    );
    expect(
      (await codeAndMessage(source.close({ ...ref, ids: { [`branch:${PROJECT}`]: '../x' } }))).code,
    ).toBe('source_refused');
    expect(neon.calls.length).toBe(before);
  });

  describe('a stored ref that names what the run did not make', () => {
    const NAME = `erp-restore-${RUN}`;
    interface Made {
      branch?: Record<string, unknown>;
      endpoint?: Record<string, unknown>;
    }
    /** Neon with the run's branch and endpoint, changed as given; its source and its calls. */
    const neonWith = ({ branch, endpoint }: Made = {}) => {
      const neon = fakeNeon((call) => {
        const p = path(call);
        if (call.method === 'DELETE') return { status: 200, json: fixture('delete-branch') };
        const id = decodeURIComponent(p.split('/').at(-1) as string);
        if (/\/branches\/[^/]+$/.test(p)) {
          return {
            status: 200,
            json: { branch: { id, name: NAME, default: false, protected: false, ...branch } },
          };
        }
        if (/\/endpoints\/[^/]+$/.test(p)) {
          return {
            status: 200,
            json: {
              endpoint: { id, branch_id: BRANCH, type: 'read_only', host: HOST, ...endpoint },
            },
          };
        }
        return undefined;
      });
      const source = neonSource({
        apiKey: KEY,
        projectIdFor: projects({ platform: PROJECT, main: PROJECT, b: OTHER_PROJECT }),
        projectIds: () => [PROJECT, OTHER_PROJECT],
        fetch: neon.fetch,
      });
      return { source, calls: neon.calls };
    };
    const good: RestoreSourceRef = {
      kind: 'neon',
      runId: RUN,
      databases: { platform: { hostId: ENDPOINT }, main: { hostId: ENDPOINT } },
      ids: { [`branch:${PROJECT}`]: BRANCH, [`endpoint:${PROJECT}`]: ENDPOINT },
    };
    const deletes = (calls: Call[]) => calls.filter((c) => c.method === 'DELETE').map(path);

    it('the run’s own ref is read and deleted', async () => {
      const { source, calls } = neonWith();
      expect(await source.reopen(good)).toEqual({ platform: { host: HOST }, main: { host: HOST } });
      await source.close(good);
      expect(deletes(calls)).toEqual([`DELETE /api/v2/projects/${PROJECT}/branches/${BRANCH}`]);
    });

    it('a project that is not configured is asked nothing and nothing in it is deleted', async () => {
      const ref: RestoreSourceRef = {
        ...good,
        databases: { main: { hostId: ENDPOINT } },
        ids: {
          ...good.ids,
          'branch:not-configured-99999': BRANCH,
          'endpoint:not-configured-99999': ENDPOINT,
        },
      };
      const { source, calls } = neonWith();
      expect((await codeAndMessage(source.close(ref))).code).toBe('source_refused');
      expect((await codeAndMessage(source.reopen(ref))).code).toBe('source_refused');
      expect(calls).toEqual([]);
    });

    it.each([
      ['another name', { name: 'production' }],
      ['the name of another run', { name: 'erp-restore-00000000-0000-4000-8000-000000000002' }],
      ['a longer name', { name: `${NAME}-2` }],
      ['the default branch', { default: true }],
      ['a protected branch', { protected: true }],
      ['another branch in the answer', { id: 'br-production-main' }],
    ])('a branch with %s is neither deleted nor read', async (_title, branch) => {
      const { source, calls } = neonWith({ branch });
      const closed = await codeAndMessage(source.close(good));
      expect(closed.code).toBe('source_refused');
      expect(closed.message).not.toMatch(/br-|example-cell|production/);
      expect((await codeAndMessage(source.reopen(good))).code).toBe('source_refused');
      expect(deletes(calls)).toEqual([]);
    });

    it.each([
      ['that writes', { type: 'read_write' }],
      ['of another branch', { branch_id: 'br-production-main' }],
      ['with no kind in the answer', { type: undefined }],
    ])('an endpoint %s is not read from', async (_title, endpoint) => {
      const { source } = neonWith({ endpoint });
      expect((await codeAndMessage(source.reopen(good))).code).toBe('source_refused');
    });

    it('a database is read from its own project only, and an endpoint needs its branch', async () => {
      const { source } = neonWith();
      for (const ref of [
        { ...good, databases: { b: { hostId: ENDPOINT } } },
        { ...good, databases: { main: { hostId: 'ep-other-777777' } } },
        { ...good, ids: { [`endpoint:${PROJECT}`]: ENDPOINT } },
        { ...good, runId: 'x' },
        { ...good, ids: null },
        { ...good, ids: { 'role:x': 'y' } },
        { ...good, databases: { unknown: { hostId: ENDPOINT } } },
      ]) {
        expect((await codeAndMessage(source.reopen(ref as RestoreSourceRef))).code).toBe(
          'source_refused',
        );
      }
    });

    it('open does not take a default or protected branch for the run’s copy', async () => {
      for (const mark of [{ default: true }, { protected: true }]) {
        const neon = fakeNeon((call) =>
          path(call).includes('/branches?')
            ? {
                status: 200,
                json: { branches: [{ id: BRANCH, name: NAME, ...mark }], pagination: {} },
              }
            : undefined,
        );
        const source = neonSource({
          apiKey: KEY,
          projectIdFor: projects({ platform: PROJECT }),
          fetch: neon.fetch,
        });
        const opened = source.open({ runId: RUN, at: AT, databaseIds: [] });
        expect((await codeAndMessage(opened)).code).toBe('source_refused');
        expect(neon.calls).toHaveLength(1);
      }
    });
  });

  it('answers the window from the project history retention', async () => {
    const neon = fakeNeon((call) =>
      path(call) === `GET /api/v2/projects/${PROJECT}`
        ? { status: 200, json: fixture('project') }
        : undefined,
    );
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: neon.fetch,
      now: () => NOW,
    });
    expect(await source.window()).toEqual(new Date(NOW.getTime() - 604_800_000));
    expect(neon.calls.map(path)).toEqual([`GET /api/v2/projects/${PROJECT}`]);
  });

  it('sweep deletes only erp-restore-* branches created before the moment, across pages', async () => {
    const neon = fakeNeon((call) => {
      const p = path(call);
      if (p === `GET /api/v2/projects/${PROJECT}/branches?search=erp-restore-&limit=100`) {
        return { status: 200, json: fixture('branches-page-1') };
      }
      if (
        p ===
        `GET /api/v2/projects/${PROJECT}/branches?search=erp-restore-&limit=100&cursor=cursor-2`
      ) {
        return { status: 200, json: fixture('branches-page-2') };
      }
      if (/^DELETE \/api\/v2\/projects\/[^/]+\/branches\/[^/]+$/.test(p)) {
        return { status: 200, json: fixture('delete-branch') };
      }
      return undefined;
    });
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: neon.fetch,
    });
    const removed = await source.sweep(new Date('2026-12-09T09:00:00Z'));
    expect(removed).toBe(2);
    expect(neon.calls.filter((c) => c.method === 'DELETE').map(path)).toEqual([
      `DELETE /api/v2/projects/${PROJECT}/branches/br-old-one-111111`,
      `DELETE /api/v2/projects/${PROJECT}/branches/br-old-two-444444`,
    ]);
  });

  it('sweep refuses an invalid moment before any call, so it never deletes every branch', async () => {
    const neon = fakeNeon(() => undefined);
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: neon.fetch,
    });
    expect((await codeAndMessage(source.sweep(new Date(Number.NaN)))).code).toBe(
      'source_unavailable',
    );
    expect(neon.calls).toHaveLength(0);
  });

  it('bounds each call: a hung answer ends as source_failed with no key or URL', async () => {
    let signal: AbortSignal | undefined;
    const hung = (async (_input: string | URL | Request, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    }) as typeof fetch;
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: hung,
      callTimeoutMs: 20,
    });
    const { code, message } = await codeAndMessage(source.window());
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(code).toBe('source_failed');
    expect(message).not.toContain(KEY);
    expect(message).not.toMatch(/https?:|console\.neon\.tech/);
  });

  it('refuses a database without a project id with source_unavailable, before any call', async () => {
    const neon = fakeNeon(() => undefined);
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: neonProjectIdFromEnv({ NEON_PROJECT_ID: PROJECT }),
      fetch: neon.fetch,
    });
    const result = await codeAndMessage(
      source.open({ runId: RUN, at: AT, databaseIds: ['main', 'b'] }),
    );
    expect(result.code).toBe('source_unavailable');
    expect(neon.calls).toHaveLength(0);
  });

  it('reads the project of each database by its computed name', () => {
    const env = {
      NEON_PROJECT_ID: PROJECT,
      NEON_PROJECT_ID_B: OTHER_PROJECT,
      NEON_PROJECT_IDX: 'no',
    };
    const of = neonProjectIdFromEnv(env);
    expect([of('platform'), of('main'), of('b'), of('c'), of('../x')]).toEqual([
      PROJECT,
      PROJECT,
      OTHER_PROJECT,
      undefined,
      undefined,
    ]);
    expect(neonProjectIdsFromEnv(env).sort()).toEqual([OTHER_PROJECT, PROJECT].sort());
  });

  it('one branch per project: another tenant database gets its own project branch', async () => {
    const routes =
      (project: string, branch: string, endpoint: string, host: string): Route =>
      (call) => {
        const p = path(call);
        if (p.startsWith(`GET /api/v2/projects/${project}/branches?`))
          return { status: 200, json: fixture('branches-empty') };
        if (p === `POST /api/v2/projects/${project}/branches`) {
          return {
            status: 201,
            json: {
              branch: { id: branch, name: `erp-restore-${RUN}`, current_state: 'ready' },
              endpoints: [{ id: endpoint, host, type: 'read_only', current_state: 'idle' }],
            },
          };
        }
        if (p === `GET /api/v2/projects/${project}/branches/${branch}`) {
          return {
            status: 200,
            json: { branch: { id: branch, name: `erp-restore-${RUN}`, current_state: 'ready' } },
          };
        }
        if (p === `GET /api/v2/projects/${project}/endpoints/${endpoint}`) {
          return {
            status: 200,
            json: { endpoint: { id: endpoint, host, type: 'read_only', current_state: 'idle' } },
          };
        }
        return undefined;
      };
    const a = routes(PROJECT, BRANCH, ENDPOINT, HOST);
    const b = routes(
      OTHER_PROJECT,
      'br-other-777777',
      'ep-other-777777',
      'ep-other-777777.us-east-2.aws.neon.tech',
    );
    const neon = fakeNeon((call) => a(call) ?? b(call));
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: neonProjectIdFromEnv({
        NEON_PROJECT_ID: PROJECT,
        NEON_PROJECT_ID_B: OTHER_PROJECT,
      }),
      fetch: neon.fetch,
    });
    const { overrides, ref } = await source.open({
      runId: RUN,
      at: AT,
      databaseIds: ['main', 'b'],
    });
    expect(overrides).toEqual({
      platform: { host: HOST },
      main: { host: HOST },
      b: { host: 'ep-other-777777.us-east-2.aws.neon.tech' },
    });
    expect(neon.calls.filter((c) => c.method === 'POST')).toHaveLength(2);
    expect(Object.keys(ref.ids).sort()).toEqual(
      [
        `branch:${OTHER_PROJECT}`,
        `branch:${PROJECT}`,
        `endpoint:${OTHER_PROJECT}`,
        `endpoint:${PROJECT}`,
      ].sort(),
    );
  });

  it('an error answer gives source_failed with the status only: no key, body or URL', async () => {
    const neon = fakeNeon(() => ({ status: 500, json: fixture('error') }));
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: neon.fetch,
    });
    for (const call of [
      source.window(),
      source.open({ runId: RUN, at: AT, databaseIds: [] }),
      source.sweep(NOW),
      source.close({
        kind: 'neon',
        runId: RUN,
        databases: {},
        ids: { [`branch:${PROJECT}`]: BRANCH },
      }),
    ]) {
      const { code, message } = await codeAndMessage(call);
      expect(code).toBe('source_failed');
      expect(message).toContain('HTTP 500');
      expect(message).not.toContain(KEY);
      expect(message).not.toContain('RECORDED-SECRET-BODY');
      expect(message).not.toMatch(/https?:|console\.neon\.tech|example-cell/);
    }
    // A network failure says no more.
    const down = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: (async () => {
        throw new Error(`connect ECONNREFUSED ${API} ${KEY}`);
      }) as typeof fetch,
    });
    const { code, message } = await codeAndMessage(down.window());
    expect(code).toBe('source_failed');
    expect(message).not.toContain(KEY);
    expect(message).not.toContain('console.neon.tech');
  });

  it('refuses an endpoint host that is not a Neon host', async () => {
    const inner = openRoute({ branch: 1, endpoint: 1 });
    const neon = fakeNeon((call) => {
      const answer = inner(call);
      if (path(call) === `GET /api/v2/projects/${PROJECT}/endpoints/${ENDPOINT}`) {
        return {
          status: 200,
          json: {
            endpoint: {
              id: ENDPOINT,
              host: 'db.evil.example',
              type: 'read_only',
              current_state: 'active',
            },
          },
        };
      }
      return answer;
    });
    const source = neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: neon.fetch,
      sleep: async () => undefined,
    });
    expect((await codeAndMessage(source.open({ runId: RUN, at: AT, databaseIds: [] }))).code).toBe(
      'source_failed',
    );
    expect(neon.calls.map(path).at(-1)).toBe(
      `DELETE /api/v2/projects/${PROJECT}/branches/${BRANCH}`,
    );
  });

  it('registers the Neon host suffix: a Neon endpoint host passes the snapshot host rule, another is refused', () => {
    neonSource({
      apiKey: KEY,
      projectIdFor: projects({ platform: PROJECT }),
      fetch: fakeNeon(() => undefined).fetch,
    });
    // Building the handle applies the host rule; no connection is opened until a query.
    expect(() => snapshotPlatformDb({ host: HOST })).not.toThrow();
    let refused: unknown;
    try {
      snapshotPlatformDb({ host: 'db.evil.example' });
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(SnapshotError);
    expect((refused as SnapshotError).code).toBe('snapshot_host_refused');
    expect(() => snapshotPlatformDb({ host: 'neon.tech.evil.example' })).toThrow(SnapshotError);
  });

  it('restoreSource selects neon with a key and a project, and refuses without them', async () => {
    const withAll = restoreSource({
      RESTORE_SOURCE: 'neon',
      NEON_API_KEY: KEY,
      NEON_PROJECT_ID: PROJECT,
    });
    expect(withAll.kind).toBe('neon');
    for (const env of [
      { RESTORE_SOURCE: 'neon', NEON_PROJECT_ID: PROJECT },
      { RESTORE_SOURCE: 'neon', NEON_API_KEY: KEY },
      {
        RESTORE_SOURCE: 'neon',
        NEON_API_KEY: KEY,
        NEON_PROJECT_ID: PROJECT,
        NEON_API_URL: 'http://x.example',
      },
    ]) {
      const source = restoreSource(env);
      expect(source.kind).toBe('neon');
      expect((await codeAndMessage(source.window())).code).toBe('source_unavailable');
    }
  });
});
