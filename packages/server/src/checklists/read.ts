// Reading checklists (docs/design/part-50.md 5.1 and 7; autobuild/SPEC.md Q50.104, Q50.119).
//
// Every read asks `access.ts` first, and before anything of the checklist itself is read. A record
// it also hangs on that the person may not read is counted in `hiddenSubjects` and named nowhere.
// The sections, points and labels are those of the version the checklist was started from. People
// are answered by name, and only while they are members (`people` of the caller); what came through
// a link has no name.
import { ValidationError } from '@erp/db';
import type {
  AnswerState,
  AnswerValue,
  ChecklistDoc,
  ChecklistItem,
  PhotoScan,
} from '@erp/preparation';
import { NotFoundError } from '@erp/records';
import {
  accessTo,
  type ChecklistCaller,
  type ChecklistRights,
  mayChangeSubject,
  readableSubject,
  rightsOn,
  type Subject,
  subjectsOf,
} from './access.ts';
import { blockedFor, type ChecklistBlocked, type ChecklistCan, canOf, canStart } from './can.ts';
import { historyRows, type WhyPast } from './history.ts';
import { reopeningRows } from './reopenings.ts';

export interface ChecklistReader extends ChecklistCaller {
  /** The names of those of `ids` who are members of the workspace now. */
  people(ids: readonly string[]): Promise<ReadonlyMap<string, string>>;
  /** They have the grant `manageMembers`; for `can.erase` alone. */
  manages?: boolean;
}

export interface AnswerView {
  state: AnswerState | null;
  value: AnswerValue | null;
  note: string | null;
  /** The name of who answered; null for a link and for who is no member any more. */
  by: string | null;
  at: string;
}
/** The stored answer of a point. */
export interface StoredAnswerView extends AnswerView {
  /** For `base` of the next save. */
  version: number;
  /** The other answer while two people disagree. */
  rival: AnswerView | null;
}
/** An answer that was replaced, was not chosen of two, or was a third beside two. */
export interface EarlierAnswerView extends AnswerView {
  why: WhyPast;
}
export type PhotoView = {
  id: string;
  fileId: string;
  takenAt: string | null;
  addedAt: string;
  from: 'staff' | 'link';
  scan: PhotoScan;
  /** The reason it was set aside. */
  setAside: string | null;
};
export interface ChecklistItemView
  extends Pick<ChecklistItem, 'key' | 'kind' | 'label' | 'required'> {
  answer: StoredAnswerView | null;
  photos: PhotoView[];
}
export interface ChecklistView {
  id: string;
  templateId: string;
  templateVersionId: string;
  title: string;
  /** The records it hangs on that the person may read. */
  subjects: Subject[];
  /** How many more there are. */
  hiddenSubjects: number;
  complete: boolean;
  locked: boolean;
  version: number;
  sections: { key: string; label: ChecklistItem['label']; items: ChecklistItemView[] }[];
  /** The document it was started from: the rules of each point, for `checkAnswer` and `incomplete`. */
  doc: ChecklistDoc;
}

export type ChecklistHead = {
  id: string;
  title: string;
  state: 'draft' | 'complete';
  locked: boolean;
  /** Of `asked` points so many have an answer, or a photo that counts for a photo point. */
  answered: number;
  asked: number;
  /** Who completed it, or who started it while it is a draft; null as `AnswerView.by`. */
  who: string | null;
  /** When that was. */
  when: string;
};

/** A time as the API gives it: UTC to the millisecond. */
const utc = (column: string): string =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const isId = (id: string | null): id is string => id !== null;

// ---------- one checklist ----------

type GivenRow = {
  state: AnswerState | null;
  value: AnswerValue | null;
  note: string | null;
  by: string | null;
  at: string;
};
type AnswerRow = GivenRow & { itemKey: string; version: number; rival: GivenRow | null };
type PhotoRow = PhotoView & { itemKey: string };

const ANSWERS = `select item_key as "itemKey", state, value, note, answered_by::text as by,
    ${utc('answered_at')} as at, version, rival
  from tenant.checklist_answers
 where tenant_id = $1::uuid and checklist_id = $2::uuid`;
// A photo whose file is gone cannot be shown: it counts as one that failed.
const PHOTOS = `select p.id::text as id, p.item_key as "itemKey", p.file_id::text as "fileId",
    ${utc('p.taken_at')} as "takenAt", ${utc('p.added_at')} as "addedAt",
    case when p.link_id is null then 'staff' else 'link' end as "from",
    coalesce(f.status, 'failed') as scan, p.set_aside_reason as "setAside"
  from tenant.checklist_photos p
  left join tenant.file_objects f on f.tenant_id = p.tenant_id and f.id = p.file_id
 where p.tenant_id = $1::uuid and p.checklist_id = $2::uuid
 order by p.position, p.id`;

