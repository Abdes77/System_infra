// Reading an origin (Q41.1607) on the CRM template, with the stores of real roles: who may not read
// the record learns nothing, and nobody is given a click id or an id of the platform.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError, type RecordStore } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { originOf, originsForResults } from '../../src/origins/read.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { leadAttack } from '../advertising/leads/attacks/cases.ts';
import {
  ADMIN,
  LEAD,
  LEAD_EMAIL,
  LEAD_NAME,
  type LeadTenant,
  leadTenant,
  ownRole,
} from '../advertising/leads/support.ts';
import { DEAL } from '../schedule/support.ts';
import { arrival, inChange, rowsOf, write } from './support.ts';

const BLIND = newId();
const SOME = newId();
const all = { allow: true };
const shown = {
  v: 1 as const,
  root: { op: 'eq' as const, left: { field: LEAD_NAME }, right: { value: 'Shown' } },
};
const roles = [
  ownRole(BLIND, 'blind', { [DEAL]: { read: all } }),
  ownRole(SOME, 'some', { [LEAD]: { read: { allow: true, when: shown } } }),
];

let t1: LeadTenant;
let t2: LeadTenant;
let admin: RecordStore;
let some: RecordStore;
let blind: RecordStore;

const storeOf = async (t: LeadTenant, roleId: string) =>
  (await principalOf(t.db, { kind: 'role', userId: null, roleId }, 'origins-test')).store;
/** A new lead of `name`, with an origin unless `origin` is false. */
async function lead(t: LeadTenant, name: string, { origin = true } = {}): Promise<string> {
  const store = await storeOf(t, ADMIN);
  const values = { [LEAD_NAME]: name, [LEAD_EMAIL]: 'person@example.com' };
  const { id } = await store.create(LEAD, { values });
  if (origin) await write(t.db, arrival({ typeId: LEAD, recordId: id }));
  return id;
}

beforeAll(async () => {
  t1 = await leadTenant('origread', { objects: roles });
  t2 = await leadTenant('origread');
  admin = await storeOf(t1, ADMIN);
  some = await storeOf(t1, SOME);
  blind = await storeOf(t1, BLIND);
}, 120_000);

/** What `originOf` throws, and the order in which it read. */
async function refused(store: RecordStore, typeId: string, recordId: string) {
  const reads: string[] = [];
  const watched: RecordStore = {
    ...store,
    get: (type, id) => store.get(type, id).finally(() => reads.push('record')),
  };
  const db: TenantDb = {
    tenantId: t1.tenantId,
    read: (fn) => {
      reads.push('origin');
      return t1.db.read(fn);
    },
  };
  const error = await originOf(watched, db, typeId, recordId).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(NotFoundError);
  expect(reads).not.toContain('origin');
  const { name, message, ...rest } = error as NotFoundError;
  return { name, message, ...rest };
}

describe('originOf', () => {
  it('gives the first row and the number of later ones', async () => {
    const id = await lead(t1, 'Shown', { origin: false });
    const row = arrival({ typeId: LEAD, recordId: id, platform: 'meta', adId: newId() });
    await write(t1.db, row);
    // A later arrival that happened before: the first row stays the first.
    const later = { ...row, at: '2026-03-01T09:00:00Z', platform: null, landing: null };
    await write(t1.db, { ...later, sourceKey: 'b' });
    await write(t1.db, { ...later, sourceKey: 'c' });
    for (const store of [admin, some]) {
      expect(await originOf(store, t1.db, LEAD, id)).toEqual({
        source: 'ad_form',
        at: '2026-03-10T09:00:00.000Z',
        landedAt: '2026-03-10T08:55:00.000Z',
        platform: 'meta',
        campaign: null,
        adGroup: null,
        ad: null,
        utm: row.utm,
        landing: 'www.example.com/offer',
        consent: 'granted',
        hasClickId: true,
        others: 2,
      });
    }
  });

  it('says that there is no click id, and answers null where a time is not known', async () => {
    const id = await lead(t1, 'Shown', { origin: false });
    const row = arrival({ typeId: LEAD, recordId: id, consent: 'denied', landedAt: null });
    await write(t1.db, row);
    expect(await originOf(admin, t1.db, LEAD, id)).toMatchObject({
      hasClickId: false,
      landedAt: null,
      landing: null,
      others: 0,
    });
  });

  it('gives one error for a type the role may not read, another tenant, a deleted record and nobody', async () => {
    const own = await lead(t1, 'Shown');
    const foreign = await lead(t2, 'Shown');
    const deleted = await lead(t1, 'Shown');
    await admin.remove(LEAD, deleted, { expectedVersion: 1 });
    const answers = [
      await refused(blind, LEAD, own),
      await refused(blind, LEAD, newId()),
      await refused(admin, LEAD, foreign),
      await refused(admin, LEAD, deleted),
      await refused(admin, LEAD, newId()),
      await refused(admin, DEAL, own),
      await refused(admin, newId(), own),
      await refused(admin, 'no type', own),
    ];
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    expect(answers[0]).toEqual({ name: 'NotFoundError', message: 'not found', code: 'NOT_FOUND' });
  });
});

