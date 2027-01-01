// One object of a connected project, from its fields to its end (autobuild/SPEC.md Q40.337): the
// fields page by page, the table emptied, the rows page by page, the table `ready`. Each call here
// does one of these parts and says whether the slice is over; the place in the run says which part
// is next. The one caller of the runner's slice of pages. What stops an object is judged by the table
// of outcome.ts.
import { isDeepStrictEqual } from 'node:util';
import { intakeLimitsOf } from '@erp/config';
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import type { CollectAnswer } from '../collect.ts';
import {
  joinFields,
  type ReadState,
  readSlice,
  type SliceCode,
  SOURCE_LIMITS,
  type SourceField,
  type SourceNotice,
  type SourceObject,
  type SourcePage,
} from '../sources/index.ts';
import { addSourceInfo, beginObject, cleanText } from '../stage.ts';
import { askPage, firstAsking } from './ask.ts';
import { readFrom } from './from.ts';
import { paceMs, startAnew, turn } from './guard.ts';
import { type ListPage, readList } from './lists.ts';
import { verdictOf } from './outcome.ts';
import {
  type ConnectedSlice,
  isEmptied,
  isOlder,
  isoAfter,
  kept,
  markStale,
  owing,
  PageRefused,
  pause,
  placeOfObject,
  progressOfObject,
  refuseOvertaken,
  rest,
  save,
  saveEnd,
  savePage,
  usedMs,
  waits,
} from './save.ts';
import type { Asking, ObjectPlace, Since } from './state.ts';

/** Null: go on with what is next; else the answer that ends the slice. */
type Step = Promise<CollectAnswer | null>;

// ---------- its fields ----------

/**
 * The pages of fields with the names their columns get in the staged table, unique over all pages
 * and at most `SOURCE_LIMITS.fields`. A name of blanks is none: `beginObject` takes it for that, and
 * would give it another name than the one saved here.
 */
export function namedFields(pages: readonly (readonly SourceField[])[]): {
  pages: SourceField[][];
  notices: SourceNotice[];
} {
  const { fields, notices } = joinFields(
    pages.map((page) => ({
      items: page.map((field) => ({
        ...field,
        column: cleanText(field.column).trim() === '' ? '' : field.column,
      })),
      cursor: null,
    })),
  );
  let from = 0;
  const named = pages.map(({ length }) => {
    from += length;
    return fields.slice(from - length, from);
  });
  return { pages: named, notices };
}

/** The pages this run saved of the fields of an object, from the first one on. */
const savedPages = async (
  tx: TenantReadTx | TenantWriteTx,
  { run }: ConnectedSlice,
  object: string,
): Promise<{ seq: number; items: SourceField[] }[]> =>
  tx.query(
    `select seq, items from tenant.intake_source_info
      where tenant_id = $1::uuid and project_id = $2::uuid and kind = 'fields' and object = $3
        and run_id = $4::uuid
      order by seq`,
    [tx.tenantId, run.projectId, object, run.id],
  );

const fieldsOf = async (slice: ConnectedSlice, object: string): Promise<SourceField[]> =>
  (await slice.ctx.db.read((tx) => savedPages(tx, slice, object))).flatMap(({ items }) => items);

/** Saves a page of fields; the last one gives the columns of all of them their names. */
async function saveFields(
  tx: TenantWriteTx,
  slice: ConnectedSlice,
  object: string,
  { number: seq, items, last }: ListPage<SourceField>,
): Promise<SourceNotice[]> {
  const { projectId, id: runId } = slice.run;
  const write = (page: number, fields: readonly SourceField[]): Promise<void> =>
    addSourceInfo(tx, {
      projectId,
      runId,
      kind: 'fields',
      object,
      seq: page,
      // A field is JSON; its type names no index signature.
      items: fields.map((field) => ({ ...field })),
    });
  if (!last) {
    await write(seq, items);
    return [];
  }
  // Of a try before this one there may be more.
  const before = (await savedPages(tx, slice, object)).filter((page) => page.seq < seq);
  const { pages, notices } = namedFields([...before.map((page) => page.items), items]);
  for (const [i, page] of before.entries()) {
    const named = pages[i] ?? [];
    if (!isDeepStrictEqual(named, page.items)) await write(page.seq, named);
  }
  await write(seq, pages.at(-1) ?? []);
  await tx.query(
    `delete from tenant.intake_source_info
      where tenant_id = $1::uuid and project_id = $2::uuid and kind = 'fields' and object = $3
        and seq > $4::int`,
    [tx.tenantId, projectId, object, seq],
  );
  return notices;
}

