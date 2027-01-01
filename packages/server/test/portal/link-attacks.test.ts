// The attack pass over public links (T20DS05): somebody who holds the address of one record tries to
// get another record, a write, a longer life or another's session out of it (docs/design/part-20.md
// 5.2, 5.4; docs/THREAT_MODEL.md, "Public links"). Each case is an attack that no other suite had;
// the rest are named there. Creating links is attacked in ../procedures/portal-links.test.ts,
// the policy in packages/permissions/test/portal-restrict.test.ts and
// packages/config/test/server/portal-link.test.ts. No case waits. Tenants of this file only.
import { contractToJson, type PortalProcedureMeta, portalContract } from '@erp/api-contract';
import { type ConfigObject, effectiveConfig, type ResolvedConfig, toSchemaView } from '@erp/config';
import { commitVersion, loadConfigInput } from '@erp/config/server';
import { getTenantDb, platformApi, type TenantDb, tenantWorkInUse } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { createRecordStore, type RecordRow } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { call, type Router } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearLeftRoles } from '../../src/auth/left-roles.ts';
import { tenantDomain } from '../../src/domain.ts';
import { memoryRateStore } from '../../src/limits/rate.ts';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { readPortalLink } from '../../src/portal/link.ts';
import { portalProcedures } from '../../src/portal/procedures.ts';
import { PORTAL_LINK_HEADER } from '../../src/portal/rate.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import { newPortalToken, portalTokenHash } from '../../src/portal/session.ts';
import {
  type PortalTestApp,
  portalApp,
  portalSignIn,
  seedPortalUser,
  seedTenant,
  signInAs,
  testApp,
} from '../../src/testing.ts';
import { useLocalStore } from '../files/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { lockTenant } from '../request-path/support.ts';
import { clock, portalRequest, setLimits } from './limits-support.ts';
import { type LinkRow, onTenant, seedFile, seedLink } from './link-rows.ts';

