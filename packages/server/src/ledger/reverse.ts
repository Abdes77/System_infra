// Reversal (docs/design/part-18.md D13, 4.2 "reverse.ts"): a posted entry is never changed or
// deleted; it is undone by a new entry with the two sides of every line swapped. Both entries are
// written in one change, or none: the new one names the original in `reverses`, the original becomes
// `reversed` and names the new one in `reversed_by`.
//
// The original and its lines are locked first; the new entry exists in this change alone, so nobody
// else can hold it. From there on the order is that of every posting (the head of `post.ts`). What is
// judged before the change answers early; the state that counts is the one on the locked row.
//
// `reverseEntry` is a person's, for the entries a person makes. `reverseSystemEntry` is for server code
// that corrects an entry at its source, and is the only one that takes further lines.
import {
  claimCommand,
  commitChange,
  completeCommand,
  ForbiddenError,
  type Json,
  ValidationError,
} from '@erp/db';
import { checkEntry, type EntryLine, reverseLines } from '@erp/ledger';
import { NotFoundError, type RecordRow, savedEvents } from '@erp/records';
import {
  lockDocument,
  readChildren,
  type SystemCtx,
  systemReads,
  writeSystemColumns,
} from '@erp/records/system';
import { requirePack } from '../packs/index.ts';
import { printText } from '../print/text.ts';
import { unstorableText } from '../storable-text.ts';
import { type LedgerCallContext, type LedgerTypes, requireLedgerTypes } from './context.ts';
import { entryLinesOf } from './lines.ts';
import {
  auditRows,
  createSystemEntry,
  MANUAL_KINDS,
  type RowAudit,
  refusalFor,
  refused,
  type SystemEntryInput,
  textOf,
  updated,
  type Written,
} from './post.ts';

/** The kind of an entry that a person's reversal makes. */
const REVERSAL = 'reversal';

/** The id and the number of the new entry. */
export interface Reversal {
  id: string;
  number: string;
}

const stateOf = (types: LedgerTypes, entry: RecordRow) => {
  const { f } = types.entry;
  return {
    status: entry.values[f.status],
    manual: MANUAL_KINDS.includes(entry.values[f.kind]),
    reverses: entry.values[f.kind] === REVERSAL || textOf(entry.values[f.reverses]) !== undefined,
  };
};

/** Refuses an entry that `by` may not reverse, whatever happens to it later; its draft too. */
function requireReversible(types: LedgerTypes, entry: RecordRow, by: 'person' | 'system'): void {
  const { status, manual, reverses } = stateOf(types, entry);
  if (status === 'draft') throw refused('id', 'not_posted');
  if (reverses) throw refused('id', 'not_reversible');
  if (by === 'person' && !manual) throw refused('id', 'use_source');
  // An entry nobody made from a source is reversed by a person who may post, never as the system.
  if (by === 'system' && manual) throw refused('id', 'not_reversible');
}

/** What the new entry is, beside its lines and the original it names. */
interface ReversalInput {
  kind: string;
  /** Without one: the day of the original. */
  date?: string | undefined;
  /** Without one: the text of the catalog. */
  description?: string | undefined;
  lang?: string | undefined;
  source?: SystemEntryInput['source'];
  extraLines?: readonly EntryLine[] | undefined;
}

/** The entry `entryId` reversed in the change of `c`; both rows are in `Written`, the original last. */
async function reverseIn(
  c: SystemCtx,
  entryId: string,
  by: 'person' | 'system',
  input: ReversalInput,
): Promise<Reversal & Written> {
  const types = requireLedgerTypes(c.schema);
  const { type, f } = types.entry;
  const original = await lockDocument(c, type.id, entryId);
  if (!original) throw new NotFoundError('journal entry not found');
  requireReversible(types, original, by);
  if (original.status !== 'posted') throw refused('id', 'already_reversed');
  const { type: lineType, f: lineFields } = types.line;
  const lines = await readChildren(c, lineType.id, lineFields.entry, original.id);
  const { extraLines = [] } = input;
  if (extraLines.length > 0) requireBalancedExtra(extraLines);

  const { kind, source, lang } = input;
  const number = String(original.values[f.number]);
  const made = await createSystemEntry(c, {
    legalEntityId: String(original.values[f.legal_entity]),
    date: input.date ?? String(original.values[f.entry_date]),
    kind,
    description: input.description ?? printText('ledger:reversalOf', lang, { number }),
    ...(source ? { source } : {}),
    reverses: original.id,
    lines: [...reverseLines(entryLinesOf(types, lines)), ...extraLines],
  });
  const reversed = await writeSystemColumns(c, type.id, original.id, {
    [f.status]: 'reversed',
    [f.reversed_by]: made.id,
  });
  return {
    id: made.id,
    number: made.number,
    events: [
      ...made.events,
      ...savedEvents('updated', type.id, [reversed]),
      { topic: 'ledger.entry.reversed', payload: { id: original.id, reversalId: made.id } },
    ],
    audit: [...made.audit, updated(original, reversed)],
  };
}

/** Lines that do not balance alone would hide what is wrong behind the lines of the original. */
function requireBalancedExtra(extraLines: readonly EntryLine[]): void {
  const issues = checkEntry(extraLines).map(({ path, code }) => ({
    path: path.replace(/^lines/, 'extraLines'),
    code: code === 'unbalanced' ? 'entry_unbalanced' : code,
  }));
  if (issues.length > 0) throw new ValidationError(issues);
}

/** The day of a reversal is chosen as `date`, which is the entry's day to the posting. */
const atDate = (refusal: ValidationError): ValidationError =>
  new ValidationError(
    refusal.issues.map((issue) =>
      issue.path === 'entry_date' ? { ...issue, path: 'date' } : issue,
    ),
  );

