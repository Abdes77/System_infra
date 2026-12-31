// Reading a list page by page (autobuild/SPEC.md Q40.338, Q40.341): the fields of an object, and what
// a source says of itself (pipelines, users, files). `askPage` asks for a page, and one commit of
// save.ts keeps it: what the caller's hook writes and the new place stand or fall together. What
// becomes of a list that cannot be read is the caller's (object.ts, collector.ts).
import type { TenantWriteTx } from '@erp/db';
import type { IntakeSource, SourceErrorCode, SourceNotice } from '../sources/index.ts';
import { askPage, firstAsking, type ItemOf, type QueryOf } from './ask.ts';
import { fits, paceMs, startAnew } from './guard.ts';
import { verdictOf } from './outcome.ts';
import {
  againWhen,
  type ConnectedSlice,
  isoAfter,
  kept,
  progressOfObject,
  save,
  waits,
} from './save.ts';
import {
  type ListKind,
  type ListPlace,
  noticed,
  type ObjectPlace,
  READ_MAX,
  type ReadProgress,
  type ReadStateOfRun,
} from './state.ts';

/** A page of a list. `number` counts from 0; `last`: no page comes after it. */
export interface ListPage<T> {
  number: number;
  items: readonly T[];
  notices: readonly SourceNotice[];
  last: boolean;
}

/**
 * Runs inside the commit of the page, after its checks (rev, connection) and before the place is
 * saved; what it writes and the new place stand or fall together. Answers how many of the items it
 * kept. What it has to say beside that goes into `slice.told`.
 */
export type OnListPage<T> = (tx: TenantWriteTx, page: ListPage<T>) => Promise<number>;

type ListProgress = NonNullable<ReadProgress['lists'][ListKind]>;

/** Before the first page of a list. */
export const firstPlaceOfList = (list: ListKind): ListPlace => ({
  list,
  asking: firstAsking,
  restarts: 0,
  failures: 0,
  seq: 0,
});

/** What the person is told of a list; it is there from the first time it is asked for. */
function progressOfList({ lists }: ReadProgress, list: ListKind): ListProgress {
  lists[list] ??= { state: 'reading', items: 0, notices: {} };
  return lists[list];
}

/** Says in a draft that the object or the list of `at` is being read; answers what is told of it. */
function beingRead({ progress }: ReadStateOfRun, at: ListPlace | ObjectPlace) {
  const told =
    'object' in at ? progressOfObject(progress, at.object) : progressOfList(progress, at.list);
  told.state = 'reading';
  return told;
}

/** Starts the list again from its first page, and counts that; nothing it gave so far counts. */
function startAgain(slice: ConnectedSlice, at: ListPlace | ObjectPlace): Promise<void> {
  const now = slice.clock.now();
  return save(slice, {
    action: 'run.again',
    fromVendor: true,
    apply: (_tx, draft) => {
      const { progress, place } = draft;
      if ('object' in at) {
        place.now ??= at;
        startAnew(draft, now);
        progressOfObject(progress, at.object).restarts += 1;
      } else {
        place.now = { ...firstPlaceOfList(at.list), restarts: at.restarts + 1 };
        progress.lists[at.list] = { state: 'reading', items: 0, notices: {} };
      }
      place.idle = 0;
      place.notBefore = isoAfter(now, paceMs(slice));
    },
  });
}

/**
 * Reads on from `at` until the list or the slice ends. Each page: `askPage`, then one commit with
 * `onPage`, its number added to `progress.lists[what].items` (not for `fields`, which the bounds on
 * pages and columns hold), and the new place. After `cursor_expired` the list is started again, three
 * times at most: a list by its own count, `fields` by that of its object. More than `maxItems`: that
 * page is saved and the list ends with `too_many_items`.
 */
export async function readList<K extends 'fields' | ListKind>(
  slice: ConnectedSlice,
  what: K,
  query: QueryOf<K>,
  at: ListPlace | ObjectPlace,
  onPage: OnListPage<ItemOf<K>>,
  { maxItems = READ_MAX.listItems }: { maxItems?: number } = {},
): Promise<
  | { state: 'done' }
  | { state: 'again'; afterSeconds: number }
  | { state: 'stopped'; code: SourceErrorCode | 'too_many_items' }
> {
  const { open, source, clock } = slice;
  const again = () => ({ state: 'again', afterSeconds: againWhen(slice).afterSeconds }) as const;
  let here = at;
  for (;;) {
    // Asked of what is saved, so that a slice after this one knows it too.
    if ('list' in here && (slice.state.progress.lists[here.list]?.items ?? 0) > maxItems) {
      return { state: 'stopped', code: 'too_many_items' };
    }
    if (!(await fits(slice))) return again();
    const place = here;
    const asked = await askPage(open, source, what, query, place.asking, clock.now());
    if (asked.state === 'wait') {
      await waits(slice, asked.next.notBefore, (draft) => {
        beingRead(draft, place);
        draft.place.now = { ...place, asking: asked.next };
      });
      return again();
    }
    if (asked.state === 'stopped') {
      const { code } = asked;
      const restarts =
        'object' in place
          ? progressOfObject(slice.state.progress, place.object).restarts
          : place.restarts;
      if (code === 'too_many_items' || verdictOf(code, restarts) !== 'read_again') return asked;
      await startAgain(slice, place);
      slice.got = true;
    } else {
      const { items, notices, next } = asked;
      const now = clock.now();
      const notBefore = next === null ? isoAfter(now, paceMs(slice)) : next.notBefore;
      const last = next === null;
      await kept(slice, place, notBefore, () =>
        save(slice, {
          action: what === 'fields' ? 'run.fields' : 'run.list',
          fromVendor: true,
          apply: async (tx, draft) => {
            slice.told = [];
            const n = await onPage(tx, { number: place.seq, items, notices, last });
            const told = beingRead(draft, place);
            told.notices = noticed(told.notices, [...notices, ...slice.told]);
            const after = { asking: next ?? firstAsking, seq: place.seq + 1, failures: 0 };
            if ('object' in place) {
              draft.place.now = last
                ? { ...place, ...after, part: 'begin', seq: 0 }
                : { ...place, ...after };
            } else {
              const list = progressOfList(draft.progress, place.list);
              list.items += n;
              const isWhole = last && list.items <= maxItems;
              if (isWhole) list.state = 'done';
              draft.place.now = isWhole ? null : { ...place, ...after };
            }
            draft.place.idle = 0;
            draft.place.notBefore = notBefore;
          },
        }),
      );
      slice.got = true;
      slice.trusted = true;
      const { now: saved } = slice.state.place;
      if (last && (saved === null || 'object' in saved)) return { state: 'done' };
    }
    here = slice.state.place.now ?? here;
  }
}

/**
 * The next list of this run, or null: asked before the objects and after them, `progress` says which
 * it is. No list of a source is read yet.
 */
export function nextList(
  _source: IntakeSource,
  _progress: ReadProgress,
): Exclude<ListKind, 'objects'> | null {
  return null;
}

/** What becomes of a page of such a list. None is asked for yet (`nextList`), so none is kept. */
export function onListPage(
  kind: Exclude<ListKind, 'objects'>,
  _at: { projectId: string; runId: string },
): OnListPage<unknown> {
  throw new Error(`intake: no source is asked for its ${kind} yet`);
}
