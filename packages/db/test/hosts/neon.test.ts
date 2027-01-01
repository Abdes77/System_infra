// The host `neon` with an injected `fetch` that answers as Neon does (TS6BS05): what the stand-in,
// whose endpoints are on this machine, cannot show. The `.neon.tech` hosts, the parameters of the
// owner URL, answers that are refused, and that no error says a key, a password or a URL. No
// hosted call is made. The whole life of a project is in `neon.slow.test.ts`.
import { inspect } from 'node:util';
import { describe, expect, it, vi } from 'vitest';
import { HostError, type HostOptions, hostFor, type ProviderRef } from '../../src/hosts/index.ts';

const KEY = 'neon-test-key-SECRET-0123456789';
const PASSWORD = 'npg_SECRETpassword';
const PROJECT = 'restless-cell-39913324';
const BRANCH = 'br-quiet-moon-a1b2c3';
const ENDPOINT = 'ep-calm-river-d4e5f6';
const HOST = `${ENDPOINT}.eu-central-1.aws.neon.tech`;
const POOLER = `${ENDPOINT}-pooler.eu-central-1.aws.neon.tech`;
const REF = {
  projectId: PROJECT,
  branchId: BRANCH,
  endpointId: ENDPOINT,
  database: 'erp',
  role: 'erp_owner',
};

// biome-ignore lint/suspicious/noExplicitAny: the answers are JSON of many shapes.
type Json = any;
type Answer = { status: number; json?: Json };

const uriOf = (host = HOST, query = '?sslmode=require&channel_binding=require') =>
  `postgresql://erp_owner:${PASSWORD}@${host}/erp${query}`;
const project = (more: object = {}) => ({
  id: PROJECT,
  name: 'erp-acme',
  region_id: 'aws-eu-central-1',
  pg_version: 16,
  ...more,
});
const endpoint = (more: object = {}) => ({
  id: ENDPOINT,
  branch_id: BRANCH,
  type: 'read_write',
  host: HOST,
  current_state: 'idle',
  ...more,
});
const created = (uri = uriOf(), poolerHost: unknown = POOLER) => ({
  project: project(),
  branch: { id: BRANCH, name: 'main', current_state: 'init' },
  endpoints: [endpoint({ current_state: 'init' })],
  connection_uris: [
    { connection_uri: uri, connection_parameters: { host: HOST, pooler_host: poolerHost } },
  ],
});

/** Neon with no project yet; `more` answers a call, by method and path, in another way. */
function neon(more: Record<string, Answer | (() => Answer)> = {}, options: HostOptions = {}) {
  const at = `/projects/${PROJECT}`;
  const answers: typeof more = {
    'GET /projects': { status: 200, json: { projects: [], pagination: {} } },
    'POST /projects': { status: 201, json: created() },
    [`GET ${at}`]: { status: 200, json: { project: project() } },
    [`DELETE ${at}`]: { status: 200, json: { project: project() } },
    [`GET ${at}/endpoints`]: { status: 200, json: { endpoints: [endpoint()] } },
    [`GET ${at}/branches/${BRANCH}`]: {
      status: 200,
      json: { branch: { id: BRANCH, current_state: 'ready' } },
    },
    [`GET ${at}/endpoints/${ENDPOINT}`]: { status: 200, json: { endpoint: endpoint() } },
    [`GET ${at}/connection_uri`]: { status: 200, json: { uri: uriOf() } },
    ...more,
  };
  const calls: string[] = [];
  const fetchFn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    expect(url.origin).toBe('https://console.neon.tech');
    const call = `${init.method} ${url.pathname.replace('/api/v2', '')}`;
    calls.push(call);
    const answer = answers[call];
    if (!answer) throw new Error(`unexpected call ${call}`);
    const { status, json } = typeof answer === 'function' ? answer() : answer;
    return Response.json(json ?? { message: `${KEY} ${uriOf()}` }, { status });
  }) as typeof fetch;
  const host = hostFor('neon', {
    env: { NEON_API_KEY: KEY },
    fetch: fetchFn,
    sleep: async () => {},
    readyTimeoutMs: 20,
    ...options,
  });
  const saved: ProviderRef[] = [];
  return {
    calls,
    saved,
    create: (providerRef: ProviderRef = {}) =>
      host.create({
        id: 'acme',
        kind: 'dedicated',
        region: 'eu',
        providerRef,
        saveRef: async (ref) => {
          saved.push(ref);
        },
      }),
    remove: (providerRef: ProviderRef = {}) => host.remove({ id: 'acme', providerRef }),
  };
}

