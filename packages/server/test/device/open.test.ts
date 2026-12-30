// `device.open` (T13AS03, docs/design/part-13.md §2.3, §2.5, §2.7, §4.1, §5.2 cases 1 to 5; SPEC
// Q13.5): the one short request of a warm start. It hands out this session's device key and store
// id and re-checks every id of the browser's sealed index through `getMany` of the caller's own
// store; `me` is exactly `me.get`'s answer; every RPC answer, refusals included, is `no-store`;
// neither the key nor the index ever reaches the console.
import { createCipheriv, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { PREVIEW_HEADER } from '../../src/context.ts';
import { DEVICE_INDEX_AAD, deriveDevice } from '../../src/device/key.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { seedPlan } from '../request-path/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { supportSession } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterAll(removeSupportStaff);

// Every record store the request path builds (`withAccess`) is the real one, with its `getMany`
// counted: the type and the number of ids of each call.
// With `fail` set, `getMany` throws an error that names the ids it was asked for, as a database
// error that repeats its input would.
const calls = vi.hoisted(() => ({
  getMany: [] as { typeId: string; ids: number }[],
  fail: false,
}));
vi.mock('@erp/records', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/records')>();
  return {
    ...real,
    createRecordStore: (...args: Parameters<typeof real.createRecordStore>) => {
      const store = real.createRecordStore(...args);
      const getMany = store.getMany.bind(store);
      vi.spyOn(store, 'getMany').mockImplementation(async (typeId, ids) => {
        calls.getMany.push({ typeId, ids: ids.length });
        if (calls.fail) throw new Error(`getMany failed for ${typeId}: ${ids.join(', ')}`);
        return getMany(typeId, ids);
      });
      return store;
    },
  };
});

interface Row {
  id: string;
  typeId: string;
  version: number;
  values: Record<string, unknown>;
}
interface Opened {
  mode: 'device' | 'memory';
  storeId: string | null;
  key: string | null;
  fresh: boolean;
  me: Record<string, unknown>;
  types: { typeId: string; digest: string; offDevice: string[] }[];
  same: { typeId: string; ids: string[] }[];
  changed: Row[];
  checkedAt: string;
}
interface Item {
  t: string;
  i: string;
  v: number;
}
interface Sealed {
  iv: string;
  data: string;
}

// Role assignments are read again on every request, so a changed role counts at once.
// Errors no handler answered are collected instead of sent anywhere.
const reported: string[] = [];
const app = testApp({
  roles: createRoleCache({ ttlMs: 0 }),
  reportError: (error) => {
    reported.push(error instanceof Error ? `${error.message}\n${error.stack}` : String(error));
  },
});
let a: Workspace;
let b: Workspace;
/** A tenant that never gets the feature. */
let plain: Workspace;

