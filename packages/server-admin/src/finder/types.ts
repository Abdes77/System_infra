// The platform's record of the changes of lead finding (track TLFC, docs/design/part-39.md
// section 9.8; `platform.finder_changes`, migration 3901): what a change is and what a kind of
// change says of itself.
import type { StaffPermission } from '@erp/api-contract-admin';
import type { SqlRunner } from '@erp/db';

/** A change that holds for every tenant. `before` and `after` are JSON; null: no value. */
export interface FinderChange {
  /** A key of `FINDER_CHANGE_KINDS`. */
  kind: string;
  /** What was changed, within its kind: 1 to 200 characters. */
  subject: string;
  before: unknown;
  after: unknown;
  /** 1 to 500 characters. */
  reason: string;
  /** The staff id. */
  by: string;
}

export interface FinderChangeKind {
  /** The staff permission the change itself needs; undoing needs the same. */
  permission: StaffPermission;
  /**
   * What the undo needs from outside the database, asked before its transaction begins, so that no lock
   * waits for it. `undo` gets the answer; the row of a change never changes.
   */
  prepare?(change: { subject: string; before: unknown; after: unknown }): Promise<unknown>;
  /**
   * Puts `before` back when the present value still is `after`; reads the present value under a
   * lock. Any answer but `undone` rolls the whole undo back, whatever was written by then.
   */
  undo(
    tx: SqlRunner,
    change: { subject: string; before: unknown; after: unknown },
    by: string,
    prepared?: unknown,
  ): Promise<'undone' | 'changed_since' | 'not_undoable'>;
}

/** A row of the record. */
export interface FinderChangeRow extends FinderChange {
  id: string;
  /** When it was noted, ISO 8601 in UTC. */
  at: string;
  /** The change this one undid. */
  undoOf: string | null;
  /** True when another change undid this one. */
  undone: boolean;
}

export type UndoResult =
  | { ok: true; id: string }
  | {
      ok: false;
      because: 'not_found' | 'forbidden' | 'not_undoable' | 'already_undone' | 'changed_since';
    };
