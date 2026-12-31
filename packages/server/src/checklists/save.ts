// Saving a checklist (docs/design/part-50.md 6.2, points 1 to 7; autobuild/SPEC.md Q50.105, Q50.118).
//
// - An answer is saved per point, with `base`, the version of the answer the person saw. Whoever saw
//   the stored one replaces it, also with the same answer, which is theirs from then on. Of two
//   answers of the same person (or the same link) the later one wins, whatever they saw. Two people
//   who disagree are both kept: the stored answer stays and the other becomes its `rival`. A third
//   one goes to the history. Nothing is refused, nothing is lost.
// - `answered_at` comes from a device whose clock may be wrong. It is cut to now and decides between
//   two answers of the same person only.
// - A save that changes anything raises `checklists.version` by one, and every answer it stores or
//   changes takes that number. An answer never counts on from its own row: after a restore no `base`
//   from before it fits (`packages/server-admin/src/restore/versions.ts`).
// - Completing is refused with what is missing; what was saved in the same call stays saved.
// - A command is remembered also when it changed nothing. The same one again writes nothing and is
//   answered with the state as it is now.
//
// Order of locks: the command, the record, the checklist, the files (`access.ts`). Everything is
// decided under the lock on the checklist. Audit rows, events and refusals hold ids, the keys of
// points, versions, codes and counts: never an answer or a note.
import {
  type Change,
  claimCommand,
  commitChange,
  completeCommand,
  type Json,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  writeEvent,
} from '@erp/db';
import {
  type Answer,
  CHECKLIST_LIMITS,
  type ChecklistDoc,
  type ChecklistPhoto,
  checkAnswer,
  type ItemAnswer,
  incomplete,
  type Missing,
} from '@erp/preparation';
import { unstorableText } from '../storable-text.ts';
import { accessTo, type ChecklistCaller, type ChecklistRow, holdChecklist } from './access.ts';
import { type GivenAnswer, keepInHistory, type PastAnswer } from './history.ts';
import {
  addPhotos,
  CHECKLIST_PHOTOS_ADDED,
  type PhotoContext,
  type PhotoInput,
  type PhotosFrom,
  photosPossible,
} from './photos.ts';
import { CHECKLIST_KIND } from './start.ts';

/** The action of the audit row of a save. */
export const SAVE = 'checklist.save';
/** The topics; the payload of both is `{ id }`, the checklist's. */
export const CHECKLIST_SAVED = 'checklist.saved';
export const CHECKLIST_COMPLETED = 'checklist.completed';

const { saveBytes, saveAnswers, savePhotos } = CHECKLIST_LIMITS;

export interface AnswerInput extends Answer {
  itemKey: string;
  /** The version of the answer the person saw; null or 0: they saw none. */
  base: number | null;
  /** When they typed it, by the clock of their device. */
  answeredAt: Date;
}
export interface SaveInput {
  answers: readonly AnswerInput[];
  photos: readonly PhotoInput[];
  complete?: boolean;
}
/**
 * `same`: it is the stored answer already, which the person had not seen; `rival`: it stands beside the answer of somebody else;
 * `kept_in_history`: it is neither. Of a repeated command the last one means only that: it is not
 * the stored answer and not the rival now.
 */
export type SaveOutcome = 'stored' | 'same' | 'rival' | 'kept_in_history';
/** `version`: of the stored answer of the point as it is now; 0 while there is none. */
export type SavedItem = { itemKey: string; version: number; outcome: SaveOutcome };
export type NotComplete = null | 'missing' | 'two_answers';
export interface SavedState {
  /** The checklist's. */
  version: number;
  complete: boolean;
  items: SavedItem[];
  /** What stands between it and "complete". */
  missing: Missing[];
  /** Why it was not completed, when that was asked. */
  reason: NotComplete;
}

type Runner = Pick<TenantReadTx, 'tenantId' | 'query'>;
type SaveContext = PhotoContext & { tx: TenantWriteTx };
type SavedChecklist = Pick<
  ChecklistRow,
  'id' | 'templateVersionId' | 'state' | 'locked' | 'version'