async function readFields(slice: ConnectedSlice, at: ObjectPlace): Step {
  const { object } = at;
  const query = { object, params: slice.params };
  const read = await readList(slice, 'fields', query, at, async (tx, page) => {
    slice.told.push(...(await saveFields(tx, slice, object, page)));
    return page.items.length;
  });
  if (read.state === 'done') return null;
  return read.state === 'again' ? rest(slice) : judge(slice, at, read.code);
}

// ---------- its rows ----------

type Changes = SourceObject['changes'];

/**
 * How the source tells the changes of an object, known from the time it mattered (`learnChanges`).
 * The place has no member for it: the word stands in `asking`, which the rows do not use, as the
 * cursor of a list that is over.
 */
const known = (changes: Changes): Asking => ({
  ...firstAsking,
  cursor: changes,
  kept: changes,
  pages: 1,
});
const changesOf = ({ asking, from }: ObjectPlace): string | null =>
  // Only an object read by mark has one.
  from !== null && from.mark !== null ? 'mark' : asking.cursor;

/**
 * From where the object is asked for. One that was started again in this run is read whole: the mark
 * may fail each time. It is known by its count, and after a pause, which sets that to 0, by the size
 * of its pages (`startAnew`).
 */
async function fromOf(slice: ConnectedSlice, { object, size }: ObjectPlace): Promise<Since | null> {
  const { restarts } = progressOfObject(slice.state.progress, object);
  if (restarts > 0 || size !== null) return null;
  const from = await readFrom(slice.ctx.db, slice.project, slice.run);
  return from.get(object)?.since ?? null;
}

/**
 * Asks for the list of objects, one page a call, until it says how the source tells the changes of
 * this one; the rows then go on where they stood. A source that does not say it gets what it gives
 * staged: too many rows cost time, and a row too few would be a change nobody hears of.
 */
async function learnChanges(slice: ConnectedSlice, { object, asking }: ObjectPlace): Step {
  const { open, source, params, clock } = slice;
  const over = await turn(slice);
  if (over) return over;
  const asked = await askPage(open, source, 'objects', { params }, asking, clock.now());
  const isPage = asked.state === 'page';
  const changes = isPage ? asked.items.find(({ key }) => key === object)?.changes : undefined;
  const next = isPage && changes === undefined ? asked.next : null;
  const paced = isoAfter(clock.now(), paceMs(slice));
  await save(slice, {
    action: 'run.changes_told',
    fromVendor: true,
    apply: (_tx, draft) => {
      const at = placeOfObject(draft);
      if (next === null) Object.assign(at, { part: 'rows', asking: known(changes ?? 'since') });
      // The wait is that of the run, below.
      else at.asking = { ...next, notBefore: null };
      draft.place.idle = 0;
      draft.place.notBefore = asked.state === 'wait' ? asked.next.notBefore : paced;
    },
  });
  slice.got = true;
  return null;
}

/**
 * Empties the table and opens it for the pages. `beginObject` commits by itself and knows neither the
 * place of the run nor its signal, so both are asked before every call; a job that is overtaken
 * between the two is noticed by the page of the other one (`refuseEmptied` of save.ts).
 */
