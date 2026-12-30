// Starting a checklist (step TPREP1S04; docs/design/part-50.md 5.1 and 6.1; autobuild/SPEC.md
// Q50.104): on a record one may change and no other, from a template that is offered or from an exact
// version, once for an id however often and however many at once ask, and inside the change of a
// module. What a call answers is always compared with what the tables hold.
import { AUDIT_LOG_SOURCE, ForbiddenError, OUTBOX_SOURCE, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { NEUTRAL_CHECKLISTS } from '@erp/preparation';
import { NotFoundError } from '@erp/records';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  archiveTemplate,
  type ChecklistReader,
  checklistOf,
  openChecklist,
  publishTemplate,
  registerChecklistSource,
  registerSubjectClass,
  type StartInput,
  type Subject,
  saveTemplate,
  startChecklist,
  startOnRecord,
  type TemplateRef,
  takeOrigin,
} from '../../src/checklists/index.ts';
import { testApp } from '../../src/testing.ts';
import {
  blockedBy,
  CAR,
  callerOf,
  checklistCount,
  DEAL,
  docOf,
  inChange,
  newCar,
  newDeal,
  newTemplate,
  point,
  publishedTemplate,
  type RecordOffice,
  type Role,
  recordOffice,
  startOf,
  stored,
  templateAdmin,
  versionsOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// What a test registers is taken back after it.
const undo: (() => void)[] = [];
afterEach(() => {
  for (const remove of undo.splice(0)) remove();
});

let office: RecordOffice;
let owner: ChecklistReader;
let viewer: ChecklistReader;
let car: Subject;
let template: string;
beforeAll(async () => {
  office = await recordOffice();
  owner = await callerOf(office, 'owner');
  viewer = await callerOf(office, 'viewer');
  car = await newCar(owner);
  template = await publishedTemplate(office, { name: { en: 'Arrival', sv: 'Ankomst' } });
}, 60_000);

const app = testApp();
const call = (who: Role, input: unknown) =>
  app.as(office.sessions[who], office.host).call('checklists.start', input);
const issuesOf = async (run: Promise<unknown>) => {
  const error = await run.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof ValidationError)) throw new Error(`no refusal: ${String(error)}`);
  return error.issues;
};
const NOT_OFFERED = [{ path: 'template', code: 'not_offered' }];

/** Saves another document of the template and publishes it; `version` is the one it has. */
async function publishAgain(id: string, version: number, key: string): Promise<void> {
  const admin = templateAdmin(office);
  await saveTemplate(admin, {
    ...newTemplate({ id, doc: docOf(point('damage'), point(key)) }),
    expectedVersion: version,
  });
  await publishTemplate(admin, { commandId: newId(), id, expectedVersion: version + 1 });
}
const archive = (id: string, expectedVersion: number) =>
  archiveTemplate(templateAdmin(office), {
    ...{ commandId: newId(), id, expectedVersion, archived: true },
  });
const versionsFor = async (id: string) =>
  (await versionsOf(office.tenantId)).filter((v) => v.templateId === id);

