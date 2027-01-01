// K2, part 60: who may read and write the settings a module keeps itself (design part 60, 4.6;
// autobuild/SPEC.md Q60.63), by the names the catalogue gives a browser. Each needs the feature of its
// own module and the grant `customize`. Roles of a workspace, one with every grant but that one and one
// with that one alone, in a workspace with all three features and in three that lack one of them.
// A refusal is the one the procedure gives called by hand, and it leaves the workspace as it was.
// The expected answers are written out here, never read from the contract. The server's test
// helpers are imported by relative path.
import type { ConfigObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../../server/src/testing.ts';
import { grantFeatures } from '../../../server/test/inbox/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  type Workspace,
} from '../../../server/test/procedures/support.ts';
import { seedPlan } from '../../../server/test/request-path/support.ts';
import {
  BOUND_NAMES,
  type BoundName,
  BY_HAND,
  type Doc,
  entryOf,
  FEATURE_OF,
  inputWith,
  stateOf,
} from '../../../server/test/settings-module/bound-support.ts';
import { GRANT_KEYS } from '../../src/contract.ts';

const role = (n: number, key: string, held: readonly string[]) =>
  ({
    id: `0190f300-0000-7000-8000-00000060630${n}`,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: Object.fromEntries(held.map((k) => [k, true])), rules: {} },
  }) as unknown as ConfigObject;
const ALL_BUT = role(
  1,
  'x_all_but_customize',
  GRANT_KEYS.filter((key) => key !== 'customize'),
);
const ALONE = role(2, 'x_customize_alone', ['customize']);

/** Who holds `customize`, written out. */
const ROLES = {
  admin: true,
  sales: false,
  limited: false,
  'every grant but customize': false,
  'customize alone': true,
} as const;
type Who = keyof typeof ROLES;

/** The features a workspace has: all three, or all but that of one module. */
const PLANS = ['none', ...BOUND_NAMES] as const;
type Lacks = (typeof PLANS)[number];

const app = testApp();
const workspaces = new Map<Lacks, Workspace>();
const workspaceOf = (lacks: Lacks): Workspace => {
  const found = workspaces.get(lacks);
  if (!found) throw new Error(`no workspace without ${lacks}`);
  return found;
};
const actor = { userId: null, staffId: null, requestId: 'part-60-bound-settings' };

/** The mover and the viewer get the two roles of this file before any request reads theirs. */
const memberOf = (w: Workspace, who: Who): Member => {
  if (who === 'every grant but customize') return w.mover;
  return w.members[who === 'customize alone' ? 'viewer' : who];
};

beforeAll(async () => {
  // None of the three features in the plan: each workspace gets what it has here.
  const plan = await seedPlan(['core', 'builder']);
  for (const lacks of PLANS) {
    const w = await crmWorkspace(plan, [ALL_BUT, ALONE]);
    const held = BOUND_NAMES.filter((name) => name !== lacks).map((name) => FEATURE_OF[name]);
    await grantFeatures(w.tenantId, held);
    await setUserRoles(w.db, actor, w.mover.userId, [ALL_BUT.id]);
    await setUserRoles(w.db, actor, w.members.viewer.userId, [ALONE.id]);
    workspaces.set(lacks, w);
  }
}, 240_000);
afterAll(() => closeConnections());

/** A document of each module, for the writes of those who may not read one. */
const ANY: Record<BoundName, Doc> = {
  device: { mode: 'device' },
  email: { replyTo: null, alertEmail: null, version: 0 },
  schedule: { version: 0, rules: { timeZone: 'UTC', weekly: {} } },
};
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
(ANY.schedule.rules as Doc).weekly = Object.fromEntries(DAYS.map((day) => [day, []]));

it('the two roles are what they say: the keys of grants hold `customize` once', () => {
  expect(GRANT_KEYS.filter((key) => key === 'customize')).toHaveLength(1);
  expect(GRANT_KEYS.length).toBeGreaterThan(5);
});

describe.each(PLANS)('a workspace that lacks the feature of: %s', (lacks) => {
  for (const who of Object.keys(ROLES) as Who[]) {
    it.each(BOUND_NAMES)(`${who}: %s`, async (name) => {
      const w = workspaceOf(lacks);
      const { session } = memberOf(w, who);
      const call = (path: string, input?: unknown) =>
        answer<Doc>(app.as(session, w.host).call(path, input));
      // The feature is asked for before the grant: without it nobody learns that there is anything.
      const expected = name === lacks ? [404, 'NOT_FOUND'] : ROLES[who] ? null : [403, 'FORBIDDEN'];
      const { read, write } = entryOf(name);

      if (expected === null) {
        const got = await call(read.procedure);
        expect(got.status, JSON.stringify(got.data)).toBe(200);
        const saved = await call(write.procedure, inputWith(name, got.data, 1));
        expect(saved.status, JSON.stringify(saved.data)).toBe(200);
        return;
      }
      const before = await stateOf(w.tenantId);
      for (const [named, byHand, input] of [
        [read.procedure, BY_HAND[name].read, undefined],
        [write.procedure, BY_HAND[name].write, inputWith(name, ANY[name], 1)],
      ] as const) {
        const res = await call(named, input);
        expect([res.status, res.data.code], named).toEqual(expected);
        expect(await call(byHand, input)).toEqual(res);
      }
      expect(await stateOf(w.tenantId)).toEqual(before);
    });
  }
});
