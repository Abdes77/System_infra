// K1, notifications (docs/design/part-07.md 5, T07A). Case 3: `people.list` is open to every
// member, so it must name the members of the request's tenant only: ids of users of A alone,
// sent on B's host, find nothing; a search on A's host for B's owner's name finds nothing; and no
// answer holds an email address. Each case has a control that shows the same call works in the
// tenant the users belong to, and B is unchanged after each.
import './faults.ts';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { testApp } from '../../src/testing.ts';
import { type Answer, callAs } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
let w: World;
let before: Record<string, string>;

/** Gives a user a name in the sign-in library. */
const nameUser = (userId: string, name: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $1 where id = $2::uuid', [name, userId]),
  );

beforeAll(async () => {
  w = await createWorld(app);
  await nameUser(w.a.ids.ownerId, `Ann ${w.a.sentinel} Owner`);
  await nameUser(w.a.ids.memberId, `Mia ${w.a.sentinel} Member`);
  await nameUser(w.b.ids.ownerId, `Quentin ${w.b.sentinel} Owner`);
  await nameUser(w.b.ids.memberId, `Rosa ${w.b.sentinel} Member`);
  clearPeopleCache();
  before = await fingerprint(w.b);
}, 180_000);

const asA = () => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const asB = () => ({ host: w.b.ids.host, cookie: w.b.owner.cookie });
const peopleOf = (answer: Answer) =>
  (answer.data as { people: { id: string; name: string }[] }).people;
const expectNoEmail = (answer: Answer) => {
  expect(JSON.stringify(answer.data), 'an email address in the answer').not.toMatch(/@/);
};
const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};

describe('people across tenants', () => {
  it("T07A attack 3: people.list with ids of users of tenant A only, on B's host, returns nothing", async () => {
    const ids = [w.a.ids.ownerId, w.a.ids.memberId, w.a.ids.spareId];
    const refused = await callAs(app, asB(), 'people.list', { ids });
    expect(refused.status, JSON.stringify(refused.data)).toBe(200);
    expect(refused.data).toEqual({ people: [] });
    expectNoEmail(refused);
    // Control: the same ids on A's host name A's members.
    const control = await callAs(app, asA(), 'people.list', { ids });
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    expect(peopleOf(control).map((p) => p.id)).toEqual(ids);
    expect(peopleOf(control)[0]).toEqual({
      id: w.a.ids.ownerId,
      name: `Ann ${w.a.sentinel} Owner`,
    });
    expectNoEmail(control);
    expect(leaksOf(control.data, w.b)).toEqual([]);
    await expectBUnchanged();
  });

  it("T07A attack 3: on A's host, a search for B's owner's name finds nothing", async () => {
    const refused = await callAs(app, asA(), 'people.list', { query: w.b.sentinel });
    expect(refused.status, JSON.stringify(refused.data)).toBe(200);
    expect(refused.data).toEqual({ people: [] });
    const quentin = await callAs(app, asA(), 'people.list', { query: 'quentin' });
    expect(quentin.data).toEqual({ people: [] });
    const all = await callAs(app, asA(), 'people.list', { limit: 20 });
    expect(all.status).toBe(200);
    expect(leaksOf(all.data, w.b)).toEqual([]);
    expect(peopleOf(all).map((p) => p.id)).not.toContain(w.b.ids.ownerId);
    for (const answer of [refused, quentin, all]) expectNoEmail(answer);
    // Control: the same search on B's host finds B's owner.
    const control = await callAs(app, asB(), 'people.list', { query: 'quentin' });
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    expect(control.data).toEqual({
      people: [{ id: w.b.ids.ownerId, name: `Quentin ${w.b.sentinel} Owner` }],
    });
    expectNoEmail(control);
    await expectBUnchanged();
  });

  it("T07A attack 3: the member of both tenants sees on A's host only A's members", async () => {
    const res = await callAs(
      app,
      { host: w.a.ids.host, cookie: w.dual.onA.cookie },
      'people.list',
      { ids: [w.b.ids.ownerId, w.b.ids.memberId, w.a.ids.memberId] },
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({
      people: [{ id: w.a.ids.memberId, name: `Mia ${w.a.sentinel} Member` }],
    });
    expectNoEmail(res);
    await expectBUnchanged();
  });
});