const rowOf = async (id: string) => {
  const [row] = await stored<Record<string, unknown>>(
    office.tenantId,
    `select template_version_id::text as "versionId", title, state, filler_id::text as "fillerId",
            created_by::text as by, version from tenant.checklists
      where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );
  return row;
};
/** The audit rows and the events of the start of one checklist. */
const trailOfStart = async (id: string) => ({
  audit: await stored(
    office.tenantId,
    `select actor_user_id::text as by, detail from ${AUDIT_LOG_SOURCE} a
      where tenant_id = $1::uuid and action = 'checklist.start'
        and detail ->> 'checklistId' = $2::text`,
    [id],
  ),
  events: await stored(
    office.tenantId,
    `select payload from ${OUTBOX_SOURCE} o
      where tenant_id = $1::uuid and topic = 'checklist.started' and payload ->> 'id' = $2::text`,
    [id],
  ),
});

describe('a start', () => {
  it('pins the live version, takes the name as title and hangs on the record', async () => {
    const input = startOf({ templateId: template }, car);
    const res = await call('owner', input);
    expect(res).toMatchObject({ status: 200, data: { id: input.id, repeated: false } });

    const [version] = await versionsFor(template);
    const by = office.users.owner;
    expect(await rowOf(input.id)).toEqual({
      ...{ versionId: version?.id, title: 'Arrival', state: 'draft', fillerId: null },
      ...{ by, version: 1 },
    });
    expect(
      await stored(
        office.tenantId,
        `select type_id::text as "typeId", record_id::text as id, attached_by::text as by
           from tenant.checklist_subjects where tenant_id = $1::uuid and checklist_id = $2::uuid`,
        [input.id],
      ),
    ).toEqual([{ ...car, by }]);
    // Ids only: whoever reads the audit log may not read every record.
    expect(await trailOfStart(input.id)).toEqual({
      audit: [
        {
          by,
          detail: {
            ...{ checklistId: input.id, templateId: template, versionId: version?.id },
            ...{ typeId: car.typeId, recordId: car.id },
          },
        },
      ],
      events: [{ payload: { id: input.id } }],
    });
  });

  it('is refused on a record one may only read', async () => {
    const before = await checklistCount(office.tenantId);
    for (const who of ['viewer', 'buyer'] as const) {
      const { status, data } = await call(who, startOf({ templateId: template }, car));
      expect([status, (data as { code: string }).code]).toEqual([403, 'FORBIDDEN']);
    }
    expect(await checklistCount(office.tenantId)).toBe(before);
  });

  it('starts nothing on a record whose removal is under way', async () => {
    const leaving = await newCar(owner);
    const input = startOf({ templateId: template }, leaving);
    let late: Promise<unknown> | undefined;
    await inChange(owner, async ({ tx }) => {
      // As the record store removes: the row `for update`, then its `deleted_at`.
      const table = testRecordTable();
      const where = 'where tenant_id = $1::uuid and id = $2::uuid';
      await tx.query(`select 1 from ${table} ${where} for update`, [tx.tenantId, leaving.id]);
      late = startOnRecord(owner, input).catch((error: unknown) => error);
      // The record was still there when the start asked, and now it waits for it.
      await blockedBy(tx);
      await tx.query(`update ${table} set deleted_at = now() ${where}`, [tx.tenantId, leaving.id]);
    });
    expect(await late).toBeInstanceOf(NotFoundError);
    expect(await rowOf(input.id)).toBeUndefined();
  });

  it('is `not_found` for a template that is not there, a draft and an unknown origin', async () => {
    const draft = newTemplate();
    await saveTemplate(templateAdmin(office), draft);
    const [unpublished] = await versionsFor(draft.id);
    const refs: TemplateRef[] = [
      { templateId: newId() },
      { templateId: 'no id' },
      { templateId: draft.id },
      { versionId: newId() },
      { versionId: unpublished?.id as string },
      { originKey: 'neutral.nothing' },
    ];
    for (const ref of refs) {
      await expect(startOnRecord(owner, startOf(ref, car)), JSON.stringify(ref)).rejects.toThrow(
        NotFoundError,
      );
    }
  });

  it('refuses an id that is none', async () => {
    const input = { ...startOf({ templateId: template }, car), id: 'x' };
    expect(await issuesOf(startOnRecord(owner, input))).toEqual([
      { path: 'id', code: 'invalid_format' },
    ]);
  });
});

describe('the same id again', () => {
  it('makes one checklist when two ask at once, with one command or two', async () => {
    for (const same of [true, false]) {
      const input = startOf({ templateId: template }, car);
      const other = same ? input : { ...input, commandId: newId() };
      const before = await checklistCount(office.tenantId);
      const both = await Promise.all([startOnRecord(owner, input), startOnRecord(owner, other)]);
      expect(both.map((one) => one.id)).toEqual([input.id, input.id]);
      expect(both.map((one) => one.repeated).sort()).toEqual([false, true]);
      expect(await checklistCount(office.tenantId)).toBe(before + 1);
      const { audit, events } = await trailOfStart(input.id);
      expect([audit.length, events.length]).toEqual([1, 1]);
    }
  });

  it('waits for a start under way: `repeated` for the same, `not_found` for another', async () => {
    const input = startOf({ templateId: template }, car);
    const otherTemplate = { templateId: await publishedTemplate(office) };
    const outcome = (more: object) =>
      startOnRecord(owner, { ...input, commandId: newId(), ...more }).catch((e: unknown) => e);
    const before = await checklistCount(office.tenantId);
    const otherCar = await newCar(owner);
    for (const [more, expected] of [
      [{}, { repeated: true }],
      [{ template: otherTemplate }, expect.any(NotFoundError)],
      [{ subject: otherCar }, expect.any(NotFoundError)],
    ] as const) {
      const id = newId();
      let late: Promise<unknown> | undefined;
      await inChange(owner, async (change) => {
        const c = { ...change, access: owner.access };
        await startChecklist(c, { id, subject: car, templateId: template });
        late = outcome({ id, ...more });
        // It saw no checklist with this id and is held up by ours.
        await blockedBy(change.tx);
      });
      expect(await late).toEqual('repeated' in expected ? { id, ...expected } : expected);
    }
    expect(await checklistCount(office.tenantId)).toBe(before + 3);
  });

  it('is `not_found` with another record or another template, and changes nothing', async () => {
    const input = startOf({ templateId: template }, car);
    await startOnRecord(owner, input);
    const row = await rowOf(input.id);
    const others = [
      { subject: await newCar(owner) },
      { subject: await newDeal(owner) },
      { template: { templateId: await publishedTemplate(office) } },
      { template: { originKey: 'neutral.arrival' } },
      { template: { versionId: newId() } },
    ];
    for (const other of others) {
      const again = { ...input, ...other, commandId: newId() };
      await expect(startOnRecord(owner, again), JSON.stringify(other)).rejects.toThrow(
        NotFoundError,
      );
    }
    expect(await rowOf(input.id)).toEqual(row);
  });

  it('is `not_found` for an id whose checklist hangs on a record one may not read', async () => {
    const deal = await newDeal(owner);
    const { id } = await startOnRecord(owner, startOf({ templateId: template }, deal));
    const seller = await callerOf(office, 'seller');
    const mine = { ...startOf({ templateId: template }, car), id };
    await expect(startOnRecord(seller, mine)).rejects.toThrow(NotFoundError);
  });

  it('is repeated whatever became of the template meanwhile', async () => {
    const id = await publishedTemplate(office);
    const input = startOf({ templateId: id }, car);
    await startOnRecord(owner, input);
    const pinned = (await rowOf(input.id))?.versionId as string;
    await publishAgain(id, 2, 'keys');
    await archive(id, 4);
    const again = { id: input.id, repeated: true };
    expect(await startOnRecord(owner, input)).toEqual(again);
    expect(await startOnRecord(owner, { ...input, commandId: newId() })).toEqual(again);
    // The exact version is the same template said in another way.
    const exact = { ...input, commandId: newId(), template: { versionId: pinned } };
    expect(await startOnRecord(owner, exact)).toEqual(again);
    expect((await rowOf(input.id))?.versionId).toBe(pinned);
  });

  it('starts nothing a second time when the checklist was removed', async () => {
    const input = startOf({ templateId: template }, car);
    await startOnRecord(owner, input);
    for (const [table, column] of [
      ['checklist_subjects', 'checklist_id'],
      ['checklists', 'id'],
    ]) {
      await stored(
        office.tenantId,
        `delete from tenant.${table} where tenant_id = $1::uuid and ${column} = $2::uuid`,
        [input.id],
      );
    }
    await expect(startOnRecord(owner, input)).rejects.toThrow(NotFoundError);
    expect(await rowOf(input.id)).toBeUndefined();
  });
});

describe('a start by an API key', () => {
  it('has what the rights of the key give, and is repeated for that key alone', async () => {
    // The actor of a key (`middleware/context.ts`): no person, the key in the id of the request.
    const keyed = (who: Role, key = newId()) =>
      callerOf(office, who, { userId: null, requestId: `apikey:${key}:${newId()}` });
    const key = await keyed('owner');
    const input = startOf({ templateId: template }, car);
    expect(await startOnRecord(key, input)).toEqual({ id: input.id, repeated: false });
    expect(await startOnRecord(key, input)).toEqual({ id: input.id, repeated: true });
    expect(await issuesOf(startOnRecord(await keyed('owner'), input))).toEqual([
      { path: 'commandId', code: 'key_reused' },
    ]);
    expect(await rowOf(input.id)).toMatchObject({ by: null });
    const { checklist, can, blocked } = await openChecklist(key, input.id);
    expect([checklist.subjects, can.fill, can.start, blocked]).toEqual([[car], true, true, null]);

    const reader = await keyed('viewer');
    const next = startOf({ templateId: template }, car);
    await expect(startOnRecord(reader, next)).rejects.toThrow(ForbiddenError);
    await expect(startOnRecord(await keyed('nobody'), next)).rejects.toThrow(NotFoundError);
  });
});

describe('where a template is offered', () => {
  const start = (ref: TemplateRef, subject = car) => startOnRecord(owner, startOf(ref, subject));

  it('refuses one for another type, by id and by origin', async () => {
    const id = await publishedTemplate(office, { typeIds: [DEAL] });
    expect(await issuesOf(start({ templateId: id }))).toEqual(NOT_OFFERED);
    const deal = await newDeal(owner);
    expect((await start({ templateId: id }, deal)).repeated).toBe(false);

    const key = 'chk_offer.deals';
    const origin = { key, name: { en: 'Deals' }, doc: docOf(point('papers')), typeIds: [DEAL] };
    undo.push(registerChecklistSource('chk_offer', { list: () => [origin] }));
    expect(await issuesOf(start({ originKey: key }))).toEqual(NOT_OFFERED);
    // The refused start wrote no template either.
    const rows = () =>
      stored(
        office.tenantId,
        'select 1 from tenant.checklist_templates where tenant_id = $1::uuid and origin_key = $2',
        [key],
      );
    expect(await rows()).toHaveLength(0);
    expect((await start({ originKey: key }, deal)).repeated).toBe(false);
    expect(await rows()).toHaveLength(1);

    const { status, data } = await call('owner', startOf({ templateId: id }, car));
    expect([status, JSON.stringify(data)]).toEqual([422, expect.stringContaining('not_offered')]);
  });

  it('refuses one for another class, and one for classes on a record that has none', async () => {
    const id = await publishedTemplate(office, { classKeys: ['van'] });
    expect(await issuesOf(start({ templateId: id }))).toEqual(NOT_OFFERED);
    let kind = 'truck';
    undo.push(
      registerSubjectClass('chk_class', ({ store }, { typeId, id: recordId }) =>
        typeId === CAR ? store.get(typeId, recordId).then((row) => row && kind) : null,
      ),
    );
    expect(await issuesOf(start({ templateId: id }))).toEqual(NOT_OFFERED);
    kind = 'van';
    expect((await start({ templateId: id })).repeated).toBe(false);
  });

  it('refuses an archived one by id and by origin, and starts its exact versions', async () => {
    const id = await publishedTemplate(office);
    await publishAgain(id, 2, 'keys');
    const [older, newer] = await versionsFor(id);
    // An older version starts beside the live one.
    const old = await start({ versionId: older?.id as string });
    expect((await rowOf(old.id))?.versionId).toBe(older?.id);
    await archive(id, 4);
    expect(await issuesOf(start({ templateId: id }))).toEqual(NOT_OFFERED);
    for (const version of [older, newer]) {
      const made = await start({ versionId: version?.id as string });
      expect((await rowOf(made.id))?.versionId).toBe(version?.id);
    }

    const key = 'neutral.before_handover';
    const taken = await takeOrigin(templateAdmin(office), {
      ...{ commandId: newId(), originKey: key, expectedVersion: null },
    });
    const [live] = (await versionsFor(taken)).filter((v) => v.published);
    const [row] = await stored<{ version: number }>(
      office.tenantId,
      'select version from tenant.checklist_templates where tenant_id = $1::uuid and id = $2::uuid',
      [taken],
    );
    await archive(taken, Number(row?.version));
    expect(await issuesOf(start({ originKey: key }))).toEqual(NOT_OFFERED);
    expect((await start({ versionId: live?.id as string })).repeated).toBe(false);
  });

  it('writes an origin nobody used once for eight starts at once', async () => {
    const [neutral] = NEUTRAL_CHECKLISTS;
    const key = neutral?.key as string;
    const inputs = Array.from({ length: 8 }, () => startOf({ originKey: key }, car));
    const all = await Promise.all(inputs.map((input) => startOnRecord(owner, input)));
    expect(all).toEqual(inputs.map(({ id }) => ({ id, repeated: false })));
    const templates = await stored<{ id: string }>(
      office.tenantId,
      `select id::text as id from tenant.checklist_templates
        where tenant_id = $1::uuid and origin_key = $2`,
      [key],
    );
    expect(templates).toHaveLength(1);
    const versions = await versionsFor(templates[0]?.id as string);
    expect(versions).toHaveLength(1);
    const pinned = await Promise.all(inputs.map(async ({ id }) => (await rowOf(id))?.versionId));
    expect(new Set(pinned)).toEqual(new Set([versions[0]?.id]));
  });

  it('waits for the start that writes the origin first, and takes its template', async () => {
    // Eight calls at once meet at the unique index only mostly; here the others surely do.
    const key = 'chk_first.van';
    const origin = { key, name: { en: 'Van' }, doc: docOf(point('doors')) };
    undo.push(registerChecklistSource('chk_first', { list: () => [origin] }));
    const inputs = Array.from({ length: 3 }, () => startOf({ originKey: key }, car));
    const first = newId();
    let late: Promise<unknown> | undefined;
    await inChange(owner, async (change) => {
      const c = { ...change, access: owner.access };
      await startChecklist(c, { id: first, subject: car, originKey: key });
      late = Promise.all(inputs.map((input) => startOnRecord(owner, input))).catch((e) => e);
      // One of them at least saw no template and is held up by ours.
      await blockedBy(change.tx);
    });
    expect(await late).toEqual(inputs.map(({ id }) => ({ id, repeated: false })));
    const ids = [first, ...inputs.map(({ id }) => id)];
    const pinned = new Set(await Promise.all(ids.map(async (id) => (await rowOf(id))?.versionId)));
    expect(pinned.size).toBe(1);
  });
});

describe('a start inside the change of a module', () => {
  const inModule = (c: ChecklistReader, input: StartInput) =>
    inChange(c, (change) => startChecklist({ ...change, access: c.access }, input));

  it('gives it to a person with a title of the module, once', async () => {
    const id = newId();
    const input: StartInput = {
      ...{ id, subject: car, templateId: template },
      ...{ fillerId: office.users.viewer, title: 'Arrival, first floor' },
    };
    expect(await inModule(owner, input)).toEqual({ id, repeated: false });
    expect(await inModule(owner, input)).toEqual({ id, repeated: true });
    expect(await rowOf(id)).toMatchObject({
      ...{ title: 'Arrival, first floor', fillerId: office.users.viewer },
    });
    const { audit, events } = await trailOfStart(id);
    expect([audit.length, events.length]).toEqual([1, 1]);
  });

  it('makes an id itself when none is given', async () => {
    const made = await inModule(owner, { subject: car, templateId: template });
    expect(made.repeated).toBe(false);
    expect((await checklistOf(owner, made.id))?.subjects).toEqual([car]);
  });

  it('asks the rights of the person it runs for', async () => {
    const before = await checklistCount(office.tenantId);
    const input = { subject: car, templateId: template };
    await expect(inModule(viewer, input)).rejects.toThrow(ForbiddenError);
    const nobody = await callerOf(office, 'nobody');
    await expect(inModule(nobody, input)).rejects.toThrow(NotFoundError);
    expect(await checklistCount(office.tenantId)).toBe(before);
  });

  it('refuses a title that is empty, too long or cannot be stored', async () => {
    for (const title of ['  ', 'x'.repeat(201), 'a\0b']) {
      const run = inModule(owner, { subject: car, templateId: template, title });
      expect(await issuesOf(run)).toEqual([{ path: 'title', code: 'invalid_title' }]);
    }
  });

  it('goes with the change of the module when that fails', async () => {
    const id = newId();
    const run = inChange(owner, async (change) => {
      const input = { id, subject: car, templateId: template };
      await startChecklist({ ...change, access: owner.access }, input);
      throw new Error('the module failed');
    });
    await expect(run).rejects.toThrow('the module failed');
    expect(await rowOf(id)).toBeUndefined();
  });
});
