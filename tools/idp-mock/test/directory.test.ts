// The directory replay (T12ES02; docs/design/part-12.md sections 2.21 and 8) against a small SCIM
// fake written here: users created, changed and deactivated or deleted, groups with their members,
// in the forms Microsoft Entra ID and Okta send.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { promisify } from 'node:util';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { replayDirectory } from '../directory.mjs';

const run = promisify(execFile);
const BASE = 'https://acme.example.test/api/scim/v2';
const TOKEN = 'scim-token-1';

// biome-ignore lint/suspicious/noExplicitAny: SCIM bodies are free-form JSON in this fake
type Json = Record<string, any>;

/** A SCIM 2.0 server just big enough for the replay; it keeps every request it saw. */
class ScimFake {
  users = new Map<string, Json>();
  groups = new Map<string, Json>();
  seen: {
    method: string;
    path: string;
    body?: Json;
    auth?: string | null;
    type?: string | null;
  }[] = [];
  private n = 0;
  readonly fetch = async (
    input: string | URL | Request,
    init: RequestInit = {},
  ): Promise<Response> => {
    const url = new URL(String(input));
    const headers = new Headers(init.headers);
    const body = typeof init.body === 'string' ? (JSON.parse(init.body) as Json) : undefined;
    const path = url.pathname.slice(new URL(BASE).pathname.length) + url.search;
    this.seen.push({
      method: init.method ?? 'GET',
      path,
      ...(body ? { body } : {}),
      auth: headers.get('authorization'),
      type: headers.get('content-type'),
    });
    if (headers.get('authorization') !== `Bearer ${TOKEN}`) return reply(401, {});
    return this.handle(init.method ?? 'GET', url, body);
  };

  addUser(user: Json): Json {
    const id = `u${++this.n}`;
    const resource = { id, active: true, ...user };
    this.users.set(id, resource);
    return resource;
  }
  addGroup(group: Json): Json {
    const id = `g${++this.n}`;
    const resource = { id, members: [], ...group };
    this.groups.set(id, resource);
    return resource;
  }

  private handle(method: string, url: URL, body?: Json): Response {
    const found = /^\/api\/scim\/v2\/(Users|Groups)(?:\/([^/]+))?$/.exec(url.pathname);
    if (!found) return reply(404, {});
    const [, kind, id] = found;
    const store = kind === 'Users' ? this.users : this.groups;
    if (!id) {
      if (method === 'GET') {
        const start = Number(url.searchParams.get('startIndex') ?? 1);
        const count = Math.min(Number(url.searchParams.get('count') ?? 100), 100);
        const all = [...store.values()];
        return reply(200, {
          schemas: ['urn:ietf:params:scim:api:messages:2.0:ListResponse'],
          totalResults: all.length,
          startIndex: start,
          itemsPerPage: count,
          Resources: all.slice(start - 1, start - 1 + count),
        });
      }
      if (method === 'POST') {
        const resource = kind === 'Users' ? this.addUser(body ?? {}) : this.addGroup(body ?? {});
        return reply(201, resource);
      }
      return reply(405, {});
    }
    const resource = store.get(id);
    if (!resource) return reply(404, {});
    if (method === 'DELETE') {
      store.delete(id);
      return new Response(null, { status: 204 });
    }
    if (method === 'PATCH') {
      for (const operation of body?.Operations ?? []) patch(resource, operation);
      return reply(200, resource);
    }
    return reply(200, resource);
  }
}

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/scim+json' },
  });

