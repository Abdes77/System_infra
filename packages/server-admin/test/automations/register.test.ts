// The versions of the code become rows, and the pointer follows the code (TSI1S05,
// docs/design/part-44.md section 5.8). The clock is the test's; a "build" is a definition, and a
// tick of a build is what one process with that code does every 30 seconds.
import type { AutomationDef, Content } from '@erp/automations';
import { authDb } from '@erp/db';
import { baseSha256 } from '@erp/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerBases } from '../../src/automations/register.ts';
import { insertVersion, lockAutomation, movePointer } from '../../src/automations/store.ts';
import {
  at,
  atOnce,
  auditOf,
  build,
  eventsOf,
  FIVE,
  newKey,
  put,
  query,
  rowOf,
  setState,
  textInUse,
  tick,
  ticks,
  versionOf,
  versionsOf,
  write,
} from './support.ts';

// `registerBases` never throws for one definition: what it logs is the only sign, so a case that
// expects no fault fails on a line.
let logged: string[] = [];
beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    logged.push(args.join(' '));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  expect(logged).toEqual([]);
});

/** A key whose first build `A` is in use as version 1. */
async function started(text = 'A') {
  const key = newKey();
  const a = build(key, text);
  await tick(a, 0);
  return { key, a };
}

describe('the first base', () => {
  it('is version 1 and in use at once, with an event and an audit row', async () => {
    const key = newKey();
    const a = build(key, 'A');
    expect(await tick(a, 0)).toEqual({ added: 1, moved: 0 });
    expect(await rowOf(key)).toMatchObject({
      in_use: 1,
      previous: null,
      base: 1,
      rev: 1,
      base_seen: baseSha256({ format: a.format, content: a.base }),
      base_seen_since: at(0),
    });
    expect(await versionsOf(key)).toMatchObject([
      { number: 1, parent: null, origin: 'code', format: 1, state: 'in_use', set_aside: false },
    ]);
    expect((await versionOf(key, 1)).last_in_use_at).toBeInstanceOf(Date);
    expect(await eventsOf(key)).toEqual(['registered 1<-null']);
    expect(await auditOf(key)).toMatchObject([
      {
        staff_id: null,
        action: 'automations.code_moved',
        detail: { source: 'auto', event: 'registered', from: null, to: 1 },
      },
    ]);
  });

  it('is written once however often it is seen', async () => {
    const { key, a } = await started();
    await ticks(a, 30, 2 * FIVE);
    expect(await versionsOf(key)).toHaveLength(1);
    expect(await rowOf(key)).toMatchObject({ rev: 1, base_seen_since: at(0) });
    expect(await eventsOf(key)).toHaveLength(1);
  });
});

describe('a new base', () => {
  it('comes into use after five minutes when the version in use is the code’s', async () => {
    const { key } = await started();
    const b = build(key, 'B');
    expect(await tick(b, 1000)).toEqual({ added: 1, moved: 0 });
    expect(await versionOf(key, 2)).toMatchObject({ parent: 1, origin: 'code', state: 'ready' });
    expect(await tick(b, 1000 + FIVE - 1)).toEqual({ added: 0, moved: 0 });
    expect(await rowOf(key)).toMatchObject({ in_use: 1, base: 1, rev: 1 });
    expect(await tick(b, 1000 + FIVE)).toEqual({ added: 0, moved: 1 });
    expect(await rowOf(key)).toMatchObject({ in_use: 2, previous: 1, base: 2, rev: 2 });
    expect(await versionsOf(key)).toMatchObject([
      { state: 'kept', set_aside: false },
      { state: 'in_use', set_aside: false },
    ]);
    expect(await eventsOf(key)).toEqual(['registered 1<-null', 'code_ready 2', 'code_moved 2<-1']);
    expect((await auditOf(key))[1]).toMatchObject({
      staff_id: null,
      detail: { source: 'auto', event: 'code_moved', from: 1, to: 2 },
    });
  });

  it.each(['staff', 'improver'] as const)(
    'stays ready when the version in use is of %s',
    async (origin) => {
      const { key } = await started();
      await write(key, { prompt: 'better' }, { origin });
      await put(key, 2);
      const b = build(key, 'B');
      await ticks(b, 1000, 1000 + 2 * FIVE);
      expect(await rowOf(key)).toMatchObject({ in_use: 2, previous: 1, base: 3, rev: 2 });
      expect(await versionOf(key, 3)).toMatchObject({ state: 'ready', origin: 'code', parent: 2 });
      expect(await eventsOf(key)).toEqual(['registered 1<-null', 'code_ready 3']);
      expect(await auditOf(key)).toHaveLength(1);
    },
  );

  it('follows the code also while the automation is frozen', async () => {
    const { key } = await started();
    await query(
      `insert into platform.automation_switches (scope, key, tenant_id, "freeze")
       values ('automation', $1, '00000000-0000-0000-0000-000000000000', true)`,
      [key],
    );
    await ticks(build(key, 'B'), 1000, 1000 + FIVE);
    expect(await textInUse(key)).toBe('B');
  });
});

