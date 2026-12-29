// T12ES12a: the SCIM server's protocol, `/api/scim/v2/*` (docs/design/part-12.md 2.21, 5.2; SPEC
// Q12.60): discovery, the `Users` resource on `tenant.directory_users`, filters, paging, both vendors'
// patches, errors, versions, the token gate and the limits. One `testApp`; workspaces `a` and `b` hold
// `signin.scim`, `n` does not. The bodies are those Entra ID and Okta send, written from memory
// (docs/HUMAN_TODO.md 9.T12E-2). The tenant's budget of a minute is `protocol.slow.test.ts`.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { scimRouteWith } from '../../src/routes/scim.ts';
import { createScimToken, revokeScimToken } from '../../src/scim/tokens.ts';
import {
  createUser,
  type DirectoryUser,
  deleteUser,
  patchUser,
  replaceUser,
  type ScimContext,
} from '../../src/scim/users.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { APP_HOST, seedPlan, unique } from '../request-path/support.ts';
import { rows, userOf, verifyDomain } from '../sso/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const USER = 'urn:ietf:params:scim:schemas:core:2.0:User';
const GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group';
const ENTERPRISE = 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User';
const PATCH_OP = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
const LIST = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
const ERROR = 'urn:ietf:params:scim:api:messages:2.0:Error';

const app = testApp();
interface Tenant {
  tenantId: string;
  host: string;
  domain: string;
  token: { id: string; token: string };
}
let a: Tenant;
let b: Tenant;
let n: Tenant;

async function workspace(plan: string): Promise<Tenant> {
  const { tenantId, host } = await seedTenant({
    subdomain: unique('scim'),
    plan,
    users: [`${unique('owner')}@example.test`],
  });
  const domain = `${unique('d')}.example`;
  await verifyDomain({ tenantId, host }, domain);
  const actor = { userId: null, staffId: null, requestId: 'scim-protocol-test' };
  const token = await createScimToken(getTenantDb(tenantId), actor, 'directory');
  return { tenantId, host, domain, token };
}

interface Options {
  body?: unknown;
  token?: string | null;
  host?: string;
  headers?: Record<string, string>;
  via?: Pick<typeof app, 'fetch'>;
}
interface Resource {
  [name: string]: unknown;
  id: string;
  userName: string;
  meta: { location: string; version: string; created: string; lastModified: string };
}
interface ListBody {
  totalResults: number;
  itemsPerPage: number;
  startIndex: number;
  Resources: Resource[];
}

function send(t: Tenant, method: string, path: string, options: Options = {}): Promise<Response> {
  const { body, token = t.token.token, host = t.host, headers = {}, via = app } = options;
  return via.fetch(
    new Request(`https://${host}/api/scim/v2${path}`, {
      method,
      headers: {
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'content-type': 'application/scim+json' }),
        ...headers,
      },
      ...(body === undefined
        ? {}
        : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }),
  );
}
/** Sends and expects `status`; the body as `T`. */
async function ask<T = Resource>(
  t: Tenant,
  method: string,
  path: string,
  status: number,
  options: Options = {},
): Promise<T> {
  const res = await send(t, method, path, options);
  const text = await res.text();
  expect(res.status, `${method} ${path}: ${text}`).toBe(status);
  expect(res.headers.get('content-type')).toBe('application/scim+json');
  expect(res.headers.get('cache-control')).toBe('no-store');
  return JSON.parse(text) as T;
}
/** Expects a refusal in SCIM's error shape. */
async function refused(
  t: Tenant,
  method: string,
  path: string,
  status: number,
  scimType: string | undefined,
  options: Options = {},
): Promise<void> {
  const body = await ask<Record<string, unknown>>(t, method, path, status, options);
  expect(body, `${method} ${path}`).toEqual({
    schemas: [ERROR],
    status: String(status),
    ...(scimType === undefined ? {} : { scimType }),
    detail: expect.any(String),
  });
}

