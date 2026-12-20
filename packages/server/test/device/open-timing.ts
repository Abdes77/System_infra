// The KI2 timing harness (T13AS10; docs/design/part-13.md section 9; SPEC Q13.18): times
// `device.open` with a full index through the real request path (`createApp` in-process, the
// test database). A tenant with `device.copy`, ten record types of its own with 100 records each,
// a signed-in member whose role reads all ten; a first `device.open` hands out the key and store
// id; the index of those 1,000 ids and versions is sealed as the browser seals it (AES-GCM, the
// tag at the end of the data, additional data `erp-device-index-v1`); then `WARMUP` untimed calls
// and `CALLS` timed ones, each from the request to the last byte of the answer. Every answer must
// confirm all 1,000 ids as `same`, or nothing is printed. Prints one line
// `KI2_RESULT {"calls":50,"ids":1000,"types":10,"p95Ms":…,"medianMs":…,…}`; tools/kpi/device.mjs
// runs it (`pnpm kpi:device`, with tools/kpi/ki2.vitest.config.mjs) and judges it. `pnpm test`
// does not collect it: its name holds no `.test.`.
import { createCipheriv, randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { expect, it } from 'vitest';
import { DEVICE_INDEX_AAD } from '../../src/device/key.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

const TYPES = 10;
const PER_TYPE = 100;
const CALLS = 50;
const WARMUP = 5;
/** Records made at the same time while seeding. */
const PARALLEL = 20;

interface Sealed {
  iv: string;
  data: string;
}
interface Opened {
  mode: string;
  storeId: string | null;
  key: string | null;
  fresh: boolean;
  types: { typeId: string }[];
  same: { typeId: string; ids: string[] }[];
  changed: unknown[];
}
interface Item {
  t: string;
  i: string;
  v: number;
}

/** The value at a rank by the nearest-rank rule, in ms with one decimal. */
function rank(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.max(1, Math.ceil(share * sorted.length));
  return Math.round((sorted[at - 1] ?? Number.NaN) * 10) / 10;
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

const en = (text: string) => ({ en: text });
const actor = { userId: null, staffId: null, requestId: 'ki2-open-timing' };

it('KI2: device.open with a full index of 1,000 ids over 10 types', async () => {
  const app = testApp();
  const email = `${unique('ki2')}@example.test`;
  const tenant = await seedTenant({ subdomain: unique('ki2'), plan: 'standard', users: [email] });
  const db = getTenantDb(tenant.tenantId);

  // The feature, for this tenant only.
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'device.copy',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"device.copy": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || '{"device.copy": true}'::jsonb`,
      [tenant.tenantId],
    );
  });

  // Ten record types, each with a name, and a role that reads (and creates) all of them.
  const types = Array.from({ length: TYPES }, (_, n) => ({
    typeId: newId(),
    fieldId: newId(),
    key: `x_ki2_${n}`,
  }));
  const roleId = newId();
  const allow = { allow: true };
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [
        ...types.flatMap((t, n) => [
          {
            id: t.typeId,
            kind: 'record_type' as const,
            key: t.key,
            rev: 1,
            body: {
              name: en(`Kind ${n}`),
              pluralName: en(`Kinds ${n}`),
              storage: 'json',
              labelFieldId: t.fieldId,
            },
          },
          {
            id: t.fieldId,
            kind: 'field' as const,
            key: `${t.key}_name`,
            rev: 1,
            body: { typeId: t.typeId, type: 'text', name: en('Name'), order: 10 },
          },
        ]),
        {
          id: roleId,
          kind: 'role' as const,
          key: 'x_ki2_reader',
          rev: 1,
          body: {
            name: en('Reader'),
            grants: {},
            rules: Object.fromEntries(types.map((t) => [t.typeId, { read: allow, create: allow }])),
          },
        },
      ],
    } as Parameters<typeof commitVersion>[2]['doc'],
  });
  const userId = tenant.users[email] as string;
  await setUserRoles(db, actor, userId, [roleId]);
  const session = await signInAs(email, tenant.host);

  const rpc = async <T>(
    procedure: string,
    input: unknown,
  ): Promise<{ status: number; data: T }> => {
    const res = await app.fetch(
      new Request(`https://${tenant.host}/api/rpc/${procedure.split('.').join('/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${tenant.host}`,
          'content-type': 'application/json',
          cookie: session.cookie,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const text = await res.text();
    const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
    return { status: res.status, data: body.json as T };
  };

  // 100 records of each type, made through `records.create`.
  const items: Item[] = [];
  const jobs = types.flatMap((t) =>
    Array.from({ length: PER_TYPE }, (_, n) => ({ t, name: `${t.key} ${n}` })),
  );
  for (let at = 0; at < jobs.length; at += PARALLEL) {
    const made = await Promise.all(
      jobs.slice(at, at + PARALLEL).map(async ({ t, name }) => {
        const res = await rpc<{ id: string; version: number }>('records.create', {
          typeId: t.typeId,
          values: { [t.fieldId]: name },
        });
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        return { t: t.typeId, i: res.data.id, v: res.data.version };
      }),
    );
    items.push(...made);
  }
  expect(items).toHaveLength(TYPES * PER_TYPE);

  // The first call: the key and the store id of this session.
  const first = await rpc<Opened>('device.open', { storeId: null, index: null });
  expect(first.status).toBe(200);
  expect(first.data.mode).toBe('device');
  const { key, storeId } = first.data;
  if (!key || !storeId) throw new Error('device.open handed out no key');
  const readable = new Set(first.data.types.map((t) => t.typeId));
  expect(types.every((t) => readable.has(t.typeId))).toBe(true);
  const index = seal(key, items);
  const input = { storeId, index };

  /** One call; throws unless every id came back `same`. */
  const call = async (): Promise<number> => {
    const started = performance.now();
    const res = await rpc<Opened>('device.open', input);
    const ms = performance.now() - started;
    expect(res.status).toBe(200);
    expect(res.data.fresh).toBe(false);
    expect(res.data.changed).toHaveLength(0);
    const same = res.data.same.reduce((sum, s) => sum + s.ids.length, 0);
    expect(same).toBe(TYPES * PER_TYPE);
    expect(res.data.same).toHaveLength(TYPES);
    return ms;
  };

  for (let n = 0; n < WARMUP; n++) await call();
  const times: number[] = [];
  for (let n = 0; n < CALLS; n++) times.push(await call());

  const result = {
    calls: times.length,
    ids: items.length,
    types: TYPES,
    p95Ms: rank(times, 0.95),
    medianMs: rank(times, 0.5),
    maxMs: Math.round(Math.max(...times) * 10) / 10,
    warmup: WARMUP,
    indexBytes: index.data.length,
  };
  console.log(`KI2_RESULT ${JSON.stringify(result)}`);
}, 600_000);