// `limits.enforce` absent leaves the mode to the environment: here it observes.
beforeEach(() => {
  vi.stubEnv('LIMITS_ENFORCE', '');
  useLocalStore();
});
afterEach(() => {
  setTenantWorkWaitMs(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

// ---------- the configuration ----------

type Body = Record<string, unknown>;
const system = { userId: null, staffId: null, requestId: 'portal-link-attack-seed' };
const tag = newId().slice(-10);
const en = (text: string) => ({ en: text });
const entry = (id: string, kind: string, key: string, body: Body) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const recordType = (id: string, key: string, labelFieldId: string) =>
  entry(id, 'record_type', key, {
    name: en(key),
    pluralName: en(key),
    storage: 'json',
    labelFieldId,
  });
const field = (typeId: string, key: string, more: Body = {}) =>
  entry(newId(), 'field', key, { typeId, name: en(key), order: 1, type: 'text', ...more });
const reference = (targetTypeId: string) => ({ type: 'reference', targetTypeId, indexed: true });
const computed = (typeId: string, key: string, formula: string, type = 'text') =>
  field(typeId, key, { computed: { formula }, type });

const [QUOTE, LINE, NOTE, PRICE] = [newId(), newId(), newId(), newId()];
const quote = {
  title: field(QUOTE, 'x_title'),
  papers: field(QUOTE, 'x_papers', { type: 'attachment' }),
  before: field(QUOTE, 'x_before', reference(QUOTE)),
  // Worked out while reading, over other quotes and over its lines.
  beforeTitle: computed(QUOTE, 'x_before_title', 'x_before.x_title'),
  after: computed(QUOTE, 'x_after', 'COUNT(x_quote)', 'number'),
  lines: computed(QUOTE, 'x_lines', 'COUNT(x_line)', 'number'),
};
const line = {
  text: field(LINE, 'x_text'),
  quote: field(LINE, 'x_quote', reference(QUOTE)),
  price: field(LINE, 'x_price_of_line', reference(PRICE)),
};
// Its label names the member who made it.
const maker = computed(NOTE, 'x_maker', '"by " & created_by');
const note = { maker, line: field(NOTE, 'x_line', reference(LINE)) };
const price = { name: field(PRICE, 'x_name'), of: field(PRICE, 'x_of', reference(QUOTE)) };

const all = { allow: true };
const everything = { read: all, create: all, update: all, delete: all };
const via = (f: ConfigObject) => ({ read: { allow: true, via: [{ field: f.id }] } });
const ofLink = (fieldId: string) => ({
  op: 'eq',
  left: { field: fieldId },
  right: { var: 'user.portalRecord' },
});
const reads = (root: unknown) => ({ read: { allow: true, when: { v: 1, root } } });
const [VIEWER, CIRCLE, SHARER, CLERK] = [newId(), newId(), newId(), newId()];
const [PAGE, SECOND] = [newId(), newId()];
const role = (id: string, key: string, rules: Body, more: Body = {}) =>
  entry(id, 'role', key, { name: en(key), grants: {}, rules, ...more });
/** Every quote, the lines through it, the notes through the lines, every price of another quote. */
const viewerRules: Body = {
  [QUOTE]: { read: all },
  [LINE]: via(line.quote),
  [NOTE]: via(note.line),
  [PRICE]: reads({ op: 'not', arg: ofLink(price.of.id) }),
};
const pageOf = (id: string, key: string) =>
  entry(id, 'page', key, {
    title: en(key),
    roles: [VIEWER, CIRCLE],
    params: [{ name: 'quote', type: 'id', required: true }],
    vars: [],
    root: { id: newId(), type: 'text', v: 1, settings: { text: en(key) } },
  });
const pages = [pageOf(PAGE, 'x_link_page'), pageOf(SECOND, 'x_second_page')];
/** The configuration with these rules of the link role, and what the creator may do. */
const configWith = (
  rules: Body = viewerRules,
  sharer: Body = {
    [QUOTE]: everything,
    [LINE]: everything,
    [NOTE]: everything,
    [PRICE]: everything,
  },
): ConfigObject[] => [
  recordType(QUOTE, 'x_quote', quote.title.id),
  ...Object.values(quote),
  recordType(LINE, 'x_line', line.text.id),
  ...Object.values(line),
  recordType(NOTE, 'x_note', note.maker.id),
  ...Object.values(note),
  recordType(PRICE, 'x_price', price.name.id),
  ...Object.values(price),
  role(SHARER, 'x_sharer', sharer),
  role(CLERK, 'x_clerk', {}),
  role(VIEWER, 'x_viewer', rules, { audience: 'portal' }),
  // A quote through the quote before it, and nothing else.
  role(CIRCLE, 'x_circle', { [QUOTE]: via(quote.before) }, { audience: 'portal' }),
  ...pages,
];

// ---------- a workspace with three quotes ----------

interface Quote {
  id: string;
  title: string;
  line: string;
  note: string;
  price: string;
  paper: string;
}
interface Workspace {
  tenantId: string;
  host: string;
  db: TenantDb;
  /** Whoever made every record and every link; nobody's account. */
  member: string;
  /** Each names the one before it. */
  older: Quote;
  mine: Quote;
  newer: Quote;
}
const tenants: string[] = [];
async function workspace(features: Record<string, boolean> = {}): Promise<Workspace> {
  const tenant = await createTestTenant();
  const { tenantId } = tenant;
  tenants.push(tenantId);
  const db = getTenantDb(tenantId);
  await commitVersion(db, system, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects: configWith() },
  });
  await overrideFeatures(tenantId, {
    portal: true,
    'portal.links': true,
    'files.attachments': true,
    ...features,
  });
  await onTenant(
    tenantId,
    'insert into tenant.portal_settings (tenant_id, enabled) values ($1::uuid, true)',
    [],
  );
  const member = newId();
  await setUserRoles(db, system, member, [SHARER]);
  const schema = toSchemaView(effectiveConfig(await loadConfigInput(tenantId, [])));
  const store = createRecordStore({
    db,
    schema,
    policy: systemPolicy(),
    actor: { ...system, userId: member },
    actorOrgUnitId: null,
  });
  const create = async (typeId: string, values: Body) =>
    (await store.create(typeId, { values: values as never })).id;
  const quotes: Quote[] = [];
  for (const name of ['Older', 'Mine', 'Newer']) {
    const title = `${name} quote`;
    const paper = await seedFile(tenantId, `${name}.txt`, member);
    const before = quotes.at(-1);
    const id = await create(QUOTE, {
      [quote.title.id]: title,
      [quote.papers.id]: [paper],
      ...(before ? { [quote.before.id]: before.id } : {}),
    });
    const its = await create(LINE, { [line.text.id]: `${name} line`, [line.quote.id]: id });
    quotes.push({
      id,
      title,
      line: its,
      note: await create(NOTE, { [note.line.id]: its }),
      price: await create(PRICE, { [price.name.id]: `${name} price`, [price.of.id]: id }),
      paper,
    });
  }
  const [older, mine, newer] = quotes as [Quote, Quote, Quote];
  return { tenantId, host: portalHostFor(tenant.subdomain), db, member, older, mine, newer };
}
const publish = (w: Workspace, version: number, objects: ConfigObject[]) =>
  commitVersion(w.db, system, {
    source: 'upgrade',
    expectedVersion: version,
    pins: [],
    doc: { schemaVersion: 2, objects },
  });

interface Link {
  id: string;
  token: string;
}
/** A link to the middle quote through `VIEWER` on `PAGE`, unless `over` says else. */
async function linkOf(
  w: Workspace,
  over: Partial<LinkRow> & { createdBy?: string } = {},
): Promise<Link> {
  const token = newPortalToken();
  const { createdBy = w.member, ...row } = over;
  const id = await seedLink(w.tenantId, createdBy, {
    typeId: QUOTE,
    recordId: w.mine.id,
    roleId: VIEWER,
    pageId: PAGE,
    paramName: 'quote',
    ...row,
    token,
  });
  return { id, token };
}
const setLink = (w: Workspace, link: Link, set: string) =>
  onTenant(
    w.tenantId,
    `update tenant.portal_links set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
    [link.id],
  );

// ---------- requests ----------

/** An app with its own buckets on a clock that stands still. */
const newApp = (deps: Parameters<typeof portalApp>[0] = {}): PortalTestApp =>
  portalApp({ rateStore: memoryRateStore({ now: clock().now }), ...deps });
const app = newApp();

interface Answer {
  status: number;
  data: unknown;
}
/** A call of a portal procedure with this token on this host. */
const ask = (
  on: { host: string },
  token: string,
  procedure: string,
  input?: unknown,
  by = app,
): Promise<Answer> => by.asLink(token, on.host).call(`portal.${procedure}`, input);
/** The data of an answer that is one. */
async function read<T>(
  on: { host: string },
  token: string,
  procedure: string,
  input?: unknown,
  by = app,
) {
  const { status, data } = await ask(on, token, procedure, input, by);
  expect(status, `${procedure} ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}
const idsOf = async (w: Workspace, token: string, typeId: string, more: Body = {}) =>
  (await read<{ rows: RecordRow[] }>(w, token, 'records.list', { typeId, ...more })).rows.map(
    (row) => row.id,
  );
const statusOf = async (on: { host: string }, token: string, by = app) =>
  (await ask(on, token, 'me', undefined, by)).status;
/** A request with these headers and nothing else of a link. */
const send = (
  host: string,
  path: string,
  headers: Record<string, string>,
  init: { method?: string; body?: unknown } = {},
  by: { fetch: (request: Request) => Promise<Response> } = app,
): Promise<Response> => {
  const { method = 'POST', body = {} } = init;
  return by.fetch(
    new Request(`https://${host}${path}`, {
      method,
      headers: { origin: `https://${host}`, 'content-type': 'application/json', ...headers },
      ...(method === 'GET' || method === 'HEAD' ? {} : { body: JSON.stringify(body) }),
    }),
  );
};
const ME = '/api/rpc/portal/me';
const count = [{ fn: 'count' }];
const equals = (fieldId: string, right: unknown) => ({
  v: 1,
  root: { op: 'eq', left: { field: fieldId }, right },
});

let w: Workspace;
let live: Link;
beforeAll(async () => {
  w = await workspace();
  live = await linkOf(w);
}, 60_000);
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

describe('T20D attack 1: the token', () => {
  it('T20D attack 1: only the token itself opens: not its case, its padding, its encoding, its hash or two of them', async () => {
    const { token } = live;
    expect(await statusOf(w, token)).toBe(200);
    const swapped = [...token]
      .map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()))
      .join('');
    // The last character holds two bits that decode to nothing: the text is the secret, not the bytes.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const last = alphabet.indexOf(token.at(-1) as string);
    const twin = token.slice(0, -1) + alphabet[last ^ 1];
    expect(Buffer.from(twin, 'base64url')).toEqual(Buffer.from(token, 'base64url'));
    const encoded = `%${token.charCodeAt(0).toString(16)}${token.slice(1)}`;
    const hash = portalTokenHash(token);
    const tries: [string, string][] = [
      ['the other case', swapped],
      ['the same bytes in another text', twin],
      ['padding', `${token}=`],
      ['a blank within', `${token.slice(0, 20)} ${token.slice(20)}`],
      ['percent-encoding', encoded],
      ['a scheme before it', `Bearer ${token}`],
      ['quotes', `"${token}"`],
      ['a list of two', `${token},${token}`],
      ['the hash as it is stored', hash],
      ['43 characters of the hash', hash.slice(0, 43)],
      ['the id of the link', live.id],
    ];
    for (const [what, value] of tries) {
      expect(await ask(w, value, 'me'), what).toMatchObject({
        status: 404,
        data: { code: 'NOT_FOUND' },
      });
    }
    // Blanks around a header's value are no part of it (RFC 9110, 5.5).
    expect(await statusOf(w, ` ${token} `)).toBe(200);
  });

  it('T20D attack 1: beside the header the token means nothing, in the address, the body, a cookie or the request id', async () => {
    const { token } = live;
    const places: [string, () => Promise<Response>][] = [
      ['the query', () => send(w.host, `${ME}?${PORTAL_LINK_HEADER}=${token}&token=${token}`, {})],
      ['the body', () => send(w.host, ME, {}, { body: { json: { token }, link: token } })],
      [
        'a cookie of its name',
        () => send(w.host, ME, { cookie: `${PORTAL_LINK_HEADER}=${token}` }),
      ],
      ['the bearer', () => send(w.host, ME, { authorization: `Bearer ${token}` })],
      ['the request id', () => send(w.host, ME, { 'x-request-id': token })],
    ];
    for (const [place, sent] of places) {
      const res = await sent();
      expect(res.status, place).toBe(401);
      const text = JSON.stringify([...res.headers]) + (await res.text());
      expect(text, place).not.toContain(token);
    }
    // With a header that opens nothing, a token elsewhere does not open it either.
    const wrong = { [PORTAL_LINK_HEADER]: newPortalToken() };
    expect((await send(w.host, `${ME}?${PORTAL_LINK_HEADER}=${token}`, wrong)).status).toBe(404);
    const other = await linkOf(w, { recordId: w.newer.id });
    const beside = await send(
      w.host,
      `${ME}?${PORTAL_LINK_HEADER}=${other.token}`,
      { [PORTAL_LINK_HEADER]: token, 'x-request-id': other.token },
      { body: { json: { token: other.token } } },
    );
    expect(beside.status).toBe(200);
    expect(beside.headers.get('x-request-id')).toMatch(/^p-[0-9a-f-]{36}$/);
    expect(await beside.json()).toMatchObject({ json: { link: { id: live.id } } });
  });

  it('T20D attack 1: a session token is no link token, nor the reverse, in either place', async () => {
    const email = `session-${tag}@portal-attack.test`;
    await seedPortalUser({ tenantId: w.tenantId, email, roleIds: [VIEWER] });
    const { cookie } = await portalSignIn(email, w.host);
    const session = cookie.slice(cookie.indexOf('=') + 1);
    const name = cookie.slice(0, cookie.indexOf('='));
    expect((await send(w.host, ME, { cookie })).status).toBe(200);
    expect(await statusOf(w, session)).toBe(404);
    expect((await send(w.host, ME, { cookie: `${name}=${live.token}` })).status).toBe(401);
    // Each in the other's place at once.
    const both = { cookie: `${name}=${live.token}`, [PORTAL_LINK_HEADER]: session };
    expect((await send(w.host, ME, both)).status).toBe(404);
  });

  it('T20D attack 1: a call by any method but POST is refused', async () => {
    const lines = { json: { typeId: LINE } };
    const query = `/api/rpc/portal/records/list?data=${encodeURIComponent(JSON.stringify(lines))}`;
    const by = (method: string, path: string, token = live.token) =>
      send(w.host, path, { [PORTAL_LINK_HEADER]: token }, { method, body: lines });
    for (const path of [ME, query]) {
      // An address with the input in it would stand in logs and histories.
      const got = await by('GET', path);
      expect(got.status, path).toBe(405);
      const text = await got.text();
      for (const told of [w.mine.id, w.mine.line, w.mine.title, live.id]) {
        expect(text).not.toContain(told);
      }
      expect((await by('GET', path, newPortalToken())).status).toBe(404);
      expect((await by('POST', path)).status, path).toBe(200);
      for (const method of ['PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
        const res = await by(method, path);
        // No procedure runs for another method (SR-7).
        expect([res.status, await res.text()], method).toEqual([405, '']);
        expect((await by(method, path, newPortalToken())).status, method).toBe(404);
      }
      // No body goes with HEAD, in either direction.
      expect(await (await by('HEAD', path)).text()).toBe('');
    }
    for (const method of ['PUT', 'DELETE', 'HEAD', 'OPTIONS']) {
      const res = await by(method, '/api/rpc/portal/records/remove');
      expect(res.status, method).toBe(401);
    }
  });
});

