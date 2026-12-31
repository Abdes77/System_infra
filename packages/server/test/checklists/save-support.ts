// Test support of saving a checklist (step TPREP1S05): an office with a template to answer, who gives
// answers (a person or a link), what the tables hold afterwards, and points 2 to 5 and 7 of
// docs/design/part-50.md 6.2 as cases that hold for whoever gives the answers.
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { expect, it } from 'vitest';
import {
  type AnswerInput,
  type ChecklistReader,
  type SaveAnswer,
  type SaveInput,
  saveChecklist,
  saveChecklistAnswers,
} from '../../src/checklists/index.ts';
import {
  CHECKLISTS_FEATURE,
  callerOf,
  choice,
  docOf,
  giveTo,
  inChange,
  newCar,
  point,
  publishedTemplate,
  type RecordOffice,
  recordOffice,
  started,
  stored,
} from './support.ts';

export const FEATURES = [CHECKLISTS_FEATURE, 'files.attachments'];

/** `damage` and `keys` must be answered; `fuel` and `remarks` may be. */
const DOC = docOf(
  point('damage'),
  point('keys'),
  { ...choice('fuel', { full: 'Full', empty: 'Empty' }), required: false },
  point('remarks', 'Anything else', { kind: 'text', required: false }),
);

/** `owner` and `seller` may change the car; `viewer` reads it and was given every checklist here. */
export const PEOPLE = ['owner', 'seller', 'viewer'] as const;
export type Person = (typeof PEOPLE)[number];
export interface SaveOffice extends RecordOffice {
  callers: Record<Person, ChecklistReader>;
  /** A new checklist on a new car; its version is 1. */
  begin(): Promise<string>;
}
export async function saveOffice(): Promise<SaveOffice> {
  const office = await recordOffice();
  const callers = {} as Record<Person, ChecklistReader>;
  for (const who of PEOPLE) callers[who] = await callerOf(office, who);
  const templateId = await publishedTemplate(office, { doc: DOC });
  return {
    ...office,
    callers,
    begin: async () => {
      const id = await started(callers.owner, { templateId }, await newCar(callers.owner));
      await giveTo(office.tenantId, id, office.users.viewer);
      return id;
    },
  };
}

/** The time a device gives: `minute` past seven on a day long ago. */
export const at = (minute: number) => new Date(Date.UTC(2026, 4, 6, 7, minute));
/** An answer to `damage`, told apart by its note. */
export const says = (note: string | null, more: Partial<AnswerInput> = {}): AnswerInput => ({
  ...{ itemKey: 'damage', base: null, state: 'ok', value: null, note },
  answeredAt: at(1),
  ...more,
});

export const saveAs = (
  office: SaveOffice,
  who: Person,
  id: string,
  save: Partial<SaveInput>,
  commandId = newId(),
): Promise<SaveAnswer> =>
  saveChecklist(
    { ...office.callers[who], features: FEATURES },
    { answers: [], photos: [], ...save, commandId, id },
  );
export const saveByLink = (
  office: SaveOffice,
  linkId: string,
  id: string,
  save: Partial<SaveInput>,
) =>
  inChange(office.callers.owner, (change) =>
    saveChecklistAnswers(
      { ...change, features: FEATURES },
      { answers: [], photos: [], ...save, id, linkId },
    ),
  );

/** Who gives answers: a person or a link, by the id its answers carry. */
export interface Giver {
  id: string;
  save(
    checklistId: string,
    save: Partial<SaveInput>,
  ): Promise<{ complete: boolean; reason: string | null }>;
}
export const personOf = (office: SaveOffice, who: Person): Giver => ({
  id: office.users[who],
  save: (id, save) => saveAs(office, who, id, save),
});
export const linkOf = (office: SaveOffice, linkId = newId()): Giver => ({
  id: linkId,
  save: (id, save) => saveByLink(office, linkId, id, save),
});

// ---------- what is stored ----------

