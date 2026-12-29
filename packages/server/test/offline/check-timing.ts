// The KOF4 timing harness (T21CS14a; docs/design/part-21.md section 9, KV4; SPEC Q21.55): times
// `offline.check` with a full slice through the real request path (`createApp` in-process, the test
// database). A tenant with offline use, ten record types of its own with 50 records each, and a
// member whose role reads all ten and who enrolled a device; then `WARMUP` untimed calls and `CALLS`
// timed ones, each with all 500 ids and versions, from the request to the parsed answer. Every
// answer must be of an `active` grant and confirm all 500 as `same`, or nothing is printed. Prints
// one line `KV4 {"calls":50,"items":500,"types":10,"p95Ms":…,"medianMs":…,…}`; tools/kpi/offline.mjs
// runs it (`pnpm kpi:offline`) and judges it. `pnpm test` does not collect it.
import { performance } from 'node:perf_hooks';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { crmWorkspace } from '../procedures/support.ts';
import { grantOffline, rpc } from './support.ts';

const TYPES = 10;
const PER_TYPE = 50;
const CALLS = 50;
const WARMUP = 5;
/** Records made at the same time while seeding. */
const PARALLEL = 20;

interface Checked {
  grant: { state: string };
  same: { typeId: string; ids: string[] }[];
  changed: unknown[];
}

/** The value at the nearest rank `q`, in ms with one decimal. */
function rank(times: number[], q: number): number {
  const sorted = [...times].sort((a, b) => a - b);
  const at = Math.max(0, Math.ceil(sorted.length * q) - 1);
  return Math.round((sorted[at] as number) * 10) / 10;
}

it('KOF4: offline.check of 500 items over 10 types', async () => {
  const app = testApp();
  const types = Array.from({ length: TYPES }, (_, n) => ({
    typeId: newId(),
    fieldId: newId(),
    key: `x_kof4_${n}`,
  }));
  const roleId = newId();
  const allow = { allow: true };
  const objects = [
    ...types.flatMap((t, n) => [
      {
        id: t.typeId,
        kind: 'record_type',
        key: t.key,
        rev: 1,
        body: {
          name: { en: `Kind ${n}` },
          pluralName: { en: `Kinds ${n}` },
          storage: 'json',
          labelFieldId: t.fieldId,
        },
      },
      {
        id: t.fieldId,
        kind: 'field',
        key: `${t.key}_name`,
        rev: 1,
        body: { typeId: t.typeId, type: 'text', name: { en: 'Name' }, order: 10 },
      },
    ]),
    {
      id: roleId,
      kind: 'role',
      key: 'x_kof4_reader',
      rev: 1,
      body: {
        name: { en: 'Reader' },
        grants: {},
        rules: Object.fromEntries(types.map((t) => [t.typeId, { read: allow, create: allow }])),
      },
    },
  ] as unknown as ConfigObject[];
  const w = await crmWorkspace('standard', objects);
  await grantOffline(w.tenantId);
  const actor = { userId: null, staffId: null, requestId: 'kof4-check-timing' };
  await setUserRoles(w.db, actor, w.mover.userId, [roleId]);

  const call = async <T>(session: { cookie: string }, procedure: string, input: unknown) => {
    const { status, data } = await rpc<T>(app, session, w.host, procedure, input);
    expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
    return data;
  };
  const { session } = w.mover;
  await call(w.members.admin.session, 'offline.settingsSet', {
    allowed: true,
    maxDays: 3,
    roleIds: null,
  });
  const { deviceId } = await call<{ deviceId: string }>(session, 'offline.enroll', {
    label: 'KPI phone',
  });

  // 50 records of each type, made through `records.create`.
  const items: { typeId: string; id: string; version: number }[] = [];
  const jobs = types.flatMap((t) =>
    Array.from({ length: PER_TYPE }, (_, n) => ({ t, name: `${t.key} ${n}` })),
  );
  for (let at = 0; at < jobs.length; at += PARALLEL) {
    items.push(
      ...(await Promise.all(
        jobs.slice(at, at + PARALLEL).map(async ({ t, name }) => {
          const values = { [t.fieldId]: name };
          const input = { typeId: t.typeId, values };
          const row = await call<{ id: string; version: number }>(session, 'records.create', input);
          return { typeId: t.typeId, id: row.id, version: row.version };
        }),
      )),
    );
  }

  /** One call; throws unless every item came back `same`. */
  const timed = async (): Promise<number> => {
    const started = performance.now();
    const answer = await call<Checked>(session, 'offline.check', { deviceId, items });
    const ms = performance.now() - started;
    expect(answer.grant.state).toBe('active');
    expect(answer.changed).toHaveLength(0);
    expect(answer.same).toHaveLength(TYPES);
    expect(new Set(answer.same.flatMap((s) => s.ids))).toEqual(new Set(items.map((i) => i.id)));
    return ms;
  };

  for (let n = 0; n < WARMUP; n++) await timed();
  const times: number[] = [];
  for (let n = 0; n < CALLS; n++) times.push(await timed());

  const result = {
    calls: times.length,
    items: items.length,
    types: new Set(items.map((i) => i.typeId)).size,
    p95Ms: rank(times, 0.95),
    medianMs: rank(times, 0.5),
    maxMs: Math.round(Math.max(...times) * 10) / 10,
    warmup: WARMUP,
  };
  console.log(`KV4 ${JSON.stringify(result)}`);
});