/** The `HostError` of `run`, checked to say nothing secret, its stack included. */
async function refusal(run: Promise<unknown>): Promise<HostError> {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof HostError)) throw new Error('not refused with a HostError');
  expect(error.cause).toBeUndefined();
  for (const text of [error.message, String(error.stack), inspect(error, { depth: 9 })]) {
    expect(text).not.toContain(KEY);
    expect(text).not.toContain(PASSWORD);
    expect(text).not.toMatch(/https?:|postgres(ql)?:\/\/|neon\.tech/);
  }
  return error;
}

const posts = (calls: string[]) => calls.filter((c) => c.startsWith('POST')).length;

describe('the hosts and the owner URL', () => {
  it('answers the direct host in the owner URL and the pooler Neon named', async () => {
    const n = neon();
    expect(await n.create()).toEqual({
      ownerUrl: `postgresql://erp_owner:${PASSWORD}@${HOST}:5432/erp?sslmode=verify-full&channel_binding=require`,
      poolerHost: POOLER,
      providerRef: REF,
    });
    expect(n.saved).toEqual([REF]);
    expect(n.calls).not.toContain(`GET /projects/${PROJECT}/connection_uri`);
  });

  it('answers the same for a project that is adopted, or stored', async () => {
    const expected = await neon().create();
    const list = { status: 200, json: { projects: [project()], pagination: { cursor: '' } } };
    const adopted = neon({ 'GET /projects': list });
    expect(await adopted.create()).toEqual(expected);
    const stored = neon();
    expect(await stored.create(REF)).toEqual(expected);
    expect(posts([...adopted.calls, ...stored.calls])).toBe(0);
    expect(stored.calls).not.toContain('GET /projects');
  });

  it('keeps sslmode and channel_binding only, and always asks for verify-full', async () => {
    const queryOf = async (query: string) => {
      const json = created(uriOf(HOST, query));
      const { ownerUrl } = await neon({ 'POST /projects': { status: 201, json } }).create();
      return new URL(ownerUrl).search;
    };
    expect(await queryOf('')).toBe('?sslmode=verify-full');
    expect(await queryOf('?sslmode=disable')).toBe('?sslmode=verify-full');
    expect(await queryOf('?options=endpoint%3Dx&channel_binding=prefer&application_name=x#x')).toBe(
      '?sslmode=verify-full&channel_binding=prefer',
    );
  });

  it('refuses a host outside .neon.tech, a pooler as the direct host and no URL', async () => {
    const bad: [string, unknown?][] = [
      [uriOf('db.example.com')],
      [uriOf('neon.tech.example.com')],
      // This machine is allowed only while the API is the stand-in's.
      [uriOf('localhost')],
      [uriOf(`${HOST},db.example.com`)],
      [uriOf(POOLER)],
      [uriOf(), 'db.example.com'],
      [uriOf(), 'localhost'],
      ['not a url'],
      [`https://erp_owner:${PASSWORD}@${HOST}/erp`],
      [`postgresql://${HOST}/erp`],
      [`postgresql://erp_owner:${PASSWORD}@${HOST}/`],
    ];
    for (const [uri, pooler = POOLER] of bad) {
      const n = neon({ 'POST /projects': { status: 201, json: created(uri, pooler) } });
      expect((await refusal(n.create())).code, uri).toBe('failed');
      // The project is known all the same: the next run goes on with it.
      expect(n.saved, uri).toEqual([REF]);
    }
  });
});