describe('two builds at once', () => {
  /** Ticks of two builds in turns, 30 seconds apart; answers the texts in use after each. */
  async function alternate(first: AutomationDef, second: AutomationDef, from: number, to: number) {
    const seen = new Set<unknown>();
    for (let s = from, i = 0; s <= to; s += 30, i += 1) {
      await tick(i % 2 === 0 ? first : second, s);
      seen.add(await textInUse(first.key));
    }
    return [...seen];
  }

  it('forward, back and forward again: no move while both live, then one move within five minutes', async () => {
    const { key, a } = await started();
    const b = build(key, 'B');
    let now = 1000;
    let rev = 1;
    for (const [ends, stays] of [
      [a, b],
      [b, a],
      [a, b],
    ] as const) {
      expect(await alternate(ends, stays, now, now + 1200)).toEqual([ends.base.prompt]);
      // An even number of steps: the build that ends has the last tick.
      const ended = now + 1200;
      expect((await rowOf(key)).rev).toBe(rev);
      const seen: unknown[] = [];
      for (let s = ended + 30; s <= ended + 1200; s += 30) {
        await tick(stays, s);
        seen.push(await textInUse(key));
      }
      // At most five minutes and one tick later, and never back.
      const first = seen.indexOf(stays.base.prompt);
      expect((first + 1) * 30).toBeLessThanOrEqual(FIVE + 30);
      expect(seen.slice(first).every((text) => text === stays.base.prompt)).toBe(true);
      rev += 1;
      expect((await rowOf(key)).rev).toBe(rev);
      now = ended + 1230;
    }
    expect(await versionsOf(key)).toHaveLength(2);
    expect((await eventsOf(key)).slice(2)).toEqual([
      'code_moved 2<-1',
      'code_moved 1<-2',
      'code_moved 2<-1',
    ]);
  });

  it('any order of ticks: the pointer moves only to a base that every tick of five minutes saw', async () => {
    // Chance with a fixed seed (the constants of `minstd_rand`).
    let state = 44105;
    const upTo = (n: number): number => {
      state = (state * 48_271) % 2_147_483_647;
      return state % n;
    };
    const waits = [1, 30, 30, 60, 299, 300, 3600];
    let moves = 0;
    for (let run = 0; run < 25; run += 1) {
      const { key, a } = await started();
      const builds = [a, build(key, 'B')];
      let now = 0;
      let mostly = 0;
      let seen = { text: 'A', since: 0 };
      let expected = 'A';
      const said: string[] = [];
      for (let step = 0; step < 20; step += 1) {
        now += waits[upTo(waits.length)] ?? 30;
        if (upTo(5) === 0) mostly = 1 - mostly;
        const def = builds[upTo(6) === 0 ? 1 - mostly : mostly] ?? a;
        const text = String(def.base.prompt);
        said.push(`${now} ${text}`);
        if (seen.text !== text) seen = { text, since: now };
        if (now - seen.since >= FIVE && expected !== text) {
          expected = text;
          moves += 1;
        }
        await tick(def, now);
        expect(await textInUse(key), said.join(', ')).toBe(expected);
      }
    }
    expect(moves).toBeGreaterThan(20);
  });

  it('a build that ticks once an hour neither moves the pointer nor stops it for longer', async () => {
    const { key, a } = await started();
    const b = build(key, 'B');
    await ticks(b, 1000, 1000 + FIVE);
    const { rev } = await rowOf(key);
    for (let hour = 1; hour <= 5; hour += 1) {
      await tick(a, hour * 3600);
      await ticks(b, hour * 3600 + 10, hour * 3600 + 10 + FIVE);
      expect(await rowOf(key)).toMatchObject({ in_use: 2, rev });
    }
  });

  it('a tick that comes late does not make its base look older than the last change', async () => {
    const { key, a } = await started();
    const b = build(key, 'B');
    await tick(b, 1000);
    await tick(a, 1300);
    // Begun at 1001 and held up until now; the next tick of its build comes soon after.
    await tick(b, 1001);
    expect((await rowOf(key)).base_seen_since).toEqual(at(1300));
    await tick(b, 1310);
    expect(await textInUse(key)).toBe('A');
  });

  it('a clock that stands still moves nothing, and one that ran ahead holds nothing up for good', async () => {
    const { key } = await started();
    const b = build(key, 'B');
    for (let i = 0; i < 12; i += 1) await tick(b, 1000);
    expect(await textInUse(key)).toBe('A');
    const c = build(key, 'C');
    await tick(c, 10 * 365 * 86_400);
    await ticks(b, 1030, 1060 + FIVE);
    expect(await textInUse(key)).toBe('B');
  });
});