/** Applies one PATCH operation, in the forms of Entra ID and Okta. */
function patch(resource: Json, operation: Json) {
  const op = String(operation.op).toLowerCase();
  if (!['add', 'remove', 'replace'].includes(op)) throw new Error(`op ${operation.op}`);
  const path: string | undefined = operation.path;
  const value = operation.value;
  const flag = (v: unknown) => (typeof v === 'string' ? v.toLowerCase() === 'true' : v);
  if (path === undefined) {
    // Okta: no path, the attributes are the value
    for (const [key, v] of Object.entries(value as Json)) {
      if (key === 'active') resource.active = flag(v);
      else if (key === 'name') resource.name = { ...resource.name, ...(v as Json) };
      else resource[key] = v;
    }
    return;
  }
  if (path === 'active') resource.active = flag(value);
  else if (path.startsWith('name.')) resource.name = { ...resource.name, [path.slice(5)]: value };
  else if (path === 'emails[type eq "work"].value')
    resource.emails = [{ ...(resource.emails?.[0] ?? { primary: true, type: 'work' }), value }];
  else if (path === 'members' && op === 'add')
    resource.members = [...resource.members, ...(value as Json[])];
  else if (path === 'members' && op === 'remove') {
    const gone = (value as Json[]).map((m) => m.value);
    resource.members = resource.members.filter((m: Json) => !gone.includes(m.value));
  } else if (/^members\[value eq "[^"]+"\]$/.test(path) && op === 'remove') {
    const id = /"([^"]+)"/.exec(path)?.[1];
    resource.members = resource.members.filter((m: Json) => m.value !== id);
  } else if (!/[[\]]/.test(path)) resource[path] = value;
  else throw new Error(`path ${path}`);
}

const sample = JSON.parse(
  readFileSync(new URL('../fixtures/directory.sample.json', import.meta.url), 'utf8'),
) as { users: Json[]; groups: Json[] };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

let fake: ScimFake;
beforeEach(() => {
  fake = new ScimFake();
});

const replay = (directory: unknown, extra: Json = {}) =>
  replayDirectory({ baseUrl: BASE, token: TOKEN, directory, fetch: fake.fetch, ...extra });
const writes = (requests: { method: string }[]) => requests.filter((r) => r.method !== 'GET');
const user = (name: string): Json => {
  const found = byUserName(name);
  if (!found) throw new Error(`no user ${name}`);
  return found;
};
const byUserName = (name: string) => [...fake.users.values()].find((u) => u.userName === name);

describe('the sample file', () => {
  it('has two users and one group', () => {
    expect(sample.users).toHaveLength(2);
    expect(sample.groups).toHaveLength(1);
    expect(sample.groups[0]?.members).toHaveLength(2);
  });
});

describe('create', () => {
  it('creates the users, then the group with its members, with the attributes Entra ID and Okta send', async () => {
    const requests = await replay(sample);
    expect(requests.map((r) => [r.method, r.path.replace(/\?.*/, ''), r.status])).toEqual([
      ['GET', '/Users', 200],
      ['POST', '/Users', 201],
      ['POST', '/Users', 201],
      ['GET', '/Groups', 200],
      ['POST', '/Groups', 201],
    ]);
    expect(fake.users.size).toBe(2);
    const ada = byUserName('ada@corp.example.test');
    expect(fake.seen.filter((s) => s.method === 'POST')[0]?.body).toEqual({
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
      userName: 'ada@corp.example.test',
      name: { givenName: 'Ada', familyName: 'Lovelace' },
      displayName: 'Ada Lovelace',
      emails: [{ value: 'ada@corp.example.test', primary: true, type: 'work' }],
      externalId: 'dir-user-1',
      active: true,
    });
    const [group] = [...fake.groups.values()];
    expect(group?.displayName).toBe('Engineering');
    expect(group?.members).toEqual([
      { value: ada?.id },
      { value: byUserName('grace@corp.example.test')?.id },
    ]);
    expect(fake.seen.every((s) => s.auth === `Bearer ${TOKEN}`)).toBe(true);
    expect(fake.seen.filter((s) => s.body).every((s) => s.type === 'application/scim+json')).toBe(
      true,
    );
  });

  it('does nothing when the server already matches the file', async () => {
    await replay(sample);
    fake.seen = [];
    const requests = await replay(sample);
    expect(writes(requests)).toEqual([]);
  });

  it('defaults: active, display name from the parts, email from the userName', async () => {
    await replay({ users: [{ userName: 'x@corp.example.test', givenName: 'X', familyName: 'Y' }] });
    expect(fake.seen.find((s) => s.method === 'POST')?.body).toMatchObject({
      displayName: 'X Y',
      emails: [{ value: 'x@corp.example.test', primary: true, type: 'work' }],
      active: true,
    });
  });

  it('pages through more users than one page holds', async () => {
    for (let i = 0; i < 150; i++)
      fake.addUser({
        userName: `p${i}@corp.example.test`,
        emails: [{ value: `p${i}@corp.example.test`, primary: true }],
      });
    const requests = await replay({ users: [{ userName: 'p149@corp.example.test' }] });
    expect(requests.filter((r) => r.method === 'GET').map((r) => r.path)).toEqual([
      '/Users?startIndex=1&count=100',
      '/Users?startIndex=101&count=100',
      '/Groups?startIndex=1&count=100',
    ]);
    // 149 users the file does not list: deactivated
    expect(requests.filter((r) => r.method === 'PATCH')).toHaveLength(149);
  });
});