async function begin(slice: ConnectedSlice, at: ObjectPlace): Step {
  const { ctx, run } = slice;
  const { object } = at;
  const from = await fromOf(slice, at);
  const columns = (await fieldsOf(slice, object)).map((field) => field.column);
  const table = { projectId: run.projectId, runId: run.id, objectKey: object, name: object };
  for (;;) {
    ctx.signal.throwIfAborted();
    await ctx.db.read((tx) => refuseOvertaken(tx, slice));
    const { done } = await beginObject(ctx.db, ctx.actor, { ...table, columns, empty: true });
    if (done) break;
    if (usedMs(slice) >= slice.budgetMs) return rest(slice);
  }
  await save(slice, {
    action: 'run.begin',
    apply: (_tx, draft) => {
      Object.assign(placeOfObject(draft), { part: 'rows', from, read: null, staged: 0, seq: 0 });
    },
  });
  return null;
}

/** The state before the first page, for a read started again with the size the one before it had. */
const firstReadOf = (size: number): ReadState => ({
  cursor: null,
  done: false,
  mark: null,
  notBefore: null,
  size,
  rows: 0,
  bytes: 0,
  cutCells: 0,
  emptyPages: 0,
  refusals: null,
});

/**
 * Why a page of a read of changes is not saved: `whole`, the source could not keep to the changes, so
 * the object is read anew without them; `changes`, whether its older rows are staged hangs on how the
 * source tells changes, which is asked first.
 */
function unsavedFor(at: ObjectPlace, page: SourcePage): 'whole' | 'changes' | null {
  if (at.from === null) return null;
  if (page.notices?.some(({ code }) => code === 'changes_not_kept')) return 'whole';
  const hasOlder = page.changedAt.some((changedAt) => isOlder(at, changedAt));
  return hasOlder && changesOf(at) === null ? 'changes' : null;
}

async function readRows(slice: ConnectedSlice, at: ObjectPlace): Step {
  const { open, source, params, clock } = slice;
  const { object, from } = at;
  const since = from && { at: from.at, ...(from.mark !== null && { mark: from.mark }) };
  // `read` null: from the first page on.
  const read = at.read ?? (at.size === null ? null : firstReadOf(at.size));
  const fields = await fieldsOf(slice, object);
  const over = await turn(slice);
  if (over) return over;
  const limits = intakeLimitsOf(slice.limits);
  /** What a page could not be saved for: the runner answers `again` for any reason. */
  let failed: { error: unknown } | null = null;
  let unsaved: { why: 'whole' | 'changes'; read: ReadState } | null = null;
  const budgetMs = slice.budgetMs - usedMs(slice);
  const result = await readSlice(
    open,
    { object, fields, params, since, state: read },
    {
      // After a page that is not saved no other one is asked for: the time of the slice is over.
      clock: {
        now: () => (unsaved ? new Date(clock.now().getTime() + budgetMs) : clock.now()),
        sleep: (ms) => clock.sleep(ms),
      },
      budgetMs,
      limits: {
        rows: Math.min(SOURCE_LIMITS.objectRows, limits.rows),
        bytes: Math.min(SOURCE_LIMITS.objectBytes, limits.stagedBytes),
      },
      async onPage(page, state) {
        try {
          const at = placeOfObject(slice.state);
          const why = unsavedFor(at, page);
          if (why !== null) {
            unsaved = { why, read: state };
            slice.owed = state.notBefore;
            return;
          }
          const onlyChanged = changesOf(at) === 'full';
          await kept(slice, at, state.notBefore, () => savePage(slice, page, state, onlyChanged));
          slice.got = true;
          slice.trusted = true;
        } catch (error) {
          failed = { error };
          throw error;
        }
      },
    },
  );
  // Set in the hook, which the compiler does not follow.
  const thrown = failed as { error: unknown } | null;
  if (thrown !== null) throw thrown.error;
  const left = unsaved as { why: 'whole' | 'changes'; read: ReadState } | null;
  if (left?.why === 'whole') return judge(slice, at, 'cursor_expired', left.read);
  if (left !== null) {
    await save(slice, {
      action: 'run.changes_asked',
      apply: (_tx, draft) => {
        Object.assign(placeOfObject(draft), { part: 'begin', asking: firstAsking });
        draft.place.notBefore = owing(slice, draft.place.notBefore);
      },
    });
    slice.got = true;
    return null;
  }
  if (result.state === 'done') return null;
  if (result.state === 'stopped') return judge(slice, at, result.code, result.read);
  const saved = placeOfObject(slice.state).read ?? read;
  // Every page is saved with the state after it, so only a refusal leaves another one.
  const isRefused =
    result.code !== undefined || result.read.size !== (saved?.size ?? source.pace.pageSize);
  if (!isRefused) return rest(slice);
  return waits(slice, result.read.notBefore, (draft) => {
    placeOfObject(draft).read = result.read;
  });
}

