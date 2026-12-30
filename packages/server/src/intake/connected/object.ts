// One object of a connected project, from its fields to its end (autobuild/SPEC.md Q40.337): the
// fields page by page, the table emptied, the rows page by page, the table `ready`. Each call here
// does one of these parts and says whether the slice is over; the place in the run says which part
// is next. The one caller of the runner's slice of pages.
import { isDeepStrictEqual } from 'node:util';
import { intakeLimitsOf } from '@erp/config';
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import type { CollectAnswer } from '../collect.ts';
import {
  joinFields,
  readSlice,
  SOURCE_LIMITS,
  type SourceField,
  type SourceNotice,
} from '../sources/index.ts';
import { addSourceInfo, beginObject, cleanText } from '../stage.ts';
import { IntakeConflictError } from '../store.ts';
import { askPage, firstAsking } from './ask.ts';
import { paceMs, startAnew, turn } from './guard.ts';
import {
  type ConnectedSlice,
  ConnectionChanged,
  isoAfter,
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
import { noticed, type ObjectPlace, READ_MAX } from './state.ts';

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
  { object, seq }: ObjectPlace,
  items: SourceField[],
  isLast: boolean,
): Promise<SourceNotice[]> {
  const { projectId, id: runId } = slice.run;
  const write = (page: number, fields: SourceField[]): Promise<void> =>
    addSourceInfo(tx, {
      projectId,
      runId,
      kind: 'fields',
      object,
      seq: page,
      // A field is JSON; its type names no index signature.
      items: fields.map((field) => ({ ...field })),
    });
  if (!isLast) {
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
  const { open, source, params, clock } = slice;
  const { object } = at;
  const over = await turn(slice);
  if (over) return over;
  const asked = await askPage(open, source, 'fields', { object, params }, at.asking, clock.now());
  if (asked.state === 'stopped') {
    const { code } = asked;
    return pause(slice, code, (draft) => startAnew(draft, clock.now()));
  }
  if (asked.state === 'wait') {
    return waits(slice, asked.next.notBefore, ({ progress, place }) => {
      place.now = { ...at, asking: asked.next };
      progressOfObject(progress, object).state = 'reading';
    });
  }
  const { items, notices, next } = asked;
  const now = clock.now();
  await save(slice, {
    action: 'run.fields',
    fromVendor: true,
    apply: async (tx, { progress, place }) => {
      const more = await saveFields(tx, slice, at, items, next === null);
      place.now = {
        ...at,
        asking: next ?? firstAsking,
        ...(next === null ? { part: 'begin', seq: 0 } : { seq: at.seq + 1 }),
      };
      place.idle = 0;
      place.notBefore = next === null ? isoAfter(now, paceMs(slice)) : next.notBefore;
      const told = progressOfObject(progress, object);
      told.state = 'reading';
      told.notices = noticed(told.notices, [...notices, ...more]);
    },
  });
  slice.got = true;
  slice.trusted = true;
  return null;
}

// ---------- its rows ----------

/**
 * Empties the table and opens it for the pages. `beginObject` commits by itself and knows neither the
 * place of the run nor its signal, so both are asked before every call; a job that is overtaken
 * between the two is noticed by the page of the other one (`refuseEmptied` of save.ts).
 */
async function begin(slice: ConnectedSlice, { object }: ObjectPlace): Step {
  const { ctx, run } = slice;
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
      Object.assign(placeOfObject(draft), { part: 'rows', read: null, staged: 0, seq: 0 });
    },
  });
  return null;
}

async function readRows(slice: ConnectedSlice, at: ObjectPlace): Step {
  const { open, source, params, clock } = slice;
  const { object, read } = at;
  const fields = await fieldsOf(slice, object);
  const over = await turn(slice);
  if (over) return over;
  const limits = intakeLimitsOf(slice.limits);
  /** What a page could not be saved for: the runner answers `again` for any reason. */
  let failed: { error: unknown } | null = null;
  const result = await readSlice(
    open,
    { object, fields, params, since: null, state: read },
    {
      clock,
      budgetMs: slice.budgetMs - usedMs(slice),
      limits: {
        rows: Math.min(SOURCE_LIMITS.objectRows, limits.rows),
        bytes: Math.min(SOURCE_LIMITS.objectBytes, limits.stagedBytes),
      },
      async onPage(page, state) {
        try {
          await savePage(slice, page, state);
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
  const kept = failed as { error: unknown } | null;
  if (kept !== null) throw kept.error;
  if (result.state === 'done') return null;
  const now = clock.now();
  if (result.state === 'stopped') {
    return pause(slice, result.code, (draft) => {
      // Its place is lost: whoever goes on reads the object from its beginning.
      if (result.code === 'cursor_expired') startAnew(draft, now);
      else placeOfObject(draft).read = result.read;
    });
  }
  const saved = placeOfObject(slice.state).read;
  // Every page is saved with the state after it, so only a refusal leaves another one.
  const isRefused =
    result.code !== undefined || result.read.size !== (saved?.size ?? source.pace.pageSize);
  if (!isRefused) return rest(slice);
  return waits(slice, result.read.notBefore, (draft) => {
    placeOfObject(draft).read = result.read;
  });
}

// ---------- the parts in their order ----------

/** The table is not as our last commit left it: the object is read again, a few times at most. */
async function readAgain(slice: ConnectedSlice): Step {
  const now = slice.clock.now();
  const { object } = placeOfObject(slice.state);
  if (progressOfObject(slice.state.progress, object).restarts >= READ_MAX.restarts) {
    return pause(slice, 'cursor_expired', (draft) => startAnew(draft, now));
  }
  await save(slice, {
    action: 'run.again',
    apply: (_tx, draft) => {
      startAnew(draft, now);
      progressOfObject(draft.progress, object).restarts += 1;
    },
  });
  return null;
}

const isEmptied = (error: unknown): boolean =>
  error instanceof IntakeConflictError && error.reason.startsWith('object_');

/** Does the next part of the object at `at`. */
export async function readObject(slice: ConnectedSlice, at: ObjectPlace): Step {
  try {
    switch (at.part) {
      case 'fields':
        return await readFields(slice, at);
      case 'begin':
        return await begin(slice, at);
      case 'rows':
        return await readRows(slice, at);
      case 'end':
        await saveEnd(slice);
        return null;
    }
  } catch (error) {
    if (error instanceof ConnectionChanged) {
      // Nothing of the page was written. The next one comes after the account was asked anew.
      slice.held = false;
      slice.trusted = false;
      await save(slice, {
        action: 'run.doubt',
        apply: (_tx, { place }) => {
          place.checkedAt = null;
        },
      });
      return null;
    }
    if (error instanceof PageRefused) return pause(slice, error.code);
    if (isEmptied(error)) return readAgain(slice);
    throw error;
  }
}