describe('T20D attack 2: a longer life', () => {
  it('T20D attack 2: a link whose end is exactly now is over, one a microsecond later is not', async () => {
    const own = await linkOf(w);
    // In one transaction `now()` stands still: the end is set and read at the same moment.
    const at = async (end: string) =>
      withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        try {
          await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
          await c.query(
            `update tenant.portal_links set expires_at = ${end}
              where tenant_id = $1::uuid and id = $2::uuid`,
            [w.tenantId, own.id],
          );
          const query = (text: string, params: unknown[]) => c.query(text, params);
          const db = {
            tenantId: w.tenantId,
            read: (fn: (tx: unknown) => unknown) => fn({ tenantId: w.tenantId, query }),
          } as unknown as TenantDb;
          return await readPortalLink(db, own.token);
        } finally {
          await c.query('rollback');
        }
      });
    expect(await at('now()')).toBeNull();
    expect(await at("now() + interval '1 microsecond'")).toMatchObject({ id: own.id });
  });

  it('T20D attack 2: a request that a revocation overtakes may finish, and the next one is refused', async () => {
    const own = await linkOf(w);
    // The router revokes the link once its request is judged, before the answer is read.
    const { records } = portalProcedures;
    const router = portalImpl.router({
      portal: {
        ...portalProcedures,
        records: {
          ...records,
          get: portalImpl.portal.records.get.handler(async ({ input, context }) => {
            await setLink(w, own, 'revoked_at = now()');
            return call(records.get, input, { context });
          }),
        },
      },
    }) as unknown as Router<never, PortalContext>;
    const slow = newApp({ router });
    const its = { typeId: QUOTE, id: w.mine.id };
    expect(await ask(w, own.token, 'records.get', its, slow)).toMatchObject({
      status: 200,
      data: { id: w.mine.id },
    });
    for (const by of [slow, app]) {
      expect((await ask(w, own.token, 'records.get', its, by)).status).toBe(404);
    }
  });

  it('T20D attack 2: nothing a link asks moves its end', async () => {
    const own = await linkOf(w, { expiresAt: "now() + interval '1 hour'" });
    const end = async () =>
      (await onTenant(
        w.tenantId,
        'select expires_at::text as at, revoked_at from tenant.portal_links where tenant_id = $1::uuid and id = $2::uuid',
        [own.id],
      )) as unknown[];
    const before = await end();
    const later = new Date(Date.now() + 86_400_000).toISOString();
    const told = await read<{ link: { expiresAt: string } }>(w, own.token, 'me');
    for (const input of [{ expiresAt: later }, { link: { expiresAt: later } }]) {
      expect(await read(w, own.token, 'me', input)).toMatchObject({ link: told.link });
      await ask(w, own.token, 'linkOpen', input);
    }
    expect(await end()).toEqual(before);
  });
});

