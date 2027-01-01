// Who hears that a user arranged their app (TUP1S07; docs/design/part-47.md section 6, last
// paragraph; Q47.110): the change feed names the subject `personal` to the other browsers of that
// user, once, and to nobody else. Every call goes over HTTP with real sessions, and `changes.since`
// is polled until its answer covers the change. What the browser then does is
// apps/client/test/personal-layout.test.tsx.
import { pollUntil, waitForHorizonPast } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCursor } from '../../src/feed/cursor.ts';
import type { SinceAnswer } from '../../src/feed/since.ts';
import { signInAs } from '../../src/testing.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  columnListsOf,
  createPersonalWorld,
  layoutRows,
  type PageList,
  type Person,
  type PersonalWorld,
} from './support.ts';

const WAIT_MS = 10_000;
/** A case waits for the horizon of the database, and then for the answers. */
const CASE_MS = 30_000;

let w: PersonalWorld;
/** A member without a grant, and the same member in a second browser. */
let member: Person;
let again: Person;
let list: PageList;

beforeAll(async () => {
  w = await createPersonalWorld(['changes.feed']);
  const { email, userId, session } = w.a.members.sales;
  member = { ...w.owner, userId, cookie: session.cookie };
  again = { ...member, cookie: (await signInAs(email, member.host)).cookie };
  expect(again.cookie).not.toBe(member.cookie);
  const [first] = columnListsOf((await w.contextOf(member)).config);
  if (!first) throw new Error('the template has no page with a list');
  list = first;
}, 240_000);
afterAll(removeSupportStaff);

async function poll(who: Person, cursor: string | null): Promise<SinceAnswer> {
  const { status, data } = await w.call(who, 'changes.since', { cursor });
  expect(status, JSON.stringify(data)).toBe(200);
  return data as SinceAnswer;
}
const placeOf = (cursor: string) => {
  const place = parseCursor(cursor);
  if (!place) throw new Error('unreadable cursor');
  return place;
};

/** The number of the last change of the workspace of `w.a`, once every reader may see it. */
async function lastChange(databaseId: string): Promise<bigint> {
  const [row] = await w.a.db.read((tx) =>
    tx.query<{ t: string | null }>(
      'select max(txid)::text as t from feed.ticks where tenant_id = $1::uuid',
      [w.a.tenantId],
    ),
  );
  if (!row?.t) throw new Error('the workspace has no change');
  await waitForHorizonPast(databaseId, row.t, WAIT_MS);
  return BigInt(row.t);
}

/** The subjects each of `browsers` is told because of `change`, in every answer until it is covered. */
async function toldBy<K extends string>(
  browsers: Record<K, Person>,
  change: () => Promise<{ status: number; data: unknown }>,
): Promise<Record<K, string[]>> {
  const all = Object.entries(browsers) as [K, Person][];
  const before = new Map<K, string>();
  for (const [name, who] of all) before.set(name, (await poll(who, null)).cursor);
  const { status, data } = await change();
  expect(status, JSON.stringify(data)).toBe(200);
  const [first] = [...before.values()];
  const txid = await lastChange(placeOf(first as string).databaseId);
  const told = {} as Record<K, string[]>;
  for (const [name, who] of all) {
    let cursor = before.get(name) as string;
    told[name] = [];
    await pollUntil(async () => {
      const answer = await poll(who, cursor);
      // An answer that has everybody read all anew would hide who was named.
      expect({ reset: answer.reset, all: answer.all }).toEqual({ reset: false, all: false });
      told[name].push(...answer.subjects);
      cursor = answer.cursor;
      return placeOf(cursor).txid > txid ? true : null;
    }, WAIT_MS);
    // What was told is not told again.
    expect((await poll(who, cursor)).subjects).toEqual([]);
  }
  return told;
}

const arrange = (who: Person, id: string) => () =>
  w.call(who, 'personal.layout.change', {
    target: list.page,
    ops: [{ op: 'hide', container: list.key, id }],
  });

describe('the change feed and an arrangement', () => {
  it(
    'feed 1: a change is told once to the second session of the user',
    async () => {
      const told = await toldBy({ again, member }, arrange(member, list.ids[0] as string));
      expect(told).toEqual({ again: ['personal'], member: ['personal'] });
      expect(Object.keys(await layoutRows(w.a.db, member.userId))).toEqual([list.page]);
    },
    CASE_MS,
  );

  it(
    'feed 2: neither a colleague nor another workspace is told of it',
    async () => {
      const { owner, colleague, stranger } = w;
      const told = await toldBy({ again, owner, colleague, stranger }, async () => {
        const answer = await arrange(member, list.ids[1] as string)();
        // Something of their own, so that the other workspace has an answer that covers the change.
        const values = { [NAME]: 'A deal of the other workspace', [STAGE]: 'lead' };
        const made = await w.call(stranger, 'records.create', { typeId: DEAL, values });
        expect(made.status, JSON.stringify(made.data)).toBe(200);
        return answer;
      });
      expect(told).toEqual({ again: ['personal'], owner: [], colleague: [], stranger: [] });
    },
    CASE_MS,
  );

  it(
    'feed 3: a reset by the admin is told to the sessions of the member, not to those of the admin',
    async () => {
      const { owner, colleague } = w;
      const told = await toldBy({ again, member, owner, colleague }, () =>
        w.call(owner, 'personal.admin.reset', { userId: member.userId }),
      );
      expect(told).toEqual({ again: ['personal'], member: ['personal'], owner: [], colleague: [] });
      expect(await layoutRows(w.a.db, member.userId)).toEqual({});
    },
    CASE_MS,
  );
});
