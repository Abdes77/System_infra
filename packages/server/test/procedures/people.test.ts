// `people.list` (step T07AS03): any member of the tenant may call it, the answer holds `id` and
// `name` only, another tenant's user ids find nothing, and inputs over the limits are refused by
// the contract's schema (status 400, code `BAD_REQUEST`; docs/DECISIONS.md, T07AS03).
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { answer, crmWorkspace, type Member, ROLE_NAMES, type Workspace } from './support.ts';

interface Person {
  id: string;
  name: string;
}
interface Refusal {
  code: string;
  data?: { issues?: { path: unknown; code: string }[] };
}

const app = testApp();
let ws: Workspace;
/** A user of another tenant only. */
let strangerId: string;
const token = unique('pp').toLowerCase();

/** Gives a user a name in the sign-in library. */
const nameUser = (userId: string, name: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $1 where id = $2::uuid', [name, userId]),
  );

beforeAll(async () => {
  ws = await crmWorkspace();
  await nameUser(ws.members.admin.userId, `Ann ${token} Admin`);
  await nameUser(ws.members.sales.userId, `Mary ${token}annabel`);
  await nameUser(ws.members.viewer.userId, `Joanne ${token} Viewer`);
  const email = `${unique('stranger')}@example.test`;
  const other = await seedTenant({ subdomain: unique('ppl'), plan: 'standard', users: [email] });
  strangerId = other.users[email] as string;
  await nameUser(strangerId, `Ann ${token} Stranger`);
  clearPeopleCache();
}, 120_000);

const call = <T = unknown>(m: Member, input?: unknown) =>
  answer<T>(app.as(m.session, ws.host).call('people.list', input));

describe('people.list', () => {
  it('answers every member, whatever their roles', async () => {
    for (const role of ROLE_NAMES) {
      const res = await call<{ people: Person[] }>(ws.members[role], {});
      expect(res.status, `${role}: ${JSON.stringify(res.data)}`).toBe(200);
      expect(res.data.people.map((p) => p.id)).toContain(ws.members.admin.userId);
    }
    const mover = await call(ws.mover, { query: 'ann' });
    expect(mover.status).toBe(200);
  });

  it('holds id and name only, never an email or a role', async () => {
    const res = await call<{ people: Person[] }>(ws.members.viewer, { limit: 20 });
    expect(res.status).toBe(200);
    expect(res.data.people.length).toBeGreaterThanOrEqual(5);
    for (const p of res.data.people) expect(Object.keys(p).sort()).toEqual(['id', 'name']);
    const text = JSON.stringify(res.data);
    expect(text).not.toContain('@');
    expect(text).not.toContain('example.test');
  });

  it('finds members by the start of a word of their name', async () => {
    const res = await call<{ people: Person[] }>(ws.members.limited, { query: 'ANN' });
    expect(res.status).toBe(200);
    expect(res.data.people).toEqual([{ id: ws.members.admin.userId, name: `Ann ${token} Admin` }]);
    const byToken = await call<{ people: Person[] }>(ws.members.limited, { query: token });
    expect(byToken.data.people.map((p) => p.name)).toEqual([
      `Ann ${token} Admin`,
      `Joanne ${token} Viewer`,
      `Mary ${token}annabel`,
    ]);
  });

  it('returns the members among the ids in the order given; ids of another tenant give nothing', async () => {
    const ids = [ws.members.viewer.userId, strangerId, ws.members.admin.userId];
    const res = await call<{ people: Person[] }>(ws.members.sales, { ids });
    expect(res.status).toBe(200);
    expect(res.data.people.map((p) => p.id)).toEqual([
      ws.members.viewer.userId,
      ws.members.admin.userId,
    ]);
    const stranger = await call<{ people: Person[] }>(ws.members.sales, { ids: [strangerId] });
    expect(stranger).toEqual({ status: 200, data: { people: [] } });
    const byName = await call<{ people: Person[] }>(ws.members.sales, { query: 'stranger' });
    expect(byName.data.people).toEqual([]);
  });

  it('refuses inputs over the limits with status 400', async () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => `id${i}`);
    for (const input of [
      { query: 'x'.repeat(81) },
      { ids: tooMany },
      { limit: 0 },
      { limit: 21 },
      { limit: 2.5 },
    ]) {
      const res = await call<Refusal>(ws.members.viewer, input);
      expect(res.status, JSON.stringify(input).slice(0, 40)).toBe(400);
      expect(res.data.code).toBe('BAD_REQUEST');
    }
    const atLimits = await call(ws.members.viewer, {
      query: 'x'.repeat(80),
      limit: 20,
    });
    expect(atLimits.status).toBe(200);
    expect((await call(ws.members.viewer, { ids: tooMany.slice(0, 100) })).status).toBe(200);
  });
});
