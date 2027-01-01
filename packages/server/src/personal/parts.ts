// The parts of the personal layer (docs/design/part-47.md, section 6). Each stands in a file of its
// own under `parts/`, which its track replaces; this list and load.ts, the sweep and the forgetting
// that walk it stay as they are. A part takes a `PersonalUser` and never makes one.
import type { FeatureKey, PersonalOwn } from '@erp/config';
import type { Json, PersonalUser, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import type { JobContext } from '@erp/jobs';
import type { TenantContext } from '../middleware/context.ts';
import type { Recipient } from '../notifications/recipient.ts';
import type { PersonalCallPart } from './caller.ts';
import { fieldsPart } from './parts/fields.ts';
import { layoutPart } from './parts/layout.ts';
import { pagesPart } from './parts/pages.ts';
import { sharePart } from './parts/share.ts';

/** What the sweep hands a part for one user who is a member now. */
export interface PersonalSweepInput {
  db: TenantDb;
  who: PersonalUser;
  /** What the user can reach now. */
  access: Recipient;
  now: Date;
  /** The job's `ctx.commit`: every write of the part goes through it, at most 500 rows each. */
  commit: JobContext['commit'];
  /** Aborted when the run is cut off. */
  signal: AbortSignal;
  /** The time (ms) from which the part starts no further batch. */
  until: number;
}
/**
 * What a part answers for the user: nothing, it is finished with them; `again`, it wrote something
 * and there is more; or `time`, the time ran out and nothing was written. A part that wrote nothing
 * never answers `again`: the run would be started anew without an end. Nor does it answer nothing:
 * the user would be stamped although nobody looked.
 */
// biome-ignore lint/suspicious/noConfusingVoidType: a part that answers nothing is `Promise<void>`
export type PersonalSweepResult = void | { again: true } | { time: true };

export interface PersonalPartEntry {
  key: PersonalCallPart;
  feature: FeatureKey;
  /**
   * What the member `personal` of `config.resolved` holds of the part (`fields`, `pages`, and
   * `layouts` for `layout`), in the read transaction all parts share. Called only when the user's
   * mark of the part stands and the part is on. `own` is whole for `layout`; `fields` and `pages`
   * come before it and get what is known until then. Never called for `share`, which has no mark.
   * `ctx` is the request's, its settings are known, and `ctx.db` reads in this same transaction.
   */
  load?(
    tx: TenantReadTx,
    who: PersonalUser,
    ctx: TenantContext,
    own: PersonalOwn,
  ): Promise<unknown>;
  /** What of an answer of `load` is the user's own, so that a layout may name it. */
  own?(loaded: unknown): Partial<PersonalOwn>;
  /**
   * Deletes a batch of what the user has in the part: how many rows were read `for update` and how
   * many of exactly those were deleted. `read` 0: nothing is left.
   */
  forget(tx: TenantWriteTx, who: PersonalUser): Promise<{ read: number; deleted: number }>;
  /**
   * Cleans up what the user can no longer reach. It reads first, outside any write, and writes
   * short batches through `commit`, in the form of `personalBatch` (batch.ts). What is to be deleted
   * is judged once more right before, and what was deleted is counted against it: a difference
   * throws and is reported. It may run twice for a user, and may be cut off between two batches.
   */
  sweep?(input: PersonalSweepInput): Promise<PersonalSweepResult>;
  /**
   * What the user has in the part as it is stored, a page at a time, for the staff's export of one
   * person (export.ts): at most `rows` rows of each table, by the table's own key, and `bytes` bytes
   * of JSON, but always one row when one is left, however large; export.ts leaves it to the next page
   * when it does not fit. `data` is null without a row here. `cursor` is the part's own place, ids
   * alone, null at its beginning; `next` is the place to go on from, null at the end. A cursor of
   * another form is `invalidPersonalCursor()`. Every part that has a table has this.
   */
  export?(
    tx: TenantReadTx,
    who: PersonalUser,
    page: PersonalExportPage,
  ): Promise<{ data: Json | null; next: string | null }>;
}

/** What is left of a page of the export when a part is asked. */
export interface PersonalExportPage {
  cursor: string | null;
  rows: number;
  bytes: number;
}

/** Every part, `fields` and `pages` before `layout`, which is given what the two answered. */
export const PERSONAL_PARTS: readonly PersonalPartEntry[] = Object.freeze([
  fieldsPart,
  pagesPart,
  layoutPart,
  sharePart,
]);
