// The platform's record of the changes of lead finding: undoing one and listing them
// (docs/design/part-39.md section 9.8). `noteFinderChange` writes a row in the transaction of the
// change; `kinds.ts` says how each kind is undone.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { storableText } from '../audit.ts';
import { finderChangeKind } from './kinds.ts';
import type { FinderChangeRow, UndoResult } from './types.ts';

export { noteFinderChange } from './note.ts';
export type { FinderChange, FinderChangeKind, FinderChangeRow, UndoResult } from './types.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Because = Extract<UndoResult, { ok: false }>['because'];

/** Ends the transaction of an undo: thrown inside it, so that everything written is rolled back. */
class UndoRefused extends Error {
  readonly because: Because;
  constructor(because: Because) {
    super(`finder: the change is not undone (${because})`);
    this.name = 'UndoRefused';
    this.because = because;
  }
}

/**
 * Undoes one change: the value before it is put back, and the undo is noted as a change of its own,
 * which can be undone too. `permissions` are those of the person who asks. `recorded` runs last in
 * the same transaction (the staff audit row); when it fails, nothing was undone. A reason the table
 * refuses (empty, over 500 characters) is thrown.
 */
export async function undoFinderChange(
  id: string,
  ctx: {
    by: string;
    reason: string;
    permissions: readonly string[];
    recorded?: (tx: SqlRunner) => Promise<void>;
  },
): Promise<UndoResult> {
  if (!UUID.test(id)) return { ok: false, because: 'not_found' };
  const undoId = newId();
  try {
    await authDb('admin').transaction(async (tx) => {
      const [change] = await tx.query<{
        kind: string;
        subject: string;
        before: unknown;
        after: unknown;
      }>('select kind, subject, before, after from platform.finder_changes where id = $1::uuid', [
        id,
      ]);
      if (!change) throw new UndoRefused('not_found');
      const kind = finderChangeKind(change.kind);
      if (!kind) throw new UndoRefused('not_undoable');
      if (!ctx.permissions.includes(kind.permission)) throw new UndoRefused('forbidden');

      // The row comes before the undo itself: while another undo of the same change is open, the
      // insert waits for it at the unique index and then writes nothing. After the undo of the kind,
      // the second of two would find another value and hear `changed_since`.
      const noted = await tx.query(
        `insert into platform.finder_changes (id, kind, subject, before, after, reason, by, undo_of)
         select $2::uuid, c.kind, c.subject, c.after, c.before, $3::text, $4::uuid, c.id
           from platform.finder_changes c
          where c.id = $1::uuid
         on conflict (undo_of) do nothing
         returning id`,
        [id, undoId, storableText(ctx.reason), ctx.by],
      );
      if (noted.length === 0) throw new UndoRefused('already_undone');

      const { subject, before, after } = change;
      const answer = await kind.undo(tx, { subject, before, after }, ctx.by);
      if (answer !== 'undone') throw new UndoRefused(answer);
      await ctx.recorded?.(tx);
    });
  } catch (error) {
    if (error instanceof UndoRefused) return { ok: false, because: error.because };
    throw error;
  }
  return { ok: true, id: undoId };
}

/** Thrown for a list cursor that cannot be one of `listFinderChanges`. */
export class FinderCursorError extends TypeError {
  constructor() {
    super('finder: the cursor is not a cursor of this list');
    this.name = 'FinderCursorError';
  }
}

const MAX_LIMIT = 100;

/**
 * The changes, newest first, `limit` (1 to 100) a page; `next` is the cursor of the page after it,
 * or null. The cursor is the id of the last change shown: a row is never changed or removed, so its
 * place in the order is always known.
 */
export async function listFinderChanges(q: {
  kind?: string;
  cursor: string | null;
  limit: number;
}): Promise<{ changes: FinderChangeRow[]; next: string | null }> {
  if (!Number.isSafeInteger(q.limit) || q.limit < 1 || q.limit > MAX_LIMIT) {
    throw new TypeError(`finder: limit is 1 to ${MAX_LIMIT}`);
  }
  if (q.cursor !== null && !UUID.test(q.cursor)) throw new FinderCursorError();
  const rows = await authDb('admin').query<{
    id: string;
    kind: string;
    subject: string;
    before: unknown;
    after: unknown;
    reason: string;
    by: string;
    created_at: Date;
    undo_of: string | null;
    undone: boolean;
  }>(
    `select c.id, c.kind, c.subject, c.before, c.after, c.reason, c.by, c.created_at, c.undo_of,
            exists (select 1 from platform.finder_changes u where u.undo_of = c.id) as undone
       from platform.finder_changes c
      where ($1::text is null or c.kind = $1::text)
        and ($2::uuid is null or (c.created_at, c.id) < (
              select l.created_at, l.id from platform.finder_changes l where l.id = $2::uuid))
      order by c.created_at desc, c.id desc
      limit $3::int`,
    [q.kind ?? null, q.cursor, q.limit + 1],
  );
  const page = rows.slice(0, q.limit);
  return {
    changes: page.map((r) => ({
      id: r.id,
      kind: r.kind,
      subject: r.subject,
      before: r.before,
      after: r.after,
      reason: r.reason,
      by: r.by,
      at: r.created_at.toISOString(),
      undoOf: r.undo_of,
      undone: r.undone,
    })),
    next: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
  };
}
