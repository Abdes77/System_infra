// KU2g (TUI02S10): how long "who can see this record?" takes for one full page. On the test databases
// only (`useTestDatabases` of writes.ts). Makes a CRM workspace with 20 members who hold five roles
// each, among them conditions, a link, a link that asks for the right to change the linked record and
// a role variable. Asks `access.viewers` through the in-process API: two warm-up calls, then 20 timed
// ones. Every answer must hold all 20 members and must not be the same for all. Prints
// `KU2G_RESULT {json}` and appends one row to docs/KPI_LOG.md, tagged with `KPI_STEP`. Purges the
// workspace at the end. Exit 0 when measured, over the target too; 1 when not.
import { performance } from 'node:perf_hooks';
import type { ConfigObject } from '../../packages/config/src/index.ts';
import { newId } from '../../packages/db/src/id.ts';
import { purgeTenant } from '../../packages/db/src/testing.ts';
import { setUserRoles } from '../../packages/permissions/src/server/index.ts';
import { addOrganizationMember, findOrCreateUser } from '../../packages/server/src/auth/index.ts';
import { testApp } from '../../packages/server/src/testing.ts';
import { grantFeatures } from '../../packages/server/test/print/support.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  objectOf,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
} from '../../packages/server/test/procedures/support.ts';
import { logRow, stepTag } from '../kpi/k3.mjs';
import { isMain, repoRoot } from '../kpi/lib.mjs';
import { type Reading, readingOf, useTestDatabases } from './writes.ts';

export const MEMBERS = 20;
export const ROLES_EACH = 5;
export const WARMUP = 2;
export const RUNS = 20;
export const TARGET_MS = 2000;

export interface ViewersAnswer {
  members: { visible: boolean | null; roleIds: string[] }[];
}

/** The KPI_LOG.md row of the reading. */
export function ku2gRow(date: string, tag: string, reading: Reading): string {
  const verdict = reading.p95 <= TARGET_MS ? 'target met' : 'target missed';
  return `| ${date} | ${tag} | KU2g | p95 ${reading.p95} ms | ${verdict}; at most ${TARGET_MS} ms; p50 ${reading.p50} ms; one page of ${MEMBERS} members with ${ROLES_EACH} roles each, ${RUNS} calls |`;
}

/** The reason an answer is not the page to measure, or null when it is. */
export function notMeasured(status: number, page: ViewersAnswer | undefined): string | null {
  if (status !== 200 || !page) return `the call answered ${status}`;
  if (page.members.length !== MEMBERS) {
    return `the page holds ${page.members.length} members, not ${MEMBERS}`;
  }
  const verdicts = new Set(page.members.map((m) => m.visible));
  if (!verdicts.has(true) || verdicts.size < 2) return 'the page has one verdict for everybody';
  return null;
}

const seed = { userId: null, staffId: null, requestId: 'perf-access-viewers' };
const LINK = objectOf('field', 'company', DEAL).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

const when = (root: Record<string, unknown>) => ({ allow: true, when: { v: 1, root } });
const cmp = (op: string, field: string, value: unknown) => ({
  op,
  left: { field },
  right: { value },
});
const link = (action?: 'update') => ({
  allow: true,
  via: [{ field: LINK, ...(action ? { action } : {}) }],
});
const colleagues = { op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] };

/** The rules of the roles: everybody but the admin holds the first four and one of the last two. */
const RULES: Record<string, unknown>[] = [
  { [DEAL]: { read: when(cmp('eq', STAGE, 'won')) } },
  { [DEAL]: { read: when(cmp('eq', STAGE, 'lost')) } },
  { [DEAL]: { read: link() }, [COMPANY]: { read: when(cmp('ne', COMPANY_NAME, 'Acme')) } },
  { [DEAL]: { read: when(colleagues) } },
  {
    [DEAL]: { read: link('update') },
    // Not every company: the link of the third role would then give the deal to everybody.
    [COMPANY]: {
      read: when(cmp('ne', COMPANY_NAME, 'Acme')),
      update: when(cmp('eq', COMPANY_NAME, 'Other')),
    },
  },
  // Decides for its holders: the deal measured is a lead.
  { [DEAL]: { read: when(cmp('eq', STAGE, 'lead')) } },
];

export async function main(): Promise<void> {
  useTestDatabases();
  // A run on the test databases, as vitest says it: five members sign in, and without this a second
  // run within ten minutes is refused by the limit on sign-in codes, which has no client address.
  process.env.NODE_ENV = 'test';
  const roles = RULES.map((rules, i) => ({
    id: newId(),
    kind: 'role',
    key: `x_perf_${i}`,
    rev: 1,
    body: { name: { en: `Perf ${i}` }, grants: {}, rules },
  }));
  const ws = await crmWorkspace('standard', roles as unknown as ConfigObject[]);
  try {
    await grantFeatures(ws.tenantId, ['access.explain']);
    const [a, b, c, d, e, reader] = roles.map((r) => r.id) as string[];
    const base = [a, b, c, d, e] as string[];
    const admin = ws.members.admin;
    const others = [ws.members.sales, ws.members.viewer, ws.members.limited, ws.mover].map(
      (m) => m.userId,
    );
    while (others.length < MEMBERS - 1) {
      const userId = await findOrCreateUser(`perf-${newId()}@example.test`);
      await addOrganizationMember(ws.tenantId, userId);
      others.push(userId);
    }
    // The admin keeps their role beside four; every second member holds the role that decides.
    await setUserRoles(ws.db, seed, admin.userId, [ROLE_IDS.admin, ...base.slice(0, 4)]);
    for (const [i, userId] of others.entries()) {
      const held = i % 2 === 0 ? base : [...base.slice(0, 4), reader as string];
      await setUserRoles(ws.db, seed, userId, held);
    }

    const client = testApp().as(admin.session, ws.host);
    const make = async (typeId: string, values: Record<string, unknown>): Promise<string> => {
      const made = await answer<{ id: string }>(client.call('records.create', { typeId, values }));
      if (made.status !== 200) {
        throw new Error(`creating a record failed: ${made.status} ${JSON.stringify(made.data)}`);
      }
      return made.data.id;
    };
    const company = await make(COMPANY, { [COMPANY_NAME]: 'Acme' });
    const recordId = await make(DEAL, {
      [NAME]: 'Measured',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 100000, currency: 'EUR' },
      [PROBABILITY]: 50,
      [LINK]: company,
    });

    const times: number[] = [];
    for (let i = 0; i < WARMUP + RUNS; i++) {
      const start = performance.now();
      const res = await answer<ViewersAnswer>(
        client.call('access.viewers', { typeId: DEAL, recordId }),
      );
      const ms = performance.now() - start;
      const why = notMeasured(res.status, res.data);
      if (why) throw new Error(why);
      if (i >= WARMUP) times.push(ms);
    }
    const reading = readingOf(times);
    console.log(`KU2G_RESULT ${JSON.stringify({ p95Ms: reading.p95, p50Ms: reading.p50 })}`);
    const tag = stepTag(repoRoot, { ...process.env, K3_STEP: process.env.KPI_STEP });
    logRow(repoRoot, ku2gRow(new Date().toISOString().slice(0, 10), tag, reading));
    if (reading.p95 > TARGET_MS) {
      console.warn(`ku2g: p95 ${reading.p95} ms, over the target of ${TARGET_MS} ms`);
    }
  } finally {
    await purgeTenant(ws.tenantId);
  }
}

if (isMain(import.meta.url)) {
  try {
    await main();
    process.exit(0);
  } catch (e) {
    console.error(`ku2g: not measured: ${(e as Error).message}`);
    process.exit(1);
  }
}
