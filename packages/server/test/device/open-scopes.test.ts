// `device.open` with role variables (step T12CS12; design part 12, 5.4; part 13, 2.5): the sealed
// index of a member whose read rule is "my units" is re-checked through `getMany` of the policy
// built with the member's own attributes. After a move to another unit (and the 30 s of the
// attribute cache), a record of the old unit is no longer `same` nor `changed`, and the type's
// digest changes, so the device drops what it kept under the old rule.
import { createCipheriv, randomBytes } from 'node:crypto';
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, saveOrgUnit, setMembership, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEVICE_INDEX_AAD } from '../../src/device/key.ts';
import { testApp } from '../../src/testing.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

const seedActor = { userId: null, staffId: null, requestId: 'device-open-scopes' };
const BRANCH = newId();
const SCOPED = newId();
const branchField = {
  id: BRANCH,
  kind: 'field',
  key: 'x_branch',
  rev: 1,
  body: { typeId: DEAL, type: 'orgUnit', name: { en: 'Branch' }, order: 200 },
} as ConfigObject;
const scopedRole = {
  id: SCOPED,
  kind: 'role',
  key: 'x_device_scoped',
  rev: 1,
  body: {
    name: { en: 'Scoped' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: {
            v: 1,
            root: { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnits' }] },
          },
        },
      },
    },
  },
} as ConfigObject;

interface Row {
  id: string;
  typeId: string;
  version: number;
}
interface Opened {
  storeId: string | null;
  key: string | null;
  fresh: boolean;
  types: { typeId: string; digest: string }[];
  same: { typeId: string; ids: string[] }[];
  changed: Row[];
}

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let member: Member;
let a: string;
let b: string;
const deals: Record<string, Row> = {};

async function opened(input: { storeId: string | null; index: unknown }): Promise<Opened> {
  const res = await app.as(member.session, ws.host).call('device.open', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Opened;
}
/** The index as the browser seals it (AES-GCM, the tag at the end of the data). */
function seal(keyText: string, rows: Row[]) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(keyText, 'base64url'), iv);
  cipher.setAAD(Buffer.from(DEVICE_INDEX_AAD, 'utf8'));
  const items = rows.map((r) => ({ t: r.typeId, i: r.id, v: r.version }));
  const data = Buffer.concat([
    cipher.update(JSON.stringify({ v: 1, items }), 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return { iv: iv.toString('base64url'), data: data.toString('base64url') };
}
const allIds = (o: Opened) =>
  [...o.same.flatMap((s) => s.ids), ...o.changed.map((r) => r.id)].sort();
const digestOf = (o: Opened) => o.types.find((t) => t.typeId === DEAL)?.digest;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [branchField, scopedRole]);
  member = ws.members.limited;
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
      'device.copy',
    ]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, '{"device.copy": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb)
                        || excluded.features`,
      [ws.tenantId],
    );
  });
  const unit = async (label: string) =>
    (
      await saveOrgUnit(ws.db, seedActor, {
        parentId: null,
        kind: 'department',
        name: { en: label },
      })
    ).id;
  a = await unit('A');
  b = await unit('B');
  await setUserRoles(ws.db, seedActor, member.userId, [SCOPED]);
  await setMembership(ws.db, seedActor, member.userId, [{ orgUnitId: a, isPrimary: true }]);
  const admin = testApp().as(ws.members.admin.session, ws.host);
  for (const [name, branch] of [
    ['A1', a],
    ['A2', a],
    ['B1', b],
  ] as const) {
    const res = await admin.call('records.create', {
      typeId: DEAL,
      values: { [NAME]: `Scoped ${name}`, [STAGE]: 'lead', [BRANCH]: branch },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    deals[name] = res.data as Row;
  }
  resetLoaderCaches();
}, 120_000);

describe('device.open re-checks a scoped index through getMany of the own policy', () => {
  it('answers only the records of the own unit, and none of them after a move to another unit', async () => {
    const first = await opened({ storeId: null, index: null });
    const key = first.key as string;
    const stored = [deals.A1, deals.A2, deals.B1] as Row[];
    const inA = await opened({ storeId: first.storeId, index: seal(key, stored) });
    expect(inA.fresh).toBe(false);
    expect(allIds(inA)).toEqual([deals.A1?.id, deals.A2?.id].sort());

    // Moved to B; the attribute cache is emptied (as 30 s would).
    await setMembership(ws.db, seedActor, member.userId, [{ orgUnitId: b, isPrimary: true }]);
    resetLoaderCaches();
    const inB = await opened({ storeId: first.storeId, index: seal(key, stored) });
    expect(allIds(inB)).toEqual([deals.B1?.id]);
    expect(digestOf(inB)).toBeDefined();
    expect(digestOf(inB)).not.toBe(digestOf(inA));

    // With no unit at all the type is no longer readable through the role: nothing is answered.
    await setMembership(ws.db, seedActor, member.userId, []);
    resetLoaderCaches();
    const none = await opened({ storeId: first.storeId, index: seal(key, stored) });
    expect(allIds(none)).toEqual([]);
  });
});