describe('change', () => {
  const startWith = async () => {
    await replay(sample);
    fake.seen = [];
  };

  it('Entra ID style: one operation per attribute, "Replace", a path, string booleans', async () => {
    await startWith();
    const changed = clone(sample);
    changed.users[0] = {
      ...changed.users[0],
      givenName: 'Augusta',
      displayName: 'Augusta Ada',
      email: 'augusta@corp.example.test',
    };
    changed.users[1] = { ...changed.users[1], active: false };
    const requests = writes(await replay(changed));
    expect(requests.map((r) => [r.method, r.status])).toEqual([
      ['PATCH', 200],
      ['PATCH', 200],
    ]);
    expect(requests[0]?.body).toEqual({
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [
        { op: 'Replace', path: 'name.givenName', value: 'Augusta' },
        { op: 'Replace', path: 'displayName', value: 'Augusta Ada' },
        { op: 'Replace', path: 'emails[type eq "work"].value', value: 'augusta@corp.example.test' },
      ],
    });
    expect(requests[1]?.body?.Operations).toEqual([
      { op: 'Replace', path: 'active', value: 'False' },
    ]);
    expect(byUserName('ada@corp.example.test')).toMatchObject({
      name: { givenName: 'Augusta', familyName: 'Lovelace' },
      displayName: 'Augusta Ada',
      emails: [{ value: 'augusta@corp.example.test' }],
    });
    expect(byUserName('grace@corp.example.test')?.active).toBe(false);
  });

  it('Okta style: one lower-case operation with the attributes as the value', async () => {
    await startWith();
    const changed = clone(sample);
    changed.users[0] = { ...changed.users[0], familyName: 'King' };
    changed.users[1] = { ...changed.users[1], active: false };
    const requests = writes(await replay(changed, { style: 'okta' }));
    expect(requests[0]?.body?.Operations).toEqual([
      { op: 'replace', value: { name: { familyName: 'King' } } },
    ]);
    expect(requests[1]?.body).toEqual({
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [{ op: 'replace', value: { active: false } }],
    });
    expect(byUserName('ada@corp.example.test')?.name).toEqual({
      givenName: 'Ada',
      familyName: 'King',
    });
    expect(byUserName('grace@corp.example.test')?.active).toBe(false);
  });

  it('reactivates a user the file lists as active', async () => {
    await startWith();
    user('grace@corp.example.test').active = false;
    const requests = writes(await replay(sample, { style: 'okta' }));
    expect(requests).toHaveLength(1);
    expect(requests[0]?.body?.Operations).toEqual([{ op: 'replace', value: { active: true } }]);
    expect(byUserName('grace@corp.example.test')?.active).toBe(true);
  });

  it('matches by userName ignoring case, then by externalId', async () => {
    fake.addUser({
      userName: 'ADA@corp.example.test',
      externalId: 'old',
      name: { givenName: 'Ada', familyName: 'Lovelace' },
      displayName: 'Ada Lovelace',
      emails: [{ value: 'ada@corp.example.test', primary: true }],
    });
    fake.addUser({ userName: 'renamed@corp.example.test', externalId: 'dir-user-2' });
    const requests = await replay(sample);
    expect(requests.filter((r) => r.method === 'POST' && r.path === '/Users')).toHaveLength(0);
    expect(fake.users.size).toBe(2);
  });
});