const address = (t: Tenant, name = unique('u')) => `${name}@${t.domain}`;
/** The body Entra ID creates a user with. */
const entraUser = (userName: string, over: Record<string, unknown> = {}) => ({
  schemas: [USER, ENTERPRISE],
  externalId: unique('ext'),
  userName,
  active: true,
  displayName: 'Anna Ek',
  emails: [{ primary: true, type: 'work', value: userName }],
  meta: { resourceType: 'User' },
  name: { formatted: 'Anna Ek', familyName: 'Ek', givenName: 'Anna' },
  title: 'Engineer',
  [ENTERPRISE]: { department: 'Sales' },
  ...over,
});
/** The body Okta creates a user with. */
const oktaUser = (userName: string) => ({
  schemas: [USER],
  userName,
  name: { givenName: 'Bo', familyName: 'Alm' },
  emails: [{ primary: true, value: userName, type: 'work' }],
  displayName: 'Bo Alm',
  locale: 'en-US',
  externalId: unique('00u'),
  groups: [],
  password: '1mz050nq',
  active: true,
});
const patchOf = (...Operations: unknown[]) => ({ schemas: [PATCH_OP], Operations });
const create = (t: Tenant, body: unknown) => ask(t, 'POST', '/Users', 201, { body });
const patch = (t: Tenant, id: string, ...operations: unknown[]) =>
  ask(t, 'PATCH', `/Users/${id}`, 200, { body: patchOf(...operations) });
const listed = (t: Tenant, query: string) => ask<ListBody>(t, 'GET', `/Users${query}`, 200);
const filtered = (t: Tenant, filter: string) => listed(t, `?filter=${encodeURIComponent(filter)}`);
const directoryRows = (t: Tenant) =>
  rows<Record<string, unknown> & { id: string; user_id: string }>(
    t,
    'select * from tenant.directory_users where tenant_id = $1::uuid order by id',
  );
const auditOf = (t: Tenant, id: string) =>
  rows<{ action: string; detail: unknown; request_id: string; actor_user_id: string | null }>(
    t,
    `select action, detail, request_id, actor_user_id from tenant.audit_log
      where tenant_id = $1::uuid and object_id = $2 order by at, id`,
    [id],
  );

beforeAll(async () => {
  const [scim, none] = await Promise.all([seedPlan(['core', 'signin.scim']), seedPlan(['core'])]);
  [a, b, n] = await Promise.all([workspace(scim), workspace(scim), workspace(none)]);
}, 120_000);

beforeEach(async () => {
  await rows(a, 'delete from tenant.directory_users where tenant_id = $1::uuid');
});

describe('discovery', () => {
  it('says what the server does', async () => {
    const base = `https://${a.host}/api/scim/v2`;
    expect(await ask(a, 'GET', '/ServiceProviderConfig', 200)).toMatchObject({
      schemas: ['urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig'],
      patch: { supported: true },
      bulk: { supported: false },
      filter: { supported: true, maxResults: 100 },
      changePassword: { supported: false },
      sort: { supported: false },
      etag: { supported: true },
      authenticationSchemes: [{ type: 'oauthbearertoken' }],
      meta: { location: `${base}/ServiceProviderConfig` },
    });
    const types = await ask<ListBody>(a, 'GET', '/ResourceTypes', 200);
    expect(types).toMatchObject({ schemas: [LIST], totalResults: 2 });
    expect(types.Resources).toMatchObject([
      { id: 'User', endpoint: '/Users', schema: USER },
      { id: 'Group', endpoint: '/Groups', schema: GROUP },
    ]);
    expect(await ask(a, 'GET', '/ResourceTypes/User', 200)).toEqual(types.Resources[0]);
    expect(await ask(a, 'GET', '/ResourceTypes/Group', 200)).toEqual(types.Resources[1]);
    const schemas = await ask<ListBody>(a, 'GET', '/Schemas', 200);
    expect(schemas.Resources.map((s) => s.id)).toEqual([USER, GROUP]);
    const group = await ask<{ attributes: { name: string }[] }>(a, 'GET', `/Schemas/${GROUP}`, 200);
    expect(group.attributes.map((x) => x.name)).toEqual(['displayName', 'members']);
    const schema = await ask<{ attributes: { name: string }[] }>(a, 'GET', `/Schemas/${USER}`, 200);
    expect(schema.attributes.map((x) => x.name)).toEqual([
      'userName',
      'name',
      'displayName',
      'active',
      'emails',
    ]);
    await refused(a, 'GET', '/Schemas/urn:nothing', 404, undefined);
  });
});

