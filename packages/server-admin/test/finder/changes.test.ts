// The platform's own record of the changes of lead finding and undo (TLFCS06, docs/design/part-39.md
// section 9.8): packages/server-admin/src/finder on platform.finder_changes (migration 3901), with
// the switch of the place catalogue as its first kind. A change and its row are there together
// or not at all; every answer of `undoFinderChange`, each refusal leaving nothing behind; several
// at once; the list.
//
// `undoFinderChange` and `listFinderChanges` work on connections of their own, so the rows are
// committed: every such case runs in `scene`, which holds the lock of `holdFinderCatalogue`.
import { STAFF_PERMISSIONS, STAFF_ROLES } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';
import { holdFinderCatalogue } from '../../../db/test/finder-catalogue.ts';
import {
  activateCatalogue,
  contentOf,
  FINDER_CHANGE_KINDS,
  FinderCursorError,
  finderChangeKind,
  listFinderChanges,
  noteFinderChange,
  type UndoResult,
  undoFinderChange,
} from '../../src/finder/index.ts';

const A = '2026-08-19.0';
const B = '2026-09-17.0';
const C = '2026-10-21.0';

/** The release and its `content`: the rows of this file name no country. */
const held = (release: string) => ({ release, content: contentOf(release, {}) });

const STAFF = newId();
const OTHER_STAFF = newId();
const MANAGE = ['advertising.read', 'advertising.manage'];
const asked = (over: Partial<Parameters<typeof undoFinderChange>[1]> = {}) => ({
  by: OTHER_STAFF,
  reason: 'Too few places in it',
  permissions: MANAGE,
  ...over,
});

const refusal = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: unknown; message?: unknown }) =>
      e.code === 'P0001' || e.code === undefined ? String(e.message) : String(e.code),
  );

type State = 'importing' | 'ready' | 'active' | 'old';

interface Scene {
  /** The migrator, outside any transaction. */
  c: SqlRunner;
  /** `activateCatalogue` in a transaction of its own; the id of the row it noted, or null. */
  switchTo(release: string): Promise<string | null>;
  /** The release in use. */
  active(): Promise<string | null>;
  /** Every row of the record, oldest first. */
  rows(): Promise<Record<string, unknown>[]>;
  /** Everything both tables hold, as text. */
  image(): Promise<string>;
}

/** `fn` with these releases and an empty record committed as the only rows; then all is put back. */
async function scene(given: Record<string, State>, fn: (s: Scene) => Promise<void>): Promise<void> {
  const hold = await holdFinderCatalogue();
  try {
    await withConn('migrator', 'platform', async (c) => {
      await c.query('delete from platform.finder_catalogues');
      await c.query('delete from platform.finder_changes');
      await c.query(
        `insert into platform.finder_catalogues
           (release, source, state, places, imported_at, activated_at)
         select g.key, 'overture', g.value, 1200, now(),
                case when g.value in ('active', 'old') then '2026-02-01T00:00:00Z'::timestamptz end
           from jsonb_each_text($1::jsonb) g`,
        [JSON.stringify(given)],
      );
      const rows = () =>
        c.query(
          `select id, kind, subject, before, after, reason, by, undo_of
             from platform.finder_changes order by created_at, id`,
        );
      await fn({
        c,
        async switchTo(release) {
          const before = (await rows()).length;
          await authDb('admin').transaction((tx) =>
            activateCatalogue(tx, { ...held(release), reason: `Use ${release}`, by: STAFF }),
          );
          const after = await rows();
          return after.length > before ? String(after.at(-1)?.id) : null;
        },
        async active() {
          const [row] = await c.query(
            `select release from platform.finder_catalogues where state = 'active'`,
          );
          return (row?.release as string | undefined) ?? null;
        },
        rows,
        async image() {
          const [catalogues, changes] = [
            await c.query('select to_jsonb(t) as r from platform.finder_catalogues t order by 1'),
            await c.query('select to_jsonb(t) as r from platform.finder_changes t order by 1'),
          ];
          return JSON.stringify({ catalogues, changes });
        },
      });
    });
  } finally {
    await hold.release();
  }
}

