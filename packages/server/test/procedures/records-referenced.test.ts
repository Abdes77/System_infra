// The `block` delete rule over the API (step T03S06; docs/contracts/records.md §6.10, §6.11;
// design part 03, D9): `records.remove` of a record that a live record points at through a field
// with `onDelete: 'block'` answers CONFLICT with `reason: 'referenced'` and nothing else, also when
// the caller cannot read the pointing record; a stale version is still a plain CONFLICT. The
// tenant is the CRM template with a field of its own on deals: `x_blocking_company`, a reference
// to a company that blocks its delete.
import type { ConfigObject } from '@erp/config';
import { ForbiddenError } from '@erp/db';
import { setUserRoles } from '@erp/permissions/server';
import { ConflictError, NotFoundError, type RecordRow, ReferencedError } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { mapped } from '../../src/procedures/records.ts';
import { testApp } from '../../src/testing.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  STAGE,
  type Workspace,
} from './support.ts';

const BLOCKING = '0190f300-0000-7000-8000-000000006001';
const COMPANIES_ONLY = '0190f300-0000-7000-8000-000000006002';
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const blockingField: ConfigObject = {
  id: BLOCKING,
  kind: 'field',
  key: 'x_blocking_company',
  rev: 1,
  body: {
    typeId: DEAL,
    type: 'reference',
    name: { en: 'Blocking company' },
    order: 900,
    targetTypeId: COMPANY,
    onDelete: 'block',
  },
} as ConfigObject;

/** A role of the tenant that may do everything with companies and cannot read deals at all. */
const allow = { allow: true };
const companiesOnly: ConfigObject = {
  id: COMPANIES_ONLY,
  kind: 'role',
  key: 'x_companies_only',
  rev: 1,
  body: {
    name: { en: 'Companies only' },
    grants: {},
    rules: { [COMPANY]: { read: allow, create: allow, update: allow, delete: allow } },
  },
} as ConfigObject;

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Failure {
  code: string;
  data?: { current?: Row; fields?: string[]; reason?: string };
}

const app = testApp();
let ws: Workspace;
const as = (m: Member) => app.as(m.session, ws.host);

beforeAll(async () => {
  ws = await crmWorkspace('standard', [blockingField, companiesOnly]);
  // Before the mover's first request, so no cached roles stand in the way.
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'referenced-test' },
    ws.mover.userId,
    [COMPANIES_ONLY],
  );
});

const createCompany = async (name: string) => {
  const res = await answer<Row>(
    as(ws.members.admin).call('records.create', {
      typeId: COMPANY,
      values: { [COMPANY_NAME]: name },
    }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const createDeal = async (name: string, company: string, field = BLOCKING) => {
  const res = await answer<Row>(
    as(ws.members.admin).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead', [field]: company },
    }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
const remove = (m: Member, typeId: string, id: string, expectedVersion: number) =>
  answer<Failure>(as(m).call('records.remove', { typeId, id, expectedVersion }));

describe('records.remove of a record a block field points at', () => {
  it('answers CONFLICT with reason referenced and nothing of the pointing record', async () => {
    const company = await createCompany('Held');
    const deal = await createDeal('Holder', company.id);
    const refused = await remove(ws.members.admin, COMPANY, company.id, 1);
    expect(refused.status).toBe(409);
    expect(refused.data.code).toBe('CONFLICT');
    expect(refused.data.data).toEqual({ reason: 'referenced' });
    expect(JSON.stringify(refused.data)).not.toContain(deal.id);
    // Nothing was written: the company is still there at version 1.
    const still = await answer<Row>(
      as(ws.members.admin).call('records.get', { typeId: COMPANY, id: company.id }),
    );
    expect(still.data).toMatchObject({ id: company.id, version: 1 });
  });

  it('a stale version is still a CONFLICT with current, without a reason', async () => {
    const company = await createCompany('Stale');
    await createDeal('Holder', company.id);
    const stale = await remove(ws.members.admin, COMPANY, company.id, 2);
    expect(stale.status).toBe(409);
    expect(stale.data.data?.reason).toBeUndefined();
    expect(stale.data.data?.current).toMatchObject({ id: company.id, version: 1 });
  });

  it('refuses also when the caller cannot read the pointing record', async () => {
    const company = await createCompany('Hidden holder');
    const deal = await createDeal('Secret deal', company.id);
    // The mover cannot read deals at all, but may delete companies.
    const unseen = await answer<Failure>(
      as(ws.mover).call('records.get', { typeId: DEAL, id: deal.id }),
    );
    expect(unseen.status).toBe(403);
    const refused = await remove(ws.mover, COMPANY, company.id, 1);
    expect(refused.status).toBe(409);
    expect(refused.data.data).toEqual({ reason: 'referenced' });
    expect(JSON.stringify(refused.data)).not.toContain(deal.id);
    expect(JSON.stringify(refused.data)).not.toContain('Secret deal');
    // Once the pointing deal is deleted, the company can go.
    expect((await remove(ws.members.admin, DEAL, deal.id, 1)).status).toBe(200);
    expect((await remove(ws.mover, COMPANY, company.id, 1)).status).toBe(200);
  });

  it('a reference without block does not stop the delete', async () => {
    const company = await createCompany('Free');
    await createDeal('Pointer', company.id, objectOf('field', 'company', DEAL).id);
    expect((await remove(ws.members.admin, COMPANY, company.id, 1)).status).toBe(200);
  });
});

describe('mapped()', () => {
  const errors = {
    CONFLICT: (o?: { data?: unknown }) => Object.assign(new Error('CONFLICT'), { data: o?.data }),
    NOT_FOUND: () => new Error('NOT_FOUND'),
    FORBIDDEN: () => new Error('FORBIDDEN'),
    VALIDATION: (o?: { data?: unknown }) =>
      Object.assign(new Error('VALIDATION'), { data: o?.data }),
  };
  const raised = (e: Error) =>
    mapped(errors, () => Promise.reject(e)).then(
      () => null,
      (x: Error & { data?: unknown }) => ({ message: x.message, data: x.data }),
    );

  it('maps ReferencedError to CONFLICT with reason referenced and no other data', async () => {
    expect(await raised(new ReferencedError())).toEqual({
      message: 'CONFLICT',
      data: { reason: 'referenced' },
    });
    const current = { id: 'x' } as unknown as RecordRow;
    expect(await raised(new ConflictError(current))).toEqual({
      message: 'CONFLICT',
      data: { current },
    });
    expect((await raised(new NotFoundError()))?.message).toBe('NOT_FOUND');
    expect((await raised(new ForbiddenError()))?.message).toBe('FORBIDDEN');
  });
});