describe('a project that is found', () => {
  it('is refused in another region, with another PostgreSQL, or with another name', async () => {
    for (const more of [{ region_id: 'aws-us-east-1' }, { pg_version: 17 }, { name: 'erp-b' }]) {
      const json = { project: project(more), projects: [project(more)] };
      const n = neon({
        [`GET /projects/${PROJECT}`]: { status: 200, json },
        'GET /projects': { status: 200, json },
      });
      expect((await refusal(n.create(REF))).code).toBe('mismatch');
      if (!('name' in more)) expect((await refusal(n.create())).code).toBe('mismatch');
      expect([n.saved, posts(n.calls)]).toEqual([[], 0]);
    }
  });

  it('is refused when two have the name, by create and by remove', async () => {
    const projects = [project(), project({ id: 'other-project-12345' })];
    const n = neon({ 'GET /projects': { status: 200, json: { projects } } });
    for (const run of [n.create, n.remove]) {
      const error = await refusal(run());
      expect([error.code, error.message]).toEqual([
        'mismatch',
        'Neon has more than one project named erp-acme',
      ]);
    }
    expect([...new Set(n.calls)]).toEqual(['GET /projects']);
  });

  it('is asked for its one endpoint that writes', async () => {
    const list = { status: 200, json: { projects: [project()] } };
    const withEndpoints = (endpoints: object[]) =>
      neon({
        'GET /projects': list,
        [`GET /projects/${PROJECT}/endpoints`]: { status: 200, json: { endpoints } },
      });
    const reader = endpoint({ id: 'ep-reader-1', branch_id: 'br-restore-1', type: 'read_only' });
    expect((await withEndpoints([reader, endpoint()]).create()).providerRef).toEqual(REF);
    const two = withEndpoints([endpoint(), endpoint({ id: 'ep-second-1' })]);
    expect((await refusal(two.create())).code).toBe('mismatch');
    expect((await refusal(withEndpoints([reader]).create())).code).toBe('failed');
  });

  it('is never replaced when the stored one is gone, or its id is no id', async () => {
    const n = neon({ [`GET /projects/${PROJECT}`]: { status: 404 } });
    const gone = await refusal(n.create(REF));
    expect([gone.code, gone.message]).toEqual([
      'failed',
      'the stored project is gone (HTTP status 404)',
    ]);
    const before = n.calls.length;
    for (const run of [n.create, n.remove]) {
      expect((await refusal(run({ projectId: '../x' }))).code).toBe('mismatch');
    }
    expect([n.calls.length, posts(n.calls)]).toEqual([before, 0]);
  });
});

describe('calls that fail', () => {
  it('never makes a project after a list that ended with more to read', async () => {
    let page = 0;
    const n = neon({
      'GET /projects': () => ({
        status: 200,
        json: { projects: [project({ name: 'erp-acme2' })], pagination: { cursor: `c${++page}` } },
      }),
    });
    for (const run of [n.create, n.remove]) {
      expect((await refusal(run())).message).toBe(
        'Neon list projects: the list ended before its last page',
      );
    }
    expect([n.calls.length, posts(n.calls)]).toEqual([200, 0]);
  });

  it('repeats no POST, whatever it answered, and says nothing of the answer', async () => {
    for (const status of [401, 409, 423, 429, 500, 503]) {
      const n = neon({ 'POST /projects': { status } });
      const error = await refusal(n.create());
      expect([error.code, error.status, posts(n.calls)]).toEqual(['failed', status, 1]);
      expect(n.saved).toEqual([]);
    }
    const down = neon({
      'POST /projects': () => {
        throw new Error(`connect ECONNREFUSED ${uriOf()} ${KEY}`);
      },
    });
    const error = await refusal(down.create());
    expect([error.message, posts(down.calls)]).toEqual(['Neon create project: no answer', 1]);
  });

  it('repeats a read and a delete through 423 and 5xx, and no other status', async () => {
    const paths = [
      'GET /projects',
      `GET /projects/${PROJECT}/branches/${BRANCH}`,
      `GET /projects/${PROJECT}/endpoints/${ENDPOINT}`,
    ];
    for (const status of [423, 502]) {
      for (const path of paths) {
        const good = path === 'GET /projects' ? { projects: [] } : null;
        let asked = 0;
        const states = { branch: { current_state: 'ready' }, endpoint: endpoint() };
        const n = neon({
          [path]: () => (++asked < 3 ? { status } : { status: 200, json: good ?? states }),
        });
        await n.create();
        expect([asked, posts(n.calls)], path).toEqual([3, 1]);
      }
    }
    const remove = `DELETE /projects/${PROJECT}`;
    const stuck = neon({ [remove]: { status: 423 } });
    expect((await refusal(stuck.remove(REF))).status).toBe(423);
    expect(stuck.calls.filter((c) => c === remove).length).toBeGreaterThan(1);
    const denied = neon({ [remove]: { status: 403 } });
    expect((await refusal(denied.remove(REF))).status).toBe(403);
    expect(denied.calls.filter((c) => c === remove)).toHaveLength(1);
  });

  it('refuses a missing key and a bad API address before any call', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    for (const env of [
      {},
      { NEON_API_KEY: ' ' },
      { NEON_API_KEY: KEY, NEON_API_URL: `https://u:${PASSWORD}@neon.example.test/` },
      { NEON_API_KEY: KEY, NEON_API_URL: 'http://neon.example.test/' },
    ]) {
      const n = neon({}, { env, fetch: fetchFn });
      expect((await refusal(n.create())).code).toBe('config');
      expect((await refusal(n.remove())).code).toBe('config');
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