async function grant(tenantId: string, key = 'device.copy'): Promise<void> {
  const on = JSON.stringify({ [key]: true });
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [key]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb)
                        || excluded.features`,
      [tenantId, on],
    );
  });
}

/** A call as the browser sends it, with the answer's headers. */
async function rpc<T>(
  session: { cookie: string } | null,
  host: string,
  procedure: string,
  input?: unknown,
  extra: Record<string, string> = {},
): Promise<{ status: number; data: T; headers: Headers; text: string }> {
  const res = await app.fetch(
    new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        ...(session ? { cookie: session.cookie } : {}),
        ...extra,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: body.json as T, headers: res.headers, text };
}

const open = (
  session: { cookie: string },
  host: string,
  input: { storeId: string | null; index: Sealed | null },
  extra: Record<string, string> = {},
) => rpc<Opened>(session, host, 'device.open', input, extra);

/** `device.open` that must answer 200. */
async function opened(
  session: { cookie: string },
  host: string,
  input: { storeId: string | null; index: Sealed | null } = { storeId: null, index: null },
  extra: Record<string, string> = {},
): Promise<Opened> {
  const res = await open(session, host, input, extra);
  expect(res.status, res.text).toBe(200);
  return res.data;
}

/** The index as the browser seals it (Web Crypto AES-GCM: the tag at the end of the data). */
function seal(keyText: string, items: Item[]): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(keyText, 'base64url'), iv);
  cipher.setAAD(Buffer.from(DEVICE_INDEX_AAD, 'utf8'));
  const data = Buffer.concat([
    cipher.update(JSON.stringify({ v: 1, items }), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return { iv: iv.toString('base64url'), data: data.toString('base64url') };
}

const crm = readTemplate(join(templatesDir, 'crm')) as {
  doc: { objects: { id: string; kind: string; body: { typeId?: string; tags?: string[] } }[] };
};
/** The ids of the fields of a type that the template gives a tag, sorted. */
const taggedOf = (typeId: string): string[] =>
  crm.doc.objects
    .filter((o) => o.kind === 'field' && o.body.typeId === typeId && o.body.tags !== undefined)
    .map((o) => o.id)
    .sort();
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const money = (amount: number) => ({ amount, currency: 'EUR' });
const deal = (name: string) => ({ [NAME]: name, [STAGE]: 'lead', [AMOUNT]: money(1000) });

async function create(m: Member, w: Workspace, typeId: string, values: object): Promise<Row> {
  const res = await rpc<Row>(m.session, w.host, 'records.create', { typeId, values });
  expect(res.status, res.text).toBe(200);
  return res.data;
}

/** `count` deals made by the admin of `w`, a few at a time. */
async function deals(w: Workspace, count: number, prefix: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let at = 0; at < count; at += 25) {
    const batch = Array.from({ length: Math.min(25, count - at) }, (_, n) =>
      create(w.members.admin, w, DEAL, deal(`${prefix} ${at + n}`)),
    );
    rows.push(...(await Promise.all(batch)));
  }
  return rows;
}

const itemOf = (row: Row, v = row.version): Item => ({ t: row.typeId, i: row.id, v });
const sameIds = (o: Opened, typeId: string) => o.same.find((s) => s.typeId === typeId)?.ids ?? [];
const allIds = (o: Opened) => [...o.same.flatMap((s) => s.ids), ...o.changed.map((r) => r.id)];
const isBase64url = (text: string) => /^[A-Za-z0-9_-]+$/.test(text);

beforeAll(async () => {
  a = await crmWorkspace();
  b = await crmWorkspace();
  plain = await crmWorkspace(await seedPlan(['core', 'builder']));
  await grant(a.tenantId);
  await grant(b.tenantId);
  // The mover starts as an admin; case 5 takes that away.
  await setUserRoles(
    a.db,
    { userId: null, staffId: null, requestId: 'device-open-test' },
    a.mover.userId,
    [ROLE_IDS.admin],
  );
}, 240_000);

afterEach(() => {
  calls.fail = false;
  vi.restoreAllMocks();
});

/** The token of the session a cookie carries (`erp.session_token=<token>.<signature>`). */
function tokenOf(session: { cookie: string }): string {
  for (const part of session.cookie.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name?.endsWith('session_token')) {
      return decodeURIComponent(value.join('=')).split('.')[0] as string;
    }
  }
  throw new Error('tokenOf: the cookie names no session token');
}

/** Runs SQL on the sign-in tables (`auth.session`). */
const authSql = <T>(sql: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(sql, params)) as Promise<T[]>;

/** The rows of `tenant.audit_log` and `tenant.outbox` of a tenant, as text. */
const writtenOf = (tenantId: string) =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const audit = await c.query('select * from tenant.audit_log order by at, id');
    const outbox = await c.query('select * from tenant.outbox order by created_at, id');
    await c.query('commit');
    return { count: audit.length + outbox.length, text: JSON.stringify([audit, outbox]) };
  });

/** Collects every console line written while it is on. */
function consoleLines(): string[] {
  const lines: string[] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(
        args.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : String(x))).join(' '),
      );
      lines.push(JSON.stringify(args, (_k, v) => (v instanceof Error ? v.stack : v)) ?? '');
    });
  }
  return lines;
}

describe('device.open', () => {
  it('gives a first call a 43-character key and a 22-character store id, and fresh: true', async () => {
    const o = await opened(a.members.admin.session, a.host);
    expect(o.mode).toBe('device');
    expect(o.key).toHaveLength(43);
    expect(isBase64url(o.key as string)).toBe(true);
    expect(Buffer.from(o.key as string, 'base64url')).toHaveLength(32);
    expect(o.storeId).toHaveLength(22);
    expect(isBase64url(o.storeId as string)).toBe(true);
    expect(o.fresh).toBe(true);
    expect(o.same).toEqual([]);
    expect(o.changed).toEqual([]);
    expect(Number.isNaN(Date.parse(o.checkedAt))).toBe(false);
    // The same session gets the same key and store id again.
    const again = await opened(a.members.admin.session, a.host);
    expect([again.key, again.storeId]).toEqual([o.key, o.storeId]);
    // Every type the admin may read, each with a digest of 16 hex characters.
    const ids = o.types.map((t) => t.typeId);
    expect(ids).toEqual(expect.arrayContaining([DEAL, COMPANY]));
    for (const t of o.types) {
      expect(t.digest).toMatch(/^[0-9a-f]{16}$/);
      // Off the device stay the fields with a tag, as the template has them (T15IS17).
      expect(t.offDevice, t.typeId).toEqual(taggedOf(t.typeId));
    }
    expect(taggedOf(DEAL)).toEqual([]);
    expect(taggedOf(objectOf('record_type', 'invoice').id)).toHaveLength(9);
  });

  it('answers fresh, and asks the store nothing, for a store id of another profile although the index opens', async () => {
    const admin = a.members.admin.session;
    const [row] = await deals(a, 1, 'Other store');
    const { key, storeId } = await opened(admin, a.host);
    // Sealed under this session's own key: only the store id tells it is another profile.
    const index = seal(key as string, [itemOf(row as Row)]);
    const other = randomBytes(16).toString('base64url');
    expect(other).toHaveLength(22);
    for (const sent of [other, null]) {
      calls.getMany.length = 0;
      const o = await opened(admin, a.host, { storeId: sent, index });
      expect([o.fresh, o.same, o.changed]).toEqual([true, [], []]);
      expect([o.key, o.storeId]).toEqual([key, storeId]);
      expect(calls.getMany).toEqual([]);
    }
    // With the session's store id the same index is checked.
    const o = await opened(admin, a.host, { storeId, index });
    expect(o.fresh).toBe(false);
    expect(sameIds(o, DEAL)).toEqual([(row as Row).id]);
  });

  it('lists only the types the caller may read', async () => {
    // The limited role reads deals and nothing else.
    const o = await opened(a.members.limited.session, a.host);
    expect(o.types.map((t) => t.typeId)).toEqual([DEAL]);
  });

  it('answers `me` exactly as me.get does for the same member', async () => {
    for (const m of [a.members.admin, a.members.viewer]) {
      const me = await rpc(m.session, a.host, 'me.get');
      expect(me.status).toBe(200);
      const o = await opened(m.session, a.host);
      expect(o.me).toEqual(me.data);
    }
  });

  it('names no staff-only key in `me`, here or in me.get, for a tenant that has it', async () => {
    await grant(b.tenantId, 'lifecycle.auto_delete');
    // For the next case: the server keeps a tenant's features for 30 s from here.
    await grant(b.tenantId, 'notifications.inbox');
    const m = b.members.viewer;
    // The key is on for the server.
    expect((await platformApi().tenant_runtime(b.tenantId))?.features).toContain(
      'lifecycle.auto_delete',
    );
    const me = await rpc<{ features: string[] }>(m.session, b.host, 'me.get');
    expect(me.data.features).toContain('core');
    expect(me.text).not.toContain('lifecycle.');
    expect((await opened(m.session, b.host)).me).toEqual(me.data);
  });

  it('answers `me` with the inbox count exactly as me.get does when notifications.inbox is on', async () => {
    // T07A merge review: `buildMe` adds `inbox` for a tenant with the feature, for both answers.
    await grant(b.tenantId, 'notifications.inbox');
    const m = b.members.viewer;
    const made = await rpc(m.session, b.host, 'notifications.test');
    expect(made.status, made.text).toBe(200);
    const me = await rpc<{ inbox?: { unread: number } }>(m.session, b.host, 'me.get');
    expect(me.status).toBe(200);
    expect(me.data.inbox?.unread).toBeGreaterThanOrEqual(1);
    const o = await opened(m.session, b.host);
    expect(o.me).toEqual(me.data);
  });

  it('answers 450 stored ids of one type as same with getMany called three times', async () => {
    const admin = a.members.admin.session;
    const rows = await deals(a, 450, 'Same');
    const { key, storeId } = await opened(admin, a.host);
    const index = seal(
      key as string,
      rows.map((r) => itemOf(r)),
    );
    calls.getMany.length = 0;
    const o = await opened(admin, a.host, { storeId, index });
    expect(o.fresh).toBe(false);
    expect(o.same).toEqual([{ typeId: DEAL, ids: rows.map((r) => r.id) }]);
    expect(o.changed).toEqual([]);
    expect(calls.getMany).toEqual([
      { typeId: DEAL, ids: 200 },
      { typeId: DEAL, ids: 200 },
      { typeId: DEAL, ids: 50 },
    ]);

    // 250 stored at another version: the first 200 come back as rows, the rest is dropped.
    const stale = rows.slice(0, 250).map((r) => itemOf(r, r.version + 1));
    const kept = rows.slice(250, 300).map((r) => itemOf(r));
    const mixed = await opened(admin, a.host, {
      storeId,
      index: seal(key as string, [...stale, ...kept]),
    });
    expect(mixed.changed).toHaveLength(200);
    expect(mixed.changed.map((r) => r.id)).toEqual(rows.slice(0, 200).map((r) => r.id));
    for (const row of mixed.changed) expect(row.values[NAME]).toMatch(/^Same /);
    expect(sameIds(mixed, DEAL)).toEqual(rows.slice(250, 300).map((r) => r.id));
  }, 120_000);

  it('never answers an id listed twice with two versions as same', async () => {
    const admin = a.members.admin.session;
    const [twice, once] = await deals(a, 2, 'Twice');
    const { key, storeId } = await opened(admin, a.host);
    const t = twice as Row;
    const o = await opened(admin, a.host, {
      storeId,
      index: seal(key as string, [
        itemOf(t),
        itemOf(t, t.version + 1),
        itemOf(once as Row),
        itemOf(once as Row),
      ]),
    });
    expect(sameIds(o, DEAL)).toEqual([(once as Row).id]);
    expect(o.changed.map((r) => r.id)).toEqual([t.id]);
  });

  it('refuses an index of 1,001 items, or of 21 types, with index_too_large', async () => {
    const admin = a.members.admin.session;
    const { key, storeId } = await opened(admin, a.host);
    const many = Array.from({ length: 1001 }, (_, n) => ({ t: DEAL, i: `id-${n}`, v: 1 }));
    const wide = Array.from({ length: 21 }, (_, n) => ({ t: `type-${n}`, i: `id-${n}`, v: 1 }));
    for (const items of [many, wide]) {
      const res = await open(admin, a.host, { storeId, index: seal(key as string, items) });
      expect(res.status).toBe(422);
      expect(res.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'index', code: 'index_too_large' }] },
      });
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
    // 1,000 items of 20 types is allowed.
    const edge = Array.from({ length: 1000 }, (_, n) => ({
      t: `type-${n % 20}`,
      i: `id-${n}`,
      v: 1,
    }));
    const ok = await opened(admin, a.host, { storeId, index: seal(key as string, edge) });
    expect([ok.fresh, ok.same, ok.changed]).toEqual([false, [], []]);
  });

  it('marks its answer, and refused calls, cache-control: no-store', async () => {
    const res = await open(a.members.admin.session, a.host, { storeId: null, index: null });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    // Without a session.
    const anonymous = await rpc(null, a.host, 'device.open', { storeId: null, index: null });
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get('cache-control')).toBe('no-store');
    // A member without customize.
    const refused = await rpc(a.members.viewer.session, a.host, 'device.settingsSet', {
      mode: 'memory',
    });
    expect(refused.status).toBe(403);
    expect(refused.headers.get('cache-control')).toBe('no-store');
    // A tenant without the feature, and an unknown procedure.
    const missing = await open(plain.members.admin.session, plain.host, {
      storeId: null,
      index: null,
    });
    expect(missing.status).toBe(404);
    expect(missing.headers.get('cache-control')).toBe('no-store');
    const unknown = await rpc(a.members.admin.session, a.host, 'device.nothing');
    expect(unknown.status).toBe(404);
    expect(unknown.headers.get('cache-control')).toBe('no-store');
    // Other procedures too.
    const me = await rpc(a.members.admin.session, a.host, 'me.get');
    expect(me.headers.get('cache-control')).toBe('no-store');
  });

  it('writes neither the key nor the index to the console', async () => {
    const lines: string[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(
          args.map((x) => (x instanceof Error ? `${x.message}\n${x.stack}` : String(x))).join(' '),
        );
        lines.push(JSON.stringify(args, (_k, v) => (v instanceof Error ? v.stack : v)) ?? '');
      });
    }
    const admin = a.members.admin.session;
    const { key, storeId } = await opened(admin, a.host);
    const [row] = await deals(a, 1, 'Quiet');
    const index = seal(key as string, [itemOf(row as Row)]);
    const tooLarge = seal(
      key as string,
      Array.from({ length: 1001 }, (_, n) => ({ t: DEAL, i: `q-${n}`, v: 1 })),
    );
    const answers: string[] = [];
    await opened(admin, a.host, { storeId, index });
    const refused = await open(admin, a.host, { storeId, index: tooLarge });
    expect(refused.status).toBe(422);
    answers.push(refused.text);
    // An index under another key, a store id of the wrong length, a malformed index.
    await opened(admin, a.host, {
      storeId,
      index: seal(randomBytes(32).toString('base64url'), []),
    });
    const short = await open(admin, a.host, { storeId: 'short', index });
    expect(short.status).toBe(400);
    answers.push(short.text);
    const malformed = await rpc(admin, a.host, 'device.open', { storeId, index: { iv: 1 } });
    expect(malformed.status).toBe(400);
    answers.push(malformed.text);
    // No refusal repeats the index, and nothing reached the error reporter.
    for (const answer of answers) {
      expect(answer).not.toContain(index.data);
      expect(answer).not.toContain(tooLarge.data.slice(0, 64));
    }
    lines.push(...reported);
    const text = lines.join('\n');
    for (const secret of [key as string, index.data, tooLarge.data.slice(0, 64)]) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('the key and every path of device.open (T13AS11)', () => {
  it('derives the key and store id from the session the cookie names, never from the input', async () => {
    const session = await signInAs(a.members.viewer.email, a.host);
    const [row] = await authSql<{ id: string; user_id: string; tenant_id: string }>(
      'select id, user_id, tenant_id from auth.session where token = $1',
      [tokenOf(session)],
    );
    expect(row?.tenant_id).toBe(a.tenantId);
    const derived = deriveDevice(row?.id as string, a.members.viewer.userId, a.tenantId);
    const o = await opened(session, a.host);
    expect(o.key).toBe(derived.key.toString('base64url'));
    expect(o.storeId).toBe(derived.storeId);
    // Ids sent beside the input are not read: the answer is the same.
    const other = await signInAs(a.members.admin.email, a.host);
    const [otherRow] = await authSql<{ id: string }>(
      'select id from auth.session where token = $1',
      [tokenOf(other)],
    );
    const res = await rpc<Opened>(session, a.host, 'device.open', {
      storeId: null,
      index: null,
      sessionId: otherRow?.id,
      userId: a.members.admin.userId,
      tenantId: b.tenantId,
    });
    expect([res.data.key, res.data.storeId]).toEqual([o.key, o.storeId]);
  });

  it('hands nothing to a revoked or an expired session: 401, no key, no-store', async () => {
    for (const end of [
      'delete from auth.session where token = $1',
      `update auth.session set expires_at = now() - interval '1 second' where token = $1`,
    ]) {
      const session = await signInAs(a.members.sales.email, a.host);
      const before = await opened(session, a.host);
      expect(before.key).toHaveLength(43);
      const index = seal(before.key as string, []);
      await authSql(end, [tokenOf(session)]);
      for (const input of [
        { storeId: null, index: null },
        { storeId: before.storeId, index },
      ]) {
        const res = await open(session, a.host, input);
        expect(res.status).toBe(401);
        expect(res.data).toMatchObject({ code: 'UNAUTHENTICATED' });
        expect(res.text).not.toMatch(/"key"/);
        expect(res.text).not.toContain(before.key as string);
        expect(res.text).not.toContain(before.storeId as string);
        expect(res.headers.get('cache-control')).toBe('no-store');
      }
    }
  });

  it('a 500 inside device.open names neither the key, the store id nor the index, anywhere', async () => {
    const admin = a.members.admin.session;
    const marker = `SealedMarker${randomBytes(6).toString('hex')}`;
    const { key, storeId } = await opened(admin, a.host);
    const index = seal(key as string, [{ t: DEAL, i: marker, v: 1 }]);
    const lines = consoleLines();
    reported.length = 0;
    const written = await writtenOf(a.tenantId);
    calls.fail = true;
    const res = await open(admin, a.host, { storeId, index });
    calls.fail = false;
    // The store was asked, with the marker, and failed.
    expect(calls.getMany.at(-1)).toEqual({ typeId: DEAL, ids: 1 });
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const after = await writtenOf(a.tenantId);
    expect(after.count).toBe(written.count);
    const everywhere = [res.text, ...lines, ...reported, after.text].join('\n');
    for (const secret of [marker, key as string, storeId as string, index.iv, index.data]) {
      expect(everywhere).not.toContain(secret);
    }
  });

  it('a 500 thrown before the handler (the request path) is no-store and reports nothing of the index', async () => {
    const failing: string[] = [];
    const broken = testApp({
      roles: {
        get: async () => {
          throw new Error('the role store is down');
        },
        clear: () => undefined,
      },
      reportError: (error) => {
        failing.push(error instanceof Error ? `${error.message}\n${error.stack}` : String(error));
      },
    });
    const admin = a.members.admin.session;
    const marker = `RequestPathMarker${randomBytes(6).toString('hex')}`;
    const { key, storeId } = await opened(admin, a.host);
    const index = seal(key as string, [{ t: DEAL, i: marker, v: 1 }]);
    const lines = consoleLines();
    const res = await broken.fetch(
      new Request(`https://${a.host}/api/rpc/device/open`, {
        method: 'POST',
        headers: {
          origin: `https://${a.host}`,
          'content-type': 'application/json',
          cookie: admin.cookie,
        },
        body: JSON.stringify({ json: { storeId, index } }),
      }),
    );
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(failing.join('\n')).toContain('the role store is down');
    const everywhere = [text, ...lines, ...failing].join('\n');
    for (const secret of [marker, key as string, storeId as string, index.iv, index.data]) {
      expect(everywhere).not.toContain(secret);
    }
  });

  it('marks the refusals written before the procedure stage no-store too', async () => {
    const admin = a.members.admin.session;
    // A state-changing call from another hostname.
    const foreign = await app.fetch(
      new Request(`https://${a.host}/api/rpc/device/open`, {
        method: 'POST',
        headers: {
          origin: 'https://elsewhere.example',
          'content-type': 'application/json',
          cookie: admin.cookie,
        },
        body: JSON.stringify({ json: { storeId: null, index: null } }),
      }),
    );
    expect(foreign.status).toBe(403);
    expect(foreign.headers.get('cache-control')).toBe('no-store');
    // A body above the limit.
    const large = await rpc(admin, a.host, 'device.open', {
      storeId: null,
      index: { iv: 'x', data: 'x'.repeat(3 * 1024 * 1024) },
    });
    expect(large.status).toBe(413);
    expect(large.headers.get('cache-control')).toBe('no-store');
    // A hostname of no tenant.
    const nowhere = await rpc(admin, 'nowhere.localhost', 'device.open', {
      storeId: null,
      index: null,
    });
    expect(nowhere.status).toBeGreaterThanOrEqual(400);
    expect(nowhere.headers.get('cache-control')).toBe('no-store');
  });
});