/** An answer with the name of its giver in the place of their id, and nothing else of its row. */
const shownAnswer = (
  { state, value, note, by, at }: GivenRow,
  names: ReadonlyMap<string, string>,
): AnswerView => ({
  ...{ state, value, note, at },
  by: by === null ? null : (names.get(by) ?? null),
});

/** The checklist with the rights the person has on it; null as `checklistOf`. */
async function viewWithRights(
  c: ChecklistReader,
  id: string,
): Promise<{ view: ChecklistView; rights: ChecklistRights } | null> {
  let access: Awaited<ReturnType<typeof accessTo>>;
  try {
    access = await accessTo(c, id);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
  const { rights } = access;
  const key = access.checklist.id;
  const read = await c.db.read(async (tx) => {
    const params = [tx.tenantId, key];
    const [head] = await tx.query<{
      title: string;
      state: 'draft' | 'complete';
      locked: boolean;
      version: number;
      doc: ChecklistDoc;
    }>(
      `select c.title, c.state, c.locked_at is not null as locked, c.version, v.doc
         from tenant.checklists c
         join tenant.checklist_template_versions v
           on v.tenant_id = c.tenant_id and v.id = c.template_version_id
        where c.tenant_id = $1::uuid and c.id = $2::uuid`,
      params,
    );
    if (head === undefined) return null;
    return {
      head,
      answers: await tx.query<AnswerRow>(ANSWERS, params),
      photos: await tx.query<PhotoRow>(PHOTOS, params),
    };
  });
  // It was removed since its rights were asked.
  if (read === null) return null;
  const { head, answers, photos } = read;
  const givers = answers.flatMap(({ by, rival }) => [by, rival?.by ?? null]);
  const names = await c.people([...new Set(givers.filter(isId))]);
  const answerOf = new Map(
    answers.map(({ itemKey, version, rival, ...answer }): [string, StoredAnswerView] => [
      itemKey,
      { ...shownAnswer(answer, names), version, rival: rival && shownAnswer(rival, names) },
    ]),
  );
  const photosOf = (item: string): PhotoView[] =>
    photos.filter((photo) => photo.itemKey === item).map(({ itemKey: _, ...photo }) => photo);
  const { doc } = head;
  const { templateId, templateVersionId } = access.checklist;
  const view: ChecklistView = {
    ...{ id: key, templateId, templateVersionId, title: head.title },
    subjects: rights.subjects,
    hiddenSubjects: rights.hiddenSubjects,
    complete: head.state === 'complete',
    locked: head.locked,
    version: head.version,
    sections: doc.sections.map((section) => ({
      key: section.key,
      label: section.label,
      items: section.items.map((item) => ({
        ...{ key: item.key, kind: item.kind, label: item.label, required: item.required },
        answer: answerOf.get(item.key) ?? null,
        photos: photosOf(item.key),
      })),
    })),
    doc,
  };
  return { view, rights };
}

/**
 * The whole checklist; null for an id of nothing here and for one of whose records the person may
 * read none: nobody can tell the two apart.
 */
export async function checklistOf(c: ChecklistReader, id: string): Promise<ChecklistView | null> {
  return (await viewWithRights(c, id))?.view ?? null;
}

/** The earlier answers of one point of a checklist the person may read, the newest first. */
async function earlierAnswers(
  c: ChecklistReader,
  { id, doc }: Pick<ChecklistView, 'id' | 'doc'>,
  itemKey: string,
): Promise<EarlierAnswerView[]> {
  if (!doc.sections.some(({ items }) => items.some((item) => item.key === itemKey))) {
    throw new ValidationError([{ path: 'historyOf', code: 'unknown_item' }]);
  }
  const rows = await c.db.read((tx) => historyRows(tx, id, itemKey));
  const names = await c.people([...new Set(rows.map(({ by }) => by).filter(isId))]);
  return rows.map(({ why, ...answer }) => ({ ...shownAnswer(answer, names), why }));
}

/** Why the checklist was opened again; `by` is a name as in `AnswerView`. */
export type ReopeningView = { reason: string; by: string | null; at: string };

async function reopeningsOf(c: ChecklistReader, id: string): Promise<ReopeningView[]> {
  const rows = await c.db.read((tx) => reopeningRows(tx, id));
  const names = await c.people([...new Set(rows.map(({ by }) => by))]);
  return rows.map(({ reason, by, at }) => ({ reason, by: names.get(by) ?? null, at }));
}

export interface OpenedChecklist {
  checklist: ChecklistView;
  can: ChecklistCan;
  blocked: ChecklistBlocked;
  /** The earlier answers of the point asked for; null when none was. */
  history: EarlierAnswerView[] | null;
  /** Every time it was opened again, the newest first, at most 100. */
  reopenings: ReopeningView[];
}

/**
 * `checklists.get`: the checklist, what the person may do with it and why it was opened again; with
 * `historyOf` also the earlier answers of that point.
 */
export async function openChecklist(
  c: ChecklistReader,
  id: string,
  historyOf?: string,
): Promise<OpenedChecklist> {
  const found = await viewWithRights(c, id);
  if (found === null) throw new NotFoundError();
  const { view, rights } = found;
  const checklist = { state: view.complete ? 'complete' : 'draft', locked: view.locked } as const;
  const history = historyOf === undefined ? null : await earlierAnswers(c, view, historyOf);
  return {
    checklist: view,
    can: canOf({ rights, checklist, actor: c.actor, manages: c.manages }),
    blocked: blockedFor(c.actor),
    history,
    reopenings: await reopeningsOf(c, view.id),
  };
}

// ---------- the checklists of a record ----------

type HeadRow = ChecklistHead & { fillerId: string | null };

const HEADS = `select c.id::text as id, c.title, c.state, c.locked_at is not null as locked,
    c.filler_id::text as "fillerId",
    (case when c.state = 'complete' then c.completed_by else c.created_by end)::text as who,
    ${utc(`(case when c.state = 'complete' then c.completed_at else c.created_at end)`)} as "when",
    points.asked, points.answered
  from tenant.checklist_subjects s
  join tenant.checklists c on c.tenant_id = s.tenant_id and c.id = s.checklist_id
  join tenant.checklist_template_versions v
    on v.tenant_id = c.tenant_id and v.id = c.template_version_id
  cross join lateral (
    select count(*)::int as asked,
           (count(*) filter (where
             exists (select 1 from tenant.checklist_answers a
                      where a.tenant_id = c.tenant_id and a.checklist_id = c.id
                        and a.item_key = i.item ->> 'key'
                        and (a.state is not null or a.value is not null))
             or (i.item ->> 'kind' = 'photo'
                 and exists (select 1 from tenant.checklist_photos p
                               join tenant.file_objects f
                                 on f.tenant_id = p.tenant_id and f.id = p.file_id
                              where p.tenant_id = c.tenant_id and p.checklist_id = c.id
                                and p.item_key = i.item ->> 'key' and p.set_aside_at is null
                                and f.status not in ('infected', 'failed')))))::int as answered
      from jsonb_array_elements(v.doc -> 'sections') as part(section)
      cross join lateral jsonb_array_elements(part.section -> 'items') as i(item)
  ) points
 where s.tenant_id = $1::uuid and s.type_id = $2::uuid and s.record_id = $3::uuid
 order by c.created_at desc, c.id desc`;

async function headsOn(
  c: ChecklistReader,
  { typeId, id }: Subject,
): Promise<{ head: ChecklistHead; fillerId: string | null }[]> {
  const rows = await c.db.read((tx) => tx.query<HeadRow>(HEADS, [tx.tenantId, typeId, id]));
  const names = await c.people([...new Set(rows.map((row) => row.who).filter(isId))]);
  return rows.map(({ fillerId, who, ...row }) => ({
    head: { ...row, who: who === null ? null : (names.get(who) ?? null) },
    fillerId,
  }));
}

/** The checklists of a record, the newest first; `NotFoundError` for a record one may not read. */
export async function checklistsOn(c: ChecklistReader, subject: Subject): Promise<ChecklistHead[]> {
  return (await headsOn(c, await readableSubject(c, subject))).map(({ head }) => head);
}

export interface RecordChecklists {
  checklists: (ChecklistHead & { can: ChecklistCan })[];
  /** What one may do on the record itself. */
  can: Pick<ChecklistCan, 'start'>;
  blocked: ChecklistBlocked;
}

/** `checklists.on`: the same with what the person may do with each and on the record. */
export async function openRecord(c: ChecklistReader, subject: Subject): Promise<RecordChecklists> {
  const own = await readableSubject(c, subject);
  const rows = await headsOn(c, own);
  const others = await c.db.read((tx) =>
    subjectsOf(
      tx,
      rows.map(({ head }) => head.id),
    ),
  );
  const rights = await rightsOn(
    c,
    rows.map(({ head, fillerId }) => ({
      ...{ id: head.id, fillerId },
      subjects: others.get(head.id) ?? [],
    })),
  );
  return {
    checklists: rows.flatMap(({ head }) => {
      const mine = rights.get(head.id);
      if (mine === undefined) return [];
      const { actor, manages } = c;
      return [{ ...head, can: canOf({ rights: mine, checklist: head, actor, manages }) }];
    }),
    can: { start: canStart(await mayChangeSubject(c, own)) },
    blocked: blockedFor(c.actor),
  };
}