describe('create, get and delete', () => {
  it('creates the user Entra ID sends, answers it, and gives it to a person', async () => {
    const userName = address(a);
    const body = entraUser(userName.replace('u', 'U'));
    const res = await send(a, 'POST', '/Users', { body });
    expect(res.status).toBe(201);
    const made = (await res.json()) as Resource;
    const location = `https://${a.host}/api/scim/v2/Users/${made.id}`;
    expect(res.headers.get('location')).toBe(location);
    expect(res.headers.get('etag')).toBe('W/"1"');
    expect(made).toEqual({
      schemas: [USER],
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      externalId: body.externalId,
      userName,
      name: { givenName: 'Anna', familyName: 'Ek' },
      displayName: 'Anna Ek',
      emails: [{ value: userName, type: 'work', primary: true }],
      active: true,
      meta: {
        resourceType: 'User',
        created: expect.stringMatching(/^\d{4}-.*Z$/),
        lastModified: expect.stringMatching(/^\d{4}-.*Z$/),
        location,
        version: 'W/"1"',
      },
    });
    const got = await send(a, 'GET', `/Users/${made.id}`);
    expect(got.headers.get('etag')).toBe('W/"1"');
    expect(await got.json()).toEqual(made);

    const [row] = await directoryRows(a);
    const person = await userOf(userName);
    expect(person).toMatchObject({ name: 'Anna Ek', email_verified: true });
    expect(row).toMatchObject({ id: made.id, user_id: person?.id, deleted_at: null });
    const via = `scim:${a.token.id}`;
    expect(await auditOf(a, made.id)).toEqual([
      {
        action: 'scim.user.create',
        actor_user_id: null,
        request_id: via,
        detail: { id: made.id, userId: person?.id, active: true, via },
      },
    ]);
  });

  it('takes the user Okta sends, inactive ones too, and application/json', async () => {
    const userName = address(a);
    const made = await ask(a, 'POST', '/Users', 201, {
      body: { ...oktaUser(userName), active: false },
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });
    expect(made).toMatchObject({ userName, active: false, displayName: 'Bo Alm' });
    // The password is neither kept nor answered.
    expect(JSON.stringify([made, await directoryRows(a)])).not.toContain('1mz050nq');
  });

  it('never changes a person who has an account', async () => {
    const userName = address(a);
    await seedTenant({ subdomain: unique('scim'), plan: 'standard', users: [userName] });
    const before = await userOf(userName);
    await create(a, entraUser(userName, { displayName: 'Another Name' }));
    expect(await userOf(userName)).toEqual(before);
    expect((await directoryRows(a))[0]?.user_id).toBe(before?.id);
  });

  it('refuses an address outside the verified domains', async () => {
    await rows(
      a,
      `insert into tenant.sso_domains (tenant_id, domain, token)
       values ($1::uuid, 'pending.example', 'token') on conflict do nothing`,
    );
    for (const domain of [b.domain, 'pending.example', `sub.${a.domain}`]) {
      const userName = `${unique('u')}@${domain}`;
      await refused(a, 'POST', '/Users', 400, 'invalidValue', { body: entraUser(userName) });
      expect(await userOf(userName)).toBeUndefined();
    }
    expect(await directoryRows(a)).toEqual([]);
  });

  it('refuses a look-alike of a verified domain, which lower case would turn into it', async () => {
    const domain = `${unique('k')}.example`;
    await verifyDomain(a, domain);
    // U+212A, the Kelvin sign: its lower case is the letter k.
    const alike = `anna@${domain.replace('k', '\u212a')}`;
    await refused(a, 'POST', '/Users', 400, 'invalidValue', { body: entraUser(alike) });
    const { id } = await create(a, entraUser(`bo@${domain.toUpperCase()}`));
    await refused(a, 'PATCH', `/Users/${id}`, 400, 'invalidValue', {
      body: patchOf({ op: 'replace', path: 'userName', value: alike }),
    });
    expect(await userOf(`anna@${domain}`)).toBeUndefined();
  });

  it('refuses a userName another user has, in any case, also when both come at once', async () => {
    const userName = address(a);
    const both = await Promise.all(
      [userName, userName.toUpperCase()].map((name) =>
        send(a, 'POST', '/Users', { body: entraUser(name) }),
      ),
    );
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    await refused(a, 'POST', '/Users', 409, 'uniqueness', { body: entraUser(userName) });
    expect(await directoryRows(a)).toHaveLength(1);
  });

  it('refuses a body that is no user', async () => {
    const good = entraUser(address(a));
    const cases: [unknown, string][] = [
      ['{', 'invalidSyntax'],
      ['[]', 'invalidSyntax'],
      ['null', 'invalidSyntax'],
      [{ ...good, schemas: undefined }, 'invalidSyntax'],
      [{ ...good, schemas: [ENTERPRISE] }, 'invalidSyntax'],
      [{ ...good, userName: undefined }, 'invalidValue'],
      [{ ...good, userName: 'anna' }, 'invalidValue'],
      [{ ...good, userName: 7 }, 'invalidValue'],
      [{ ...good, active: 'maybe' }, 'invalidValue'],
      [{ ...good, name: 'Anna' }, 'invalidValue'],
      [{ ...good, displayName: 'a\u0000b' }, 'invalidValue'],
      [{ ...good, displayName: 'x'.repeat(257) }, 'invalidValue'],
      [{ ...good, emails: [{ value: 'nobody' }] }, 'invalidValue'],
    ];
    for (const [body, type] of cases) await refused(a, 'POST', '/Users', 400, type, { body });
    await refused(a, 'POST', '/Users', 400, 'invalidSyntax', {
      body: good,
      headers: { 'content-type': 'text/plain' },
    });
    expect(await directoryRows(a)).toEqual([]);
  });

  it('deletes to a tombstone that answers 404 until the user is created again', async () => {
    const userName = address(a);
    const body = entraUser(userName);
    const { id } = await create(a, body);
    const gone = await send(a, 'DELETE', `/Users/${id}`);
    expect([gone.status, await gone.text()]).toEqual([204, '']);

    expect(await directoryRows(a)).toMatchObject([
      { id, active: false, deleted_at: expect.any(Date) },
    ]);
    const revive = { op: 'replace', path: 'active', value: true };
    await refused(a, 'GET', `/Users/${id}`, 404, undefined);
    await refused(a, 'PATCH', `/Users/${id}`, 404, undefined, { body: patchOf(revive) });
    await refused(a, 'PUT', `/Users/${id}`, 404, undefined, { body });
    await refused(a, 'DELETE', `/Users/${id}`, 404, undefined);
    expect(await listed(a, '')).toMatchObject({ totalResults: 0, Resources: [] });
    expect((await filtered(a, `userName eq "${userName}"`)).totalResults).toBe(0);
    // Another user taking the address.
    const other = await create(a, entraUser(address(a)));
    await refused(a, 'PATCH', `/Users/${other.id}`, 409, 'uniqueness', {
      body: patchOf({ op: 'replace', path: 'userName', value: userName }),
    });
    expect((await directoryRows(a)).filter((r) => r.active)).toMatchObject([{ id: other.id }]);
    // Created again, they live again: the same id, what this request says and nothing else.
    const again = entraUser(userName, { displayName: undefined, name: { familyName: 'Alm' } });
    const back = await create(a, again);
    expect(back).toMatchObject({ id, active: true, externalId: again.externalId });
    expect(back.name).toEqual({ familyName: 'Alm' });
    expect(back).not.toHaveProperty('displayName');
    expect(back.meta.version).toBe('W/"3"');
    expect(await ask(a, 'GET', `/Users/${id}`, 200)).toEqual(back);
    await refused(a, 'POST', '/Users', 409, 'uniqueness', { body });
    const audit = await auditOf(a, id);
    expect(audit.map((r) => r.action)).toEqual([
      'scim.user.create',
      'scim.user.delete',
      'scim.user.create',
    ]);
    expect(audit[2]?.detail).toMatchObject({ revived: true });
  });

  it('answers 404 for an id that is none', async () => {
    for (const id of [newId(), 'nobody', '%00']) {
      await refused(a, 'GET', `/Users/${id}`, 404, undefined);
    }
    await refused(a, 'GET', '/Bulk', 404, undefined);
    await refused(a, 'POST', '/ServiceProviderConfig', 404, undefined, { body: {} });
  });
});

