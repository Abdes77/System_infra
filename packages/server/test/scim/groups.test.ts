// T12ES13: the `Groups` resource of the SCIM server (docs/design/part-12.md 2.21; SPEC Q12.60), with
// the patches Entra ID and Okta send, written from memory (docs/HUMAN_TODO.md 9.T12E-2). What a group
// gives its members is `mapping.test.ts`.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { rows } from '../sso/support.ts';
import {
  clientOf,
  type Directory,
  directoryWorkspace,
  GROUP,
  type GroupBody,
  type Person,
  patchOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const ERROR = 'urn:ietf:params:scim:api:messages:2.0:Error';
const app = testApp();
const { send, ask, person, group, patchGroup } = clientOf(app);
let a: Directory;
let b: Directory;
let anna: Person;
let bo: Person;
let cia: Person;
let stranger: Person;

beforeAll(async () => {
  [a, b] = await Promise.all([directoryWorkspace(), directoryWorkspace()]);
  anna = await person(a);
  bo = await person(a);
  cia = await person(a);
  stranger = await person(b);
}, 180_000);

const idsOf = (g: GroupBody) => (g.members ?? []).map((m) => m.value).sort();
const ids = (...people: Person[]) => people.map((p) => p.id).sort();
const list = (w: Directory, query: string) =>
  ask<{ totalResults: number; itemsPerPage: number; startIndex: number; Resources: GroupBody[] }>(
    w,
    'GET',
    `/Groups${query}`,
    200,
  );
/** Sends and expects a refusal in SCIM's error shape, and the group as it was. */
async function refused(
  g: GroupBody,
  method: string,
  body: unknown,
  status: number,
  scimType: string | undefined,
) {
  const before = await ask(a, 'GET', `/Groups/${g.id}`, 200);
  expect(await ask<unknown>(a, method, `/Groups/${g.id}`, status, body)).toEqual({
    schemas: [ERROR],
    status: String(status),
    ...(scimType === undefined ? {} : { scimType }),
    detail: expect.any(String),
  });
  expect(await ask(a, 'GET', `/Groups/${g.id}`, 200)).toEqual(before);
}
const auditOf = (w: Directory, id: string) =>
  rows<{ action: string; actor_user_id: string | null; request_id: string; detail: object }>(
    w,
    `select action, actor_user_id, request_id, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_id = $2 order by at, id`,
    [id],
  );

describe('create, get, list and delete', () => {
  it('creates a group with members and answers it', async () => {
    const externalId = unique('ext');
    const displayName = unique('Sales');
    const res = await send(a, 'POST', '/Groups', {
      schemas: [GROUP],
      externalId,
      displayName,
      // Okta names the member too; a member twice is one.
      members: [{ value: anna.id, display: 'Anna' }, { value: anna.id.toUpperCase() }],
    });
    expect(res.status).toBe(201);
    const made = (await res.json()) as GroupBody;
    const base = `https://${a.host}/api/scim/v2`;
    expect(made).toEqual({
      schemas: [GROUP],
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      externalId,
      displayName,
      members: [
        {
          value: anna.id,
          $ref: `${base}/Users/${anna.id}`,
          display: anna.userName,
          type: 'User',
        },
      ],
      meta: {
        resourceType: 'Group',
        created: expect.stringMatching(/Z$/),
        lastModified: expect.stringMatching(/Z$/),
        location: `${base}/Groups/${made.id}`,
        version: 'W/"1"',
      },
    });
    expect(res.headers.get('location')).toBe(made.meta.location);
    const got = await send(a, 'GET', `/Groups/${made.id}`);
    expect(got.headers.get('etag')).toBe('W/"1"');
    expect(await got.json()).toEqual(made);
    // Entra ID asks without the members.
    const { members: _left, ...bare } = made;
    expect(await ask(a, 'GET', `/Groups/${made.id}?excludedAttributes=members`, 200)).toEqual(bare);

    const via = `scim:${a.token.id}`;
    const added = [anna.id];
    expect(await auditOf(a, made.id)).toEqual([
      {
        action: 'scim.group.create',
        actor_user_id: null,
        request_id: via,
        detail: { id: made.id, added, removed: [], via },
      },
    ]);
    expect(
      (await ask<object>(a, 'POST', '/Groups', 409, {
        schemas: [GROUP],
        externalId,
        displayName,
      })) as object,
    ).toMatchObject({ scimType: 'uniqueness' });
  });

  it('finds a group by its name and pages', async () => {
    const [first, second] = [await group(b, [], 'Finance'), await group(b, [stranger], 'Support')];
    const found = await list(b, `?filter=${encodeURIComponent('displayName eq "finance"')}`);
    expect(found).toMatchObject({ totalResults: 1, startIndex: 1, Resources: [first] });
    const page = await list(b, '?startIndex=2&count=1');
    expect(page).toMatchObject({ totalResults: 2, itemsPerPage: 1, Resources: [second] });
    const bare = await list(b, '?excludedAttributes=members');
    expect(bare.Resources.map((g) => g.members)).toEqual([undefined, undefined]);
    for (const filter of ['externalId eq "x"', 'displayName co "x"']) {
      const res = await ask<object>(b, 'GET', `/Groups?filter=${encodeURIComponent(filter)}`, 400);
      expect(res).toMatchObject({ scimType: 'invalidFilter' });
    }
  });

  it('refuses a body that is no group', async () => {
    const body = { schemas: [GROUP], displayName: 'x' };
    for (const [wrong, scimType] of [
      [{ displayName: 'x' }, 'invalidSyntax'],
      [{ schemas: [GROUP] }, 'invalidValue'],
      [{ ...body, displayName: ' ' }, 'invalidValue'],
      [{ ...body, members: [{ display: 'nobody' }] }, 'invalidValue'],
      [{ ...body, members: [{ value: 'nobody' }] }, 'invalidValue'],
      [{ ...body, members: [{ value: newId() }] }, 'invalidValue'],
      // A user of another workspace, and the platform's id of a person of this one.
      [{ ...body, members: [{ value: stranger.id }] }, 'invalidValue'],
      [{ ...body, members: [{ value: anna.userId }] }, 'invalidValue'],
    ] as const) {
      expect(await ask<object>(a, 'POST', '/Groups', 400, wrong)).toMatchObject({ scimType });
    }
    expect(
      (await list(a, `?filter=${encodeURIComponent('displayName eq "x"')}`)).totalResults,
    ).toBe(0);
  });

  it('deletes a group with its list of members; another workspace has none of it', async () => {
    const g = await group(a, [anna]);
    for (const [method, body] of [
      ['GET', undefined],
      ['PUT', { schemas: [GROUP], displayName: 'theirs' }],
      ['PATCH', patchOf({ op: 'remove', path: 'members' })],
      ['DELETE', undefined],
    ] as const) {
      await ask(b, method, `/Groups/${g.id}`, 404, body);
    }
    expect(await ask(a, 'GET', `/Groups/${g.id}`, 200)).toEqual(g);
    const old = await send(a, 'DELETE', `/Groups/${g.id}`, undefined, { 'if-match': 'W/"7"' });
    expect(old.status).toBe(412);
    await ask(a, 'DELETE', `/Groups/${g.id}`, 204);
    await ask(a, 'GET', `/Groups/${g.id}`, 404);
    await ask(a, 'DELETE', `/Groups/${g.id}`, 404);
    await ask(a, 'GET', '/Groups/nothing', 404);
    expect(
      await rows(
        a,
        'select 1 from tenant.directory_group_members where tenant_id = $1::uuid and group_id = $2',
        [g.id],
      ),
    ).toEqual([]);
  });

  it('a user the directory deletes is in no group any more', async () => {
    const gone = await person(a);
    const g = await group(a, [anna, gone]);
    await ask(a, 'DELETE', `/Users/${gone.id}`, 204);
    expect(idsOf(await ask(a, 'GET', `/Groups/${g.id}`, 200))).toEqual(ids(anna));
    await refused(
      g,
      'PATCH',
      patchOf({ op: 'add', path: 'members', value: [{ value: gone.id }] }),
      400,
      'invalidValue',
    );
  });
});

describe('patch', () => {
  it('as Entra ID: adds, removes by a path with a filter and by a value, renames', async () => {
    const g = await group(a);
    const added = await patchGroup(a, g.id, {
      op: 'Add',
      path: 'members',
      value: [{ $ref: null, value: anna.id }, { value: bo.id }],
    });
    expect(idsOf(added)).toEqual(ids(anna, bo));
    expect(added.meta.version).toBe('W/"2"');
    const one = { op: 'Remove', path: `members[value eq "${anna.id}"]` };
    expect(idsOf(await patchGroup(a, g.id, one))).toEqual(ids(bo));
    // Again: nobody to remove, nothing written.
    expect((await patchGroup(a, g.id, one)).meta.version).toBe('W/"3"');
    const both = { op: 'Remove', path: 'members', value: [{ value: bo.id }, { value: cia.id }] };
    expect(idsOf(await patchGroup(a, g.id, both))).toEqual([]);
    const named = await patchGroup(
      a,
      g.id,
      { op: 'Replace', path: 'displayName', value: 'Renamed' },
      { op: 'Add', path: 'externalId', value: g.id },
    );
    expect(named).toMatchObject({ displayName: 'Renamed', externalId: g.id });
    expect((await auditOf(a, g.id)).map((r) => r.detail)).toMatchObject([
      { added: [], removed: [] },
      { changed: [], added: expect.arrayContaining(ids(anna, bo)), removed: [] },
      { changed: [], added: [], removed: [anna.id] },
      { changed: [], added: [], removed: [bo.id] },
      { changed: ['displayName', 'externalId'], added: [], removed: [] },
    ]);
  });

  it('as Okta: replaces the whole list, and the name without a path', async () => {
    const g = await group(a, [anna]);
    const value = [
      { value: bo.id, display: 'Bo' },
      { value: cia.id, display: 'Cia' },
    ];
    const replaced = await patchGroup(a, g.id, { op: 'replace', path: 'members', value });
    expect(idsOf(replaced)).toEqual(ids(bo, cia));
    const named = await patchGroup(a, g.id, {
      op: 'replace',
      value: { id: g.id, displayName: 'By Okta' },
    });
    expect(named).toMatchObject({ id: g.id, displayName: 'By Okta' });
    // Both in one request, in their order.
    const swapped = await patchGroup(
      a,
      g.id,
      { op: 'remove', path: `members[value eq "${bo.id}"]` },
      { op: 'add', path: 'members', value: [{ value: anna.id }] },
    );
    expect(idsOf(swapped)).toEqual(ids(anna, cia));
  });

  it('an empty list to remove removes nobody, remove without a value everybody', async () => {
    const g = await group(a, [anna, bo]);
    const nobody = await patchGroup(a, g.id, { op: 'remove', path: 'members', value: [] });
    expect(idsOf(nobody)).toEqual(ids(anna, bo));
    expect(idsOf(await patchGroup(a, g.id, { op: 'remove', path: 'members' }))).toEqual([]);
  });

  it('refuses what it cannot do, whole', async () => {
    const g = await group(a, [anna]);
    const add = (value: unknown) => ({ op: 'add', path: 'members', value });
    for (const [operation, scimType] of [
      [add([{ value: stranger.id }]), 'invalidValue'],
      [add([{ value: bo.id }, { value: 'x' }]), 'invalidValue'],
      [{ op: 'remove', path: `members[display eq "x"]` }, 'invalidFilter'],
      [{ ...add([]), path: `members[value eq "${bo.id}"]` }, 'invalidPath'],
      [{ ...add('x'), path: 'members.value' }, 'invalidPath'],
      [{ op: 'replace', path: 'nickName', value: 'x' }, 'invalidPath'],
      [{ op: 'remove', path: 'displayName' }, 'invalidValue'],
    ] as const) {
      const first = add([{ value: bo.id }]);
      await refused(g, 'PATCH', patchOf(first, operation), 400, scimType);
    }
  });
});

describe('replace and versions', () => {
  it('sets every attribute; what is left out has no value', async () => {
    const g = await group(a, [anna]);
    const put = (body: object) =>
      ask(a, 'PUT', `/Groups/${g.id}`, 200, { schemas: [GROUP], displayName: 'Whole', ...body });
    const externalId = unique('ext');
    const whole = await put({ externalId, members: [{ value: bo.id }] });
    expect(whole).toMatchObject({ displayName: 'Whole', externalId });
    expect(idsOf(whole)).toEqual(ids(bo));
    expect(await put({ externalId, members: [{ value: bo.id }] })).toEqual(whole);
    const bare = await put({});
    expect(bare.externalId).toBeUndefined();
    expect(bare.members).toEqual([]);
  });

  it('keeps an external id of another group free, and answers 412 for an old version', async () => {
    const externalId = unique('ext');
    await ask(a, 'POST', '/Groups', 201, { schemas: [GROUP], displayName: 'x1', externalId });
    const g = await group(a, [anna]);
    await refused(
      g,
      'PATCH',
      patchOf({ op: 'add', path: 'externalId', value: externalId }),
      409,
      'uniqueness',
    );
    const rename = patchOf({ op: 'replace', path: 'displayName', value: 'x2' });
    const old = await send(a, 'PATCH', `/Groups/${g.id}`, rename, { 'if-match': 'W/"2"' });
    expect(old.status).toBe(412);
    const now = await send(a, 'PATCH', `/Groups/${g.id}`, rename, { 'if-match': 'W/"1"' });
    expect([now.status, now.headers.get('etag')]).toEqual([200, 'W/"2"']);
  });

  it('of additions at the same moment none is lost', async () => {
    const g = await group(a);
    await Promise.all(
      [anna, bo, cia].map((p) =>
        patchGroup(a, g.id, { op: 'add', path: 'members', value: [{ value: p.id }] }),
      ),
    );
    expect(idsOf(await ask(a, 'GET', `/Groups/${g.id}`, 200))).toEqual(ids(anna, bo, cia));
  });
});