describe('users the file no longer lists', () => {
  it('deactivates them by default (Entra: "False"; Okta: false) and leaves the inactive alone', async () => {
    await replay(sample);
    fake.addUser({ userName: 'gone@corp.example.test' });
    fake.addUser({ userName: 'already@corp.example.test', active: false });
    fake.seen = [];
    const requests = writes(await replay(sample));
    expect(requests).toHaveLength(1);
    expect(requests[0]?.body?.Operations).toEqual([
      { op: 'Replace', path: 'active', value: 'False' },
    ]);
    expect(byUserName('gone@corp.example.test')?.active).toBe(false);
    user('gone@corp.example.test').active = true;
    fake.seen = [];
    const okta = writes(await replay(sample, { style: 'okta' }));
    expect(okta[0]?.body?.Operations).toEqual([{ op: 'replace', value: { active: false } }]);
  });

  it('deletes them with remove: delete', async () => {
    await replay(sample);
    const gone = fake.addUser({ userName: 'gone@corp.example.test' });
    fake.seen = [];
    const requests = writes(await replay(sample, { remove: 'delete' }));
    expect(requests).toEqual([{ method: 'DELETE', path: `/Users/${gone.id}`, status: 204 }]);
    expect(fake.users.size).toBe(2);
  });
});

describe('groups', () => {
  it('adds and removes members by PATCH, in Entra ID and Okta form', async () => {
    await replay(sample);
    const [group] = [...fake.groups.values()];
    const ada = user('ada@corp.example.test').id;
    const grace = user('grace@corp.example.test').id;
    const changed = {
      users: sample.users,
      groups: [{ ...sample.groups[0], members: ['grace@corp.example.test'] }],
    };
    fake.seen = [];
    const removal = writes(await replay(changed));
    expect(removal).toHaveLength(1);
    // Entra ID removes with path "members" and the members as the value
    expect(removal[0]?.body?.Operations).toEqual([
      { op: 'Remove', path: 'members', value: [{ value: ada }] },
    ]);
    expect(group?.members).toEqual([{ value: grace }]);
    fake.seen = [];
    const addition = writes(await replay(sample));
    expect(addition[0]?.body?.Operations).toEqual([
      { op: 'Add', path: 'members', value: [{ value: ada }] },
    ]);
    expect(group?.members).toHaveLength(2);
    // Okta
    fake.seen = [];
    const oktaRemoval = writes(await replay(changed, { style: 'okta' }));
    // Okta removes one member per operation with a filter path and no value
    expect(oktaRemoval[0]?.body?.Operations).toEqual([
      { op: 'remove', path: `members[value eq "${ada}"]` },
    ]);
    expect(group?.members).toEqual([{ value: grace }]);
    fake.seen = [];
    const oktaAdd = writes(await replay(sample, { style: 'okta' }));
    expect(oktaAdd[0]?.body?.Operations).toEqual([
      { op: 'add', path: 'members', value: [{ value: ada }] },
    ]);
    expect(group?.members).toHaveLength(2);
  });

  it('removes several members: Entra ID in one operation with a list, Okta one filter path per member', async () => {
    await replay(sample);
    const [group] = [...fake.groups.values()];
    const ada = user('ada@corp.example.test').id;
    const grace = user('grace@corp.example.test').id;
    const emptied = { users: sample.users, groups: [{ ...sample.groups[0], members: [] }] };
    fake.seen = [];
    const entra = writes(await replay(emptied));
    expect(entra.map((r) => r.body?.Operations)).toEqual([
      [{ op: 'Remove', path: 'members', value: [{ value: ada }, { value: grace }] }],
    ]);
    expect(group?.members).toEqual([]);
    await replay(sample);
    fake.seen = [];
    const okta = writes(await replay(emptied, { style: 'okta' }));
    expect(okta.map((r) => r.body?.Operations)).toEqual([
      [
        { op: 'remove', path: `members[value eq "${ada}"]` },
        { op: 'remove', path: `members[value eq "${grace}"]` },
      ],
    ]);
    expect(group?.members).toEqual([]);
  });

  it('removes a deactivated-by-absence user from its groups first, and deletes groups the file drops', async () => {
    await replay(sample);
    fake.seen = [];
    const requests = writes(await replay({ users: [sample.users[0]], groups: [] }));
    expect(requests.map((r) => r.method)).toEqual(['DELETE', 'PATCH']); // the group, then the user
    expect(fake.groups.size).toBe(0);
    expect(byUserName('grace@corp.example.test')?.active).toBe(false);
  });

  it('creates a group with no members, and leaves out a member the server did not create', async () => {
    const requests = await replay({
      users: [],
      groups: [
        { displayName: 'Empty' },
        { displayName: 'Ghosts', members: ['nobody@corp.example.test'] },
      ],
    });
    expect(writes(requests).map((r) => r.body?.members)).toEqual([[], []]);
  });
});