describe('list', () => {
  it('filters by userName and externalId', async () => {
    const anna = await create(a, entraUser(address(a), { externalId: 'Ext\\"1' }));
    await create(a, oktaUser(address(a)));
    const only = async (filter: string) => (await filtered(a, filter)).Resources.map((r) => r.id);
    expect(await only(`userName eq "${anna.userName}"`)).toEqual([anna.id]);
    expect(await only(`USERNAME EQ "${anna.userName.toUpperCase()}"`)).toEqual([anna.id]);
    expect(await only('externalId eq "Ext\\\\\\"1"')).toEqual([anna.id]);
    // `externalId` is compared exactly.
    expect(await only('externalId eq "ext\\\\\\"1"')).toEqual([]);
    // What Entra ID asks to test the connection: an empty list, never a 404.
    expect(await filtered(a, `userName eq "${newId()}"`)).toEqual({
      schemas: [LIST],
      totalResults: 0,
      itemsPerPage: 0,
      startIndex: 1,
      Resources: [],
    });
  });

  it('refuses every other filter', async () => {
    for (const filter of [
      '',
      'userName',
      'userName eq anna',
      'userName eq null',
      'userName eq ""',
      'userName eq "a\\u0000"',
      'userName co "a"',
      'userName eq "a" or userName eq "b"',
      'not (userName eq "a")',
      'displayName eq "Anna Ek"',
      'active eq true',
      `emails[type eq "work"].value eq "a@${a.domain}"`,
    ]) {
      const path = `/Users?filter=${encodeURIComponent(filter)}`;
      await refused(a, 'GET', path, 400, 'invalidFilter');
    }
  });

  it('pages from 1 with at most 100 a page', async () => {
    await rows(
      a,
      `insert into tenant.directory_users (tenant_id, id, user_id, user_name)
       select $1::uuid, ('0190f300-0000-7000-8000-' || lpad(i::text, 12, '0'))::uuid,
              gen_random_uuid(), 'p' || i || '@example.test'
         from generate_series(1, 105) i`,
    );
    const names = async (query: string) => {
      const { totalResults, itemsPerPage, startIndex, Resources } = await listed(a, query);
      expect(totalResults, query).toBe(105);
      expect(Resources.length, query).toBe(itemsPerPage);
      const [first, last] = [Resources[0], Resources.at(-1)].map((r) => r?.userName.split('@')[0]);
      return [startIndex, itemsPerPage, first, last];
    };
    expect(await names('')).toEqual([1, 100, 'p1', 'p100']);
    expect(await names('?startIndex=1&count=2')).toEqual([1, 2, 'p1', 'p2']);
    expect(await names('?startIndex=101&count=100')).toEqual([101, 5, 'p101', 'p105']);
    expect(await names('?count=1000')).toEqual([1, 100, 'p1', 'p100']);
    expect(await names('?startIndex=0&count=1')).toEqual([1, 1, 'p1', 'p1']);
    expect(await names('?startIndex=-5&count=1')).toEqual([1, 1, 'p1', 'p1']);
    expect(await names('?count=0')).toEqual([1, 0, undefined, undefined]);
    expect(await names('?count=-1')).toEqual([1, 0, undefined, undefined]);
    expect(await names('?startIndex=106')).toEqual([106, 0, undefined, undefined]);
    expect(await names(`?startIndex=${Number.MAX_SAFE_INTEGER}`)).toHaveLength(4);
    for (const query of [
      '?count=ten',
      '?startIndex=1.5',
      '?startIndex=',
      `?count=${'9'.repeat(30)}`,
    ]) {
      await refused(a, 'GET', `/Users${query}`, 400, 'invalidValue');
    }
  });
});