/** The id of a change that must be there. */
const idOf = (id: string | null): string => {
  if (id === null) throw new Error('no change was noted');
  return id;
};
const undone = (result: UndoResult): string => {
  if (!result.ok) throw new Error(`not undone: ${result.because}`);
  return result.id;
};

/** A transaction that stays open until `finish`: `reached` answers its backend. */
function gate() {
  let reach!: (pid: number) => void;
  let finish!: () => void;
  const reached = new Promise<number>((resolve) => {
    reach = resolve;
  });
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return {
    reached,
    finish,
    async hold(tx: SqlRunner): Promise<void> {
      const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      reach(Number(row?.pid));
      await finished;
    },
  };
}

/** Waits until a statement waits for a lock that backend `holder` has (that of `waiter`, if given). */
const waitsBehind = (c: SqlRunner, holder: number, waiter?: number): Promise<boolean> =>
  pollUntil(async () => {
    const [row] = await c.query(
      `select exists (
         select 1 from pg_stat_activity a
          where a.usename = 'erp_admin' and ($2::int is null or a.pid = $2::int)
            and $1::int = any(pg_blocking_pids(a.pid))) as waits`,
      [holder, waiter ?? null],
    );
    return row?.waits === true;
  }, 2000);

describe('activateCatalogue: a switch and its row', () => {
  it('notes what was in use before and after, with reason and person', async () => {
    await scene({ [A]: 'ready', [B]: 'ready' }, async (s) => {
      const first = await authDb('admin').transaction((tx) =>
        activateCatalogue(tx, { ...held(A), reason: 'The first release', by: STAFF }),
      );
      expect(first).toEqual({ previous: null });
      const second = await authDb('admin').transaction((tx) =>
        activateCatalogue(tx, { ...held(B), reason: 'The new month', by: OTHER_STAFF }),
      );
      expect(second).toEqual({ previous: A });
      expect(await s.active()).toBe(B);
      const row = { id: expect.any(String), kind: 'catalogue', subject: 'places', undo_of: null };
      expect(await s.rows()).toEqual([
        { ...row, before: null, after: held(A), reason: 'The first release', by: STAFF },
        {
          ...row,
          before: held(A),
          after: held(B),
          reason: 'The new month',
          by: OTHER_STAFF,
        },
      ]);
    });
  });

  it('a release in use already stays, and nothing is noted', async () => {
    await scene({ [A]: 'active' }, async (s) => {
      const before = await s.image();
      const answer = await authDb('admin').transaction((tx) =>
        activateCatalogue(tx, { ...held(A), reason: 'Again', by: STAFF }),
      );
      expect(answer).toEqual({ previous: A });
      expect(await s.image()).toBe(before);
    });
  });

  it('a failure after the note leaves neither the switch nor its row, nor does a refused note', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const before = await s.image();
      const failing = authDb('admin').transaction(async (tx) => {
        await activateCatalogue(tx, { ...held(B), reason: 'The new month', by: STAFF });
        // Both are there inside the transaction.
        const [seen] = await tx.query(
          `select platform_api.finder_catalogue_active() as release,
                  (select count(*)::int from platform.finder_changes) as changes`,
        );
        expect(seen).toEqual({ release: B, changes: 1 });
        throw new Error('the audit row failed');
      });
      expect(await refusal(failing)).toBe('the audit row failed');
      expect(await s.image()).toBe(before);

      for (const reason of ['', 'x'.repeat(501)]) {
        const refused = authDb('admin').transaction((tx) =>
          activateCatalogue(tx, { ...held(B), reason, by: STAFF }),
        );
        expect(await refusal(refused), `${reason.length} characters`).toBe('23514');
        expect(await s.image()).toBe(before);
      }
    });
  });

  it('a release that is unknown, not complete or cleaned is refused with the code, and nothing noted', async () => {
    await scene({ [A]: 'active', [B]: 'importing', [C]: 'old' }, async (s) => {
      await s.c.query(
        'update platform.finder_catalogues set cleaned_at = now() where release = $1::text',
        [C],
      );
      const before = await s.image();
      for (const [release, code] of [
        ['2026-12-16.0', 'CATALOGUE_NOT_FOUND'],
        [B, 'CATALOGUE_NOT_READY'],
        [C, 'CATALOGUE_NOT_READY'],
      ] as const) {
        expect(await refusal(s.switchTo(release)), release).toBe(code);
      }
      expect(await s.image()).toBe(before);
    });
  });
});

