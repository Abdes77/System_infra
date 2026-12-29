// The second independent review of track T12E (autobuild/archive/T12E/reports/T12Erepairs.review.md): what the
// first one did not read of the SCIM server (`src/scim/{groups,filter,list,patch}.ts`) and requests of
// one directory that come at once. Each case was written to show a suspected defect; those that
// showed one name the repair.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { isMember } from '../../src/auth/index.ts';
import { patchGroup as patchGroupOf } from '../../src/scim/groups.ts';
import { provisioningHooks } from '../../src/scim/provision.ts';
import { testApp } from '../../src/testing.ts';
import { ROLE_IDS } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { rows } from '../sso/support.ts';
import {
  accessOf,
  clientOf,
  type Directory,
  directoryWorkspace,
  GROUP as GROUP_SCHEMA,
  type GroupBody,
  PATCH_OP,
  type Person,
  patchOf,
  roleEntry,
  USER,
  unit,
  unitEntry,
  userGroup,
  userGroupEntry,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const { sales } = ROLE_IDS;
const NOTHING = { roles: [], units: [], groups: [] };
const app = testApp();
const { send, ask, person, group, patchGroup, active, setMap } = clientOf(app);
let a: Directory;
let b: Directory;

beforeAll(async () => {
  [a, b] = await Promise.all([directoryWorkspace(), directoryWorkspace()]);
}, 180_000);

const add = (w: Directory, groupId: string, who: Person) =>
  patchGroup(w, groupId, { op: 'add', path: 'members', value: [{ value: who.id }] });
const remove = (w: Directory, groupId: string, who: Person) =>
  patchGroup(w, groupId, { op: 'remove', path: `members[value eq "${who.id}"]` });

describe('a patch of very many operations', () => {
  it('is read in time that grows with its length, not with its square', async () => {
    // Read before anything is asked of the database, on the one thread every tenant shares. A body
    // of 1 MB holds some 30,000 of these; four times as many here, so the two ways of growing are
    // seconds apart on any machine.
    const Operations = Array.from({ length: 120_000 }, () => ({
      op: 'add',
      path: 'members',
      value: [],
    }));
    const ctx = { db: a.db, tokenId: a.token.id, auth: undefined, hooks: provisioningHooks() };
    const began = performance.now();
    await expect(
      patchGroupOf(ctx, newId(), { schemas: [PATCH_OP], Operations }, undefined),
    ).rejects.toMatchObject({ status: 404 });
    expect(performance.now() - began).toBeLessThan(5000);
  }, 180_000);

  it('of the size a request may have is answered, and does what its operations say in their order', async () => {
    const [anna, bo] = [await person(a), await person(a)];
    const g = await group(a, [anna]);
    const filler = Array.from({ length: 20_000 }, () => ({
      op: 'add',
      path: 'members',
      value: [],
    }));
    const patched = await patchGroup(
      a,
      g.id,
      ...filler,
      { op: 'add', path: 'members', value: [{ value: bo.id }] },
      { op: 'remove', path: `members[value eq "${anna.id}"]` },
    );
    expect((patched.members ?? []).map((m) => m.value)).toEqual([bo.id]);
  }, 60_000);
});

describe('names of a patch that are no attribute', () => {
  const NAMES = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty', 'valueOf'];

  it('are refused whole for a user and a group, and nothing is changed by them', async () => {
    const anna = await person(a);
    const g = await group(a, [anna]);
    const user = await ask<object>(a, 'GET', `/Users/${anna.id}`, 200);
    const whole = await ask(a, 'GET', `/Groups/${g.id}`, 200);
    // As text: an object literal would set the prototype where JSON has a key of that name.
    const bodies = NAMES.flatMap((name) => [
      `{"schemas":["${PATCH_OP}"],"Operations":[{"op":"replace","path":"${name}","value":false}]}`,
      `{"schemas":["${PATCH_OP}"],"Operations":[{"op":"replace","path":"${name}.active","value":false}]}`,
      `{"schemas":["${PATCH_OP}"],"Operations":[{"op":"replace","path":"name.${name}","value":"x"}]}`,
      `{"schemas":["${PATCH_OP}"],"Operations":[{"op":"replace","value":{"${name}":{"active":false}}}]}`,
      `{"schemas":["${PATCH_OP}"],"Operations":[{"op":"replace","value":{"name":{"${name}":"x"}}}]}`,
      `{"schemas":["${PATCH_OP}"],"Operations":[{"op":"remove","path":"members[${name} eq \\"${anna.id}\\"]"}]}`,
      `{"schemas":["${PATCH_OP}"],"Operations":[{"op":"replace","path":"active","value":false}],"${name}":{"active":true}}`,
    ]);
    for (const path of [`/Users/${anna.id}`, `/Groups/${g.id}`]) {
      for (const body of bodies) {
        const res = await app.fetch(
          new Request(`https://${a.host}/api/scim/v2${path}`, {
            method: 'PATCH',
            headers: {
              authorization: `Bearer ${a.token.token}`,
              'content-type': 'application/scim+json',
            },
            body,
          }),
        );
        // The last body is a real deactivation of a user beside a key that means nothing.
        const real = body.includes('"path":"active"');
        const wanted = real ? (path.startsWith('/Users') ? 200 : 400) : 400;
        expect(res.status, `${path} ${body}`).toBe(wanted);
        if (real && wanted === 200) await active(a, anna, true);
      }
    }
    expect(({} as Record<string, unknown>).active).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const now = await ask<{ meta: object }>(a, 'GET', `/Users/${anna.id}`, 200);
    expect({ ...now, meta: null }).toEqual({ ...user, meta: null });
    expect(await ask(a, 'GET', `/Groups/${g.id}`, 200)).toEqual(whole);
    expect(await isMember(a.tenantId, anna.userId)).toBe(true);
  }, 120_000);

  it('a filter names one attribute and one text: nothing else reaches a statement', async () => {
    const anna = await person(a);
    const there = await person(b);
    const filters = [
      `userName eq "${anna.userName}" or userName pr`,
      `userName eq "x" or 1 eq "1"`,
      `userName eq "' or true --"`,
      `userName eq "${there.userName}"`,
      `tenant_id eq "${b.tenantId}"`,
      `user_id eq "${anna.userId}"`,
      `__proto__ eq "x"`,
      `constructor eq "x"`,
      `userName eq "${'a'.repeat(4000)}"`,
    ];
    for (const filter of filters) {
      const res = await send(a, 'GET', `/Users?filter=${encodeURIComponent(filter)}`);
      const body = (await res.json()) as { totalResults?: number; Resources?: unknown[] };
      expect([200, 400], filter).toContain(res.status);
      if (res.status === 200) expect(body.totalResults, filter).toBe(0);
    }
  });
});

describe('a request the server cannot do', () => {
  it('is answered as a refusal of the protocol, never as an error of the server', async () => {
    const anna = await person(a);
    const g = await group(a, [anna]);
    const long = 'x'.repeat(300);
    const deep = `${'['.repeat(20_000)}${']'.repeat(20_000)}`;
    const user = (over: object) => ({ schemas: [USER], userName: anna.userName, ...over });
    const requests: [string, string, unknown, Record<string, string>?][] = [
      ['POST', '/Users', user({ userName: `${long}@${a.domain}` })],
      ['POST', '/Users', user({ userName: `u\u0000@${a.domain}` })],
      ['POST', '/Users', user({ userName: { toString: 'x' } })],
      ['POST', '/Users', user({ externalId: long })],
      ['POST', '/Users', user({ externalId: 'a\ud800b' })],
      ['POST', '/Users', user({ name: [] })],
      ['POST', '/Users', user({ emails: [{ value: 7 }] })],
      ['POST', '/Users', user({ active: 'yes' })],
      ['PUT', `/Users/${anna.id}`, user({ userName: 7 })],
      ['PUT', `/Users/${anna.id}`, user({}), { 'if-match': 'W/"x"' }],
      ['PUT', '/Users/not-an-id', user({})],
      ['PATCH', `/Users/${anna.id}`, patchOf({ op: 'replace', path: 'active', value: [] })],
      ['PATCH', `/Users/${anna.id}`, patchOf({ op: 'replace', path: 7, value: true })],
      ['PATCH', `/Users/${anna.id}`, patchOf({ op: 'replace', path: 'a['.repeat(5000) })],
      ['PATCH', `/Users/${anna.id}`, { schemas: [PATCH_OP], Operations: {} }],
      ['PATCH', `/Users/${anna.id}`, deep],
      ['PATCH', `/Groups/${g.id}`, patchOf({ op: 'add', path: 'members', value: [{ value: 7 }] })],
      ['PATCH', `/Groups/${g.id}`, patchOf({ op: 'add', path: 'members', value: ['x'] })],
      ['PATCH', `/Groups/${g.id}`, patchOf({ op: 'add', path: 'members', value: [newId()] })],
      ['PATCH', `/Groups/${g.id}`, patchOf({ op: 'remove', path: 'members[value eq 7]' })],
      ['PATCH', `/Groups/${g.id}`, patchOf({ op: 'remove', path: 'members', value: [{}] })],
      ['PATCH', `/Groups/${g.id}`, patchOf({ op: 'replace', path: 'displayName', value: long })],
      ['PATCH', `/Groups/${g.id}`, patchOf({ op: 'replace', path: 'externalId', value: {} })],
      ['PUT', `/Groups/${g.id}`, { schemas: [GROUP_SCHEMA], displayName: 'G', members: 'x' }],
      [
        'PUT',
        `/Groups/${g.id}`,
        { schemas: [GROUP_SCHEMA], displayName: 'G' },
        { 'if-match': '"0"' },
      ],
      ['POST', '/Groups', { schemas: [GROUP_SCHEMA], displayName: '\u0007' }],
      [
        'POST',
        '/Groups',
        { schemas: [GROUP_SCHEMA], displayName: 'G', members: [{ value: null }] },
      ],
      ['DELETE', '/Groups/00000000-0000-0000-0000-00000000000g', undefined],
      ['GET', '/Users?filter=%00', undefined],
      ['GET', `/Users?filter=${encodeURIComponent('externalId eq "\\u0000"')}`, undefined],
      [
        'GET',
        `/Groups?filter=${encodeURIComponent(`displayName eq "${long.repeat(20)}`)}`,
        undefined,
      ],
      ['GET', '/Groups?count=x', undefined],
      ['GET', '/Bulk', undefined],
      ['POST', '/Bulk', {}],
      ['POST', '/Users/.search', {}],
    ];
    for (const [method, path, body, headers] of requests) {
      const res = await app.fetch(
        new Request(`https://${a.host}/api/scim/v2${path}`, {
          method,
          headers: {
            authorization: `Bearer ${a.token.token}`,
            ...(body === undefined ? {} : { 'content-type': 'application/scim+json' }),
            ...headers,
          },
          ...(body === undefined
            ? {}
            : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
        }),
      );
      const at = `${method} ${path.slice(0, 80)} ${JSON.stringify(body)?.slice(0, 120)}`;
      const answer = (await res.json()) as { schemas?: string[]; status?: string; detail?: string };
      expect(res.status, at).toBeGreaterThanOrEqual(400);
      expect(res.status, at).toBeLessThan(500);
      expect(answer.schemas, at).toEqual(['urn:ietf:params:scim:api:messages:2.0:Error']);
      expect(answer.status, at).toBe(String(res.status));
      // The text says what is wrong with the request, in words of the server: nothing that was sent
      // or stored comes back in it.
      for (const told of [anna.userName, anna.userId, a.tenantId, long, 'select', 'tenant.']) {
        expect(answer.detail, at).not.toContain(told);
      }
    }
    // Nothing of it was done.
    expect((await ask(a, 'GET', `/Groups/${g.id}`, 200)).members?.map((m) => m.value)).toEqual([
      anna.id,
    ]);
    expect(await isMember(a.tenantId, anna.userId)).toBe(true);
  }, 120_000);
});

describe('paging', () => {
  it('of groups gives each one once, whatever the page, and none of another workspace', async () => {
    const mine = await Promise.all(Array.from({ length: 7 }, () => group(a)));
    await group(b);
    type List = { totalResults: number; itemsPerPage: number; Resources: GroupBody[] };
    const { totalResults } = await ask<List>(a, 'GET', '/Groups?count=0', 200);
    const seen: string[] = [];
    for (let at = 1; at <= totalResults; at += 3) {
      const page = await ask<List>(a, 'GET', `/Groups?startIndex=${at}&count=3`, 200);
      expect(page.totalResults).toBe(totalResults);
      seen.push(...page.Resources.map((g) => g.id));
    }
    expect(seen).toHaveLength(totalResults);
    expect(new Set(seen).size).toBe(totalResults);
    for (const g of mine) expect(seen).toContain(g.id);
    const all = await rows<{ id: string }>(
      a,
      'select id::text as id from tenant.directory_groups where tenant_id = $1::uuid',
    );
    expect([...seen].sort()).toEqual(all.map((r) => r.id).sort());
    // Past the end, and numbers no page has.
    const past = await ask<List>(a, 'GET', `/Groups?startIndex=${totalResults + 1}`, 200);
    expect(past.Resources).toEqual([]);
    for (const query of ['startIndex=9007199254740993', 'count=1e3', 'startIndex=1;drop']) {
      expect((await send(a, 'GET', `/Groups?${query}`)).status, query).toBe(400);
    }
    const huge = await ask<List>(a, 'GET', '/Groups?startIndex=9007199254740991&count=-5', 200);
    expect(huge.Resources).toEqual([]);
  });
});

describe('requests of one directory at once', () => {
  it('a group that takes somebody in beside their deactivation leaves them nothing', async () => {
    const [north, team] = [await unit(a), await userGroup(a)];
    const g = await group(a);
    const maps = [
      [roleEntry(g.id, sales), unitEntry(g.id, north), userGroupEntry(g.id, team)],
      // Without a role nothing is written under the lock of role assignments.
      [unitEntry(g.id, north), userGroupEntry(g.id, team)],
    ];
    const anna = await person(a);
    for (const [i, map] of maps.entries()) {
      await setMap(a, ...map);
      for (let round = 0; round < 4; round += 1) {
        const at = `map ${i} round ${round}`;
        // Either order of sending.
        const both = [() => active(a, anna, false), () => add(a, g.id, anna)];
        await Promise.all((round % 2 === 0 ? both : both.reverse()).map((run) => run()));
        expect(await isMember(a.tenantId, anna.userId), at).toBe(false);
        expect(await accessOf(a, anna.userId), at).toEqual(NOTHING);
        // Back in, they have what the group gives; out of the group for the next round.
        await active(a, anna, true);
        expect((await accessOf(a, anna.userId)).units, at).toEqual([north]);
        await remove(a, g.id, anna);
        expect(await accessOf(a, anna.userId), at).toEqual(NOTHING);
      }
    }
    await setMap(a);
  }, 180_000);

  it('a map saved beside a deactivation leaves the person nothing', async () => {
    const [north, team] = [await unit(a), await userGroup(a)];
    const anna = await person(a);
    const g = await group(a, [anna]);
    for (let round = 0; round < 4; round += 1) {
      const map = [unitEntry(g.id, north), userGroupEntry(g.id, team)];
      await setMap(a);
      await Promise.all([
        active(a, anna, false),
        setMap(a, ...(round % 2 === 0 ? [roleEntry(g.id, sales)] : []), ...map),
      ]);
      expect(await isMember(a.tenantId, anna.userId), `round ${round}`).toBe(false);
      expect(await accessOf(a, anna.userId), `round ${round}`).toEqual(NOTHING);
      await active(a, anna, true);
    }
    await setMap(a);
  }, 180_000);

  it('ten creates of one person make one user and one member, and none answers an error of the server', async () => {
    const userName = `${unique('u')}@${a.domain}`;
    const answers = await Promise.all(
      Array.from({ length: 10 }, () =>
        send(a, 'POST', '/Users', { schemas: [USER], userName, active: true }).then(
          (res) => res.status,
        ),
      ),
    );
    expect(answers.filter((status) => status === 201)).toHaveLength(1);
    expect(answers.filter((status) => status === 409)).toHaveLength(9);
    const made = await rows<{ user_id: string }>(
      a,
      `select user_id::text as user_id from tenant.directory_users
        where tenant_id = $1::uuid and user_name = $2`,
      [userName],
    );
    expect(made).toHaveLength(1);
    expect(await isMember(a.tenantId, made[0]?.user_id as string)).toBe(true);
  }, 60_000);

  it('a create and a deletion of one user at once end as one of the two orders would', async () => {
    for (let round = 0; round < 4; round += 1) {
      const anna = await person(a);
      const again = { schemas: [USER], userName: anna.userName, active: true };
      const [deleted, created] = await Promise.all([
        send(a, 'DELETE', `/Users/${anna.id}`).then((res) => res.status),
        send(a, 'POST', '/Users', again).then((res) => res.status),
      ]);
      expect(deleted, `round ${round}`).toBe(204);
      expect([201, 409], `round ${round}`).toContain(created);
      const [row] = await rows<{ active: boolean; deleted: boolean }>(
        a,
        `select active, deleted_at is not null as deleted from tenant.directory_users
          where tenant_id = $1::uuid and id = $2::uuid`,
        [anna.id],
      );
      // Brought back by the create (201 after the deletion), or deleted (the create came first: 409).
      const live = row?.active === true && row.deleted === false;
      expect(live, `round ${round}: ${created}`).toBe(created === 201);
      expect(await isMember(a.tenantId, anna.userId), `round ${round}: ${created}`).toBe(live);
    }
  }, 120_000);
});

describe('the ids of another workspace', () => {
  it('name nobody here: no member of a group, and no user to read or delete', async () => {
    const stranger = await person(b);
    const g = await group(a);
    const res = await send(
      a,
      'PATCH',
      `/Groups/${g.id}`,
      patchOf({ op: 'add', path: 'members', value: [{ value: stranger.id }] }),
    );
    expect(res.status).toBe(400);
    expect((await ask(a, 'GET', `/Groups/${g.id}`, 200)).members).toEqual([]);
    expect((await send(a, 'GET', `/Users/${stranger.id}`)).status).toBe(404);
    expect((await send(a, 'DELETE', `/Users/${stranger.id}`)).status).toBe(404);
    expect((await send(b, 'GET', `/Users/${stranger.id}`)).status).toBe(200);
  });
});