describe('T20D attack 3: another record', () => {
  it('T20D attack 3: two steps, a rule of not and the linked type through itself show no other record', async () => {
    const { older, mine, newer } = w;
    const { token } = live;
    // The premise: a portal user of the role reads the notes' lines and every price but one's own.
    expect(await idsOf(w, token, QUOTE)).toEqual([mine.id]);
    expect(await idsOf(w, token, LINE)).toEqual([mine.line]);
    for (const [typeId, id] of [
      [NOTE, mine.note],
      [NOTE, older.note],
      [PRICE, mine.price],
      [PRICE, newer.price],
    ] as const) {
      for (const [procedure, input] of [
        ['records.list', { typeId }],
        ['records.get', { typeId, id }],
        ['records.labels', { typeId, ids: [id] }],
        ['records.totals', { typeId, measures: count }],
        ['records.computed', { typeId, ids: [id] }],
      ] as const) {
        expect(await ask(w, token, procedure, input), procedure).toMatchObject({
          status: 404,
          data: { code: 'NOT_FOUND' },
        });
      }
    }
    // A quote through the one before it: the link stands for the quote, and neither is shown.
    for (const recordId of [mine.id, newer.id]) {
      const circle = await linkOf(w, { roleId: CIRCLE, recordId });
      expect(await statusOf(w, circle.token)).toBe(404);
    }
  });

  it('T20D attack 3: a formula and a total worked out while reading take nothing of another record', async () => {
    type Values = Record<string, Record<string, { value: unknown }>>;
    const ids = [w.older.id, w.mine.id, w.newer.id];
    const answer = await read<Values>(w, live.token, 'records.computed', { typeId: QUOTE, ids });
    expect(Object.keys(answer)).toEqual([w.mine.id]);
    const its = answer[w.mine.id] ?? {};
    // Its one line is tied to it; the quote before it and the one after it are not there.
    expect(its[quote.lines.id]?.value).toBe(1);
    expect(its[quote.after.id]?.value ?? 0).toBe(0);
    expect(its[quote.beforeTitle.id]?.value ?? null).toBeNull();
    for (const secret of [w.older.title, w.newer.title, w.older.id, w.newer.id]) {
      expect(JSON.stringify(answer)).not.toContain(secret);
    }
    // The control: whoever reads every quote gets both.
    const email = `reader-${tag}@portal-attack.test`;
    await seedPortalUser({ tenantId: w.tenantId, email, roleIds: [VIEWER] });
    const theirs = await app
      .as(await portalSignIn(email, w.host), w.host)
      .call('portal.records.computed', { typeId: QUOTE, ids: [w.mine.id] });
    const seen = (theirs.data as Values)[w.mine.id] ?? {};
    expect(seen[quote.beforeTitle.id]?.value).toBe(w.older.title);
    expect(seen[quote.after.id]?.value).toBe(1);
  });

  it('T20D attack 3: the id of another record in a reference of its own opens nothing', async () => {
    const { older, mine } = w;
    const { token } = live;
    const row = await read<RecordRow>(w, token, 'records.get', { typeId: QUOTE, id: mine.id });
    // What a link is told: the id, in the row and as the key of a group.
    expect(row.values[quote.before.id]).toBe(older.id);
    const groups = await read<{ groups: unknown }>(w, token, 'records.totals', {
      typeId: QUOTE,
      measures: count,
      groupBy: { field: quote.before.id },
    });
    expect(groups.groups).toEqual([{ key: older.id, values: [1] }]);

    const at = (id: string, fileId = older.paper): [string, Body][] => [
      ['records.get', { typeId: QUOTE, id }],
      ['records.labels', { typeId: QUOTE, ids: [id] }],
      ['records.computed', { typeId: QUOTE, ids: [id] }],
      ['records.list', { typeId: QUOTE, filter: equals('id', { value: id }) }],
      ['records.list', { typeId: LINE, filter: equals(line.quote.id, { value: id }) }],
      ['files.info', { typeId: QUOTE, recordId: id, fieldId: quote.papers.id }],
      ['files.download', { typeId: QUOTE, recordId: id, fieldId: quote.papers.id, fileId }],
    ];
    const never = newId();
    const unknown = at(never, newId());
    for (const [i, [procedure, input]] of at(older.id).entries()) {
      const [, other] = unknown[i] as [string, Body];
      expect(await ask(w, token, procedure, input), procedure).toEqual(
        await ask(w, token, procedure, other),
      );
    }
    // The control: with its own id each of them answers something.
    for (const [procedure, input] of at(mine.id, mine.paper)) {
      const { status, data } = await ask(w, token, procedure, input);
      expect(status, procedure).toBe(200);
      expect(JSON.stringify(data).length, procedure).toBeGreaterThan(20);
    }
  });

  it("T20D attack 3: a page variable that names another record finds none, whatever the page's filter says", async () => {
    const { older, mine, newer } = w;
    for (const [typeId, fieldId, own] of [
      [QUOTE, 'id', mine.id],
      [LINE, line.quote.id, mine.line],
    ] as const) {
      const named = (id: string, scope: string) => ({
        filter: equals(fieldId, { var: `${scope}.quote` }),
        scope: { [scope]: { quote: id } },
      });
      for (const scope of ['page', 'vars']) {
        expect(await idsOf(w, live.token, typeId, named(mine.id, scope))).toEqual([own]);
        for (const id of [older.id, newer.id]) {
          expect(await idsOf(w, live.token, typeId, named(id, scope)), scope).toEqual([]);
        }
      }
      // Nor does a scope that claims to be somebody: the rule never reads it.
      for (const scope of [
        { user: { id: w.member, portalRecord: newer.id } },
        { page: { portalRecord: newer.id } },
      ]) {
        const { status, data } = await ask(w, live.token, 'records.list', { typeId, scope });
        expect(status).toBe(200);
        expect((data as { rows: RecordRow[] }).rows.map((r) => r.id)).toEqual([own]);
      }
    }
  });

  it('T20D attack 3: a type whose label names a member shows neither the label nor its field', async () => {
    const own = await workspace();
    await publish(
      own,
      1,
      configWith({ [QUOTE]: { read: all }, [LINE]: via(line.quote), [NOTE]: reads(ofLink('id')) }),
    );
    // A note is what is shared: its label is "by <the member>".
    const { token } = await linkOf(own, { typeId: NOTE, recordId: own.mine.note });
    const me = await read<{ record: unknown }>(own, token, 'me');
    expect(me.record).toEqual({ typeId: NOTE, id: own.mine.note, label: '' });
    const answers = [
      me,
      await read(own, token, 'records.labels', { typeId: NOTE, ids: [own.mine.note] }),
      await read(own, token, 'records.get', { typeId: NOTE, id: own.mine.note }),
      await read(own, token, 'config'),
    ];
    for (const secret of [own.member, note.maker.id, note.maker.key]) {
      expect(JSON.stringify(answers)).not.toContain(secret);
    }
  });

  /** The status of a list of the lines, asked with the link and by a portal user of its role. */
  const linesFor = async (own: Workspace, token: string, cookie: string) => {
    const by = newApp();
    const theirs = await by.as({ cookie }, own.host).call('portal.records.list', { typeId: LINE });
    const its = await ask(own, token, 'records.list', { typeId: LINE }, by);
    const ids = ({ status, data }: Answer) =>
      status === 200 ? (data as { rows: RecordRow[] }).rows.map((r) => r.id).sort() : status;
    return { user: ids(theirs), link: ids(its) };
  };

  it('T20D attack 3: a way in that asks for the right to update the record shows a link nothing, whatever its role may update', async () => {
    const own = await workspace();
    const { token } = await linkOf(own);
    const email = `updater-${tag}@portal-attack.test`;
    await seedPortalUser({ tenantId: own.tenantId, email, roleIds: [VIEWER] });
    const { cookie } = await portalSignIn(email, own.host);
    const lines = [own.older.line, own.mine.line, own.newer.line].sort();
    const through = (action: string) =>
      configWith({
        [QUOTE]: { read: all, update: all },
        [LINE]: { read: { allow: true, via: [{ field: line.quote.id, action }] } },
      });
    await publish(own, 1, through('update'));
    expect(await linesFor(own, token, cookie)).toEqual({ user: lines, link: 404 });
    for (const [procedure, input] of [
      ['records.get', { typeId: LINE, id: own.mine.line }],
      ['records.labels', { typeId: LINE, ids: [own.mine.line] }],
      ['records.totals', { typeId: LINE, measures: count }],
      ['records.computed', { typeId: LINE, ids: [own.mine.line] }],
    ] as const) {
      expect((await ask(own, token, procedure, input)).status, procedure).toBe(404);
    }
    expect(JSON.stringify(await read(own, token, 'config'))).not.toContain(LINE);
    expect(await idsOf(own, token, QUOTE)).toEqual([own.mine.id]);
    // The control: the same way in that asks to read it.
    await publish(own, 2, through('read'));
    expect(await linesFor(own, token, cookie)).toEqual({ user: lines, link: [own.mine.line] });
  });

  it('T20D attack 3: a rule the store refuses for the role shows a link nothing of the type', async () => {
    // Over 20,000 parameters the store refuses the rule whole. The link leaves out the way through the
    // untied prices, and what is left of the rule is small: only the look at the rule as it was
    // (`ruleAllowsIn`) keeps the lines closed.
    const own = await workspace();
    const { token } = await linkOf(own);
    const email = `bound-${tag}@portal-attack.test`;
    await seedPortalUser({ tenantId: own.tenantId, email, roleIds: [VIEWER] });
    const { cookie } = await portalSignIn(email, own.host);
    const named = (names: number) =>
      reads({
        op: 'or',
        args: Array.from({ length: names / 200 }, (_, n) => ({
          op: 'in',
          left: { field: price.name.id },
          right: Array.from({ length: 200 }, (_, i) => ({ value: `price ${n * 200 + i}` })),
        })),
      });
    const ruled = (names: number) =>
      configWith({
        [QUOTE]: { read: all },
        [PRICE]: named(names),
        [LINE]: {
          read: { allow: true, via: [{ field: line.quote.id }, { field: line.price.id }] },
        },
      });
    await publish(own, 1, ruled(20_000));
    const closed = await linesFor(own, token, cookie);
    expect(closed.link).toBe(404);
    expect(closed.user).not.toContain(own.mine.line);
    expect(JSON.stringify(await read(own, token, 'config'))).not.toContain(LINE);
    // The control: the same rule within the bound.
    await publish(own, 2, ruled(200));
    expect(await linesFor(own, token, cookie)).toEqual({
      user: [own.older.line, own.mine.line, own.newer.line].sort(),
      link: [own.mine.line],
    });
  });
});