describe('many processes at once', () => {
  it('20 with a first base write one version and one event', async () => {
    const key = newKey();
    const done = await atOnce(20, (db) => tick(build(key, 'A'), 0, db));
    expect(done.reduce((n, d) => n + d.added, 0)).toBe(1);
    expect(await rowOf(key)).toMatchObject({ in_use: 1, rev: 1 });
    expect(await versionsOf(key)).toHaveLength(1);
    expect(await eventsOf(key)).toEqual(['registered 1<-null']);
  });

  it('20 with the same new base write one version and move at most once', async () => {
    const { key } = await started();
    const b = build(key, 'B');
    const written = await atOnce(20, (db) => tick(b, 1000, db));
    expect(written.reduce((n, d) => n + d.added, 0)).toBe(1);
    expect(await rowOf(key)).toMatchObject({ in_use: 1, rev: 1 });
    const moved = await atOnce(20, (db) => tick(b, 1000 + FIVE, db));
    expect(moved.reduce((n, d) => n + d.moved, 0)).toBe(1);
    expect(await rowOf(key)).toMatchObject({ in_use: 2, previous: 1, rev: 2 });
    expect(await versionsOf(key)).toHaveLength(2);
    expect(await eventsOf(key)).toEqual(['registered 1<-null', 'code_ready 2', 'code_moved 2<-1']);
    expect(await auditOf(key)).toHaveLength(2);
  });

  it('20 versions written without the lock get 20 numbers, and one content one row', async () => {
    const { key } = await started();
    const added = await atOnce(20, (db, i) =>
      db.transaction((tx) =>
        insertVersion(tx, {
          key,
          parent: 1,
          origin: 'staff',
          format: 1,
          content: { prompt: `text ${i % 10}` },
          state: 'written',
          createdBy: null,
        }),
      ),
    );
    expect(added.filter((v) => !v.existed)).toHaveLength(10);
    expect(new Set(added.map((v) => v.number)).size).toBe(10);
    expect((await versionsOf(key)).map((v) => v.number)).toEqual(
      Array.from({ length: 11 }, (_, i) => i + 1),
    );
  });

  it('of 20 moves with one `rev` one wins', async () => {
    const { key } = await started();
    await write(key, { prompt: 'S' });
    const moves = await atOnce(20, (db) =>
      db.transaction((tx) => movePointer(tx, { key, rev: 1, to: 2, byStaff: true })),
    );
    expect(moves.filter((m) => m !== null)).toEqual([{ from: 1, to: 2, rev: 2 }]);
  });
});