describe('undoFinderChange', () => {
  it('puts the value back and notes the undo with before and after exchanged', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(B));
      const inside: unknown[] = [];
      const id = undone(
        await undoFinderChange(
          change,
          asked({
            // In the transaction of the undo: the new row and the old release are there.
            recorded: async (tx) => {
              inside.push(
                ...(await tx.query(
                  `select undo_of, platform_api.finder_catalogue_active() as release
                     from platform.finder_changes where undo_of is not null`,
                )),
              );
            },
          }),
        ),
      );
      expect(inside).toEqual([{ undo_of: change, release: A }]);
      expect(await s.active()).toBe(A);
      expect((await s.rows())[1]).toEqual({
        id,
        kind: 'catalogue',
        subject: 'places',
        before: held(B),
        after: held(A),
        reason: 'Too few places in it',
        by: OTHER_STAFF,
        undo_of: change,
      });
    });
  });

  it('the first activation of all is undone to none, and that undo is undone', async () => {
    await scene({ [A]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(A));
      const undo = undone(await undoFinderChange(change, asked()));
      expect(await s.active()).toBe(null);
      const again = undone(await undoFinderChange(undo, asked()));
      expect(await s.active()).toBe(A);
      const [, second, third] = await s.rows();
      expect(second).toMatchObject({
        id: undo,
        before: held(A),
        after: null,
        undo_of: change,
      });
      expect(third).toMatchObject({
        id: again,
        before: null,
        after: held(A),
        undo_of: undo,
      });
      expect(await s.rows()).toHaveLength(3);
      // Each of the three was a change of its own; the first two stay undone.
      expect(await undoFinderChange(change, asked())).toEqual({
        ok: false,
        because: 'already_undone',
      });
      undone(await undoFinderChange(again, asked()));
      expect(await s.active()).toBe(null);
    });
  });

  it('not_found: an id of no change, and one that is no id', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      await s.switchTo(B);
      const before = await s.image();
      for (const id of [newId(), '', 'x', `${newId()}'`, '{}']) {
        expect(await undoFinderChange(id, asked()), id).toEqual({
          ok: false,
          because: 'not_found',
        });
      }
      expect(await s.image()).toBe(before);
    });
  });

  it('forbidden: without the permission of the kind, also for one who may read', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(B));
      const before = await s.image();
      const all = STAFF_PERMISSIONS.filter((p) => p !== 'advertising.manage');
      for (const permissions of [[], ['advertising.read'], [...STAFF_ROLES.support], all]) {
        expect(
          await undoFinderChange(change, asked({ permissions })),
          permissions.join(' '),
        ).toEqual({ ok: false, because: 'forbidden' });
      }
      expect(await s.image()).toBe(before);
      undone(await undoFinderChange(change, asked({ permissions: ['advertising.manage'] })));
    });
  });

  it('not_undoable: a kind nobody knows, and a catalogue row that does not name a release', async () => {
    await scene({ [A]: 'old', [B]: 'active' }, async (s) => {
      const change = { before: held(A), after: held(B), reason: 'x', by: STAFF };
      const ids: [string, string][] = [];
      for (const over of [
        { kind: 'nobody_knows', subject: 'places' },
        // Names every object has.
        { kind: 'constructor', subject: 'places' },
        { kind: 'catalogue', subject: 'people' },
        { kind: 'catalogue', subject: 'places', before: A },
        { kind: 'catalogue', subject: 'places', before: { release: 1 } },
        { kind: 'catalogue', subject: 'places', after: {} },
        // Without what the release held, nobody can tell whether it still does.
        { kind: 'catalogue', subject: 'places', before: { release: A } },
        // A release that was never there.
        { kind: 'catalogue', subject: 'places', before: held('2000-01-01.0') },
      ]) {
        const id = await noteFinderChange(authDb('admin'), { ...change, ...over });
        ids.push([id, JSON.stringify(over)]);
      }
      const before = await s.image();
      for (const [id, what] of ids) {
        expect(await undoFinderChange(id, asked()), what).toEqual({
          ok: false,
          because: 'not_undoable',
        });
      }
      expect(await s.image()).toBe(before);
    });
  });

  it('not_undoable: the files of the release before were removed', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(B));
      await s.c.query(
        'update platform.finder_catalogues set cleaned_at = now() where release = $1::text',
        [A],
      );
      const before = await s.image();
      expect(await undoFinderChange(change, asked())).toEqual({
        ok: false,
        because: 'not_undoable',
      });
      expect(await s.image()).toBe(before);
    });
  });

  it('changed_since: another release is in use by now; already_undone: a second undo later', async () => {
    await scene({ [A]: 'active', [B]: 'ready', [C]: 'ready' }, async (s) => {
      const toB = idOf(await s.switchTo(B));
      const toC = idOf(await s.switchTo(C));
      const before = await s.image();
      expect(await undoFinderChange(toB, asked())).toEqual({ ok: false, because: 'changed_since' });
      expect(await s.image()).toBe(before);

      // The refusal used nothing up: once C is undone, B is in use and can be undone.
      undone(await undoFinderChange(toC, asked()));
      undone(await undoFinderChange(toB, asked()));
      expect(await s.active()).toBe(A);
      const after = await s.image();
      for (const id of [toB, toC]) {
        expect(await undoFinderChange(id, asked())).toEqual({
          ok: false,
          because: 'already_undone',
        });
      }
      expect(await s.image()).toBe(after);
    });
  });

  it('a value that changed and came back in the meantime is the value of the change: undone', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(B));
      await s.switchTo(A);
      await s.switchTo(B);
      undone(await undoFinderChange(change, asked()));
      expect(await s.active()).toBe(A);
      // The change stays undone when the value comes once more.
      await s.switchTo(B);
      expect(await undoFinderChange(change, asked())).toEqual({
        ok: false,
        because: 'already_undone',
      });
      expect(await s.active()).toBe(B);
    });
  });

  it('a failure of `recorded` or a refused reason leaves nothing, and the change can still be undone', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(B));
      const before = await s.image();
      const failing = undoFinderChange(
        change,
        asked({
          recorded: async () => {
            throw new Error('the audit row failed');
          },
        }),
      );
      expect(await refusal(failing)).toBe('the audit row failed');
      expect(await s.image()).toBe(before);
      for (const reason of ['', 'x'.repeat(501)]) {
        expect(await refusal(undoFinderChange(change, asked({ reason })))).toBe('23514');
        expect(await s.image()).toBe(before);
      }
      undone(await undoFinderChange(change, asked({ reason: 'x'.repeat(500) })));
      expect(await s.active()).toBe(A);
    });
  });
});