describe('T20D attack 4: the role and the creator', () => {
  it('T20D attack 4: a creator who raises the role afterwards shares no more than is tied, and nothing they do not hold', async () => {
    const own = await workspace();
    const { token } = await linkOf(own);
    const { mine } = own;
    const reach = async () => {
      const shown: string[] = [];
      for (const typeId of [QUOTE, LINE, NOTE, PRICE]) {
        const { status, data } = await ask(own, token, 'records.list', { typeId });
        if (status === 200) shown.push(...(data as { rows: RecordRow[] }).rows.map((r) => r.id));
      }
      return shown;
    };
    expect(await reach()).toEqual([mine.id, mine.line]);
    // Every type without a condition, as the creator holds them: only the quote is tied.
    const wide = Object.fromEntries([QUOTE, LINE, NOTE, PRICE].map((t) => [t, everything]));
    await publish(own, 1, configWith(wide));
    expect(await reach()).toEqual([mine.id]);
    // One more type, tied to the quote: that is the role's to say.
    await publish(own, 2, configWith({ ...viewerRules, [PRICE]: reads(ofLink(price.of.id)) }));
    expect(await reach()).toEqual([mine.id, mine.line, mine.price]);
    // The same role once its creator may no longer read prices: the link opens nothing at all.
    const { [PRICE]: _price, ...less } = wide;
    await publish(own, 3, configWith({ ...viewerRules, [PRICE]: { read: all } }, less));
    expect(await statusOf(own, token)).toBe(404);
  });

  it('T20D attack 4: a role that gains an untied way in beside a tied one shows nothing of the type', async () => {
    const own = await workspace();
    const { token } = await linkOf(own);
    const tied = ofLink(price.of.id);
    const named = { op: 'eq', left: { field: price.name.id }, right: { value: 'Newer price' } };
    await publish(own, 1, configWith({ ...viewerRules, [PRICE]: reads(tied) }));
    expect(await idsOf(own, token, PRICE)).toEqual([own.mine.price]);
    await publish(
      own,
      2,
      configWith({ ...viewerRules, [PRICE]: reads({ op: 'or', args: [tied, named] }) }),
    );
    expect((await ask(own, token, 'records.list', { typeId: PRICE })).status).toBe(404);
    expect(await idsOf(own, token, QUOTE)).toEqual([own.mine.id]);
  });

  it('T20D attack 4: a condition on a field that is hidden from the creator closes the link at the next request', async () => {
    // Whether the price is shown would tell the creator what its hidden name is.
    const own = await workspace();
    const { token } = await linkOf(own);
    const named = { op: 'eq', left: { field: price.name.id }, right: { value: 'Mine price' } };
    const rules = {
      [QUOTE]: { read: all },
      [PRICE]: {
        ...reads({ op: 'and', args: [ofLink(price.of.id), named] }),
        fields: { [price.name.id]: 'hidden' },
      },
    };
    const sharer = (priceRule: Body) => ({ [QUOTE]: everything, [PRICE]: priceRule });
    await publish(own, 1, configWith(rules, sharer(everything)));
    expect(await idsOf(own, token, PRICE)).toEqual([own.mine.price]);
    const blind = { ...everything, fields: { [price.name.id]: 'hidden' } };
    await publish(own, 2, configWith(rules, sharer(blind)));
    expect(await statusOf(own, token)).toBe(404);
  });

  it('T20D attack 4: a condition on a field that the store hides from the creator with another closes the link too', async () => {
    // The case above is closed by the creator's roles alone, which name the hidden field. This one
    // is what the merge of main repaired (review of T20DS05): the copy starts as the name, so the
    // store hides it from whoever the name is hidden from (permissions.md §3.10), and no role says
    // so. Only the creator's policy as the store applies it (`applied`) knows.
    const own = await workspace();
    const { token } = await linkOf(own);
    const copy = field(PRICE, 'x_name_copy', { defaultValue: { formula: 'x_name' } });
    const copied = { op: 'eq', left: { field: copy.id }, right: { value: 'Mine price' } };
    const hidden = { fields: { [price.name.id]: 'hidden' } };
    const rules = (...more: unknown[]) => ({
      [QUOTE]: { read: all },
      [PRICE]: { ...reads({ op: 'and', args: [ofLink(price.of.id), ...more] }), ...hidden },
    });
    const sharer = (priceRule: Body) => ({ [QUOTE]: everything, [PRICE]: priceRule });
    const blind = { ...everything, ...hidden };
    await publish(own, 1, [...configWith(rules(copied), sharer(everything)), copy]);
    expect(await statusOf(own, token)).toBe(200);
    await publish(own, 2, [...configWith(rules(copied), sharer(blind)), copy]);
    expect(await statusOf(own, token)).toBe(404);
    // The control: the same creator shares through the role without that condition.
    await publish(own, 3, [...configWith(rules(), sharer(blind)), copy]);
    expect(await statusOf(own, token)).toBe(200);
  });

  it('T20D attack 4: the link of a creator who is no member opens by the roles they still hold, until those are cleared', async () => {
    // The creator of this file is in no sign-in store. That is what a removal by the directory leaves
    // between its two writes, and a tenant restore by staff, which gives roles back with the snapshot
    // and passes nothing that ends links (docs/THREAT_MODEL.md, "Public links", residual risks).
    const own = await workspace();
    const link = await linkOf(own);
    const roles = (ids: string[]) => setUserRoles(own.db, system, own.member, ids);
    const opens = async () => (await statusOf(own, link.token)) === 200;
    expect(await opens(), 'roles left').toBe(true);
    await roles([]);
    expect(await opens(), 'no roles').toBe(false);
    await roles([CLERK]);
    expect(await opens(), 'roles that do not cover the role').toBe(false);
    // As the restore writes them: the rows, and nothing beside them.
    await roles([]);
    await onTenant(
      own.tenantId,
      `insert into tenant.user_roles (tenant_id, user_id, role_id)
       values ($1::uuid, $2::uuid, $3::uuid)`,
      [own.member, SHARER],
    );
    expect(await opens(), 'roles restored').toBe(true);
    // What every way back into the workspace and every repeated removal runs ends it for good.
    await clearLeftRoles(own.db, system, own.member, async () => false);
    expect(await opens(), 'cleared').toBe(false);
    await roles([SHARER]);
    expect(await opens(), 'roles given again').toBe(false);
  });
});

