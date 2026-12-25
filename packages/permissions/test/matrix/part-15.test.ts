// K2, part 15 (docs/design/part-15.md section 5, "K2 cases", case 1). The rows of `finance.tax.*`
// and `finance.vat.*` (track T15K): each admin procedure called by a member without `customize` is
// FORBIDDEN, also with an id that does not exist; the member procedures answer every member; each
// one with `finance.tax` off is NOT_FOUND, for the admin too; and no grant but `customize` opens an
// admin procedure.
//
// Every call is one the admin of a workspace with the feature on may make: a case seeds an entity
// in `SE` of its own, with the shipped pack applied and a registration, in the workspace it calls.
// So nothing but the grant or the feature can be what refuses. Two workspaces: `granted`, with
// `finance.tax` on and a role for each single grant, and `bare`, with the keys of part 14 on and
// `finance.tax` off. The server's test helpers are imported by relative path.
import { newId } from '@erp/db/id';
import { GRANT_KEYS } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRegistration } from '../../../server/src/finance/registrations.ts';
import { createEntity } from '../../../server/src/money/entities.ts';
import { applyPack } from '../../../server/src/packs/index.ts';
import { testApp } from '../../../server/src/testing.ts';
import {
  type GrantWorkspace,
  grantWorkspace,
  overrideFeatures,
} from '../../../server/test/permissions/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  ROLE_NAMES,
  type Workspace,
} from '../../../server/test/procedures/support.ts';

/** What a call names: an entity with its pack applied and a registration of it, at version 1. */
interface Ids {
  entityId: string;
  registrationId: string;
}
interface Row {
  path: string;
  input: (ids: Ids) => Record<string, unknown>;
}

/** The fixture of the VIES adapter calls it valid. */
const VAT_NUMBER = 'DE123456788';

/** The procedures behind `customize`. */
const ADMIN_ROWS: Row[] = [
  {
    path: 'finance.tax.settings.set',
    input: ({ entityId }) => ({
      legalEntityId: entityId,
      expectedVersion: 1,
      offeredCodes: ['S25'],
    }),
  },
  {
    path: 'finance.tax.registrations.list',
    input: ({ entityId }) => ({ legalEntityId: entityId }),
  },
  {
    path: 'finance.tax.registrations.create',
    input: ({ entityId }) => ({
      legalEntityId: entityId,
      country: 'DE',
      scheme: 'vat',
      vatNumber: VAT_NUMBER,
      validFrom: '2026-01-01',
    }),
  },
  {
    path: 'finance.tax.registrations.update',
    input: ({ registrationId }) => ({
      id: registrationId,
      expectedVersion: 1,
      patch: { validTo: '2030-12-31' },
    }),
  },
  {
    path: 'finance.tax.registrations.remove',
    input: ({ registrationId }) => ({ id: registrationId }),
  },
  { path: 'finance.vat.history', input: () => ({ vatNumber: VAT_NUMBER }) },
];

/** The procedures every member may call. */
const MEMBER_ROWS: Row[] = [
  { path: 'finance.tax.codes.list', input: ({ entityId }) => ({ legalEntityId: entityId }) },
  { path: 'finance.tax.settings.get', input: ({ entityId }) => ({ legalEntityId: entityId }) },
  {
    path: 'finance.vat.check',
    input: ({ entityId }) => ({ vatNumber: VAT_NUMBER, legalEntityId: entityId }),
  },
];
const named = (rows: Row[]) => rows.map((row) => [row.path, row] as const);

const seedActor = { userId: null, staffId: null, requestId: 'k2-part-15-seed' };
let granted: GrantWorkspace;
let bare: Workspace;
const bareApp = testApp();