describe('what it returns and refuses', () => {
  it('records a refusal and carries on', async () => {
    const requests = await replayDirectory({
      baseUrl: BASE,
      token: 'wrong',
      directory: sample,
      fetch: fake.fetch,
    });
    expect(requests[0]).toEqual({
      method: 'GET',
      path: '/Users?startIndex=1&count=100',
      status: 401,
    });
    expect(fake.users.size).toBe(0); // the server refused every write
    expect(requests.some((r) => r.method === 'POST' && r.status === 401)).toBe(true);
  });

  it('refuses bad arguments and a bad file', async () => {
    await expect(replay(sample, { remove: 'purge' })).rejects.toThrow(/remove is one of/);
    await expect(replay(sample, { style: 'ping' })).rejects.toThrow(/style is one of/);
    await expect(replay({ users: [{ displayName: 'x' }] })).rejects.toThrow(/userName/);
    await expect(replay({ users: [], groups: [{}] })).rejects.toThrow(/displayName/);
    await expect(replayDirectory({ baseUrl: '', token: 't', directory: sample })).rejects.toThrow(
      /baseUrl/,
    );
    await expect(replayDirectory({ baseUrl: BASE, token: '', directory: sample })).rejects.toThrow(
      /token/,
    );
  });
});

describe('the command line', () => {
  let server: Server | undefined;
  afterAll(async () => {
    await new Promise((done) => (server ? server.close(done) : done(undefined)));
  });
  const script = new URL('../directory.mjs', import.meta.url).pathname;
  const file = new URL('../fixtures/directory.sample.json', import.meta.url).pathname;

  it('--help prints the options and exits 0', async () => {
    const { stdout } = await run('node', [script, '--help']);
    for (const option of ['--base', '--token', '--file', '--remove', '--style'])
      expect(stdout).toContain(option);
  });

  it('refuses missing options with exit 2', async () => {
    await expect(run('node', [script, '--base', 'http://x'])).rejects.toMatchObject({ code: 2 });
  });

  it('replays the file over http and prints one line per request', async () => {
    const real = new ScimFake();
    server = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      const answer = await real.fetch(`http://127.0.0.1${req.url}`, {
        method: req.method,
        headers: {
          authorization: req.headers.authorization ?? '',
          'content-type': String(req.headers['content-type'] ?? ''),
        },
        ...(chunks.length > 0 ? { body: Buffer.concat(chunks).toString() } : {}),
      });
      res.writeHead(answer.status, { 'content-type': 'application/scim+json' });
      res.end(Buffer.from(await answer.arrayBuffer()));
    });
    await new Promise<void>((done) => server?.listen(0, '127.0.0.1', done));
    const { port } = (server as Server).address() as AddressInfo;
    const { stdout } = await run('node', [
      script,
      '--base',
      `http://127.0.0.1:${port}/api/scim/v2`,
      '--token',
      TOKEN,
      '--file',
      file,
      '--style',
      'okta',
    ]);
    expect(stdout.trim().split('\n')).toEqual([
      'GET /Users?startIndex=1&count=100 200',
      'POST /Users 201',
      'POST /Users 201',
      'GET /Groups?startIndex=1&count=100 200',
      'POST /Groups 201',
    ]);
    expect(real.users.size).toBe(2);
    // a refused token exits 1
    await expect(
      run('node', [
        script,
        '--base',
        `http://127.0.0.1:${port}/api/scim/v2`,
        '--token',
        'bad',
        '--file',
        file,
      ]),
    ).rejects.toMatchObject({ code: 1 });
  });
});
