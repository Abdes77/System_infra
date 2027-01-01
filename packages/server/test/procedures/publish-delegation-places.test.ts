// permissions.md §2.15 on publish and rollback: a role that somebody else has is judged by where its
// holders may be, as it is when it is handed out. What nobody else has stays free to edit, and who
// may do everything with the records is never refused.
import type { ConfigObject } from '@erp/config';
import { getDraft, listVersions } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { answer, crmWorkspace, DEAL, type Member, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const [LEAD, TEAM, UNIT] = [newId(), newId(), newId()];
const en = (text: string) => ({ en: text });
const ofMyUnits = {
  [DEAL]: {
    read: {
      allow: true,
      when: {
        v: 1,
        root: { op: 'in', left: { field: UNIT }, right: [{ var: 'user.orgUnits' }] },
      },
    },
  },
};
const team = (rules: object) => ({ name: en('Team'), grants: {}, rules });
const extra = [
  {
    id: UNIT,
    kind: 'field',
    key: 'x_unit',
    rev: 1,
    body: { typeId: DEAL, name: en('Unit'), order: 90, type: 'orgUnit', orgUnitDefault: 'creator' },
  },
  {
    id: LEAD,
    kind: 'role',
    key: 'x_lead',
    rev: 1,
    body: {
      name: en('Lead'),
      grants: { 'config.edit.roles': true, 'config.publish': true },
      rules: ofMyUnits,
    },
  },
  { id: TEAM, kind: 'role', key: 'x_team', rev: 1, body: team({}) },
] as ConfigObject[];

const seed = { userId: null, staffId: null, requestId: 'publish-delegation-places' };
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });

describe('a role over the records of its holder', () => {
  let ws: Workspace;
  let lead: Member;
  beforeAll(async () => {
    ws = await crmWorkspace('standard', extra);
    await overrideFeatures(ws.tenantId, { 'access.rules': true });
    lead = ws.members.limited;
    await setUserRoles(ws.db, seed, lead.userId, [LEAD]);
  }, 120_000);

  const call = async (who: Member, path: string, input: unknown) => {
    const res = await answer<{ data?: { issues?: unknown } }>(
      app.as(who.session, ws.host).call(path, input),
    );
    return [res.status, res.status === 200 ? undefined : res.data.data?.issues];
  };
  const draft = async () => {
    const view = await getDraft(ws.db);
    if (!view) throw new Error('the workspace has no configuration');
    return view;
  };
  /** Publishes `rules` as those of the team's role; a refused draft is discarded. */
  const publish = async (who: Member, rules: object) => {
    const ops = [{ op: 'update', id: TEAM, body: team(rules) }];
    const applied = await call(who, 'builder.draftApply', {
      expectedRev: (await draft()).rev,
      ops,
    });
    expect(applied).toEqual([200, undefined]);
    const { baseVersion, rev } = await draft();
    const out = await call(who, 'builder.publish', { baseVersion, expectedRev: rev });
    if (out[0] !== 200) await call(who, 'builder.draftDiscard', { expectedRev: rev });
    return out;
  };
  const rollback = (who: Member, toVersion: number) => call(who, 'builder.rollback', { toVersion });
  const newest = async () => (await listVersions(ws.db))[0]?.version as number;
  const hold = (who: Member, roles: string[]) => setUserRoles(ws.db, seed, who.userId, roles);
  const DONE = [200, undefined];
  const REFUSED = [422, [{ path: `objects.${TEAM}`, code: 'exceeds_own_rights' }]];

  it('is the lead’s to change while nobody else has it', async () => {
    const without = await newest();
    expect(await publish(lead, ofMyUnits)).toEqual(DONE);
    expect(await rollback(lead, without)).toEqual(DONE);
    await hold(lead, [LEAD, TEAM]);
    expect(await publish(lead, ofMyUnits)).toEqual(DONE);
    expect(await rollback(lead, without)).toEqual(DONE);
    await hold(lead, [LEAD]);
  });

  it('is not once somebody else has it, by publish or rollback, either way', async () => {
    const without = await newest();
    const { mover } = ws;
    await hold(mover, [TEAM]);
    expect(await publish(lead, ofMyUnits)).toEqual(REFUSED);
    expect(await newest()).toBe(without);
    // Who may do everything with the records may.
    expect(await publish(ws.members.admin, ofMyUnits)).toEqual(DONE);
    const withRule = await newest();
    expect(await rollback(lead, without)).toEqual(REFUSED);
    expect(await publish(lead, {})).toEqual(REFUSED);
    expect(await rollback(ws.members.admin, without)).toEqual(DONE);
    expect(await rollback(lead, withRule)).toEqual(REFUSED);
    await hold(mover, []);
    expect(await rollback(lead, withRule)).toEqual(DONE);
    expect(await rollback(lead, without)).toEqual(DONE);
  });

  it('waits for a hand-out under way, and is judged by it', async () => {
    let published: ReturnType<typeof publish> | undefined;
    await setUserRoles(ws.db, seed, ws.mover.userId, [TEAM], {
      alongside: async () => {
        published = publish(lead, ofMyUnits);
        await Promise.race([published, new Promise((done) => setTimeout(done, 1_500))]);
      },
    });
    expect(await published).toEqual(REFUSED);
    await hold(ws.mover, []);
  });
});
