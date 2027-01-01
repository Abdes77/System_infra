// The platform's record of the changes of lead finding (track TLFC, docs/design/part-39.md section
// 9.8; migration 3901): platform.finder_changes itself. What a row may hold, that a change is
// undone once, that no app role changes or removes a row and erp_client sees none, and that
// `holdFinderCatalogue` puts the rows back. What writes and undoes them is tested in
// packages/server-admin/test/finder/changes.test.ts; the grant at the end of the file in
// staff-roles.test.ts.
//
// Every row is written in a transaction that is rolled back, but for the one case of the lock.
import { describe, expect, it } from 'vitest';
import type { DbRole, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { withConn } from '../../src/testing.ts';
import { holdFinderCatalogue, savedRows, writeSavedRows } from '../finder-catalogue.ts';

const code = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: unknown }) => String(e.code ?? e),
  );

/** `fn` in a transaction of `role` that is rolled back. */
const rolledBack = <T>(role: DbRole, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });

interface Written {
  id: string;
  kind: string;
  subject: string;
  /** JSON text; null: no value. */
  before: string | null;
  after: string | null;
  reason: string;
  by: string | null;
  undoOf: string | null;
}
/** Writes a row that nothing is wrong with, but for `over`; answers its id. */
async function write(c: SqlRunner, over: Partial<Written> = {}): Promise<string> {
  const row: Written = {
    id: newId(),
    kind: 'catalogue',
    subject: 'places',
    before: null,
    after: '{"release": "2026-08-19.0"}',
    reason: 'The first release',
    by: newId(),
    undoOf: null,
    ...over,
  };
  await c.query(
    `insert into platform.finder_changes (id, kind, subject, before, after, reason, by, undo_of)
     values ($1::uuid, $2::text, $3::text, $4::jsonb, $5::jsonb, $6::text, $7::uuid, $8::uuid)`,
    [row.id, row.kind, row.subject, row.before, row.after, row.reason, row.by, row.undoOf],
  );
  return row.id;
}

describe('platform.finder_changes: what a row may hold', () => {
  it('takes the longest kind, subject and reason, and refuses every malformed row', async () => {
    await rolledBack('migrator', async (c) => {
      const attempt = async (over: Partial<Written>): Promise<string> => {
        await c.query('savepoint attempt');
        const answer = await code(write(c, over));
        await c.query('rollback to savepoint attempt');
        return answer;
      };
      const good: Partial<Written>[] = [
        {},
        { kind: 'ab' },
        { kind: `a${'_'.repeat(39)}` },
        { subject: 'x' },
        { subject: 'x'.repeat(200) },
        { reason: 'x' },
        { reason: 'x'.repeat(500) },
        { before: '0', after: 'false' },
        { before: '{"a": null}', after: '[null]' },
        { before: '{}', after: null },
      ];
      for (const over of good) expect(await attempt(over), JSON.stringify(over)).toBe('accepted');

      const refused: Partial<Written>[] = [
        { kind: '' },
        { kind: 'a' },
        { kind: `a${'_'.repeat(40)}` },
        { kind: 'Catalogue' },
        { kind: 'cata-logue' },
        { kind: 'price2' },
        { kind: '_price' },
        { kind: 'price\n' },
        { subject: '' },
        { subject: 'x'.repeat(201) },
        { reason: '' },
        { reason: 'x'.repeat(501) },
        // There is one form of "no value".
        { before: 'null' },
        { after: 'null' },
      ];
      for (const over of refused) expect(await attempt(over), JSON.stringify(over)).toBe('23514');
      expect(await attempt({ by: null })).toBe('23502');
    });
  });

  it('a change is undone once, and only one that is there', async () => {
    await rolledBack('migrator', async (c) => {
      const attempt = async (over: Partial<Written>): Promise<string> => {
        await c.query('savepoint attempt');
        const answer = await code(write(c, over));
        if (answer !== 'accepted') await c.query('rollback to savepoint attempt');
        await c.query('release savepoint attempt');
        return answer;
      };
      const change = await write(c);
      const undo = newId();
      expect(await attempt({ id: undo, undoOf: change })).toBe('accepted');
      expect(await attempt({ undoOf: change })).toBe('23505');
      // An undo is a change itself.
      expect(await attempt({ undoOf: undo })).toBe('accepted');
      expect(await attempt({ undoOf: newId() })).toBe('23503');
      expect(await attempt({ id: change })).toBe('23505');
      // Any number of rows undo nothing.
      expect([await attempt({}), await attempt({})]).toEqual(['accepted', 'accepted']);
    });
  });

  it('`created_at` is the moment of the row, not the start of its transaction', async () => {
    await rolledBack('migrator', async (c) => {
      const first = await write(c);
      const second = await write(c);
      const rows = await c.query(
        `select id, created_at > now() as later from platform.finder_changes
          where id = any($1::uuid[]) order by created_at, id`,
        [[first, second]],
      );
      expect(rows).toEqual([
        { id: first, later: true },
        { id: second, later: true },
      ]);
    });
  });

  it('has the index of the list, newest first', async () => {
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(`select indexdef from pg_indexes
                where schemaname = 'platform' and indexname = 'finder_changes_newest_idx'`),
    );
    expect(String(row?.indexdef)).toContain('(created_at DESC, id DESC)');
  });
});

