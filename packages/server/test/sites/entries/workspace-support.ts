// A workspace of the template whose type `lead` is found by its keys, with members who see different
// things of a lead (track TWS8, step S04n): for the tests of reading, deciding and telling. Everybody
// here is made up, under `.example.test`.
import type { ConfigObject } from '@erp/config';
import type { Json } from '@erp/db';
import { setUserRoles } from '@erp/permissions/server';
import { expect } from 'vitest';
import type { testApp } from '../../../src/testing.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  objectOf,
  type Workspace,
} from '../../procedures/support.ts';
import { makeSite, platformSql, setFeatures, tenantSql } from '../support.ts';
import { actor, type LeadSide, work } from './lead-support.ts';

export const LEAD = objectOf('record_type', 'lead').id;
const field = (key: string): string => objectOf('field', key, LEAD).id;
export const LEAD_FIELDS = {
  typeId: LEAD,
  name: field('name'),
  email: field('email'),
  phone: field('phone'),
  note: field('address'),
  assignee: field('assignee'),
};

const role = (
  n: number,
  key: string,
  rules: Record<string, unknown>,
  grants: Record<string, boolean> = {},
): ConfigObject =>
  ({
    id: `0190f300-0000-7000-8000-00000004100${n}`,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: { customize: true, ...grants }, rules },
  }) as unknown as ConfigObject;
/** May decide and read every lead, and never sees an e-mail address. */
const HIDER = role(1, 'x_hider', {
  [LEAD]: { read: { allow: true }, fields: { [LEAD_FIELDS.email]: 'hidden' } },
});
/** May decide, and read no lead. */
const BLIND = role(2, 'x_blind', {});
/** An administrator who never sees who is responsible for a lead; nobody has it at first. */
export const UNASSIGNED = role(
  3,
  'x_unassigned',
  { [LEAD]: { read: { allow: true }, fields: { [LEAD_FIELDS.assignee]: 'hidden' } } },
  { manageMembers: true },
);
/** Reads every deal, and of a lead all but its number; nobody has it at first. */
export const NUMBERLESS = role(4, 'x_numberless', {
  [LEAD]: { read: { allow: true }, fields: { [LEAD_FIELDS.phone]: 'hidden' } },
  [objectOf('record_type', 'deal').id]: { read: { allow: true } },
});

export interface EntriesWorkspace {
  ws: Workspace;
  side: LeadSide;
  /** See `HIDER` and `BLIND`; `viewer` reads leads and has no grant. */
  people: Record<'admin' | 'viewer' | 'hider' | 'blind', Member>;
}

export const FEATURES = {
  core: true,
  'sites.core': true,
  'sites.forms': true,
  'notifications.inbox': true,
  'notifications.email': true,
  'notifications.push': true,
};

/** The jobs must be registered. */
export async function entriesWorkspace(): Promise<EntriesWorkspace> {
  const ws = await crmWorkspace('standard', [HIDER, BLIND, UNASSIGNED, NUMBERLESS]);
  await setFeatures(ws.tenantId, FEATURES);
  const { admin, viewer, limited } = ws.members;
  await setUserRoles(ws.db, actor, limited.userId, [HIDER.id]);
  await setUserRoles(ws.db, actor, ws.mover.userId, [BLIND.id]);
  const t = { tenantId: ws.tenantId, target: 'tenant' as const };
  const side: LeadSide = { t, db: ws.db, site: await makeSite(t), ids: LEAD_FIELDS };
  await work(side);
  return { ws, side, people: { admin, viewer, hider: limited, blind: ws.mover } };
}

export const setLimits = (tenantId: string, limits: Record<string, number>) =>
  platformSql(
    `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set limits = $2::jsonb`,
    [tenantId, JSON.stringify(limits)],
  );

/** Changes the row of an entry past the rules of the product: its words or its code. */
export async function alter(
  { t }: Pick<LeadSide, 't'>,
  entryId: string,
  { answers, code }: { answers?: Json; code?: string },
): Promise<void> {
  const where = 'where tenant_id = $1::uuid and id = $2::uuid';
  const row = [t.tenantId, entryId];
  if (answers === null) {
    await tenantSql(t, 'migrator', [
      [`update tenant.site_entries set answers = null, person_keys = '{}' ${where}`, row],
    ]);
  } else if (answers !== undefined) {
    await tenantSql(t, 'migrator', [
      [`update tenant.site_entries set answers = $3::jsonb ${where}`, [...row, answers as never]],
    ]);
  }
  if (code !== undefined) {
    await tenantSql(t, 'migrator', [
      [`update tenant.site_entries set error_code = $3 ${where}`, [...row, code]],
    ]);
  }
}

export interface View {
  id: string;
  siteId: string;
  page: string;
  kind: string;
  reference: string | null;
  state: string;
  suspect: boolean;
  errorCode: string | null;
  at: string;
  lead: { typeId: string; recordId: string } | null;
  hidden?: true;
  person?: { name?: string | null; email?: string | null; phone?: string | null } | null;
  answers?: { label: string; kind: string; value: unknown }[] | null;
  samePhone?: true;
}
export interface Refusal {
  code: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}

/** Calls of a member, over the whole path of a request. */
export const caller =
  (app: () => ReturnType<typeof testApp>, ws: Workspace) =>
  <T = Refusal>(member: Pick<Member, 'session'>, path: string, input?: unknown) =>
    answer<T>(app().as(member.session, ws.host).call(path, input));
export type Caller = ReturnType<typeof caller>;
export const given = async <T>(got: Promise<{ status: number; data: T }>): Promise<T> => {
  const { status, data } = await got;
  expect(status, JSON.stringify(data)).toBe(200);
  return data;
};
/** The status and the reason of a refusal. */
export const refused = async (got: Promise<{ status: number; data: Refusal }>) => {
  const { status, data } = await got;
  return [status, data.data?.reason ?? data.code];
};