describe('replace and patch', () => {
  it('replaces the whole user and moves the version', async () => {
    const made = await create(a, oktaUser(address(a)));
    const userName = address(a);
    const path = `/Users/${made.id}`;
    // Okta writes a profile change and a deactivation as a whole user, its id included.
    const next = {
      schemas: [USER],
      id: made.id,
      userName,
      name: { givenName: 'Bo' },
      active: false,
    };
    const res = await send(a, 'PUT', path, { body: next });
    expect([res.status, res.headers.get('etag')]).toEqual([200, 'W/"2"']);
    const user = (await res.json()) as Resource;
    expect(user).toMatchObject({ id: made.id, userName, name: { givenName: 'Bo' }, active: false });
    expect(user.name).toEqual({ givenName: 'Bo' });
    expect(user).not.toHaveProperty('displayName');
    expect(user).not.toHaveProperty('externalId');
    // `active` left out stays as it is.
    const kept = await ask(a, 'PUT', path, 200, { body: { schemas: [USER], userName } });
    expect(kept).toMatchObject({ active: false, meta: { version: 'W/"3"' } });
    await refused(a, 'PUT', path, 400, 'invalidValue', {
      body: { schemas: [USER], userName: `x@${b.domain}` },
    });
    // The person stays the one the user was created with.
    const [row] = await directoryRows(a);
    expect(row?.user_id).toBe((await userOf(made.userName))?.id);
    expect(await userOf(userName)).toBeUndefined();
  });

  it("applies Entra ID's operations", async () => {
    const { id, userName } = await create(a, entraUser(address(a)));
    expect(
      await patch(
        a,
        id,
        { op: 'Replace', path: 'displayName', value: 'Anna Alm' },
        { op: 'Replace', path: 'name.familyName', value: 'Alm' },
        { op: 'Add', path: 'externalId', value: 'new' },
        { op: 'Replace', path: 'emails[type eq "work"].value', value: 'other@elsewhere.example' },
        { op: 'Add', path: 'phoneNumbers[type eq "work"].value', value: '+46 8 1' },
        { op: 'Add', path: `${ENTERPRISE}:department`, value: 'Support' },
      ),
    ).toMatchObject({
      displayName: 'Anna Alm',
      name: { givenName: 'Anna', familyName: 'Alm' },
      externalId: 'new',
      userName,
      emails: [{ value: userName, type: 'work', primary: true }],
      meta: { version: 'W/"2"' },
    });
    const off = await patch(a, id, { op: 'Replace', path: 'active', value: 'False' });
    expect(off).toMatchObject({ active: false, meta: { version: 'W/"3"' } });
    const on = await patch(a, id, { op: 'Add', path: `${USER}:active`, value: 'True' });
    expect(on.active).toBe(true);
    const less = await patch(
      a,
      id,
      { op: 'Remove', path: 'externalId' },
      { op: 'remove', path: 'name' },
      { op: 'remove', path: 'displayName' },
    );
    for (const name of ['externalId', 'name', 'displayName']) expect(less).not.toHaveProperty(name);
    const [, first] = await auditOf(a, id);
    expect(first).toMatchObject({
      action: 'scim.user.update',
      request_id: `scim:${a.token.id}`,
      detail: { via: `scim:${a.token.id}`, active: true },
    });
    expect(JSON.stringify(await auditOf(a, id))).not.toContain('Alm');
  });

  it("applies Okta's operations without a path", async () => {
    const { id } = await create(a, oktaUser(address(a)));
    const off = await patch(a, id, { op: 'replace', value: { active: false } });
    expect(off).toMatchObject({ active: false, meta: { version: 'W/"2"' } });
    const more = await patch(a, id, {
      op: 'add',
      value: { ACTIVE: true, 'name.givenName': 'Bosse', name: { familyName: 'Berg' }, id },
    });
    expect(more).toMatchObject({ active: true, name: { givenName: 'Bosse', familyName: 'Berg' } });
  });

  it('writes nothing for a request that changes nothing', async () => {
    const made = await create(a, entraUser(address(a)));
    const same = await patch(a, made.id, { op: 'replace', path: 'active', value: true });
    expect(same).toEqual(made);
    expect(await auditOf(a, made.id)).toHaveLength(1);
  });

  it('refuses a patch it cannot apply, whole', async () => {
    const made = await create(a, entraUser(address(a)));
    const path = `/Users/${made.id}`;
    const good = { op: 'replace', path: 'displayName', value: 'Changed' };
    const cases: [unknown, string][] = [
      [{ schemas: [USER], Operations: [good] }, 'invalidSyntax'],
      [{ schemas: [PATCH_OP] }, 'invalidSyntax'],
      [patchOf(), 'invalidSyntax'],
      [patchOf(good, { op: 'move', path: 'active' }), 'invalidSyntax'],
      [patchOf(good, { op: 'remove' }), 'noTarget'],
      [patchOf(good, { op: 'replace', path: 'actve', value: false }), 'invalidPath'],
      [patchOf(good, { op: 'replace', value: { actve: false } }), 'invalidPath'],
      [patchOf(good, { op: 'replace', path: 'active.x', value: false }), 'invalidPath'],
      [patchOf(good, { op: 'replace', path: 'active[', value: false }), 'invalidPath'],
      [patchOf(good, { op: 'replace', path: 'active' }), 'invalidValue'],
      [patchOf(good, { op: 'replace', path: 'active', value: 'no' }), 'invalidValue'],
      [patchOf(good, { op: 'remove', path: 'active' }), 'invalidValue'],
      [patchOf(good, { op: 'remove', path: 'userName' }), 'invalidValue'],
      [patchOf(good, { op: 'replace', value: true }), 'invalidValue'],
      [patchOf(good, { op: 'replace', path: 'userName', value: `x@${b.domain}` }), 'invalidValue'],
    ];
    for (const [body, type] of cases) await refused(a, 'PATCH', path, 400, type, { body });
    expect(await ask(a, 'GET', path, 200)).toEqual(made);
  });

  it('answers 412 to a stale If-Match', async () => {
    const { id } = await create(a, entraUser(address(a)));
    const path = `/Users/${id}`;
    const body = patchOf({ op: 'replace', path: 'displayName', value: 'One' });
    const on = (tag: string) => ({ body, headers: { 'if-match': tag } });
    await ask(a, 'PATCH', path, 200, on('W/"1"'));
    await refused(a, 'PATCH', path, 412, undefined, on('W/"1"'));
    await refused(a, 'PUT', path, 412, undefined, {
      body: entraUser(address(a)),
      headers: { 'if-match': '"1"' },
    });
    await refused(a, 'DELETE', path, 412, undefined, { headers: { 'if-match': 'W/"1"' } });
    await ask(a, 'PATCH', path, 200, on('W/"1", W/"2"'));
    await ask(a, 'PATCH', path, 200, on('*'));
    expect((await send(a, 'DELETE', path, { headers: { 'if-match': '"2"' } })).status).toBe(204);
  });

  it('tells the hooks of every change, and again of a repeated deactivation', async () => {
    const calls: string[] = [];
    const note = (what: string) => async (_ctx: ScimContext, user: DirectoryUser) => {
      calls.push(`${what} ${user.active}`);
    };
    const ctx: ScimContext = {
      db: getTenantDb(a.tenantId),
      tokenId: a.token.id,
      auth: undefined,
      hooks: {
        onUserCreated: note('created'),
        onUserActiveChanged: note('active'),
        onUserDeleted: note('deleted'),
      },
    };
    const body = entraUser(address(a));
    const { id } = await createUser(ctx, body);
    const active = (value: boolean) => patchOf({ op: 'replace', path: 'active', value });
    await patchUser(ctx, id, active(true), undefined);
    await patchUser(ctx, id, active(false), undefined);
    await patchUser(ctx, id, active(false), undefined);
    await replaceUser(ctx, id, { ...body, active: false }, undefined);
    await patchUser(
      ctx,
      id,
      patchOf({ op: 'replace', path: 'displayName', value: 'B' }),
      undefined,
    );
    await patchUser(ctx, id, active(true), undefined);
    await deleteUser(ctx, id, undefined);
    expect(calls).toEqual([
      'created true',
      'active false',
      'active false',
      'active false',
      'active true',
      'deleted false',
    ]);
  });
});