beforeAll(async () => {
  [granted, bare] = await Promise.all([
    grantWorkspace({ features: { 'finance.tax': true } }),
    crmWorkspace(),
  ]);
  await overrideFeatures(bare.tenantId, {
    'money.entities': true,
    'money.currencies': true,
    'money.packs': true,
  });
}, 180_000);
beforeEach(() => {
  // The fixture adapter answers the VAT checks, whatever the shell has set.
  vi.stubEnv('VIES_SOURCE', 'fixture');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

let entities = 0;
/** A new entity of `SE` in `ws`, past the API, with its pack applied and an OSS registration. */
async function seeded(ws: Workspace): Promise<Ids> {
  const ctx = {
    db: ws.db,
    actor: seedActor,
    tenant: { id: ws.tenantId, name: 'K2 company' },
    limits: { 'money.entities': 100 },
  };
  entities += 1;
  const entity = { code: `K2T${entities}`, name: 'K2 tax', baseCurrency: 'SEK', country: 'SE' };
  const { id: entityId } = await createEntity(ctx, entity);
  await applyPack(ctx, { legalEntityId: entityId });
  const { id: registrationId } = await createRegistration(ctx, {
    legalEntityId: entityId,
    country: 'SE',
    scheme: 'oss',
    validFrom: '2026-01-01',
  });
  return { entityId, registrationId };
}

type Send = (m: Member, path: string, input: unknown) => Promise<{ status: number; data: unknown }>;
const inGranted: Send = (m, path, input) => granted.call(m, path, input);
const inBare: Send = (m, path, input) => bareApp.as(m.session, bare.host).call(path, input);

/** The call is refused with this status and code; `who` names the caller in a failure. */
async function refused(
  send: Send,
  [who, m]: readonly [string, Member],
  row: Row,
  ids: Ids,
  [status, code]: readonly [number, string],
): Promise<void> {
  const res = await answer<{ code?: string }>(send(m, row.path, row.input(ids)));
  expect(res.status, `${who} ${JSON.stringify(res.data)}`).toBe(status);
  expect(res.data.code, who).toBe(code);
}
async function answered(m: Member, row: Row, ids: Ids, who: string = m.role): Promise<void> {
  const res = await inGranted(m, row.path, row.input(ids));
  expect(res.status, `${who} ${JSON.stringify(res.data)}`).toBe(200);
}
/** The members of a workspace whose roles do not hold `customize`. */
const plainMembers = (ws: Workspace) =>
  ROLE_NAMES.filter((r) => r !== 'admin').map((r) => [r, ws.members[r]] as const);

const FORBIDDEN = [403, 'FORBIDDEN'] as const;
const NOT_FOUND = [404, 'NOT_FOUND'] as const;

describe('part 15 K2 tax: who may call the finance.tax and finance.vat procedures', () => {
  it.each(named(ADMIN_ROWS))(
    'part 15 K2 tax: %s by a member without customize is FORBIDDEN, also with an id that does not exist',
    async (_path, row) => {
      const { ws } = granted;
      const ids = await seeded(ws);
      const unknown = { entityId: newId(), registrationId: newId() };
      for (const member of plainMembers(ws)) {
        await refused(inGranted, member, row, ids, FORBIDDEN);
        await refused(inGranted, member, row, unknown, FORBIDDEN);
      }
      // The controls: the admin's same call is answered, and only the admin learns that an id does
      // not exist (`finance.vat.history` takes no id).
      const { admin } = ws.members;
      await answered(admin, row, ids);
      if (row.path !== 'finance.vat.history') {
        await refused(inGranted, ['admin', admin], row, unknown, NOT_FOUND);
      }
    },
  );

  it.each(named(MEMBER_ROWS))('part 15 K2 tax: %s answers every member', async (_path, row) => {
    const { ws, hold } = granted;
    const ids = await seeded(ws);
    for (const role of ROLE_NAMES) await answered(ws.members[role], row, ids);
    await hold('none');
    await answered(ws.mover, row, ids, 'a role without any grant');
  });

  it.each(named([...ADMIN_ROWS, ...MEMBER_ROWS]))(
    'part 15 K2 tax: %s with its feature off is NOT_FOUND, for the admin too',
    async (_path, row) => {
      const ids = await seeded(bare);
      for (const member of [['admin', bare.members.admin] as const, ...plainMembers(bare)]) {
        await refused(inBare, member, row, ids, NOT_FOUND);
      }
    },
  );

  it.each(named(ADMIN_ROWS))(
    'part 15 K2 tax: %s is opened by customize alone, by no other grant nor all of them together',
    async (_path, row) => {
      const { ws, hold, roleOf } = granted;
      const ids = await seeded(ws);
      const others = GRANT_KEYS.filter((key) => key !== 'customize');
      expect(others).toEqual(expect.arrayContaining(['manageMembers', 'config.publish']));
      for (const key of others) {
        await hold(key);
        await refused(inGranted, [key, ws.mover], row, ids, FORBIDDEN);
      }
      const all = others.map((key) => roleOf[key]);
      await setUserRoles(ws.db, seedActor, ws.mover.userId, all);
      await refused(inGranted, ['every other grant', ws.mover], row, ids, FORBIDDEN);
      // The control: the same member with `customize` and nothing else.
      await hold('customize');
      await answered(ws.mover, row, ids, 'customize');
    },
  );
});