describe('the attack cases of design 5.2 (T13A)', () => {
  it('T13A 1: an index of tenant A sent on tenant B with a session of B does not open: fresh, nothing of A named', async () => {
    const ofA = await opened(a.members.admin.session, a.host);
    const rows = await deals(a, 3, 'Of A');
    const index = seal(
      ofA.key as string,
      rows.map((r) => itemOf(r)),
    );
    const ofB = await opened(b.members.admin.session, b.host);
    expect(ofB.key).not.toBe(ofA.key);
    expect(ofB.storeId).not.toBe(ofA.storeId);
    for (const storeId of [ofA.storeId, ofB.storeId]) {
      calls.getMany.length = 0;
      const res = await open(b.members.admin.session, b.host, { storeId, index });
      expect(res.status).toBe(200);
      expect(res.data).toMatchObject({ mode: 'device', fresh: true, same: [], changed: [] });
      expect(calls.getMany).toEqual([]);
      for (const named of [a.tenantId, ofA.key as string, ...rows.map((r) => r.id)]) {
        expect(res.text).not.toContain(named);
      }
    }
  });

  it('T13A 2: an own index that lists records of tenant B and own records the user may not read gives none of them', async () => {
    const limited = a.members.limited.session;
    const own = await opened(limited, a.host);
    const ofB = await deals(b, 2, 'Of B');
    const company = await create(a.members.admin, a, COMPANY, { [COMPANY_NAME]: 'Hidden Co' });
    const mine = await create(a.members.limited, a, DEAL, deal('Of limited'));
    const index = seal(own.key as string, [
      ...ofB.map((r) => itemOf(r)),
      itemOf(company),
      itemOf(mine),
    ]);
    calls.getMany.length = 0;
    const o = await opened(limited, a.host, { storeId: own.storeId, index });
    expect(o.fresh).toBe(false);
    // Only the deal the user may read; the company type is not even asked for.
    expect(allIds(o)).toEqual([mine.id]);
    expect(calls.getMany.map((c) => c.typeId)).toEqual([DEAL]);
    for (const named of [...ofB.map((r) => r.id), company.id])
      expect(allIds(o)).not.toContain(named);
  });

  it('T13A 3: two sessions of one user get different keys and store ids; an index of one is fresh in the other', async () => {
    const email = a.members.sales.email;
    const first = a.members.sales.session;
    const second = await signInAs(email, a.host);
    const one = await opened(first, a.host);
    const two = await opened(second, a.host);
    expect(two.key).not.toBe(one.key);
    expect(two.storeId).not.toBe(one.storeId);
    const [row] = await deals(a, 1, 'Two sessions');
    const index = seal(one.key as string, [itemOf(row as Row)]);
    // In its own session it opens.
    expect(sameIds(await opened(first, a.host, { storeId: one.storeId, index }), DEAL)).toEqual([
      (row as Row).id,
    ]);
    for (const storeId of [one.storeId, two.storeId]) {
      const o = await opened(second, a.host, { storeId, index });
      expect([o.fresh, o.same, o.changed]).toEqual([true, [], []]);
    }
  });

  it('T13A 4: a support session, a preview request, a tenant without device.copy and a tenant in mode memory get no key', async () => {
    const memory = (o: Opened) => {
      expect(o).toMatchObject({ mode: 'memory', storeId: null, key: null, fresh: true });
      expect([o.types, o.same, o.changed]).toEqual([[], [], []]);
    };
    // A support session acting as the admin.
    const support = await supportSession(app, a.members.admin.userId, a);
    const s = await opened(support, a.host);
    memory(s);
    expect(s.me).toMatchObject({ support: { staffId: expect.any(String) } });
    // A preview request, whether the header is honoured (admin) or not (viewer).
    memory(await opened(a.members.admin.session, a.host, undefined, { [PREVIEW_HEADER]: '1' }));
    memory(await opened(a.members.viewer.session, a.host, undefined, { [PREVIEW_HEADER]: '1' }));
    // A preview with live actions (main's second value of the header, configuration.md §8.3).
    memory(await opened(a.members.admin.session, a.host, undefined, { [PREVIEW_HEADER]: 'live' }));
    memory(await opened(a.members.viewer.session, a.host, undefined, { [PREVIEW_HEADER]: 'live' }));
    // A tenant without the feature: not found.
    const missing = await open(plain.members.admin.session, plain.host, {
      storeId: null,
      index: null,
    });
    expect(missing.status).toBe(404);
    expect(missing.data).toMatchObject({ code: 'NOT_FOUND' });
    expect(missing.text).not.toMatch(/"key"/);
    // A tenant whose own setting is memory, even with an index sealed under the session's key.
    const before = await opened(b.members.viewer.session, b.host);
    const [row] = await deals(b, 1, 'Memory');
    const index = seal(before.key as string, [itemOf(row as Row)]);
    const set = await rpc(b.members.admin.session, b.host, 'device.settingsSet', {
      mode: 'memory',
    });
    expect(set.status).toBe(200);
    try {
      memory(await opened(b.members.viewer.session, b.host, { storeId: before.storeId, index }));
    } finally {
      await rpc(b.members.admin.session, b.host, 'device.settingsSet', { mode: 'device' });
    }
    expect((await opened(b.members.viewer.session, b.host)).mode).toBe('device');
  });

  it('T13A 5: a field hidden after the entry was stored changes the type digest; changed rows lack the field', async () => {
    const mover = a.mover.session;
    const [kept, updated] = await deals(a, 2, 'Hidden later');
    const stored = await opened(mover, a.host);
    const digest = stored.types.find((t) => t.typeId === DEAL)?.digest;
    const index = seal(stored.key as string, [itemOf(kept as Row), itemOf(updated as Row)]);
    // Before: both come back the same, with the amount visible to an admin.
    expect(sameIds(await opened(mover, a.host, { storeId: stored.storeId, index }), DEAL)).toEqual([
      (kept as Row).id,
      (updated as Row).id,
    ]);

    const changedRow = await rpc<Row>(a.members.admin.session, a.host, 'records.update', {
      typeId: DEAL,
      id: (updated as Row).id,
      expectedVersion: (updated as Row).version,
      values: { [NAME]: 'Hidden later, changed' },
    });
    expect(changedRow.status, changedRow.text).toBe(200);
    // The amount is hidden from the mover from now on.
    await setUserRoles(
      a.db,
      { userId: null, staffId: null, requestId: 'device-open-test' },
      a.mover.userId,
      [LIMITED_ROLE],
    );
    const o = await opened(mover, a.host, { storeId: stored.storeId, index });
    const now = o.types.find((t) => t.typeId === DEAL)?.digest;
    expect(now).toMatch(/^[0-9a-f]{16}$/);
    expect(now).not.toBe(digest);
    expect(sameIds(o, DEAL)).toEqual([(kept as Row).id]);
    expect(o.changed.map((r) => r.id)).toEqual([(updated as Row).id]);
    const row = o.changed[0] as Row;
    expect(row.values[NAME]).toBe('Hidden later, changed');
    expect(row.values).not.toHaveProperty(AMOUNT);
    expect(JSON.stringify(o.changed)).not.toContain(AMOUNT);
  });
});