describe('the gate', () => {
  const PATHS: [string, string][] = [
    ['GET', '/ServiceProviderConfig'],
    ['GET', '/ResourceTypes'],
    ['GET', '/ResourceTypes/User'],
    ['GET', '/Schemas'],
    ['GET', `/Schemas/${USER}`],
    ['GET', '/Users'],
    ['POST', '/Users'],
    ['GET', `/Users/${newId()}`],
    ['PUT', `/Users/${newId()}`],
    ['PATCH', `/Users/${newId()}`],
    ['DELETE', `/Users/${newId()}`],
    ['GET', ''],
    ['GET', '/nothing'],
    ['OPTIONS', '/Users'],
  ];

  it('answers 401 on every path without a valid token of the workspace', async () => {
    const actor = { userId: null, staffId: null, requestId: 'scim-protocol-test' };
    const db = getTenantDb(a.tenantId);
    const old = await createScimToken(db, actor, 'old');
    await revokeScimToken(db, actor, old.id);
    for (const [method, path] of PATHS) {
      for (const token of [null, 'made-up', old.token, b.token.token]) {
        await refused(a, method, path, 401, undefined, { token });
      }
    }
    const plain = await send(a, 'GET', '/Users', {
      token: null,
      headers: { authorization: `Basic ${a.token.token}` },
    });
    expect([plain.status, plain.headers.get('www-authenticate')]).toEqual([401, 'Bearer']);
    expect(await directoryRows(a)).toEqual([]);
  });

  it('answers 404 without the feature, on the platform address and on an unknown host', async () => {
    for (const [method, path] of PATHS) {
      expect((await send(n, method, path)).status, `${method} ${path}`).toBe(404);
      expect((await send(a, method, path, { host: APP_HOST })).status).toBe(404);
    }
    const unknown = `${unique('nobody')}.${a.host.split('.').slice(1).join('.')}`;
    expect((await send(a, 'GET', '/Users', { host: unknown })).status).toBe(404);
    // A host that answers for a workspace only as a preview is not that workspace's address.
    const preview = { host: APP_HOST, headers: { 'x-tenant': a.host.split('.')[0] ?? '' } };
    expect((await send(a, 'GET', '/Users', preview)).status).toBe(404);
  });

  it('shows and changes no user of another workspace, whichever directory asks', async () => {
    const mine = await create(a, entraUser(address(a)));
    expect((await listed(b, '')).Resources.map((r) => r.id)).not.toContain(mine.id);
    expect((await filtered(b, `userName eq "${mine.userName}"`)).totalResults).toBe(0);
    const path = `/Users/${mine.id}`;
    const body = patchOf({ op: 'replace', path: 'active', value: false });
    await refused(b, 'GET', path, 404, undefined);
    await refused(b, 'PATCH', path, 404, undefined, { body });
    await refused(b, 'DELETE', path, 404, undefined);
    expect(await ask(a, 'GET', path, 200)).toEqual(mine);
  });

  it('notes the use of the token', async () => {
    await listed(a, '');
    const [row] = await rows<{ last_used_at: Date | null }>(
      a,
      'select last_used_at from tenant.scim_tokens where tenant_id = $1::uuid and id = $2::uuid',
      [a.token.id],
    );
    expect(row?.last_used_at).toBeInstanceOf(Date);
  });

  it('answers 413 to a body over 1 MB, with and without a length', async () => {
    const body = JSON.stringify(entraUser(address(a), { nickName: 'x'.repeat(1024 * 1024) }));
    const length = { 'content-length': String(body.length) };
    await refused(a, 'POST', '/Users', 413, undefined, { body, headers: length });
    await refused(a, 'POST', '/Users', 413, undefined, { body });
    const fits = JSON.stringify(entraUser(address(a), { nickName: 'x'.repeat(1000 * 1000) }));
    await ask(a, 'POST', '/Users', 201, { body: fits });
  });

  it('700 requests with bad tokens leave the budget of the workspace whole', async () => {
    // Fourteen addresses with fifty each: none reaches the limit of its own, so every one of the 700
    // is answered 401 and would count if the budget came before the token.
    const minute = 1_000_000 * 60_000;
    const fresh = testApp({ routes: [scimRouteWith({ now: () => minute })] });
    for (let address = 1; address <= 14; address += 1) {
      const headers = { 'x-forwarded-for': `203.0.113.${address}` };
      const answers = await Promise.all(
        Array.from({ length: 50 }, (_, i) =>
          send(a, 'GET', '/Users', { via: fresh, token: `bad-${i}`, headers }),
        ),
      );
      expect(new Set(answers.map((r) => r.status))).toEqual(new Set([401]));
    }
    const valid = await send(a, 'GET', '/Users', {
      via: fresh,
      headers: { 'x-forwarded-for': '203.0.113.99' },
    });
    expect(valid.status).toBe(200);
  }, 60_000);

  it('refuses an address after 60 answers of 401 on that host; valid requests never count', async () => {
    const fresh = testApp();
    const from = (t: Tenant, address: string, token?: string) =>
      send(t, 'GET', '/ServiceProviderConfig', {
        via: fresh,
        headers: { 'x-forwarded-for': address },
        ...(token === undefined ? {} : { token }),
      });
    for (let i = 0; i < 61; i += 1) expect((await from(a, '198.51.100.8')).status).toBe(200);
    // A minute may turn over on the way, which starts the count again: then once more.
    let statuses: number[] = [];
    for (let round = 0; round < 2 && !statuses.includes(429); round += 1) {
      statuses = [];
      for (let i = 0; i < 61; i += 1) statuses.push((await from(a, '198.51.100.7', 'bad')).status);
    }
    expect(statuses.slice(-1)).toEqual([429]);
    const over = await from(a, '198.51.100.7');
    expect(over.status).toBe(429);
    expect(Number(over.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await over.json()).toMatchObject({ schemas: [ERROR], status: '429' });
    // Another address, and the same address for another workspace, go on.
    expect((await from(a, '198.51.100.8')).status).toBe(200);
    expect((await from(b, '198.51.100.7')).status).toBe(200);
  }, 60_000);
});
