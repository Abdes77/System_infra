// For whom and from whom a connected project is read, asked in every slice (autobuild/SPEC.md
// Q40.339): the owner of the project still has the right, the keys are on, and the connection leads
// to the same account at the vendor as before. Rows of two accounts never stand in one table: their
// ids are the same numbers.
//
// The connection is read before the account is asked for. Whoever edits it or signs in meanwhile is
// noticed by the commit of the next page, which compares with what was read here.
import type { JsonObject, TenantWriteTx } from '@erp/db';
import { readConnection } from '../../connectors/store.ts';
import type { Recipient } from '../../notifications/recipient.ts';
import type { CollectAnswer } from '../collect.ts';
import { nextWait, type SourceErrorCode } from '../sources/index.ts';
import type { SourceConfig } from '../store.ts';
import { askAccount } from './ask.ts';
import {
  boundTo,
  type ConnectedSlice,
  firstPlaceOf,
  isoAfter,
  isSameConnection,
  markStale,
  pause,
  rest,
  save,
  usedMs,
  waitingObject,
  waits,
} from './save.ts';
import type { ListPlace, ObjectPlace, ReadStateOfRun } from './state.ts';

/** How old the answer to the question for the account may be at the first page of a slice. */
const ACCOUNT_MS = 60_000;
/** The longest wait inside a slice; a longer one ends it. As in sources/run.ts. */
const WAIT_IN_SLICE_MS = 2_000;

/** The right to use connections, which the procedures ask for too (projects.ts). */
export const mayRead = (owner: Recipient): boolean =>
  owner.access.grants['config.edit.workflows'] === true;

/** The longest one question to the vendor may take. */
const worstMs = ({ source: { pace } }: ConnectedSlice): number => pace.maxCalls * pace.timeoutMs;
/** What the calls of one question ask to be waited for before the next one. */
export const paceMs = ({ source: { pace } }: ConnectedSlice): number =>
  pace.maxCalls * pace.minIntervalMs;

/** Waits until the vendor may be asked; false when the slice has no time left for that. */
export async function fits(slice: ConnectedSlice): Promise<boolean> {
  for (;;) {
    const { notBefore } = slice.state.place;
    const leftMs = notBefore === null ? 0 : Date.parse(notBefore) - slice.clock.now().getTime();
    const waitMs = Math.max(0, leftMs);
    const hasTime = usedMs(slice) + waitMs + worstMs(slice) < slice.budgetMs;
    if (waitMs > WAIT_IN_SLICE_MS || !hasTime) return false;
    if (waitMs === 0) return true;
    await slice.clock.sleep(waitMs);
  }
}

/** As `fits`, with the answer that ends the slice; null: the vendor may be asked. */
export const turn = async (slice: ConnectedSlice): Promise<CollectAnswer | null> =>
  (await fits(slice)) ? null : rest(slice);

/**
 * Reads the object under way again from its fields on; nothing it got so far counts, but for the
 * `size` of its pages: what was too large once is so again.
 */
export function startAnew(draft: ReadStateOfRun, now: Date, size?: number): void {
  const under = draft.place.now;
  if (under === null || !('object' in under)) return;
  const told = draft.progress.objects[under.object];
  if (told === undefined) return;
  const { restarts } = told;
  draft.progress.objects[under.object] = { ...waitingObject(), state: 'reading', restarts };
  draft.place.now = {
    ...firstPlaceOf(under.object, now),
    size: size ?? under.read?.size ?? under.size,
  };
}

/**
 * Forgets all this run has read: without an id of the account nobody can say whether the one who
 * signed in now is the one from before.
 */
async function forgetAll(
  tx: TenantWriteTx,
  { run, project }: ConnectedSlice,
  { progress, place }: ReadStateOfRun,
): Promise<void> {
  await markStale(tx, run.projectId, []);
  await tx.query(
    'delete from tenant.intake_source_info where tenant_id = $1::uuid and project_id = $2::uuid',
    [tx.tenantId, run.projectId],
  );
  for (const object of progress.order) {
    if (project.sourceConfig.objects.length === 0) delete progress.objects[object];
    else progress.objects[object] = waitingObject();
  }
  if (project.sourceConfig.objects.length === 0) progress.order = [];
  progress.lists = {};
  place.found = [];
  place.now = null;
}