describe('T20D attack 5: what is kept', () => {
  it('T20D attack 5: two links of one role on one page and on two get their own record only, at once and with a publish between', async () => {
    const own = await workspace();
    const holders = [
      { link: await linkOf(own), quote: own.mine, page: PAGE },
      { link: await linkOf(own, { recordId: own.newer.id }), quote: own.newer, page: PAGE },
      {
        link: await linkOf(own, { recordId: own.older.id, pageId: SECOND }),
        quote: own.older,
        page: SECOND,
      },
    ];
    const ofEach = async ({ link, quote: its, page }: (typeof holders)[number]) => {
      expect(await idsOf(own, link.token, QUOTE)).toEqual([its.id]);
      expect(await idsOf(own, link.token, LINE)).toEqual([its.line]);
      const totals = { typeId: QUOTE, measures: count, groupBy: { field: quote.title.id } };
      expect(await read(own, link.token, 'records.totals', totals)).toMatchObject({
        groups: [{ key: its.title, values: [1] }],
      });
      const config = await read<ResolvedConfig>(own, link.token, 'config');
      expect(config.pages.map((p) => p.id)).toEqual([page]);
      for (const { link: other, quote: theirs } of holders) {
        for (const id of [other.id, theirs.id]) expect(JSON.stringify(config)).not.toContain(id);
      }
      const me = await read<{ record: unknown }>(own, link.token, 'me');
      expect(me).toMatchObject({ link: { id: link.id }, record: { id: its.id, label: its.title } });
    };
    for (const holder of [...holders, ...holders]) await ofEach(holder);
    await Promise.all([
      ...holders.map(ofEach),
      publish(own, 1, configWith({ ...viewerRules, [PRICE]: reads(ofLink(price.of.id)) })),
      ...holders.map(ofEach),
    ]);
    for (const holder of holders) await ofEach(holder);
    expect(await idsOf(own, holders[1]?.link.token as string, PRICE)).toEqual([own.newer.price]);
  });
});