/**
 * Reverses an entry made from a source, in the caller's change, for server code that corrects the
 * source (a voided payment): a posted entry of `kind`, made from `source` and dated `date`.
 *
 * IT CHECKS NOBODY'S RIGHT, to post or to read the entry: THE CALLER ANSWERS FOR IT. Never call it
 * with an id, a kind or lines that came from a person as they are. A caller that writes other
 * documents too locks all of them, this entry among them, in id order before anything else.
 *
 * `extraLines` go behind the swapped lines, in the same entry, because a source has one entry of each
 * kind (an exchange difference). They balance among themselves: `entry_unbalanced` at `extraLines`,
 * any other fault at `extraLines.<i>`. The whole entry is then judged as every posting, each line at
 * its place in the entry.
 *
 * Refused, and the caller's change must end with it: `NotFoundError`; at `id`: `not_posted`,
 * `already_reversed`, and `not_reversible` for a reversal and for an entry made by hand;
 * `period_locked` at `date`; what `createSystemEntry` refuses. The caller's change emits `events` and
 * audits every row of `audit` (`Written`).
 */
export async function reverseSystemEntry(
  c: SystemCtx,
  entryId: string,
  input: {
    kind: string;
    /** A real day, `YYYY-MM-DD`. */
    date: string;
    source: NonNullable<SystemEntryInput['source']>;
    extraLines?: readonly EntryLine[];
  },
): Promise<Reversal & Written> {
  const { kind, date, source, extraLines } = input;
  try {
    return await reverseIn(c, entryId, 'system', { kind, date, source, extraLines });
  } catch (error) {
    throw error instanceof ValidationError ? atDate(error) : error;
  }
}

/** Rolls the change of a repeated command back: nothing is written. */
class Replayed extends Error {
  constructor(readonly result: Json | null) {
    super('the entry was reversed by this command');
  }
}

/**
 * `ledger.entries.reverse`: reverses the entry `id`, made by hand, for the caller, who must be able to
 * read it (`NOT_FOUND`) and hold the action `post` on it (`FORBIDDEN`). `description` is the caller's,
 * else the text of the catalog in `lang`.
 *
 * Refused at `id`: `not_posted`, `not_reversible`, `use_source`, `already_reversed`. A closed day is
 * `period_locked` at `date`, the day of the original too: another one is never chosen silently. An
 * account deactivated since is `inactive_account` at its line. Refusals are as the caller may see
 * them; the number is empty when they may not read it. The same `commandId` again reverses nothing and
 * answers as the first time.
 */
export async function reverseEntry(
  ctx: LedgerCallContext,
  input: {
    id: string;
    date?: string | undefined;
    description?: string | undefined;
    commandId: string;
    /** The language of the caller, for the text of an entry without a description. */
    lang?: string;
  },
): Promise<Reversal> {
  const types = requireLedgerTypes(ctx.schema);
  const { type, f } = types.entry;
  const { actor, schema, store } = ctx;
  const { id, date, commandId, lang } = input;
  if (input.description !== undefined && unstorableText(input.description)) {
    throw refused('description', 'invalid');
  }
  const description = input.description?.trim() ? input.description : undefined;

  if (!(await store.get(type.id, id))) throw new NotFoundError('journal entry not found');
  // As stored: kind, state and entity may be hidden from a caller who may post.
  const [stored] = await ctx.db.read((tx) => systemReads({ tx, schema }).getMany(type.id, [id]));
  if (!stored) throw new NotFoundError('journal entry not found');
  if (!(await store.allows(type.id, 'post', id))) throw new ForbiddenError();
  // A reversed entry goes on: this may be the command that reversed it.
  requireReversible(types, stored, 'person');
  const answered = (error: unknown) =>
    error instanceof ValidationError ? atDate(refusalFor(ctx, types, error)) : error;
  // Before the change: it takes a connection of its own.
  await requirePack(ctx, String(stored.values[f.legal_entity]), 'accounting').catch(
    (error: unknown) => {
      throw answered(error);
    },
  );

  const action = 'ledger.entry.reverse';
  const object = { kind: 'record', id };
  /** The answer with the number as the caller may read it. */
  const shown = async (reversalId: string): Promise<Reversal> => {
    const row = await store.get(type.id, reversalId);
    return { id: reversalId, number: textOf(row?.values[f.number]) ?? '' };
  };
  try {
    const made = await commitChange(ctx.db, {
      actor,
      action,
      object,
      authorize: async () => {},
      validate: async (tx) => {
        const claim = await claimCommand(tx, { commandId, actor, action, object });
        if (claim.replay) throw new Replayed(claim.result);
      },
      apply: async (tx) => {
        const c: SystemCtx = { tx, schema, actor };
        const written = await reverseIn(c, id, 'person', {
          kind: REVERSAL,
          ...{ date, description, lang },
        });
        // The new entry is inserted and then posted: its second version.
        await completeCommand(tx, commandId, { typeId: type.id, id: written.id, version: 2 });
        await auditRows(c, written.audit.slice(0, -1));
        return written;
      },
      // The row of the original is the change's own.
      audit: ({ audit }) => (audit.at(-1) as RowAudit).detail,
      events: ({ events }) => events,
    });
    return await shown(made.id);
  } catch (error) {
    if (!(error instanceof Replayed)) throw answered(error);
    const { id: reversalId } = (error.result ?? {}) as { id?: unknown };
    if (typeof reversalId !== 'string') throw error;
    return shown(reversalId);
  }
}
