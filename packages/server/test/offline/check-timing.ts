// The KOF4 timing harness (T21CS14a; docs/design/part-21.md section 9, KV4; SPEC Q21.55): times
// `offline.check` with the most one call takes, 500 items, over 10 record types, through the real
// request path (`createApp` in-process, the test database), as `open-timing.ts` times
// `device.open`. A tenant with offline use, ten record types of its own with 50 records each, and a
// member with an enrolled device whose role reads all ten; `WARMUP` untimed calls, then `CALLS`
// timed ones, each from the request to the last byte of the answer. Every answer must be `active`
// and confirm all 500 ids, or nothing is printed. Prints one line `KV4 {json}`;
// tools/kpi/offline.mjs runs it (`pnpm kpi:offline`) and judges it. `pnpm test` does not collect it:
// its name holds no `.test.`.
import { performance } from 'node:perf_hooks';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records/model';
import { expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { inBatches } from './kv-device.ts';
import { grantOffline, rpc } from './support.ts';

const TYPES = 10;
const PER_TYPE = 50;
const CALLS = 50;
const WARMUP = 5;

const tenth = (ms: number) => Math.round(ms * 10) / 10;
/** The value at a rank by the nearest-rank rule, in ms with one decimal. */
function rank(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return tenth(sorted[Math.max(1, Math.ceil(share * sorted.length)) - 1] ?? Number.NaN);
}

interface Checked {
  grant: { state: string };
  same: { typeId: string; ids: string[] }[];
  changed: unknown[];
}

const en = (text: string) => ({ en: text });
const allow = { allow: true };

it('KOF4: offline.check with 500 items over 10 types', async () => {
  const types = Array.from({ length: TYPES }, (_, n) => ({
    typeId: newId(),
    fieldId: newId(),
    key: `x_kv4_${n}`,
  }));
  const roleId = newId();
  const objects = [
    ...types.flatMap(({ typeId, fieldId, key }) => [
      {
        id: typeId,
        kind: 'record_type',
        key,
        rev: 1,
        body: { name: en(key), pluralName: en(key), storage: 'json', labelFieldId: fieldId },
      },
      {
        id: fieldId,
        kind: 'field',
        key: `${key}_name`,
        rev: 1,
        body: { typeId, type: 'text', name: en('Name'), order: 10 },
      },
    ]),
    {
      id: roleId,
      kind: 'role',
      key: 'x_kv4_reader',
      rev: 1,
      body: {
        name: en('Reader'),
        grants: {},
        rules: Object.fromEntries(types.map((t) => [t.typeId, { read: allow, create: allow }])),
      },
    },
  ] as unknown as ConfigObject[];
  const app = testApp();
  const w = await crmWorkspace('standard', objects);
  await grantOffline(w.tenantId);
  const actor = { userId: null, staffId: null, requestId: 'kv4-check-timing' };
  await setUserRoles(w.db, actor, w.mover.userId, [roleId]);

  async function as<T>(session: { cookie: string }, procedure: string, input: object): Promise<T> {
    const { status, data } = await rpc<T>(app, session, w.host, procedure, input);
    expect(status, JSON.stringify(data)).toBe(200);
    return data;
  }
  const settings = { allowed: true, maxDays: 3, roleIds: null };
  await as(w.members.admin.session, 'offline.settingsSet', settings);
  const { session } = w.mover;
  const { deviceId } = await as<{ deviceId: string }>(session, 'offline.enroll', {
    label: 'Test phone',
  });

  const jobs = types.flatMap((t) => Array.from({ length: PER_TYPE }, (_, n) => ({ t, n })));
  const items = await inBatches(jobs, async ({ t: { typeId, fieldId, key }, n }) => {
    const values = { [fieldId]: `${key} ${n}` };
    const { id, version } = await as<RecordRow>(session, 'records.create', { typeId, values });
    return { typeId, id, version };
  });
  const wanted = items.map((item) => `${item.typeId} ${item.id}`).sort();

  /** One call; throws unless the grant is active and every id came back as the same. */
  async function call(): Promise<number> {
    const started = performance.now();
    const { status, data } = await rpc<Checked>(app, session, w.host, 'offline.check', {
      deviceId,
      items,
    });
    const ms = performance.now() - started;
    expect(status).toBe(200);
    expect(data.grant.state).toBe('active');
    expect(data.changed).toEqual([]);
    expect(data.same.flatMap((s) => s.ids.map((id) => `${s.typeId} ${id}`)).sort()).toEqual(wanted);
    return ms;
  }

  for (let n = 0; n < WARMUP; n++) await call();
  const times: number[] = [];
  for (let n = 0; n < CALLS; n++) times.push(await call());

  const result = {
    calls: times.length,
    items: items.length,
    types: new Set(items.map((item) => item.typeId)).size,
    p95Ms: rank(times, 0.95),
    medianMs: rank(times, 0.5),
    maxMs: tenth(Math.max(...times)),
  };
  console.log(`KV4 ${JSON.stringify(result)}`);
}, 300_000);
