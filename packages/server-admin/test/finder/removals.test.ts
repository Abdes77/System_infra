// `finder.removals.list` and `finder.removals.add` (TLFCS21): who may call them, the row, the change and
// the staff audit row together or not at all, the same place twice, taking it back and out again, and
// that a place is gone for every reader from the commit on.
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { adminContract, contractToJson } from '@erp/api-contract-admin';
import { authDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error a tool in plain JavaScript, outside the types of this package
import { writeInventedCatalogue } from '../../../../tools/finder/invented/catalogue.mjs';
import { changesSomething, staffAudit } from '../../src/audit.ts';
import { addRemoval, noteFinderChange, undoFinderChange } from '../../src/finder/index.ts';
import { adminTestApp } from '../../src/testing.ts';
import {
  conflict,
  FORBIDDEN,
  invalid,
  type Person,
  person,
  type Scene,
  scene,
  UNAUTHENTICATED,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const LIST = 'finder.removals.list';
const ADD = 'finder.removals.add';
const CHANGES = 'finder.changes.list';
const UNDO = 'finder.changes.undo';
const REASON = 'The owner asked for it';
const PLACE = '0b1f6e52-93c4-4f0e-8a5d-2f1c7be9a001';
const OTHER = '0b1f6e52-93c4-4f0e-8a5d-2f1c7be9a002';

interface Added {
  id: string;
  change: string;
}
interface Listed {
  removals: Record<string, unknown>[];
  next: string | null;
}
async function answer<T>(who: Pick<Person, 'call'>, procedure: string, input: unknown): Promise<T> {
  const res = await who.call(procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}
const add = (who: Person, input: object) => answer<Added>(who, ADD, { reason: REASON, ...input });
const isOut = async (id = PLACE) => (await platformApi('client').finder_removed([id])).length > 0;

describe('who may call what', () => {
  it('the contract names advertising.read for the list and advertising.manage for the other', () => {
    const own = contractToJson(adminContract).procedures.filter((p) =>
      [LIST, ADD].includes(p.path),
    );
    expect(Object.fromEntries(own.map((p) => [p.path, p.meta]))).toEqual({
      [LIST]: { feature: 'admin.core', permission: 'advertising.read' },
      [ADD]: { feature: 'admin.core', permission: 'advertising.manage' },
    });
    expect([LIST, ADD].map(changesSomething)).toEqual([false, true]);
    expect(JSON.stringify(own.map((p) => [p.input, p.output]))).not.toMatch(/tenant/i);
  });

  it.each([
    ['owner', undefined, true, true],
    ['support', undefined, true, false],
    ['reads and manages', ['advertising.read', 'advertising.manage'], true, true],
    ['manages alone', ['advertising.manage'], false, true],
    ['reads alone', ['advertising.read'], true, false],
    ['usage alone', ['usage.read'], false, false],
    ['nothing', [], false, false],
  ] as const)('%s', async (role, permissions, lists, adds) => {
    await scene([], async (s) => {
      const who = person(role, permissions);
      const list = await who.call(LIST, {});
      if (lists) expect(list).toMatchObject({ status: 200, data: { removals: [], next: null } });
      else expect(list).toMatchObject(FORBIDDEN);
      const before = await s.image();
      const added = await who.call(ADD, { placeId: PLACE, reason: REASON });
      if (adds) expect(added.status).toBe(200);
      else {
        expect(added).toMatchObject(FORBIDDEN);
        expect(await s.image()).toBe(before);
      }
      expect(await isOut()).toBe(adds);
      expect((await who.audit()).map((r) => r.action)).toEqual(adds ? [ADD] : []);
    });
  });

  it('no session: 401 on both', async () => {
    const nobody = adminTestApp({ session: null });
    expect(await nobody.call(LIST, {})).toMatchObject(UNAUTHENTICATED);
    expect(await nobody.call(ADD, { placeId: PLACE, reason: REASON })).toMatchObject(
      UNAUTHENTICATED,
    );
  });

  it('support reads a removal among the changes, and cannot take it back', async () => {
    await scene([], async (s) => {
      const { change } = await add(person('owner'), { placeId: PLACE });
      const before = await s.image();
      const support = person('support');
      expect(await answer(support, CHANGES, { kind: 'removal' })).toMatchObject({
        changes: [{ id: change, canUndo: false }],
      });
      expect(await support.call(UNDO, { id: change, reason: REASON })).toMatchObject(FORBIDDEN);
      expect(await s.image()).toBe(before);
    });
  });
});

describe('finder.removals.add', () => {
  it('writes the row, the change and the audit row, with the ids and the reason and nothing else', async () => {
    await scene([], async (s) => {
      const owner = person('owner');
      const added = await add(owner, {
        placeId: ` ${PLACE} `,
        source: 'meta',
        recordId: '1001',
        reason: `  ${REASON} `,
      });
      const removal = {
        id: added.id,
        placeId: PLACE,
        source: 'meta',
        recordId: '1001',
        reason: REASON,
      };
      expect(await s.changes()).toEqual([
        {
          id: added.change,
          kind: 'removal',
          subject: added.id,
          before: null,
          after: removal,
          reason: REASON,
          by: owner.staffId,
          undo_of: null,
        },
      ]);
      expect(await answer(person('support'), LIST, {})).toEqual({
        removals: [{ ...removal, by: owner.staffId, at: expect.any(String), change: added.change }],
        next: null,
      });
      expect(await owner.audit()).toMatchObject([
        { action: ADD, target: `finder:removal:${added.id}` },
      ]);
    });
  });

  it('a removal by the record of a dataset alone is stored, and no place is gone for it', async () => {
    await scene([], async () => {
      await add(person('owner'), { source: 'meta', recordId: '1001' });
      const { removals } = await answer<Listed>(person('support'), LIST, {});
      expect(removals).toMatchObject([{ placeId: null, source: 'meta', recordId: '1001' }]);
      expect(await isOut('1001')).toBe(false);
    });
  });

  it('the same place or record twice: already_removed, no second row, no trace', async () => {
    await scene([], async (s) => {
      const owner = person('owner');
      await add(owner, { placeId: PLACE, source: 'meta', recordId: '1' });
      const before = await s.image();
      const late = person('owner');
      for (const input of [
        { placeId: PLACE },
        { source: 'meta', recordId: '1' },
        { placeId: PLACE, source: 'meta', recordId: '1' },
      ]) {
        expect(await late.call(ADD, { ...input, reason: REASON })).toMatchObject(
          conflict('already_removed'),
        );
      }
      // The other place is still seen by every tenant: "already removed" would not be true.
      for (const input of [
        { placeId: OTHER, source: 'meta', recordId: '1' },
        { placeId: PLACE, source: 'meta', recordId: '2' },
      ]) {
        expect(await late.call(ADD, { ...input, reason: REASON })).toMatchObject(
          conflict('cannot_join'),
        );
      }
      expect(await s.image()).toBe(before);
      expect(await late.audit()).toEqual([]);
    });
  });

  it('ten at once for one place: one row, nine hear already_removed', async () => {
    await scene([], async (s) => {
      const owner = person('owner');
      const answers = await Promise.all(
        Array.from({ length: 10 }, () => owner.call(ADD, { placeId: PLACE, reason: REASON })),
      );
      expect(answers.map(({ status }) => status).sort()).toEqual([200, ...Array(9).fill(409)]);
      expect(await s.changes()).toHaveLength(1);
      expect(await owner.audit()).toHaveLength(1);
    });
  });

  it('refuses what names no business, a name or an address in the place of an id, and a poor reason', async () => {
    await scene([], async (s) => {
      const before = await s.image();
      const owner = person('owner');
      const cases: [object, object][] = [
        [{}, invalid('placeId', 'required')],
        [{ placeId: '  ' }, invalid('placeId', 'required')],
        [{ source: 'meta' }, invalid('recordId', 'required')],
        [{ placeId: PLACE, source: 'meta' }, invalid('recordId', 'required')],
        [{ recordId: '1' }, invalid('source', 'required')],
        [{ placeId: 'Kalles Bar' }, invalid('placeId', 'invalid_id')],
        [{ placeId: PLACE.toUpperCase() }, invalid('placeId', 'invalid_id')],
        [{ placeId: PLACE.replaceAll('-', '') }, invalid('placeId', 'invalid_id')],
        [{ placeId: PLACE.slice(1) }, invalid('placeId', 'invalid_id')],
        [{ placeId: `${PLACE}0` }, invalid('placeId', 'invalid_id')],
        [{ placeId: `{${PLACE}}` }, invalid('placeId', 'invalid_id')],
        [{ placeId: 'a\u0000b' }, invalid('placeId', 'invalid_id')],
        [{ placeId: 'a\ud800b' }, invalid('placeId', 'invalid_id')],
        // Copied along with the id and seen by nobody: it would be stored and hide nothing.
        [{ placeId: `${PLACE}\u200b` }, invalid('placeId', 'invalid_id')],
        [{ source: 'meta\u200b', recordId: '1' }, invalid('source', 'invalid_id')],
        [{ source: 'meta', recordId: '\u20601' }, invalid('recordId', 'invalid_id')],
        [{ source: 'me\nta', recordId: '1' }, invalid('source', 'invalid_id')],
        [{ source: 'meta', recordId: 'Storgatan 1' }, invalid('recordId', 'invalid_id')],
        [{ placeId: 'x'.repeat(201) }, invalid('placeId', 'invalid_id')],
        [{ source: 'x'.repeat(101), recordId: '1' }, invalid('source', 'too_long')],
        [{ source: 'meta', recordId: 'x'.repeat(501) }, invalid('recordId', 'too_long')],
        ...[
          { country: 'se', latitude: 59, longitude: 18 },
          { country: '../', latitude: 59, longitude: 18 },
          { country: 'SE', latitude: 90.1, longitude: 18 },
          { country: 'SE', latitude: 59, longitude: -180.1 },
        ].map((position): [object, object] => [
          { placeId: PLACE, position },
          invalid('position', 'invalid_position'),
        ]),
        [{ placeId: PLACE, reason: ' ' }, invalid('reason', 'required')],
        [{ placeId: PLACE, reason: ' ab ' }, invalid('reason', 'too_short')],
        [{ placeId: PLACE, reason: 'x'.repeat(501) }, invalid('reason', 'too_long')],
      ];
      for (const [input, refusal] of cases) {
        expect(
          await owner.call(ADD, { reason: REASON, ...input }),
          JSON.stringify(input).slice(0, 60),
        ).toMatchObject(refusal);
      }
      expect(await s.image()).toBe(before);
      expect(await owner.audit()).toEqual([]);
      // The longest of each, in characters of two units.
      const long = (n: number) => '\u{1F30D}'.repeat(n);
      await add(owner, {
        placeId: PLACE,
        source: long(100),
        recordId: long(500),
        reason: long(500),
      });
    });
  });

  it.each([
    ['by its record', { source: 'meta', recordId: '1001' }],
    ['by its place id', { placeId: PLACE }],
  ])(
    'a business on the list %s alone is completed: the place is gone, with a change and an audit row; undone, the row is as it was',
    async (_what, first) => {
      await scene([], async (s) => {
        const whole = { placeId: PLACE, source: 'meta', recordId: '1001' };
        const rows = async () =>
          (await s.c.query('select to_jsonb(r) as row from platform.finder_removals r')).map(
            ({ row }) => row,
          );
        const owner = person('owner');
        const put = await add(owner, first);
        const before = await rows();
        const late = person('owner');
        const joined = await answer<Added>(late, ADD, { ...whole, reason: 'Now with its id' });
        expect(joined.id).toBe(put.id);
        expect(await isOut()).toBe(true);
        expect(await rows()).toEqual([
          { ...(before[0] as object), place_id: PLACE, source: 'meta', record_id: '1001' },
        ]);
        const none = { placeId: null, source: null, recordId: null };
        const was = { id: put.id, ...none, ...first, reason: REASON };
        const is = { id: put.id, ...whole, reason: REASON };
        expect((await s.changes()).at(-1)).toMatchObject({
          id: joined.change,
          subject: put.id,
          before: was,
          after: is,
          reason: 'Now with its id',
          by: late.staffId,
        });
        expect(await late.audit()).toMatchObject([
          { action: ADD, target: `finder:removal:${put.id}` },
        ]);

        // The list names the change that can be undone: the completion, then the first one.
        const listed = async () => (await answer<Listed>(owner, LIST, {})).removals[0]?.change;
        expect(await listed()).toBe(joined.change);
        const take = (id: string) => owner.call(UNDO, { id, reason: 'A mistake' });
        // The first change left another value than the one there is now.
        expect(await take(put.change)).toMatchObject(conflict('changed_since'));
        const back = await take(joined.change);
        expect(back.status).toBe(200);
        expect(await rows()).toEqual(before);
        expect(await isOut()).toBe('placeId' in first);
        expect(await listed()).toBe(put.change);
        // The undo of the undo completes it again, and undone once more all of it can go.
        const again = await take((back.data as { id: string }).id);
        expect(again.status).toBe(200);
        expect(await isOut()).toBe(true);
        expect(await listed()).toBe((again.data as { id: string }).id);
        expect((await take((again.data as { id: string }).id)).status).toBe(200);
        expect(await listed()).toBe(put.change);
        expect((await take(put.change)).status).toBe(200);
        expect(await rows()).toEqual([]);
      });
    },
  );

  it('place id and record in two rows: cannot_join, and nothing is written', async () => {
    await scene([], async (s) => {
      const owner = person('owner');
      await add(owner, { placeId: PLACE });
      await add(owner, { source: 'meta', recordId: '1' });
      const before = await s.image();
      const input = { placeId: PLACE, source: 'meta', recordId: '1', reason: REASON };
      expect(await owner.call(ADD, input)).toMatchObject(conflict('cannot_join'));
      expect(await s.image()).toBe(before);
    });
  });

  it('a failure of the audit row leaves neither the row nor the change', async () => {
    await scene([], async (s) => {
      const before = await s.image();
      const app = adminTestApp({
        session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
        audit: async (entry, conn) => {
          await staffAudit(entry, conn);
          throw new Error('the connection is gone');
        },
        reportError: () => {},
      });
      expect((await app.call(ADD, { placeId: PLACE, reason: REASON })).status).toBe(500);
      expect(await s.image()).toBe(before);
    });
  });
});

describe('inUse: whether the release in use has the place', () => {
  it('true and false with its position, null without one or when nobody can look; the position is not kept', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'erp-finder-in-use-'));
    vi.stubEnv('FILES_DIR', dir);
    try {
      const { release } = writeInventedCatalogue(dir, { places: 300 });
      const folder = join(dir, 'p/finder/places', release, 'SE');
      const countries = {
        SE: {
          places: 0,
          index: createHash('sha256')
            .update(readFileSync(join(folder, 'index.json.gz')))
            .digest('hex'),
        },
      };
      const square = readdirSync(folder).find((name) => /^\d/.test(name)) as string;
      const file = JSON.parse(gunzipSync(readFileSync(join(folder, square))).toString('utf8'));
      const [place, second] = file.places as { id: string; lat: number; lng: number }[];
      if (!place || !second) throw new Error('two places are needed');
      const position = { country: 'SE', latitude: place.lat, longitude: place.lng };
      await scene([{ release, state: 'active', countries }], async (s) => {
        const owner = person('owner');
        const inUse = async (input: object) =>
          (await answer<{ inUse: unknown }>(owner, ADD, { reason: REASON, ...input })).inUse;
        expect(await inUse({ placeId: place.id, position })).toBe(true);
        // An id nobody has; it is on the list all the same.
        expect(await inUse({ placeId: OTHER, position })).toBe(false);
        expect(await isOut(OTHER)).toBe(true);
        expect(await inUse({ placeId: second.id })).toBe(null);
        expect(await inUse({ source: 'meta', recordId: '1', position })).toBe(null);
        const id = (n: number) => `${OTHER.slice(0, -1)}${n}`;
        // Not in the release; the file of the square is gone; no release.
        expect(await inUse({ placeId: id(3), position: { ...position, country: 'FI' } })).toBe(
          null,
        );
        await s.c.query(`update platform.finder_catalogues set state = 'old'`);
        expect(await inUse({ placeId: id(4), position })).toBe(null);
        await s.c.query(
          `update platform.finder_catalogues set state = 'active', countries = '{"SE": {}}'`,
        );
        expect(await inUse({ placeId: id(5), position })).toBe(null);
        const kept = JSON.stringify([await owner.audit(), await s.image()]);
        expect(kept).toContain(place.id);
        expect(kept).not.toContain(String(place.lat));
        expect(kept).not.toContain('latitude');
      });
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('taking it back', () => {
  const undo = (who: Person, id: string) => who.call(UNDO, { id, reason: 'A mistake' });

  it('the undo takes the row away, once; the undo of the undo puts it on the list with its id and reason', async () => {
    await scene([], async (s) => {
      const owner = person('owner');
      const { id, change } = await add(owner, { placeId: PLACE });
      expect(await isOut()).toBe(true);
      const back = await answer<{ id: string }>(owner, UNDO, { id: change, reason: 'A mistake' });
      expect(await isOut()).toBe(false);
      expect(await answer(owner, LIST, {})).toEqual({ removals: [], next: null });
      const after = await s.image();
      expect(await undo(owner, change)).toMatchObject(conflict('already_undone'));
      expect(await s.image()).toBe(after);

      const again = await answer<{ id: string }>(owner, UNDO, {
        id: back.id,
        reason: 'It was not',
      });
      expect(await isOut()).toBe(true);
      const { removals } = await answer<Listed>(owner, LIST, {});
      // What takes it back now is the last change, not the first.
      expect(removals).toMatchObject([{ id, reason: REASON, change: again.id }]);
      expect((await undo(owner, again.id)).status).toBe(200);
      expect(await isOut()).toBe(false);
      expect((await s.changes()).map((r) => [r.subject, r.undo_of])).toEqual([
        [id, null],
        [id, change],
        [id, back.id],
        [id, again.id],
      ]);
    });
  });

  it('changed_since: the place was put on the list anew in the meantime, or the row is gone', async () => {
    await scene([], async (s) => {
      const owner = person('owner');
      const { change } = await add(owner, { placeId: PLACE });
      const back = await answer<{ id: string }>(owner, UNDO, { id: change, reason: 'A mistake' });
      const second = await add(owner, { placeId: PLACE });
      let before = await s.image();
      expect(await undo(owner, back.id)).toMatchObject(conflict('changed_since'));
      expect(await s.image()).toBe(before);
      await s.c.query('delete from platform.finder_removals');
      before = await s.image();
      expect(await undo(owner, second.change)).toMatchObject(conflict('changed_since'));
      expect(await s.image()).toBe(before);
    });
  });

  it.each([
    ['by its place id: that row is not completed', { placeId: PLACE }],
    [
      'with another record: the two cannot be one',
      { placeId: PLACE, source: 'meta', recordId: '2' },
    ],
  ])('changed_since: the business is on the list again %s', async (_what, meanwhile) => {
    await scene([], async (s) => {
      const owner = person('owner');
      const whole = { placeId: PLACE, source: 'meta', recordId: '1' };
      const { change } = await add(owner, whole);
      const back = await answer<{ id: string }>(owner, UNDO, { id: change, reason: 'A mistake' });
      await add(owner, meanwhile);
      const before = await s.image();
      expect(await undo(owner, back.id)).toMatchObject(conflict('changed_since'));
      expect(await s.image()).toBe(before);
    });
  });

  it('two at once: whoever comes second waits, and then hears of the row as it is by then', async () => {
    await scene([], async () => {
      const owner = person('owner');
      const whole = { placeId: PLACE, source: 'meta', recordId: '1' };
      /** `second` begins while the add of `given` is open, and is told once that is committed. */
      const during = <T>(given: object, second: () => Promise<T>): Promise<T> =>
        withConn('admin', 'platform', async (other) => {
          const [me] = await other.query<{ pid: number }>('select pg_backend_pid() as pid');
          await other.query('begin');
          const place = { placeId: null, source: null, recordId: null, ...given };
          await addRemoval(other, { ...place, reason: REASON, by: newId() });
          const late = second();
          try {
            await pollUntil(async () => {
              const [row] = await authDb('admin').query<{ waits: boolean }>(
                `select exists (select from pg_stat_activity a
                                 where $1::int = any (pg_blocking_pids(a.pid))) as waits`,
                [me?.pid],
              );
              return row?.waits;
            });
          } finally {
            await other.query('commit');
          }
          return late;
        });

      // The record alone, and at the same time all three: the second completes the row of the first.
      const joined = await during({ source: 'meta', recordId: '1' }, () => add(owner, whole));
      expect(await isOut()).toBe(true);
      const listed = async () => (await answer<Listed>(owner, LIST, {})).removals;
      expect(await listed()).toMatchObject([{ id: joined.id, ...whole, change: joined.change }]);

      // The place id alone is taken back while another call completes the row: it stays complete.
      await undo(owner, joined.change);
      const [half] = await listed();
      expect(await during(whole, () => undo(owner, String(half?.change)))).toMatchObject(
        conflict('changed_since'),
      );
      expect(await listed()).toMatchObject([{ id: joined.id, ...whole }]);
    });
  });

  it('not_undoable: a value that is no removal', async () => {
    await scene([], async (s: Scene) => {
      const id = newId();
      const good = { id, placeId: PLACE, source: null, recordId: null, reason: REASON };
      for (const [before, after] of [
        [null, null],
        [good, good],
        [null, { ...good, id: newId() }],
        [null, { ...good, placeId: 1 }],
        [null, 'x'],
        [{ ...good, reason: null }, null],
      ]) {
        const change = await noteFinderChange(authDb('admin'), {
          kind: 'removal',
          subject: id,
          before,
          after,
          reason: REASON,
          by: newId(),
        });
        const image = await s.image();
        expect(
          await undoFinderChange(change, {
            by: newId(),
            reason: REASON,
            permissions: ['advertising.manage'],
          }),
        ).toEqual({ ok: false, because: 'not_undoable' });
        expect(await s.image()).toBe(image);
      }
    });
  });
});

describe('finder.removals.list', () => {
  it('newest first, 50 a page; a row that leaves the list between two pages moves nothing', async () => {
    await scene([], async (s) => {
      // Two rows share each microsecond: the id decides.
      await s.c.query(
        `insert into platform.finder_removals (id, place_id, reason, by, at)
         select gen_random_uuid(), 'p' || i, 'Step ' || i, gen_random_uuid(),
                '2026-11-01T00:00:00.123456Z'::timestamptz + (i / 2) * interval '1 microsecond'
           from generate_series(1, 103) i`,
      );
      const wanted = (
        await s.c.query('select place_id from platform.finder_removals order by at desc, id desc')
      ).map((r) => r.place_id);
      const support = person('support');
      const first = await answer<Listed>(support, LIST, {});
      expect(first.removals).toHaveLength(50);
      const last = first.removals.at(-1);
      // Written past the functions, so no change names it.
      expect(last?.change).toBe(null);
      await s.c.query('delete from platform.finder_removals where id = $1::uuid', [last?.id]);
      const second = await answer<Listed>(support, LIST, { cursor: first.next });
      const third = await answer<Listed>(support, LIST, { cursor: second.next });
      expect(third.next).toBe(null);
      expect(
        [first, second, third].flatMap(({ removals }) => removals.map((r) => r.placeId)),
      ).toEqual(wanted);
    });
  });

  it('a malformed cursor is VALIDATION', async () => {
    const support = person('support');
    for (const cursor of [
      '',
      'x',
      newId(),
      `1_${newId()}'`,
      `-1_${newId()}`,
      `${'9'.repeat(17)}_x`,
    ])
      expect(await support.call(LIST, { cursor }), cursor).toMatchObject(
        invalid('cursor', 'invalid_cursor'),
      );
  });
});