>;

const refuse = (path: string, code: string): ValidationError =>
  new ValidationError([{ path, code }]);

// ---------- the input ----------

/** Refuses an input over the limits of one save; the bytes are those of the input as it was read. */
export function checkSize({ answers, photos }: SaveInput): void {
  if (answers.length > saveAnswers) throw refuse('answers', 'too_large');
  if (photos.length > savePhotos) throw refuse('photos', 'too_large');
  if (Buffer.byteLength(JSON.stringify({ answers, photos })) > saveBytes) {
    throw refuse('answers', 'too_large');
  }
}

/** A note of nothing but spaces says nothing. */
const noteOf = (note: string | null): string | null =>
  typeof note === 'string' && note.trim() === '' ? null : note;

/** The answers with their notes as they are stored; every fault of any of them is thrown together. */
function checkedAnswers(doc: ChecklistDoc, answers: readonly AnswerInput[]): AnswerInput[] {
  const items = new Map(doc.sections.flatMap((s) => s.items).map((item) => [item.key, item]));
  const issues: { path: string; code: string }[] = [];
  const seen = new Set<string>();
  const checked = answers.map((given, n) => {
    const at = `answers.${n}`;
    const answer = { ...given, note: noteOf(given.note) };
    const item = items.get(given.itemKey);
    if (item === undefined) {
      issues.push({ path: `${at}.itemKey`, code: 'unknown_item' });
      return answer;
    }
    if (seen.has(given.itemKey)) issues.push({ path: `${at}.itemKey`, code: 'duplicate_item' });
    seen.add(given.itemKey);
    for (const { path, code } of checkAnswer(item, answer)) {
      issues.push({ path: `${at}.${path}`, code });
    }
    for (const member of ['value', 'note'] as const) {
      const text = answer[member];
      if (typeof text === 'string' && unstorableText(text)) {
        issues.push({ path: `${at}.${member}`, code: 'characters' });
      }
    }
    if (Number.isNaN(given.answeredAt.getTime())) {
      issues.push({ path: `${at}.answeredAt`, code: 'invalid_date' });
    }
    return answer;
  });
  if (issues.length > 0) throw new ValidationError(issues);
  return checked;
}

// ---------- what is stored ----------

type Rival = GivenAnswer & { version: number };
/** The answer of a point as its row holds it, with the one that stands beside it. */
export type StoredAnswer = GivenAnswer & { version: number; rival: Rival | null };