describe('who may do what', () => {
  it('erp_admin inserts and reads, no other role holds anything', async () => {
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(`
        select pg_get_userbyid(t.relowner)::text as owner,
               array(select a.grantee::regrole::text || ' ' || a.privilege_type
                       from aclexplode(t.relacl) a where a.grantee <> t.relowner order by 1) as held
          from pg_class t where t.oid = 'platform.finder_changes'::regclass`),
    );
    expect(row).toEqual({
      owner: 'erp_migrator',
      held: ['erp_admin INSERT', 'erp_admin SELECT'],
    });
    await rolledBack('admin', async (c) => {
      const change = await write(c);
      const undo = await write(c, { undoOf: change });
      expect(
        await c.query('select id, undo_of from platform.finder_changes where id = $1::uuid', [
          undo,
        ]),
      ).toEqual([{ id: undo, undo_of: change }]);
    });
  });

  it('as erp_admin, update, delete and truncate are refused; as erp_client, everything (42501)', async () => {
    const changing = [
      `update platform.finder_changes set reason = 'Another one'`,
      'update platform.finder_changes set undo_of = null',
      'delete from platform.finder_changes',
      'truncate platform.finder_changes',
    ];
    for (const statement of changing) {
      expect(await code(rolledBack('admin', (c) => c.query(statement))), statement).toBe('42501');
      expect(await code(rolledBack('client', (c) => c.query(statement))), statement).toBe('42501');
    }
    // The clause of an insert that would change a row needs the right to update as well.
    expect(
      await code(
        rolledBack('admin', (c) =>
          c.query(
            `insert into platform.finder_changes (id, kind, subject, reason, by)
             values ($1::uuid, 'catalogue', 'places', 'x', $1::uuid)
             on conflict (id) do update set reason = 'Another one'`,
            [newId()],
          ),
        ),
      ),
    ).toBe('42501');
    expect(await code(rolledBack('client', (c) => write(c)))).toBe('42501');
    expect(
      await code(
        rolledBack('client', (c) => c.query('select count(*) from platform.finder_changes')),
      ),
    ).toBe('42501');
  });
});

describe('holdFinderCatalogue and the record', () => {
  it('saves the rows and puts them back, undos and times included', async () => {
    // Under the lock, because this transaction locks both tables (see `savedRows`).
    const hold = await holdFinderCatalogue();
    try {
      await rolledBack('migrator', async (c) => {
        const first = await write(c);
        const undo = await write(c, { before: '{"release": "2026-08-19.0"}', undoOf: first });
        await write(c, { before: '{"a": [1, null]}', after: null, undoOf: undo });
        const image = () =>
          c.query(
            `select to_jsonb(t) as row, before is null as no_before, after is null as no_after
               from platform.finder_changes t order by id`,
          );
        const before = await image();
        expect(before.length).toBeGreaterThanOrEqual(3);
        const saved = await savedRows(c, ['finder_catalogues', 'finder_changes']);
        await write(c);
        expect(await image()).toHaveLength(before.length + 1);
        await writeSavedRows(c, saved);
        expect(await image()).toEqual(before);
      });
    } finally {
      await hold.release();
    }
  });

  it('a row committed under the lock is gone after it', async () => {
    const count = (id: string) =>
      withConn('admin', 'platform', async (c) => {
        const [row] = await c.query(
          'select count(*)::int as n from platform.finder_changes where id = $1::uuid',
          [id],
        );
        return row?.n;
      });
    const hold = await holdFinderCatalogue();
    let id = '';
    try {
      id = await withConn('admin', 'platform', (c) => write(c));
      expect(await count(id)).toBe(1);
    } finally {
      await hold.release();
    }
    expect(await count(id)).toBe(0);
  });
});