describe('the store', () => {
  it('writes nothing for an old `rev` or the version in use, and refuses an unknown version', async () => {
    const { key } = await started();
    await write(key, { prompt: 'S' });
    const before = [await rowOf(key), await versionsOf(key)];
    const move = (rev: number, to: number) =>
      authDb('admin').transaction((tx) => movePointer(tx, { key, rev, to, byStaff: true }));
    expect(await move(0, 2)).toBeNull();
    expect(await move(1, 1)).toBeNull();
    await expect(move(1, 9)).rejects.toThrow('does not exist');
    expect([await rowOf(key), await versionsOf(key)]).toEqual(before);
    expect(await authDb('admin').transaction((tx) => lockAutomation(tx, newKey()))).toBeNull();
  });

  it('sets the code’s version aside only for staff, and clears the mark when it comes back', async () => {
    const { key } = await started();
    await write(key, { prompt: 'S' });
    await write(key, { prompt: 'T' });
    await put(key, 2, false);
    expect(await versionOf(key, 1)).toMatchObject({ state: 'kept', set_aside: false });
    await put(key, 1, false);
    await put(key, 2);
    expect(await versionOf(key, 1)).toMatchObject({ state: 'kept', set_aside: true });
    // A version staff wrote is not the code's.
    await put(key, 3);
    expect(await versionOf(key, 2)).toMatchObject({ state: 'kept', set_aside: false });
    await put(key, 1);
    expect(await versionOf(key, 1)).toMatchObject({ state: 'in_use', set_aside: false });
  });

  it('leaves a returned version returned', async () => {
    const { key } = await started();
    await write(key, { prompt: 'S' });
    await setState(key, 1, 'returned');
    await put(key, 2, false);
    expect((await versionOf(key, 1)).state).toBe('returned');
  });
});

describe('what a move does and does not touch', () => {
  it('`burst_put_in_use` follows when it named the version that is left, and stays otherwise', async () => {
    const burst = (key: string, number: number) =>
      query('update platform.automations set burst_put_in_use = $2 where key = $1', [key, number]);
    const { key } = await started();
    await burst(key, 1);
    await ticks(build(key, 'B'), 1000, 1000 + FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 2, burst_put_in_use: 2 });
    await burst(key, 1);
    await ticks(build(key, 'C'), 2000, 2000 + FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 3, burst_put_in_use: 1 });
  });

  it.each(['returned', 'refused', 'set aside'])(
    'a base that is %s never comes into use',
    async (how) => {
      const { key } = await started();
      const b = build(key, 'B');
      await tick(b, 1000);
      if (how === 'set aside') {
        await query(
          'update platform.automation_versions set set_aside = true where key = $1 and number = 2',
          [key],
        );
      } else await setState(key, 2, how);
      await ticks(b, 1030, 1000 + 3 * FIVE);
      expect(await rowOf(key)).toMatchObject({ in_use: 1, rev: 1, base: 2 });
      expect(await eventsOf(key)).toHaveLength(2);
    },
  );
});