describe('several at once', () => {
  it('20 undos of one change: one undoes it, 19 hear already_undone', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(B));
      const answers = await Promise.all(
        Array.from({ length: 20 }, () => undoFinderChange(change, asked())),
      );
      const won = answers.filter((a) => a.ok);
      expect(won).toHaveLength(1);
      expect(answers.filter((a) => !a.ok)).toEqual(
        Array.from({ length: 19 }, () => ({ ok: false, because: 'already_undone' })),
      );
      expect(await s.active()).toBe(A);
      const rows = await s.rows();
      expect(rows).toHaveLength(2);
      expect(rows.filter((r) => r.undo_of === change)).toHaveLength(1);
    });
  });

  it.each([
    ['is committed: already_undone', true],
    ['fails: the second undoes it', false],
  ] as const)('a second undo waits for the first; the first %s', async (_what, commits) => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(B));
      const g = gate();
      const first = undoFinderChange(
        change,
        asked({
          recorded: async (tx) => {
            await g.hold(tx);
            if (!commits) throw new Error('the audit row failed');
          },
        }),
      );
      const firstAnswer = first.then(
        (r) => r.ok,
        (e: Error) => e.message,
      );
      let second: Promise<UndoResult> | undefined;
      try {
        const holder = await g.reached;
        second = undoFinderChange(change, asked());
        await waitsBehind(s.c, holder);
      } finally {
        g.finish();
        await Promise.allSettled([first, second]);
      }
      expect(await firstAnswer).toBe(commits ? true : 'the audit row failed');
      expect(await second).toEqual(
        commits ? { ok: false, because: 'already_undone' } : { ok: true, id: expect.any(String) },
      );
      expect(await s.active()).toBe(A);
      expect((await s.rows()).filter((r) => r.undo_of === change)).toHaveLength(1);
    });
  });

  it.each([
    ['is committed: changed_since', true],
    ['is given up: undone', false],
  ] as const)(
    'an undo waits for a switch that is still open; the switch %s',
    async (_what, commits) => {
      await scene({ [A]: 'active', [B]: 'ready', [C]: 'ready' }, async (s) => {
        const change = idOf(await s.switchTo(B));
        const g = gate();
        const open = authDb('admin').transaction(async (tx) => {
          await activateCatalogue(tx, { ...held(C), reason: 'The new month', by: STAFF });
          await g.hold(tx);
          if (!commits) throw new Error('given up');
        });
        const switched = refusal(open);
        let undo: Promise<UndoResult> | undefined;
        try {
          const holder = await g.reached;
          undo = undoFinderChange(change, asked());
          await waitsBehind(s.c, holder);
        } finally {
          g.finish();
          await Promise.allSettled([open, undo]);
        }
        expect(await switched).toBe(commits ? 'accepted' : 'given up');
        expect(await undo).toEqual(
          commits ? { ok: false, because: 'changed_since' } : { ok: true, id: expect.any(String) },
        );
        expect(await s.active()).toBe(commits ? C : A);
        expect((await s.rows()).filter((r) => r.undo_of === change)).toHaveLength(commits ? 0 : 1);
      });
    },
  );

  it('a switch that began while an undo was open is refused: nobody asked for it from the old release', async () => {
    await scene({ [A]: 'active', [B]: 'ready', [C]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(B));
      await withConn('admin', 'platform', async (own) => {
        const [me] = await own.query<{ pid: number }>('select pg_backend_pid() as pid');
        const g = gate();
        const undo = undoFinderChange(change, asked({ recorded: (tx) => g.hold(tx) }));
        let switched: Promise<string> | undefined;
        try {
          const holder = await g.reached;
          await own.query('begin');
          switched = refusal(
            activateCatalogue(own, { ...held(C), reason: 'The new month', by: STAFF }),
          );
          await waitsBehind(s.c, holder, Number(me?.pid));
        } finally {
          g.finish();
          await Promise.allSettled([undo, switched]);
          await own.query('rollback');
        }
        expect(await switched).toBe('CATALOGUE_CHANGED');
        undone(await undo);
        expect(await s.active()).toBe(A);
        expect(await s.rows()).toHaveLength(2);
      });
    });
  });
});