/** The document of the version the checklist was started from. */
async function docOf(tx: Runner, versionId: string): Promise<ChecklistDoc> {
  const [row] = await tx.query<{ doc: ChecklistDoc }>(
    `select doc from tenant.checklist_template_versions
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, versionId],
  );
  if (row === undefined) throw new Error('checklist: its version of the template is not there');
  return row.doc;
}

/** The answers of the checklist by the key of their point. */
export async function answersOf(
  tx: Runner,
  checklistId: string,
): Promise<Map<string, StoredAnswer>> {
  const rows = await tx.query<StoredAnswer & { itemKey: string }>(
    `select item_key as "itemKey", state, value, note, answered_by::text as "by",
            link_id::text as "linkId", version, rival,
            to_char(answered_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "at"
       from tenant.checklist_answers where tenant_id = $1::uuid and checklist_id = $2::uuid`,
    [tx.tenantId, checklistId],
  );
  return new Map(rows.map(({ itemKey, ...answer }) => [itemKey, answer]));
}

/** What still stands between the checklist and "complete", by its rows as they are now. */
export const openPoints = async (
  c: PhotoContext & { tx: Runner },
  checklist: Pick<ChecklistRow, 'id' | 'templateVersionId'>,
): Promise<Missing[]> => openIn(c, checklist.id, await docOf(c.tx, checklist.templateVersionId));

const openIn = async (
  c: PhotoContext & { tx: Runner },
  checklistId: string,
  doc: ChecklistDoc,
): Promise<Missing[]> => {
  const { answers, photos } = await givenTo(c.tx, checklistId);
  return incomplete(doc, answers, photos, { photosPossible: photosPossible(c) });
};

/** An open point at the lock: also one whose photo the virus check has not judged yet. */
export type OpenAtLock = Omit<Missing, 'missing'> & {
  missing: Missing['missing'] | 'photo_not_checked';
};

/**
 * What stands between a checklist and its lock: what `openPoints` says, and each point that the
 * virus check can still open. A save counts a photo that is being checked, because it can be repaired;
 * after the lock nothing can. So the points must hold however the check decides: when it refuses all
 * of them, and when one of a point passes alone, which can ask for more photos than none at all.
 */
export async function openAtLock(
  c: PhotoContext & { tx: Runner },
  { id, templateVersionId }: Pick<ChecklistRow, 'id' | 'templateVersionId'>,
): Promise<OpenAtLock[]> {
  const doc = await docOf(c.tx, templateVersionId);
  const { answers, photos } = await givenTo(c.tx, id);
  const openWith = (as: readonly ChecklistPhoto[]) =>
    incomplete(doc, answers, as, { photosPossible: photosPossible(c) });
  const waits = ({ scan, setAside }: ChecklistPhoto) =>
    setAside === null && (scan === 'scanning' || scan === 'uploading');
  const judged = photos.filter((photo) => !waits(photo));
  const waiting = new Map(photos.filter(waits).map((photo) => [photo.itemKey, photo]));
  const open = openWith(photos);
  const known = new Set(open.filter((p) => p.missing === 'photo').map((p) => p.itemKey));
  const unchecked = new Set(
    [...openWith(judged), ...openWith([...judged, ...waiting.values()])].flatMap(
      ({ itemKey, missing }) => (missing === 'photo' && !known.has(itemKey) ? [itemKey] : []),
    ),
  );
  return [
    ...open,
    ...[...unchecked].map((itemKey) => ({ itemKey, missing: 'photo_not_checked' as const })),
  ];
}

/** The answers and all photos of the checklist, as `incomplete` takes them. */
async function givenTo(
  tx: Runner,
  checklistId: string,
): Promise<{ answers: ItemAnswer[]; photos: ChecklistPhoto[] }> {
  const answers = await answersOf(tx, checklistId);
  // A photo whose file is gone counts as one that failed, as everywhere.
  const photos = await tx.query<Pick<ChecklistPhoto, keyof ChecklistPhoto>>(
    `select p.item_key as "itemKey", p.set_aside_reason as "setAside",
            coalesce(f.status, 'failed') as scan
       from tenant.checklist_photos p
       left join tenant.file_objects f on f.tenant_id = p.tenant_id and f.id = p.file_id
      where p.tenant_id = $1::uuid and p.checklist_id = $2::uuid`,
    [tx.tenantId, checklistId],
  );
  const given = [...answers].map(([itemKey, { state, value, note, rival }]) => ({
    ...{ itemKey, state, value, note },
    rival: rival !== null,
  }));
  return { answers: given, photos };
}

const notCompleteFor = (missing: readonly Missing[]): NotComplete => {
  if (missing.length === 0) return null;
  return missing.every((one) => one.missing === 'two_answers') ? 'two_answers' : 'missing';
};

/** Now by the database, asked while the checklist is held: of two saves the second is never earlier. */
async function nowOf(tx: Runner): Promise<number> {
  const [row] = await tx.query<{ at: string }>(
    `select to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "at"`,
  );
  return Date.parse(String(row?.at));
}

// ---------- the rules for one answer ----------

const sameAnswer = (a: Answer, b: Answer): boolean =>
  a.state === b.state && a.value === b.value && a.note === b.note;
const isEmpty = (a: Answer): boolean => a.state === null && a.value === null && a.note === null;
/** The same person or the same link. Who is neither (an API key) is nobody's equal. */
const sameGiver = (a: GivenAnswer, b: GivenAnswer): boolean =>
  a.by !== null ? a.by === b.by : a.linkId !== null && a.linkId === b.linkId;

interface Ruling {
  outcome: SaveOutcome;
  /** The row of the point as it will be; absent: it stays as it is. */
  next?: StoredAnswer;
  past?: Omit<PastAnswer, 'itemKey'>[];
}

/** Points 2 to 5 of 6.2 for one answer; `version` is the number this save has if it changes anything. */
function judge(
  stored: StoredAnswer | undefined,
  given: GivenAnswer,
  base: number | null,
  version: number,
): Ruling {
  if (stored === undefined) {
    if (isEmpty(given)) return { outcome: 'same' };
    return { outcome: 'stored', next: { ...given, version, rival: null } };
  }
  const { rival, ...present } = stored;
  const ownRival = rival !== null && sameGiver(rival, given);
  // Asked before the values are compared (point 2 before point 3): the same answer given again by
  // who saw the stored one is theirs from now on, with its time. One typed before it that arrives
  // late is then the older one of theirs, or that of somebody who disagrees.
  const seen = base === stored.version;
  if (!seen && sameAnswer(stored, given)) {
    // Whoever disagreed says the same by now: their other answer is an earlier one of theirs.
    if (!ownRival || given.at < rival.at) return { outcome: 'same' };
    return {
      outcome: 'stored',
      next: { ...present, version, rival: null },
      past: [{ ...rival, why: 'replaced' }],
    };
  }

  if (seen || sameGiver(stored, given)) {
    if (!seen && given.at < stored.at) {
      return { outcome: 'kept_in_history', past: [{ ...given, version, why: 'replaced' }] };
    }
    // Nobody disagrees with themself, and two answers that say the same are one.
    const settled = rival !== null && (ownRival || sameAnswer(rival, given));
    return {
      outcome: 'stored',
      next: { ...given, version, rival: settled ? null : rival },
      past: [
        { ...present, why: 'replaced' },
        ...(settled ? [{ ...rival, why: 'replaced' as const }] : []),
      ],
    };
  }

  const beside: StoredAnswer = { ...present, version, rival: { ...given, version } };
  if (rival === null) return { outcome: 'rival', next: beside };
  // Theirs given again later takes the later time, so that one typed in between is the older one.
  if (sameAnswer(rival, given) && !(ownRival && given.at > rival.at)) return { outcome: 'rival' };
  if (!ownRival) {
    return { outcome: 'kept_in_history', past: [{ ...given, version, why: 'third' }] };
  }
  if (given.at < rival.at) {
    return { outcome: 'kept_in_history', past: [{ ...given, version, why: 'replaced' }] };
  }
  return { outcome: 'rival', next: beside, past: [{ ...rival, why: 'replaced' }] };
}

// ---------- writing ----------

const WRITE = `insert into tenant.checklist_answers
    (tenant_id, checklist_id, item_key, state, value, note, answered_by, link_id, answered_at,
     rival, version)
  select $1::uuid, $2::uuid, n."itemKey", n.state, n.value, n.note, n."by", n."linkId", n."at",
         n.rival, n.version
    from jsonb_to_recordset($3::jsonb)
           as n("itemKey" text, state text, value jsonb, note text, "by" uuid, "linkId" uuid,
                "at" timestamptz, rival jsonb, version int)
  on conflict (tenant_id, checklist_id, item_key) do update
    set state = excluded.state, value = excluded.value, note = excluded.note,
        answered_by = excluded.answered_by, link_id = excluded.link_id,
        answered_at = excluded.answered_at, rival = excluded.rival, version = excluded.version`;

/** Writes these answers in the place of those that are there. The checklist is held. */
export async function writeAnswers(
  tx: TenantWriteTx,
  checklistId: string,
  rows: readonly (StoredAnswer & { itemKey: string })[],
): Promise<void> {
  if (rows.length > 0) await tx.query(WRITE, [tx.tenantId, checklistId, JSON.stringify(rows)]);
}

/** Raises the number of the checklist by one, and makes it complete with `completed`. */
export async function raise(
  tx: TenantWriteTx,
  checklistId: string,
  completed: { by: string | null } | null,
): Promise<number> {
  const [row] = await tx.query<{ version: number }>(
    `update tenant.checklists
        set version = version + 1,
            state = case when $3::boolean then 'complete' else state end,
            completed_by = case when $3::boolean then $4::uuid else completed_by end,
            completed_at = case when $3::boolean then now() else completed_at end
      where tenant_id = $1::uuid and id = $2::uuid returning version`,
    [tx.tenantId, checklistId, completed !== null, completed?.by ?? null],
  );
  if (row === undefined) throw new Error('checklist: the row that is held is not there');
  return Number(row.version);
}

/**
 * Makes a checklist complete, raises its version and writes the event. The caller holds its row and
 * has asked `openPoints` under that lock; `by` is null for a link.
 */
export async function completeChecklist(
  tx: TenantWriteTx,
  { id, by }: { id: string; by: string | null },
): Promise<number> {
  const version = await raise(tx, id, { by });
  await writeEvent(tx, { topic: CHECKLIST_COMPLETED, payload: { id } });
  return version;
}

/** What a save did, for the audit row of its caller. */
export interface Saved extends SavedState {
  /** Something was written. */
  changed: boolean;
  photosAdded: number;
}

/**
 * The save itself, in the caller's change, after it asked for the right to fill in and while it
 * holds the row of the checklist. A refusal is thrown and ends the change. The caller writes the
 * audit row and the event of the save.
 */
export async function saveIn(
  c: SaveContext,
  i: { checklist: SavedChecklist; from: PhotosFrom; save: SaveInput },
): Promise<Saved> {
  const { tx } = c;
  const { checklist, from, save } = i;
  const { id } = checklist;
  if (checklist.locked) throw refuse('id', 'locked');
  if (checklist.state === 'complete') throw refuse('id', 'complete');

  const doc = await docOf(tx, checklist.templateVersionId);
  const answers = checkedAnswers(doc, save.answers);
  const added = await addPhotos(c, { checklist, photos: save.photos, from });
  const stored = await answersOf(tx, id);
  const now = await nowOf(tx);
  const next = Number(checklist.version) + 1;
  const by = 'userId' in from ? from.userId : null;
  const linkId = 'linkId' in from ? from.linkId : null;

  const items: SavedItem[] = [];
  const rows: (StoredAnswer & { itemKey: string })[] = [];
  const past: PastAnswer[] = [];
  for (const { itemKey, base, state, value, note, answeredAt } of answers) {
    // Neither later than now nor before 1970, which some clocks and no database would write.
    const at = new Date(Math.max(0, Math.min(answeredAt.getTime(), now))).toISOString();
    const before = stored.get(itemKey);
    const ruling = judge(before, { state, value, note, by, linkId, at }, base, next);
    if (ruling.next !== undefined) rows.push({ itemKey, ...ruling.next });
    for (const answer of ruling.past ?? []) past.push({ itemKey, ...answer });
    const { version } = ruling.next ?? before ?? { version: 0 };
    items.push({ itemKey, version, outcome: ruling.outcome });
  }
  await writeAnswers(tx, id, rows);
  await keepInHistory(tx, id, past);
  if (added.length > 0) await writeEvent(tx, { topic: CHECKLIST_PHOTOS_ADDED, payload: { id } });

  const missing = await openIn(c, id, doc);
  const complete = save.complete === true && missing.length === 0;
  const changed = rows.length > 0 || past.length > 0 || added.length > 0;
  // One raise for the whole save, to the number its answers have.
  let version = Number(checklist.version);
  if (complete) version = await completeChecklist(tx, { id, by });
  else if (changed) version = await raise(tx, id, null);
  return {
    ...{ version, complete, items, missing },
    reason: save.complete === true ? notCompleteFor(missing) : null,
    ...{ changed: changed || complete, photosAdded: added.length },
  };
}

/** The audit row of a save: ids, the keys of points, versions and counts. */
export const auditOf = (
  checklistId: string,
  { items, version, complete, photosAdded }: Saved,
): { [key: string]: Json } => ({
  ...{ checklistId, version, completed: complete, photos: photosAdded },
  items: items.map(({ itemKey, version: number, outcome }) => ({
    ...{ itemKey, version: number, outcome },
  })),
});

// ---------- the procedure ----------

export type SaveAnswer = SavedState & { repeated: boolean };

/** The state as it is now, for a command that was carried out before. */
async function stateNow(
  c: SaveContext,
  checklist: SavedChecklist,
  { answers, complete }: SaveInput,
): Promise<SaveAnswer> {
  const stored = await answersOf(c.tx, checklist.id);
  const isComplete = checklist.state === 'complete';
  const missing = isComplete ? [] : await openPoints(c, checklist);
  return {
    version: Number(checklist.version),
    complete: isComplete,
    items: answers.map(({ itemKey, state, value, note }): SavedItem => {
      const given: Answer = { state, value, note: noteOf(note) };
      const now = stored.get(itemKey);
      if (now === undefined) {
        return { itemKey, version: 0, outcome: isEmpty(given) ? 'same' : 'kept_in_history' };
      }
      const { version, rival } = now;
      if (sameAnswer(now, given)) return { itemKey, version, outcome: 'same' };
      const beside = rival !== null && sameAnswer(rival, given);
      return { itemKey, version, outcome: beside ? 'rival' : 'kept_in_history' };
    }),
    missing,
    reason: complete === true ? notCompleteFor(missing) : null,
    repeated: true,
  };
}

/** Ends a change that has nothing to write: the transaction rolls back and the state is answered. */
class SavedBefore extends Error {
  constructor(readonly answer: SaveAnswer) {
    super('the save was carried out before');
    this.name = 'SavedBefore';
  }
}

/**
 * `checklists.save`: one save in a change of its own, once per command. Who may not read the
 * checklist gets `NotFoundError`, who may only read it `ForbiddenError`. A repeated command asks for
 * read alone: it tells what `.get` tells, also to who may not fill in any more.
 */
export async function saveChecklist(
  c: ChecklistCaller & PhotoContext,
  i: SaveInput & { commandId: string; id: string },
): Promise<SaveAnswer> {
  const { id } = (await accessTo(c, i.id)).checklist;
  checkSize(i);
  const { actor, access, features } = c;
  const { commandId } = i;
  const object = { kind: CHECKLIST_KIND, id };
  let carriedOut = false;
  const change: Change<Saved> = {
    ...{ actor, action: SAVE, object },
    // The right is asked in `apply`, with the rows it hangs on held.
    authorize: async () => {},
    validate: async (tx) => {
      carriedOut = (await claimCommand(tx, { commandId, actor, action: SAVE, object })).replay;
    },
    apply: async (tx) => {
      const person = { actor, access };
      const held = await holdChecklist(tx, person, id, carriedOut ? 'read' : 'fill');
      const own = { tx, features };
      if (carriedOut) throw new SavedBefore(await stateNow(own, held, i));
      const from = { userId: actor.userId };
      const saved = await saveIn(own, { checklist: held, from, save: i });
      const { version } = saved;
      await completeCommand(tx, commandId, { typeId: held.through.typeId, id, version });
      return saved;
    },
    audit: (saved) => auditOf(id, saved),
    events: () => [{ topic: CHECKLIST_SAVED, payload: { id } }],
  };
  try {
    const { version, complete, items, missing, reason } = await commitChange(c.db, change);
    return { version, complete, items, missing, reason, repeated: false };
  } catch (error) {
    if (error instanceof SavedBefore) return error.answer;
    throw error;
  }
}