describe('a text that staff wrote first', () => {
  /** Staff wrote S; then a deployment brought S as its base and the pointer followed. */
  async function adopted() {
    const { key } = await started();
    await write(key, { prompt: 'S' });
    const s = build(key, 'S');
    await ticks(s, 1000, 1000 + FIVE);
    return { key, s };
  }

  it('is one row, and the pointer follows it and the code after it', async () => {
    const { key } = await adopted();
    expect(await versionsOf(key)).toHaveLength(2);
    expect(await versionOf(key, 2)).toMatchObject({ origin: 'staff', state: 'in_use' });
    expect(await rowOf(key)).toMatchObject({ in_use: 2, base: 2, rev: 2 });
    await ticks(build(key, 'B'), 2000, 2000 + FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 3, base: 3, rev: 3 });
  });

  it('is set aside when staff put an older version of the code back, and stays out for 10 ticks', async () => {
    const { key, s } = await adopted();
    await put(key, 1);
    expect(await versionOf(key, 2)).toMatchObject({ state: 'kept', set_aside: true });
    const state = await query<{ bases: string[]; sha256: string }>(
      `select platform_api.automation_state($1, '00000000-0000-0000-0000-000000000000')
                -> 'returnedBases' as bases,
              (select sha256 from platform.automation_versions where key = $1 and number = 2)`,
      [key],
    );
    expect(state[0]?.bases).toEqual([state[0]?.sha256]);
    for (let i = 1; i <= 10; i += 1) await tick(s, 2000 + i * 120);
    expect(await rowOf(key)).toMatchObject({ in_use: 1, rev: 3 });
  });

  it('is set aside also when a tick of another build came last', async () => {
    const { key } = await adopted();
    await tick(build(key, 'A'), 1400);
    await put(key, 1);
    expect((await versionOf(key, 2)).set_aside).toBe(true);
  });

  it('is set aside also when staff act before the five minutes are over', async () => {
    const { key } = await started();
    await write(key, { prompt: 'S' });
    await put(key, 2);
    const s = build(key, 'S');
    await tick(s, 1000);
    expect((await rowOf(key)).base).toBe(1);
    await put(key, 1);
    await ticks(s, 1030, 1000 + 2 * FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 1, rev: 3 });
    expect((await versionOf(key, 2)).set_aside).toBe(true);
  });
});

describe('staff between two ticks', () => {
  it('put back an older version of the code: the base stays out, the next deployment comes', async () => {
    const { key } = await started();
    const b = build(key, 'B');
    await ticks(b, 1000, 1000 + FIVE);
    await put(key, 1);
    await ticks(b, 1330, 1330 + 2 * FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 1, rev: 3 });
    await ticks(build(key, 'C'), 3000, 3000 + FIVE);
    expect(await textInUse(key)).toBe('C');
  });

  it('put a text of their own in use while a new base waits: it stays', async () => {
    const { key } = await started();
    await write(key, { prompt: 'S' });
    const b = build(key, 'B');
    await tick(b, 1000);
    await put(key, 2);
    await ticks(b, 1030, 1000 + 2 * FIVE);
    expect(await textInUse(key)).toBe('S');
  });
});