describe('noteFinderChange', () => {
  it('stores the values as they are, no value as SQL null, and text the database cannot hold cleaned', async () => {
    await withConn('admin', 'platform', async (c) => {
      await c.query('begin');
      try {
        const value = { rate: 0.25, off: null, days: [1, 7], text: 'à 5 €' };
        const id = await noteFinderChange(c, {
          kind: 'catalogue',
          subject: 'places',
          before: undefined,
          after: value,
          reason: 'a\u0000b',
          by: STAFF,
        });
        const none = await noteFinderChange(c, {
          kind: 'catalogue',
          subject: 'places',
          before: false,
          after: null,
          reason: 'x',
          by: STAFF,
        });
        const rows = await c.query(
          `select id, before, after, before is null as no_before, after is null as no_after, reason
             from platform.finder_changes where id = any($1::uuid[]) order by created_at, id`,
          [[id, none]],
        );
        expect(rows).toEqual([
          {
            id,
            before: null,
            after: value,
            no_before: true,
            no_after: false,
            reason: 'a\uFFFDb',
          },
          { id: none, before: false, after: null, no_before: false, no_after: true, reason: 'x' },
        ]);
      } finally {
        await c.query('rollback');
      }
    });
  });
});

describe('FINDER_CHANGE_KINDS', () => {
  it('every kind has a name the table takes and names a staff permission that changes something', () => {
    expect(Object.keys(FINDER_CHANGE_KINDS)).toContain('catalogue');
    for (const [name, kind] of Object.entries(FINDER_CHANGE_KINDS)) {
      expect(name).toMatch(/^[a-z][a-z_]{1,39}$/);
      expect(STAFF_PERMISSIONS, name).toContain(kind.permission);
      expect(kind.permission, name).not.toMatch(/\.read$/);
      expect(finderChangeKind(name)).toBe(kind);
    }
    for (const name of ['', 'nobody_knows', 'constructor', 'toString', '__proto__']) {
      expect(finderChangeKind(name), name).toBeUndefined();
    }
  });
});