type AnswerNow = {
  itemKey: string;
  note: string | null;
  by: string | null;
  linkId: string | null;
  at: string;
  version: number;
  rival: { note: string | null; by: string | null; linkId: string | null; at: string } | null;
};
type PastRow = {
  note: string | null;
  giver: string | null;
  version: number;
  why: string;
  at: string;
};
const iso = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** The checklist, its answers by point and its history in the order of the notes. */
export async function rowsOf(tenantId: string, id: string) {
  const [checklist] = await stored<{ version: number; state: string; by: string | null }>(
    tenantId,
    `select version, state, completed_by::text as "by" from tenant.checklists
      where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );
  const answers = await stored<AnswerNow>(
    tenantId,
    `select item_key as "itemKey", note, answered_by::text as "by", link_id::text as "linkId",
            ${iso('answered_at')} as "at", version, rival
       from tenant.checklist_answers where tenant_id = $1::uuid and checklist_id = $2::uuid
      order by item_key`,
    [id],
  );
  const past = await stored<PastRow>(
    tenantId,
    `select note, coalesce(answered_by, link_id)::text as giver, answer_version as version, why,
            ${iso('answered_at')} as "at"
       from tenant.checklist_answer_history
      where tenant_id = $1::uuid and checklist_id = $2::uuid order by note, answer_version`,
    [id],
  );
  if (checklist === undefined) throw new Error('no such checklist');
  return { ...checklist, answers, past };
}

/** The answer to `damage` in short: what is stored, what stands beside it, what is past. */
export async function damageOf(tenantId: string, id: string) {
  const { version, answers, past } = await rowsOf(tenantId, id);
  const now = answers.find(({ itemKey }) => itemKey === 'damage');
  const short = (one: Pick<AnswerNow, 'note' | 'by' | 'linkId'> | null | undefined) =>
    one ? [one.note, one.by ?? one.linkId] : null;
  return {
    checklist: version,
    version: now?.version ?? 0,
    stored: short(now),
    rival: short(now?.rival),
    past: past.map(({ note, giver, why }) => [note, giver, why]),
  };
}

/** The audit rows and events about a checklist, the oldest first. */
export const trailOf = async (tenantId: string, id: string) => ({
  audit: await stored<{ action: string; detail: Record<string, unknown> }>(
    tenantId,
    `select action, detail from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and action = 'checklist.save'
        and detail ->> 'checklistId' = $2::text order by id`,
    [id],
  ),
  events: await stored<{ topic: string; payload: unknown }>(
    tenantId,
    `select topic, payload from ${OUTBOX_SOURCE} o
      where tenant_id = $1::uuid and payload ->> 'id' = $2::text
        and topic in ('checklist.saved', 'checklist.completed', 'checklist.photos.added')
      order by id`,
    [id],
  ),
});
/** Every audit row and event of the workspace as one text. */
export async function trailText(tenantId: string): Promise<string> {
  const rows = await stored<{ row: string }>(
    tenantId,
    `select to_jsonb(a)::text as row from ${AUDIT_LOG_SOURCE} a where tenant_id = $1::uuid
     union all
     select to_jsonb(o)::text from ${OUTBOX_SOURCE} o where tenant_id = $1::uuid`,
  );
  return rows.map(({ row }) => row).join('\n');
}

export const refusalOf = async (run: Promise<unknown>): Promise<ValidationError> => {
  const error = await run.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof ValidationError)) throw new Error(`no refusal: ${String(error)}`);
  return error;
};
export const issuesOf = async (run: Promise<unknown>) =>
  (await refusalOf(run)).issues.map(({ path, code }) => ({ path, code }));

/** A file that was uploaded and checked; without `by` nobody uploaded it, as one of a link. */
export async function upload(tenantId: string, by: string | null): Promise<string> {
  const id = newId();
  await stored(
    tenantId,
    `insert into tenant.file_objects
       (tenant_id, id, kind, name, content_type, size, status, uploaded_by, attached_at)
     values ($1::uuid, $2::uuid, 'attachment', 'IMG 1.jpg', 'image/jpeg', 10, 'clean', $3::uuid,
             case when $3::uuid is null then now() end)`,
    [id, by],
  );
  return id;
}

// ---------- the points of 6.2 for whoever answers ----------

const ORDERS = ['012', '021', '102', '120', '201', '210'];

/** `givers`: three who are not the same; read when a case runs. */
export function pointsFor(office: () => SaveOffice, givers: () => readonly Giver[]): void {
  const three = () => givers() as readonly [Giver, Giver, Giver];
  const damage = (id: string) => damageOf(office().tenantId, id);

  it('2: who saw the stored answer replaces it, whoever gave it', async () => {
    const [a, b] = three();
    const id = await office().begin();
    await a.save(id, { answers: [says('A')] });
    expect(await damage(id)).toEqual({
      ...{ checklist: 2, version: 2, stored: ['A', a.id], rival: null, past: [] },
    });
    // The clock of the device decides nothing between two of them.
    await b.save(id, { answers: [says('B', { base: 2, answeredAt: at(0) })] });
    expect(await damage(id)).toEqual({
      ...{ checklist: 3, version: 3, stored: ['B', b.id], rival: null },
      past: [['A', a.id, 'replaced']],
    });
    expect((await rowsOf(office().tenantId, id)).past[0]?.version).toBe(2);
  });

  it('2: the same answer of who saw the stored one is stored again, with its time', async () => {
    const [a] = three();
    const id = await office().begin();
    await a.save(id, { answers: [says('A')] });
    await a.save(id, { answers: [says('A', { base: 2, answeredAt: at(5) })] });
    const { answers, past } = await rowsOf(office().tenantId, id);
    expect(answers[0]).toMatchObject({ note: 'A', version: 3, at: at(5).toISOString() });
    expect(past).toMatchObject([{ note: 'A', version: 2, at: at(1).toISOString() }]);
    // Typed between the two on another device, on the answer both saw, and here last.
    await a.save(id, { answers: [says('B', { base: 2, answeredAt: at(3) })] });
    expect(await damage(id)).toEqual({
      ...{ checklist: 4, version: 3, stored: ['A', a.id], rival: null },
      past: [
        ['A', a.id, 'replaced'],
        ['B', a.id, 'replaced'],
      ],
    });
  });

  it('2: who gives the stored answer after they saw it stands by it', async () => {
    const [a, b] = three();
    const id = await office().begin();
    await a.save(id, { answers: [says('A')] });
    await b.save(id, { answers: [says('A', { base: 2, answeredAt: at(2) })] });
    // The first changes their mind and has not seen that: two disagree, and both are kept.
    await a.save(id, { answers: [says('B', { base: 2, answeredAt: at(3) })] });
    expect(await damage(id)).toEqual({
      ...{ checklist: 4, version: 4, stored: ['A', b.id], rival: ['B', a.id] },
      past: [['A', a.id, 'replaced']],
    });
  });

  it('3: the same answer of who had not seen the stored one changes nothing', async () => {
    const [a, b] = three();
    const id = await office().begin();
    await a.save(id, { answers: [says('A')] });
    const before = await rowsOf(office().tenantId, id);
    for (const giver of [a, b]) {
      for (const base of [null, 0, 1, 7]) {
        await giver.save(id, { answers: [says('A', { base, answeredAt: at(5) })] });
      }
    }
    expect(await rowsOf(office().tenantId, id)).toEqual(before);
  });

  it('4: of two answers of one giver the later one wins, the other is kept', async () => {
    const [a] = three();
    const id = await office().begin();
    await a.save(id, { answers: [says('A3', { answeredAt: at(3) })] });
    await a.save(id, { answers: [says('A1', { answeredAt: at(1) })] });
    expect(await damage(id)).toEqual({
      ...{ checklist: 3, version: 2, stored: ['A3', a.id], rival: null },
      past: [['A1', a.id, 'replaced']],
    });
    await a.save(id, { answers: [says('A5', { answeredAt: at(5) })] });
    expect(await damage(id)).toMatchObject({
      ...{ checklist: 4, version: 4, stored: ['A5', a.id], rival: null },
      past: [
        ['A1', a.id, 'replaced'],
        ['A3', a.id, 'replaced'],
      ],
    });
  });

  it('4: a clock that is ahead counts as now, so the next answer is not older', async () => {
    const [a] = three();
    const id = await office().begin();
    const ahead = new Date(Date.UTC(9000, 0));
    await a.save(id, { answers: [says('first', { answeredAt: ahead })] });
    await a.save(id, { answers: [says('second', { answeredAt: ahead })] });
    expect(await damage(id)).toMatchObject({ stored: ['second', a.id], rival: null });
    const { answers, past } = await rowsOf(office().tenantId, id);
    for (const one of [...answers, ...past]) expect(one.at.slice(0, 4)).not.toBe('9000');
  });

  it('4: a clock before 1970 loses no answer', async () => {
    const [a] = three();
    const id = await office().begin();
    await a.save(id, { answers: [says('A', { answeredAt: new Date(Date.UTC(-5000, 0)) })] });
    const { answers } = await rowsOf(office().tenantId, id);
    expect(answers[0]).toMatchObject({ note: 'A', at: '1970-01-01T00:00:00.000Z' });
  });

  it.each(ORDERS)('5: the first is stored, the second beside it, the third kept: %s', async (o) => {
    const [first, second, third] = [...o].map((n) => three()[Number(n)]) as [Giver, Giver, Giver];
    const id = await office().begin();
    // The later one to arrive was typed earlier: between two givers no clock decides.
    await first.save(id, { answers: [says('1', { answeredAt: at(9) })] });
    await second.save(id, { answers: [says('2', { answeredAt: at(5) })] });
    expect(await damage(id)).toEqual({
      ...{ checklist: 3, version: 3, stored: ['1', first.id], rival: ['2', second.id], past: [] },
    });
    await third.save(id, { answers: [says('3', { answeredAt: at(7) })] });
    expect(await damage(id)).toEqual({
      ...{ checklist: 4, version: 3, stored: ['1', first.id], rival: ['2', second.id] },
      past: [['3', third.id, 'third']],
    });
    // What the third saw is what they may replace; the two others still disagree.
    await third.save(id, { answers: [says('4', { base: 3 })] });
    expect(await damage(id)).toMatchObject({
      ...{ checklist: 5, version: 5, stored: ['4', third.id], rival: ['2', second.id] },
      past: [
        ['1', first.id, 'replaced'],
        ['3', third.id, 'third'],
      ],
    });
  });

  it('5: only its giver replaces the second answer, by a later one', async () => {
    const [a, b, c] = three();
    const id = await office().begin();
    await a.save(id, { answers: [says('A')] });
    await b.save(id, { answers: [says('B4', { answeredAt: at(4) })] });
    await b.save(id, { answers: [says('B2', { answeredAt: at(2) })] });
    expect(await damage(id)).toMatchObject({ rival: ['B4', b.id] });
    await b.save(id, { answers: [says('B6', { answeredAt: at(6) })] });
    await c.save(id, { answers: [says('C', { answeredAt: at(8) })] });
    expect(await damage(id)).toMatchObject({
      ...{ stored: ['A', a.id], rival: ['B6', b.id] },
      past: [
        ['B2', b.id, 'replaced'],
        ['B4', b.id, 'replaced'],
        ['C', c.id, 'third'],
      ],
    });
    // The same as the second answer is no third one.
    const before = await rowsOf(office().tenantId, id);
    await c.save(id, { answers: [says('B6', { answeredAt: at(9) })] });
    expect(await rowsOf(office().tenantId, id)).toEqual(before);
  });

  it('5: the second answer given again later is not replaced by one typed before that', async () => {
    const [a, b] = three();
    const id = await office().begin();
    await a.save(id, { answers: [says('A')] });
    for (const minute of [2, 6]) {
      await b.save(id, { answers: [says('B', { answeredAt: at(minute) })] });
    }
    await b.save(id, { answers: [says('between', { answeredAt: at(4) })] });
    expect(await damage(id)).toMatchObject({
      ...{ checklist: 5, stored: ['A', a.id], rival: ['B', b.id] },
      past: [
        ['B', b.id, 'replaced'],
        ['between', b.id, 'replaced'],
      ],
    });
    // The very same one again, as after an answer that did not arrive, changes nothing.
    const before = await rowsOf(office().tenantId, id);
    await b.save(id, { answers: [says('B', { answeredAt: at(6) })] });
    expect(await rowsOf(office().tenantId, id)).toEqual(before);
  });

  it('5: who comes round to the stored answer disagrees no longer', async () => {
    const [a, b] = three();
    const id = await office().begin();
    await a.save(id, { answers: [says('A')] });
    await b.save(id, { answers: [says('B', { answeredAt: at(2) })] });
    // What they had typed before they disagreed takes nothing back.
    await b.save(id, { answers: [says('A', { answeredAt: at(1) })] });
    expect(await damage(id)).toMatchObject({ checklist: 3, rival: ['B', b.id], past: [] });
    await b.save(id, { answers: [says('A', { answeredAt: at(3) })] });
    expect(await damage(id)).toEqual({
      ...{ checklist: 4, version: 4, stored: ['A', a.id], rival: null },
      past: [['B', b.id, 'replaced']],
    });
  });

  it('7: complete is refused while something is missing, and what came with it stays', async () => {
    const [a, b] = three();
    const id = await office().begin();
    const early = await a.save(id, { answers: [says('A')], complete: true });
    expect(early).toMatchObject({ complete: false, reason: 'missing' });
    expect(await damage(id)).toMatchObject({ stored: ['A', a.id] });

    const second = [says('B'), says(null, { itemKey: 'keys' })];
    const two = await b.save(id, { answers: second, complete: true });
    expect(two).toMatchObject({ complete: false, reason: 'two_answers' });
    expect(await damage(id)).toMatchObject({ stored: ['A', a.id], rival: ['B', b.id] });
    expect((await rowsOf(office().tenantId, id)).state).toBe('draft');

    // The second gives in.
    await b.save(id, { answers: [says('A', { answeredAt: at(4) })] });
    const before = await rowsOf(office().tenantId, id);
    expect(await a.save(id, { complete: true })).toMatchObject({ complete: true, reason: null });
    const after = await rowsOf(office().tenantId, id);
    expect(after).toMatchObject({ state: 'complete', version: before.version + 1 });
    const { events } = await trailOf(office().tenantId, id);
    expect(events.filter(({ topic }) => topic === 'checklist.completed')).toEqual([
      { topic: 'checklist.completed', payload: { id } },
    ]);
  });
}