// ---------- what stopped it ----------

/**
 * Does what `verdictOf` says when the object `at` could not be read on. `read`: where its rows stand,
 * when it was they that stopped. All but a pause is saved only while the connection is the one that
 * was asked: another one may give what this one refused.
 */
async function judge(
  slice: ConnectedSlice,
  at: ObjectPlace,
  code: SliceCode | 'too_many_items',
  read: ReadState | null = null,
): Step {
  const { object } = at;
  const now = slice.clock.now();
  /** The next question, whatever it is about, waits for the calls of this one. */
  const paced = owing(slice, isoAfter(now, paceMs(slice)));
  const { restarts } = progressOfObject(slice.state.progress, object);
  // A state saved when the source asked for more; the frozen place holds no larger size.
  const size = read === null ? undefined : Math.min(read.size, SOURCE_LIMITS.pageRows);
  const verdict = code === 'too_many_items' ? 'leave_out' : verdictOf(code, restarts);
  switch (verdict) {
    case 'read_again':
      await save(slice, {
        action: 'run.again',
        fromVendor: true,
        apply: (_tx, draft) => {
          startAnew(draft, now, size);
          progressOfObject(draft.progress, object).restarts += 1;
          draft.place.notBefore = paced;
        },
      });
      return null;
    case 'leave_out':
      await save(slice, {
        action: 'run.leave_out',
        fromVendor: true,
        apply: async (tx, { progress, place }) => {
          const told = progressOfObject(progress, object);
          Object.assign(told, { state: 'left_out', rows: 0, code });
          await tx.query(
            `update tenant.intake_objects set state = 'stale'
              where tenant_id = $1::uuid and project_id = $2::uuid and object_key = $3
                and state <> 'stale'`,
            [tx.tenantId, slice.run.projectId, object],
          );
          place.now = null;
          place.idle = 0;
          place.notBefore = paced;
        },
      });
      slice.got = true;
      return null;
    case 'pause':
      return pause(slice, code, (draft) => {
        // Its place is lost: whoever goes on reads the object from its beginning.
        if (code === 'cursor_expired') {
          startAnew(draft, now, size);
          draft.place.notBefore = owing(slice, draft.place.notBefore);
        } else if (read !== null) {
          placeOfObject(draft).read = read;
        }
      });
    case 'end':
      await save(slice, {
        action: 'run.leave',
        fromVendor: true,
        apply: async (tx, { place }) => {
          // Of a read that cannot be finished nothing goes into a plan, objects that were done neither.
          await markStale(tx, slice.run.projectId, []);
          place.claimedAt = null;
        },
      });
      return { state: 'stopped', code };
    case 'ours':
      throw new Error(`intake: a read stopped with ${code}`);
  }
}

// ---------- the parts in their order ----------

/** Does the next part of the object at `at`. */
export async function readObject(slice: ConnectedSlice, at: ObjectPlace): Step {
  try {
    switch (at.part) {
      case 'fields':
        return await readFields(slice, at);
      case 'begin':
        // With a `from` the table is open already, and the rows wait for an answer.
        return await (at.from === null ? begin(slice, at) : learnChanges(slice, at));
      case 'rows':
        return await readRows(slice, at);
      case 'end':
        await kept(slice, at, slice.state.place.notBefore, () => saveEnd(slice));
        return null;
    }
  } catch (error) {
    const here = () => placeOfObject(slice.state);
    if (error instanceof PageRefused) return judge(slice, here(), error.code);
    // Somebody emptied the table: its rows are lost as with a place the vendor no longer takes.
    if (isEmptied(error)) return judge(slice, here(), 'cursor_expired');
    throw error;
  }
}
