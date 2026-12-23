// K2, part 15, invoicing (docs/design/part-15.md section 5, "K2 cases"). Settings: every member
// reads the invoicing settings of an entity, bank accounts included; only the grant `customize`
// sets them, no other grant and no template role without it; with `invoicing.core` off both are
// NOT_FOUND, for an admin too. Two workspaces on the CRM template, each with a legal entity:
// `granted`, with the feature on and one role per grant, and `bare`, without the feature (it is in
// no plan). Later steps of T15I add their cases to these. The server's test helpers are imported
// by relative path.
import { ensureDefaultEntity } from '@erp/records/entities';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../../server/src/testing.ts';
import {
  GRANT_SETS,
  type GrantWorkspace,
  grantWorkspace,
} from '../../../server/test/permissions/support.ts';
import {
  crmWorkspace,
  type Member,
  ROLE_NAMES,
  type Workspace,
} from '../../../server/test/procedures/support.ts';

const GET = 'invoicing.settings.get';
const SET = 'invoicing.settings.set';
const seedActor = { userId: null, staffId: null, requestId: 'k2-part-15-invoicing-seed' };
const ACCOUNTS = [{ kind: 'bankgiro', account: '50501055' }];

let granted: GrantWorkspace;
let bare: Workspace;
/** The legal entity of each workspace. */
let entityId: string;
let bareEntityId: string;

const entityOf = async (ws: Workspace): Promise<string> =>
  (await ensureDefaultEntity(ws.db, seedActor, { name: 'K2 company' })).id;

beforeAll(async () => {
  [granted, bare] = await Promise.all([
    grantWorkspace({ features: { 'invoicing.core': true } }),
    crmWorkspace(),
  ]);
  [entityId, bareEntityId] = await Promise.all([entityOf(granted.ws), entityOf(bare)]);
}, 180_000);

interface Settings {
  version: number;
  accounts: unknown;
  paymentTermsDays: number;
}
const code = (res: { data: unknown }) => (res.data as { code?: string }).code;
const get = async (m: Member): Promise<Settings> => {
  const res = await granted.call(m, GET, { legalEntityId: entityId });
  expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as Settings;
};
let days = 0;
/** A set that changes the settings, valid when the caller may make it. */
const set = async (m: Member) => {
  const { version } = await get(granted.ws.members.admin);
  days = (days % 300) + 1;
  return granted.call(m, SET, {
    legalEntityId: entityId,
    expectedVersion: version,
    patch: { paymentTermsDays: days, accounts: ACCOUNTS },
  });
};

describe('part 15 K2 invoicing settings: who may read and set them', () => {
  it.each(ROLE_NAMES.map((r) => [r]))(
    'part 15 K2 invoicing settings: %s reads them, and sets them only as an admin',
    async (role) => {
      const admin = granted.ws.members.admin;
      const saved = await set(admin);
      expect(saved.status, JSON.stringify(saved.data)).toBe(200);
      const before = await get(admin);
      expect(before.accounts).toEqual(ACCOUNTS);
      const m = granted.ws.members[role];
      expect(await get(m), role).toEqual(before);

      const res = await set(m);
      if (role === 'admin') {
        expect(res.status, JSON.stringify(res.data)).toBe(200);
      } else {
        expect(res.status, JSON.stringify(res.data)).toBe(403);
        expect(code(res)).toBe('FORBIDDEN');
        expect(await get(admin), 'nothing was written').toEqual(before);
      }
    },
  );

  it.each(GRANT_SETS.map((s) => [s]))(
    'part 15 K2 invoicing settings: a role with the grant %s alone reads them, and sets them only with customize',
    async (grant) => {
      await granted.hold(grant);
      const admin = granted.ws.members.admin;
      const before = await get(admin);
      expect(await get(granted.ws.mover), grant).toEqual(before);

      const res = await set(granted.ws.mover);
      if (grant === 'customize') {
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        expect((await get(admin)).version).toBe(before.version + 1);
      } else {
        expect(res.status, JSON.stringify(res.data)).toBe(403);
        expect(code(res)).toBe('FORBIDDEN');
        expect(await get(admin), 'nothing was written').toEqual(before);
      }
    },
  );

  it.each([[GET], [SET]])(
    'part 15 K2 invoicing settings: %s with the feature off is NOT_FOUND, for an admin too',
    async (path) => {
      const app = testApp();
      const input = {
        legalEntityId: bareEntityId,
        ...(path === SET ? { patch: { paymentTermsDays: 14 } } : {}),
      };
      for (const role of ROLE_NAMES) {
        const res = await app.as(bare.members[role].session, bare.host).call(path, input);
        expect(res.status, `${role} ${JSON.stringify(res.data)}`).toBe(404);
        expect(code(res), role).toBe('NOT_FOUND');
      }
    },
  );
});