describe('listFinderChanges', () => {
  it('answers newest first, page by page, with what undid what', async () => {
    await scene({ [A]: 'active', [B]: 'ready' }, async (s) => {
      const change = idOf(await s.switchTo(B));
      const undo = undone(await undoFinderChange(change, asked()));
      const other = await noteFinderChange(authDb('admin'), {
        kind: 'another_kind',
        subject: 'SE',
        before: 1,
        after: 2,
        reason: 'A new price',
        by: STAFF,
      });

      const all = await listFinderChanges({ cursor: null, limit: 100 });
      expect(all.next).toBe(null);
      const catalogue = { kind: 'catalogue', subject: 'places', at: expect.any(String) };
      expect(all.changes).toEqual([
        {
          id: other,
          kind: 'another_kind',
          subject: 'SE',
          before: 1,
          after: 2,
          reason: 'A new price',
          by: STAFF,
          at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/),
          undoOf: null,
          undone: false,
        },
        {
          ...catalogue,
          id: undo,
          before: held(B),
          after: held(A),
          reason: 'Too few places in it',
          by: OTHER_STAFF,
          undoOf: change,
          undone: false,
        },
        {
          ...catalogue,
          id: change,
          before: held(A),
          after: held(B),
          reason: `Use ${B}`,
          by: STAFF,
          undoOf: null,
          undone: true,
        },
      ]);

      const first = await listFinderChanges({ cursor: null, limit: 2 });
      expect(first.changes.map((r) => r.id)).toEqual([other, undo]);
      // A change noted in the meantime moves nothing on the pages after the first.
      await s.switchTo(B);
      const second = await listFinderChanges({ cursor: first.next, limit: 2 });
      expect(second.changes.map((r) => r.id)).toEqual([change]);
      expect(second.next).toBe(null);
      // A page that is exactly full has no next one.
      expect((await listFinderChanges({ cursor: null, limit: 4 })).next).toBe(null);

      const kind = await listFinderChanges({ kind: 'another_kind', cursor: null, limit: 1 });
      expect(kind).toEqual({ changes: [all.changes[0]], next: null });
      expect(await listFinderChanges({ kind: 'nobody_knows', cursor: null, limit: 1 })).toEqual({
        changes: [],
        next: null,
      });
    });
  });

  it('refuses a cursor that is none and a limit outside 1 to 100', async () => {
    for (const cursor of ['', 'x', '{}']) {
      await expect(listFinderChanges({ cursor, limit: 10 }), cursor).rejects.toThrow(
        FinderCursorError,
      );
    }
    for (const limit of [0, -1, 1.5, 101, Number.NaN]) {
      await expect(listFinderChanges({ cursor: null, limit }), String(limit)).rejects.toThrow(
        TypeError,
      );
    }
    // A change that is not there has nothing after it.
    expect(await listFinderChanges({ cursor: newId(), limit: 10 })).toEqual({
      changes: [],
      next: null,
    });
  });
});