describe('another format', () => {
  const carry = (content: Content): Content => ({ ...content, tone: 'formal' });

  /** Version 1 from code, 2 and 3 of staff; 3 in use, 2 before it. */
  async function improved() {
    const { key, a } = await started();
    await write(key, { prompt: 'S' });
    await write(key, { prompt: 'T' }, { origin: 'improver', parent: 2 });
    await put(key, 2);
    await put(key, 3);
    return { key, a };
  }

  it('`upgrade` carries the version in use and the one before it over', async () => {
    const { key } = await improved();
    const upgrade = vi.fn(carry);
    const b = build(key, 'B', { format: 2, upgrade });
    await tick(b, 1000);
    await tick(b, 1000 + FIVE - 1);
    expect(upgrade).not.toHaveBeenCalled();
    expect((await rowOf(key)).in_use).toBe(3);
    await tick(b, 1000 + FIVE);
    expect(upgrade.mock.calls).toEqual([
      [{ prompt: 'T' }, 1],
      [{ prompt: 'S' }, 1],
    ]);
    expect(await rowOf(key)).toMatchObject({ in_use: 5, previous: 6, base: 4, rev: 4 });
    expect(await versionsOf(key)).toMatchObject([
      { number: 1, set_aside: true },
      { number: 2, state: 'kept' },
      { number: 3, state: 'kept', set_aside: false },
      { number: 4, state: 'ready', origin: 'code', format: 2 },
      {
        number: 5,
        parent: 3,
        origin: 'improver',
        format: 2,
        state: 'in_use',
        content: { prompt: 'T', tone: 'formal' },
      },
      {
        number: 6,
        parent: 2,
        origin: 'staff',
        format: 2,
        state: 'kept',
        content: { prompt: 'S', tone: 'formal' },
      },
    ]);
    expect((await eventsOf(key)).slice(1)).toEqual(['code_ready 4', 'upgraded 5<-3']);
    await ticks(b, 2000, 2000 + FIVE);
    expect((await rowOf(key)).rev).toBe(4);
  });

  it.each<[string, AutomationDef['upgrade'], string]>([
    ['without `upgrade`', undefined, 'no_upgrade'],
    ['with one that answers null', () => null, 'no_upgrade'],
    ['with one whose content is refused', (c) => ({ ...c, tone: 'rude' }), 'content_refused'],
    [
      'with one that throws',
      () => {
        throw new Error('T');
      },
      'upgrade_threw',
    ],
  ])('%s the base comes into use', async (_, upgrade, code) => {
    const { key } = await improved();
    await ticks(build(key, 'B', { format: 2, upgrade }), 1000, 1000 + 2 * FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 4, previous: 3, base: 4, rev: 4 });
    expect((await versionOf(key, 3)).state).toBe('kept');
    expect((await eventsOf(key)).slice(1)).toEqual(['code_ready 4', `upgrade_failed 4<-3 ${code}`]);
  });

  it('does not carry over what was returned', async () => {
    const { key } = await improved();
    await setState(key, 2, 'returned');
    await ticks(build(key, 'B', { format: 2, upgrade: carry }), 1000, 1000 + FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 5, previous: 3 });
    expect(await versionsOf(key)).toHaveLength(5);
  });

  it('the same content under a higher format is another base with five minutes of its own', async () => {
    const { key, a } = await started();
    const same = build(key, 'A', { format: 2, samePartsAsOne: true });
    expect(same.base).toEqual(a.base);
    await ticks(a, 30, 990);
    await tick(same, 1000);
    expect(await rowOf(key)).toMatchObject({ in_use: 1, base_seen_since: at(1000) });
    await tick(same, 1000 + FIVE - 1);
    expect((await rowOf(key)).in_use).toBe(1);
    await tick(same, 1000 + FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 2, previous: 1, rev: 2 });
    expect(await versionOf(key, 2)).toMatchObject({ format: 2, content: { prompt: 'A' } });
  });

  it('is rolled back and deployed again: the same rows, one move each time', async () => {
    const { key, a } = await improved();
    const b = build(key, 'B', { format: 2, upgrade: carry });
    await ticks(b, 1000, 1000 + 2 * FIVE);
    await tick(a, 3000);
    await tick(a, 3000 + FIVE - 1);
    expect((await rowOf(key)).in_use).toBe(5);
    await ticks(a, 3000 + FIVE, 3000 + 3 * FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 3, previous: 5, base: 1, rev: 5 });
    await ticks(b, 5000, 5000 + 3 * FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 5, previous: 3, base: 4, rev: 6 });
    expect(await versionsOf(key)).toHaveLength(6);
    expect((await eventsOf(key)).slice(1)).toEqual([
      'code_ready 4',
      'upgraded 5<-3',
      'code_moved 3<-5',
      'upgraded 5<-3',
    ]);
  });

  it('rolled back without a parent that fits, the base of the code comes into use in one move', async () => {
    const { key, a } = await started();
    const b = build(key, 'B', { format: 2 });
    await ticks(b, 1000, 1000 + FIVE);
    // Written under format 2, on a version of the code of format 1 that is not its base today.
    const old = await write(key, { prompt: 'old' }, { origin: 'code' });
    await setState(key, old, 'kept');
    const s = await write(key, { prompt: 'S', tone: 'kind' }, { format: 2, parent: old });
    await put(key, s, false);
    const { rev } = await rowOf(key);
    await ticks(a, 3000, 3000 + 2 * FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 1, base: 1, rev: rev + 1 });
  });

  const setAside = (key: string, number: number) =>
    query(
      'update platform.automation_versions set set_aside = true where key = $1 and number = $2',
      [key, number],
    );

  it.each<[string, (key: string) => Promise<unknown>, Partial<AutomationDef>]>([
    ['was returned', (key) => setState(key, 3, 'returned'), {}],
    ['was never in use', (key) => setState(key, 3, 'written'), {}],
    ['was set aside', (key) => setAside(key, 3), {}],
    [
      'today’s check refuses',
      async () => undefined,
      // `T`, the text of the parent, is no longer a choice.
      { parts: [{ key: 'prompt', purpose: 'What is asked', kind: 'choice', of: ['A', 'B'] }] },
    ],
  ])('rolled back to a parent that %s, the base comes into use', async (_, change, today) => {
    const { key, a } = await improved();
    // Its base is version 1, which staff set aside: here it may come into use.
    await query('update platform.automation_versions set set_aside = false where key = $1', [key]);
    await ticks(build(key, 'B', { format: 2, upgrade: carry }), 1000, 1000 + FIVE);
    expect((await rowOf(key)).in_use).toBe(5);
    await change(key);
    await ticks({ ...a, ...today }, 3000, 3000 + 2 * FIVE);
    expect(await textInUse(key)).toBe('A');
    expect(await rowOf(key)).toMatchObject({ previous: 5, rev: 5 });
    expect((await eventsOf(key)).at(-1)).toMatch(/^code_moved \d+<-5$/);
  });

  it.each<[string, (key: string) => Promise<unknown>]>([
    ['returned', (key) => setState(key, 5, 'returned')],
    ['refused', (key) => setState(key, 5, 'refused')],
    ['set aside', (key) => setAside(key, 5)],
  ])(
    'a carried-over version that was %s does not come back with the next deployment',
    async (_, change) => {
      const { key, a } = await improved();
      const b = build(key, 'B', { format: 2, upgrade: carry });
      await ticks(b, 1000, 1000 + FIVE);
      await ticks(a, 3000, 3000 + FIVE);
      expect((await rowOf(key)).in_use).toBe(3);
      await change(key);
      await ticks(b, 5000, 5000 + 2 * FIVE);
      expect(await rowOf(key)).toMatchObject({ in_use: 4, previous: 3, base: 4, rev: 6 });
      expect((await eventsOf(key)).at(-1)).toBe('upgrade_failed 4<-3 version_returned');
    },
  );

  it('a carried-over version stays a fork when the old one was', async () => {
    const { key } = await started();
    await authDb('admin').transaction((tx) =>
      insertVersion(tx, {
        key,
        parent: 1,
        origin: 'improver',
        fork: true,
        format: 1,
        content: { prompt: 'S' },
        state: 'written',
        createdBy: null,
      }),
    );
    await put(key, 2);
    await ticks(build(key, 'B', { format: 2, upgrade: carry }), 1000, 1000 + FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 4 });
    expect(await versionOf(key, 4)).toMatchObject({ parent: 2, origin: 'improver', fork: true });
  });

  it('a base that staff set aside does not come into use when nothing can be carried over', async () => {
    const { key } = await improved();
    // Version 1, the code's, was set aside by staff; the same text comes under format 2.
    const same = build(key, 'A', { format: 2, samePartsAsOne: true });
    await ticks(same, 1000, 1000 + 2 * FIVE);
    expect(await rowOf(key)).toMatchObject({ in_use: 3, rev: 3 });
  });
});

describe('a definition that fails', () => {
  it('is logged by its key and a code, leaves nothing, and the next goes on', async () => {
    const good = build(newKey(), 'A');
    const bad = {
      ...build(newKey(), 'secret text'),
      base: { prompt: 1n },
    } as unknown as AutomationDef;
    const o = { now: at(0), left: () => 1_000 };
    expect(await registerBases([bad, good], o)).toEqual({ added: 1, moved: 0 });
    expect(logged).toEqual([`automations: ${bad.key} not registered TypeError`]);
    logged = [];
    expect(await textInUse(good.key)).toBe('A');
    expect(await query('select 1 from platform.automations where key = $1', [bad.key])).toEqual([]);
  });
});
