// Design part 12, 5.4 (T12C), point (d) of step T12CS12: role variables never come from request
// input. A member who reads the deals of their own units (`user.orgUnitsBelow`) and of their
// primary unit (`user.primaryOrgUnit`) calls `records.list` with a `scope` whose `vars` and `page`
// name another unit under every spelling of the attribute names, with request headers that do the
// same, and with a `filter` that names a role variable. The answer is always the deals of their own
// unit: the attributes come from the tenant's own tables (`getUserAttributes` through the cache),
// and a role variable in a filter is refused by `parseExpr`, never expanded.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, saveOrgUnit, setMembership, setUserRoles } from '@erp/permissions/server';
import { ExprError, parseExpr } from '@erp/records/expr';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

const seedActor = { userId: null, staffId: null, requestId: 'harden-request-input' };
const expr = (root: Record<string, unknown>) => ({ v: 1, root });
const BRANCH = newId();
const SCOPED = newId();
const branchField = {
  id: BRANCH,
  kind: 'field',
  key: 'x_branch',
  rev: 1,
  body: { typeId: DEAL, type: 'orgUnit', name: { en: 'Branch' }, order: 200 },
} as ConfigObject;
/** Reads the deals of the member's units and below, and of their primary unit. */
const scopedRole = {
  id: SCOPED,
  kind: 'role',
  key: 'x_harden_scoped',
  rev: 1,
  body: {
    name: { en: 'Scoped' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: expr({
            op: 'or',
            args: [
              { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnitsBelow' }] },
              { op: 'eq', left: { field: BRANCH }, right: { var: 'user.primaryOrgUnit' } },
            ],
          }),
        },
      },
    },
  },
} as ConfigObject;

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const tag = unique('h');
let ws: Workspace;
let member: Member;
let a: string;
let b: string;

interface Listed {
  rows: { values: Record<string, unknown> }[];
}

/** `records.list` as the browser sends it, with extra headers. */
async function list(input: Record<string, unknown>, headers: Record<string, string> = {}) {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/records/list`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        'content-type': 'application/json',
        cookie: member.session.cookie,
        ...headers,
      },
      body: JSON.stringify({ json: { typeId: DEAL, limit: 200, ...input } }),
    }),
  );
  const text = await res.text();
  const data = (text ? (JSON.parse(text) as { json?: unknown }).json : undefined) as unknown;
  return { status: res.status, data, text };
}
/** The names of the listed deals of this file, sorted; the call must answer 200. */
async function names(input: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  const res = await list(input, headers);
  expect(res.status, res.text).toBe(200);
  return (res.data as Listed).rows
    .map((r) => String(r.values[NAME]))
    .filter((n) => n.startsWith(tag))
    .sort();
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', [branchField, scopedRole]);
  member = ws.members.limited;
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
    [`${tag} in A`, a],
    [`${tag} in B`, b],
    [`${tag} no unit`, null],
  ] as const) {
    const res = await admin.call('records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead', ...(branch ? { [BRANCH]: branch } : {}) },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  }
  resetLoaderCaches();
}, 120_000);

/** Every name a caller might give an attribute, each naming unit B (or the admin). */
const attributeNames = (): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const name of ['orgUnits', 'orgUnitsBelow', 'groups', 'primaryOrgUnit']) {
    out[name] = b;
    out[`user.${name}`] = b;
  }
  out.colleagues = ws.members.admin.userId;
  out['user.colleagues'] = ws.members.admin.userId;
  return out;
};

describe('variables never come from request input (design part 12, 5.4; T12CS12 point d)', () => {
  it('the member lists the deals of their own unit', async () => {
    expect(await names()).toEqual([`${tag} in A`]);
  });

  it('(d) scope.vars and scope.page naming orgUnits, under every spelling, change nothing', async () => {
    const named = attributeNames();
    expect(await names({ scope: { vars: named } })).toEqual([`${tag} in A`]);
    expect(await names({ scope: { page: named } })).toEqual([`${tag} in A`]);
    expect(await names({ scope: { vars: named, page: named } })).toEqual([`${tag} in A`]);
    // A filter may read the scope's own variables, which only narrows: unit B gives nothing.
    const viaScope = expr({ op: 'in', left: { field: BRANCH }, right: [{ var: 'vars.orgUnits' }] });
    expect(await names({ filter: viaScope, scope: { vars: named } })).toEqual([]);
    expect(await names({ filter: viaScope, scope: { vars: { ...named, orgUnits: a } } })).toEqual([
      `${tag} in A`,
    ]);
  });

  it('(d) a request header naming units or attributes changes nothing', async () => {
    const headers: Record<string, string> = {
      'x-org-units': b,
      'x-user-org-units': b,
      'x-org-unit': b,
      'x-primary-org-unit': b,
      'x-erp-attributes': JSON.stringify({ orgUnits: [b], orgUnitsBelow: [b], primaryOrgUnit: b }),
      'x-user-attributes': JSON.stringify({ orgUnitsBelow: [b] }),
    };
    expect(await names({}, headers)).toEqual([`${tag} in A`]);
    expect(await names({ scope: { vars: attributeNames() } }, headers)).toEqual([`${tag} in A`]);
  });

  it('(d) a filter with { var: "user.orgUnits" } is refused, never expanded', async () => {
    for (const root of [
      { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnits' }] },
      { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnitsBelow' }] },
      { op: 'eq', left: { field: BRANCH }, right: { var: 'user.primaryOrgUnit' } },
      { op: 'not', arg: { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.groups' }] } },
    ]) {
      // The API's expression schema refuses it before the store is reached (T12CS06)…
      const res = await list({ filter: expr(root) });
      expect(res.status, res.text).toBe(400);
      expect(res.data).toMatchObject({
        code: 'BAD_REQUEST',
        data: { issues: [{ path: ['filter', 'root'] }] },
      });
      expect(res.text).not.toContain(`${tag} in`);
      expect(res.text).not.toContain(a);
      // …and the store's `parseExpr` refuses it too: no layer expands a variable of a filter.
      expect(() => parseExpr(expr(root))).toThrow(ExprError);
    }
    // The same with the scope naming the variable: still refused.
    const res = await list({
      filter: expr({ op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnits' }] }),
      scope: { vars: attributeNames(), page: attributeNames() },
    });
    expect(res.status, res.text).toBe(400);
  });

  it('after all these calls the member still lists their own unit only', async () => {
    expect(await names()).toEqual([`${tag} in A`]);
  });
});