describe('T20D attack 7: other ways to a link', () => {
  const link = () => ({ [PORTAL_LINK_HEADER]: live.token });

  it('T20D attack 7: no other path, method or spelling of a path answers a link', async () => {
    // One slash at the end names the same procedure, judged and charged as without it.
    const slashed = await send(w.host, `${ME}/`, link());
    expect(slashed.status).toBe(200);
    expect(slashed.headers.get('RateLimit-Limit')).toBe('600');
    expect((await send(w.host, `${ME}/`, { [PORTAL_LINK_HEADER]: newPortalToken() })).status).toBe(
      404,
    );
    const paths = [
      `${ME}//`,
      '/api/rpc//portal/me',
      '/api/rpc/portal//me',
      '/api/rpc/portal/%6De',
      '/api/%72pc/portal/me',
      '/api/rpc/portal/ME',
      '/API/rpc/portal/me',
      '/api/rpc/portal.me',
      '/api/rpc',
      '/api/rpc/',
      '/api/rpc/../rpc/portal/__batch__',
      '/api/rpc/portal/__batch__?batch=1',
      '/api/rpc/records/list',
      '/api/rpc/portalLinks/list',
      '/api/rpc/me/get',
    ];
    for (const path of paths) {
      const res = await send(w.host, path, link());
      expect(res.status, path).toBe(404);
      expect(await res.text(), path).not.toContain(live.id);
    }
  });

  it('T20D attack 7: the member API and the other routes of the portal take no notice of the header', async () => {
    const email = `member-${tag}@portal-attack.test`;
    const member = await seedTenant({
      subdomain: `attack${tag}`,
      plan: 'standard',
      users: [email],
    });
    tenants.push(member.tenantId);
    const office = testApp();
    const paths = ['/api/rpc/me/get', '/api/rpc/records/list', '/api/rpc/portal/me'];
    for (const path of paths) {
      const [without, withIt] = [
        await send(member.host, path, {}, {}, office),
        await send(member.host, path, link(), {}, office),
      ];
      expect(withIt.status, path).toBeGreaterThanOrEqual(400);
      expect(withIt.status, path).toBe(without.status);
    }
    const { cookie } = await signInAs(email, member.host);
    const asMember = await send(member.host, '/api/rpc/me/get', { ...link(), cookie }, {}, office);
    expect(asMember.status).toBe(200);
    expect(await asMember.text()).not.toContain(live.id);

    for (const [method, path] of [
      ['GET', '/api/portal/bootstrap'],
      ['GET', '/api/portal/logo'],
      ['POST', '/api/portal/signout'],
      ['POST', '/api/portal/signin/verify'],
      ['GET', '/l'],
    ] as const) {
      const [without, withIt] = [
        await send(w.host, path, {}, { method }),
        await send(w.host, path, link(), { method }),
      ];
      expect(withIt.status, path).toBe(without.status);
      expect(await withIt.text(), path).toBe(await without.text());
      expect(withIt.headers.getSetCookie(), path).toEqual(without.headers.getSetCookie());
    }
  });

  it('T20D attack 7: preview headers draw nothing else, and the name of another tenant opens nothing of either', async () => {
    const other = await workspace();
    const theirs = await linkOf(other);
    const subdomain = other.host.split('.')[0] as string;
    const plain = await read(w, live.token, 'config');
    for (const preview of ['1', 'live']) {
      const headers = { 'x-config-preview': preview, 'x-config-preview-roles': SHARER };
      const res = await send(w.host, '/api/rpc/portal/config', { ...link(), ...headers });
      expect(await res.json()).toMatchObject({ json: plain });
    }
    const naming = (token: string, by: PortalTestApp) =>
      send(
        w.host,
        `${ME}?__tenant=${subdomain}`,
        { [PORTAL_LINK_HEADER]: token, 'x-tenant': subdomain },
        {},
        by,
      );
    // Outside production the name is the tenant of the whole request, its links included.
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('APP_ENV', 'development');
    const dev = newApp();
    expect((await naming(live.token, dev)).status).toBe(404);
    expect((await naming(theirs.token, dev)).status).toBe(200);
    // Production, with the settings it serves with (as in ../isolation/portal.test.ts).
    const domain = tenantDomain();
    vi.stubEnv('DEPLOY_MODE', '');
    vi.stubEnv('TENANT_DOMAIN', domain);
    vi.stubEnv('APP_DOMAIN', 'platform-links.example');
    vi.stubEnv('APP_ENV', 'production');
    const prod = newApp();
    const own = await naming(live.token, prod);
    expect(own.status).toBe(200);
    expect(await own.json()).toMatchObject({ json: { link: { id: live.id } } });
    expect((await naming(theirs.token, prod)).status).toBe(404);
  });

  it('T20D attack 7: a page of another origin gets no leave to read an answer', async () => {
    const foreign = { origin: 'https://evil.example.test' };
    const asked = await send(
      w.host,
      ME,
      {
        ...foreign,
        'access-control-request-method': 'POST',
        'access-control-request-headers': PORTAL_LINK_HEADER,
      },
      { method: 'OPTIONS' },
    );
    const called = await send(w.host, ME, { ...foreign, ...link() });
    expect(called.status).toBe(403);
    const own = await send(w.host, ME, link());
    expect(own.status).toBe(200);
    for (const res of [asked, called, own]) {
      const granted = [...res.headers.keys()].filter((name) => name.startsWith('access-control-'));
      expect(granted).toEqual([]);
    }
  });

  it('T20D attack 7: on a portal name of its own a link opens in its tenant only', async () => {
    const [a, b] = [
      await workspace({ 'portal.domains': true }),
      await workspace({ 'portal.domains': true }),
    ];
    const api = platformApi();
    const names = [a, b].map((on, n) => ({
      tenantId: on.tenantId,
      host: `links${n}.lat${tag}.example.test`,
    }));
    const [ofA, ofB] = names as [(typeof names)[0], (typeof names)[0]];
    const token = (await linkOf(a)).token;
    try {
      for (const { tenantId, host } of names) {
        await api.portal_domain_request(tenantId, host);
        await api.portal_domain_activate(tenantId, host);
      }
      expect(await read(ofA, token, 'me')).toMatchObject({ record: { id: a.mine.id } });
      expect(await statusOf(ofB, token)).toBe(404);
      expect(await statusOf(b, token)).toBe(404);
      // Without the feature of own names the name is nobody's, and the default address still opens.
      await overrideFeatures(a.tenantId, { 'portal.domains': false });
      const fresh = newApp();
      expect(await statusOf(ofA, token, fresh)).toBe(404);
      expect(await statusOf(a, token, fresh)).toBe(200);
    } finally {
      for (const { tenantId, host } of names) {
        await api.portal_domain_deactivate(tenantId, host).catch(() => {});
      }
    }
  });

  it('T20D attack 7: a link reads in a read-only workspace, and nothing of a shut or a closed one', async () => {
    const [own, shut] = [await workspace(), await workspace()];
    const [{ token }, ofShut] = [await linkOf(own), await linkOf(shut)];
    const seen = async (on = own, its = token) => {
      const { status, data } = await ask(on, its, 'me', undefined, newApp());
      return [status, (data as { code?: string }).code];
    };
    await platformApi('migrator').billing_set_past_due(
      own.tenantId,
      new Date(Date.now() - 15 * 86_400_000),
    );
    expect(await seen()).toEqual([200, undefined]);
    // A shut workspace says so whatever the token is.
    await lockTenant(shut.tenantId);
    expect(await seen(shut, ofShut.token)).toEqual([402, 'TENANT_LOCKED']);
    expect(await seen(shut, newPortalToken())).toEqual([402, 'TENANT_LOCKED']);
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.tenants set status = 'closed' where id = $1::uuid`, [own.tenantId]),
    );
    expect(await seen()).toEqual([404, 'NOT_FOUND']);
  });
});

describe('T20D attack 8: exhaustion', () => {
  const PROXY = '198.51.100.20';

  it('T20D attack 8: a forged x-forwarded-for buys no second bucket', async () => {
    const own = await workspace();
    await setLimits(own.tenantId, { 'rate.links': 5 });
    const by = newApp();
    const { token } = await linkOf(own);
    const from = async (forwarded: string, its = newPortalToken()) =>
      (
        await by.fetch(
          portalRequest(own.host, ME, {
            body: {},
            headers: { [PORTAL_LINK_HEADER]: its, 'x-forwarded-for': forwarded },
          }),
        )
      ).status;
    const statuses: number[] = [];
    // What the client writes stands before what the proxy in front of the app adds.
    for (let n = 0; n < 8; n += 1) statuses.push(await from(`203.0.113.${n}, ${PROXY}`));
    expect(statuses).toEqual([...Array(5).fill(404), ...Array(3).fill(429)]);
    // Somebody else's link is served, and the flood's own address is held off with a good token too.
    expect(await from('192.0.2.1', token)).toBe(200);
    expect(await from(PROXY, token)).toBe(429);
  });

  it("T20D attack 8: heavy lists of a link stay within the tenant's places and leave another tenant's alone", async () => {
    const [own, other] = [await workspace(), await workspace()];
    await setLimits(own.tenantId, { 'limits.enforce': 1, 'db.concurrent': 2 });
    setTenantWorkWaitMs(20);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const [link, theirs] = [await linkOf(own), await linkOf(other)];
    const by = newApp();
    expect(await statusOf(own, link.token, by)).toBe(200);
    expect(await statusOf(other, theirs.token, by)).toBe(200);
    let most = 0;
    const watch = setInterval(() => {
      most = Math.max(most, tenantWorkInUse(own.tenantId));
    }, 1);
    try {
      const heavy = Array.from({ length: 40 }, () =>
        ask(own, link.token, 'records.list', { typeId: LINE, limit: 200 }, by),
      );
      const beside = Array.from({ length: 5 }, () => ask(other, theirs.token, 'me', undefined, by));
      for (const { status } of await Promise.all(beside)) expect(status).toBe(200);
      for (const { status, data } of await Promise.all(heavy)) {
        if (status === 200) continue;
        expect([status, (data as { code: string }).code]).toEqual([429, 'TENANT_BUSY']);
      }
    } finally {
      clearInterval(watch);
    }
    expect(most).toBeLessThanOrEqual(2);
    expect(await statusOf(own, link.token, by)).toBe(200);
  });
});

it('T20D attack: every procedure a link may call is one of the attacked, and each only reads', () => {
  const open = contractToJson(portalContract)
    .procedures.map((p) => ({ path: p.path, meta: p.meta as unknown as PortalProcedureMeta }))
    .filter(({ meta }) => meta.access !== 'session');
  expect(open.map(({ path }) => path).sort()).toEqual(
    [
      'portal.me',
      'portal.linkOpen',
      'portal.config',
      'portal.records.list',
      'portal.records.get',
      'portal.records.totals',
      'portal.records.labels',
      'portal.records.computed',
      'portal.files.info',
      'portal.files.download',
    ].sort(),
  );
  expect(open.filter(({ meta }) => meta.effect !== 'read')).toEqual([]);
});