/** The vendor did not say whose account it is: asked again later, or a pause. */
async function accountRefused(
  slice: ConnectedSlice,
  at: ObjectPlace | ListPlace,
  { code, waitMs: askedMs = 0 }: { code: SourceErrorCode; waitMs?: number },
): Promise<CollectAnswer> {
  const now = slice.clock.now();
  const { tries, firstRefusedAt } = at.asking;
  const first = firstRefusedAt ?? now.toISOString();
  const next = nextWait(code, tries + 1, first, now);
  if (!next.again) return pause(slice, next.code);
  const waitMs = Math.max(next.afterSeconds * 1_000, paceMs(slice), askedMs);
  return waits(slice, isoAfter(now, waitMs), ({ place }) => {
    // Counted where the refusals of a list are; one that comes ends the count.
    place.now = { ...at, asking: { ...at.asking, tries: tries + 1, firstRefusedAt: first } };
  });
}

const saveAccount = (tx: TenantWriteTx, projectId: string, config: SourceConfig) =>
  tx.query(
    `update tenant.intake_projects set source_config = $3::jsonb
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, projectId, JSON.stringify(config satisfies JsonObject)],
  );

/**
 * Whether the connection is the one this run reads. Null: it is, and its account was asked for
 * lately enough; otherwise the answer that ends the slice. `at` is what is read next: a refusal is
 * counted there.
 */
export async function holdConnection(
  slice: ConnectedSlice,
  at: ObjectPlace | ListPlace,
): Promise<CollectAnswer | null> {
  const { ctx, run, clock, source, open } = slice;
  const isLate = (): boolean => {
    const { checkedAt } = slice.state.place;
    const now = clock.now().getTime();
    // A time ahead of this clock is no newer answer.
    return checkedAt === null || !(Math.abs(now - Date.parse(checkedAt)) <= ACCOUNT_MS);
  };
  if (slice.held && (slice.trusted || !isLate())) return null;

  const { connectionId } = slice.project;
  const bound = slice.state.place.binding;
  const row = await readConnection(ctx.db, connectionId);
  const seen = await ctx.db.read((tx) => boundTo(tx, row));
  if (
    seen === null ||
    seen.connector !== open.connector ||
    (bound !== null && (bound.connector !== seen.connector || bound.host !== seen.host))
  ) {
    return pause(slice, 'connection_off');
  }
  const isSame = isSameConnection(bound, seen);
  if (isSame && !isLate()) {
    slice.held = true;
    return null;
  }

  const over = await turn(slice);
  if (over) return over;
  const askedAt = clock.now().toISOString();
  const asked = await askAccount(open, source);
  if (!asked.ok) return accountRefused(slice, at, asked);
  const { id, label } = asked.value;
  const config = slice.project.sourceConfig;
  const chosen = config.account;
  if ((chosen !== null && chosen.id !== id) || (bound !== null && bound.account !== id)) {
    return pause(slice, 'connection_off');
  }
  const project = { ...slice.project, sourceConfig: { ...config, account: { id, label } } };
  const now = clock.now();
  await save(slice, {
    action: 'run.account',
    apply: async (tx, draft) => {
      const { place } = draft;
      place.binding = { ...seen, account: id };
      place.checkedAt = askedAt;
      place.notBefore = isoAfter(now, paceMs(slice));
      if (chosen === null) await saveAccount(tx, run.projectId, project.sourceConfig);
      if (id === null) {
        // Tables of an earlier run may be of another person, and so may what this run has read.
        if (bound === null) await markStale(tx, run.projectId, []);
        else if (!isSame) await forgetAll(tx, slice, draft);
      } else if (bound !== null && bound.pin !== seen.pin) startAnew(draft, now);
      const under = place.now;
      // The refusals of a list of fields are the vendor's too, and only a page of it ends them.
      if (under !== null && 'object' in under && under.part !== 'fields') {
        under.asking = { ...under.asking, tries: 0, firstRefusedAt: null };
      }
    },
  });
  if (chosen === null) slice.project = project;
  slice.held = true;
  return null;
}