describe('originsForResults', () => {
  it('gives whole rows of this tenant, first row first, and none for a malformed id', async () => {
    const id = await lead(t1, 'Shown');
    const row = arrival({ typeId: LEAD, recordId: id, at: '2026-03-01T09:00:00Z' });
    await write(t1.db, row);
    const rows = await rowsOf(t1.db, { typeId: LEAD, recordId: id });
    expect(rows.map((r) => [r.isFirst, r.clickIds])).toEqual([
      [true, { gclid: 'g-111' }],
      [false, { gclid: 'g-111' }],
    ]);
    expect(await rowsOf(t2.db, { typeId: LEAD, recordId: id })).toEqual([]);
    expect(await rowsOf(t1.db, { typeId: LEAD, recordId: "x' or 1=1" })).toEqual([]);
    // Also inside a change, where the row was just written.
    const inside = await inChange(t1.db, (tx) => originsForResults(tx, LEAD, id));
    expect(inside).toEqual(rows);
  });
});

describe('attack cases', () => {
  const foreign = leadAttack('foreign-ids-5');
  it(`${foreign.id}: ${foreign.title}`, async () => {
    const r2 = await lead(t2, 'Shown');
    const r1 = await lead(t1, 'Hidden');
    const r3 = await lead(t1, 'Shown');
    expect(await originOf(some, t1.db, LEAD, r3)).toMatchObject({ source: 'ad_form' });
    await admin.remove(LEAD, r3, { expectedVersion: 1 });
    expect(await originOf(admin, t1.db, LEAD, r1)).toMatchObject({ source: 'ad_form' });
    const answers = [];
    for (const id of [r2, r1, r3, "x' or 1=1"]) answers.push(await refused(some, LEAD, id));
    expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
    const without = await lead(t1, 'Shown', { origin: false });
    expect(await originOf(some, t1.db, LEAD, without)).toBeNull();
  });

  const leak = leadAttack('leaks-4');
  it(`${leak.id}: ${leak.title}`, async () => {
    const secrets = /g-111|777|310001/;
    const id = await lead(t1, 'Shown', { origin: false });
    const row = arrival({
      typeId: LEAD,
      recordId: id,
      platform: 'meta',
      platformLeadId: '777',
      externalIds: { accountId: '310001' },
      sourceKey: 'form-1',
    });
    await write(t1.db, row);
    const view = await originOf(admin, t1.db, LEAD, id);
    expect(view?.hasClickId).toBe(true);
    // Not the times: the digits of an instant could spell an id.
    expect(JSON.stringify({ ...view, at: '', landedAt: '' })).not.toMatch(secrets);
    for (const over of [{ source: 'nobody' }, { sourceKey: '7'.repeat(201) }]) {
      const error = (await write(t1.db, { ...row, ...over }).catch((e: unknown) => e)) as Error;
      expect(error).toBeInstanceOf(TypeError);
      const text = `${error.message} ${error.stack} ${JSON.stringify(error)}`;
      expect(text).not.toMatch(/g-111|\b777\b|310001|www\.example\.com|7{201}/);
    }
  });
});
