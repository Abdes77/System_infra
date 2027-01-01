// The permission matrix of checklists (track TPREP1, steps TPREP1S03 to S07b and S09; KPI K2): the six
// procedures `checklists.templates.*` as each of three roles, in a member's and in a support session, with the
// feature on and off, in each stage of a workspace that does not pay the platform. What each must
// answer is ./part-50-oracle.ts. The calls go through the whole client app with real sessions.
//
// One workspace: everybody signs in once. For each setting (stage, feature) its 36 calls are made
// and every case judges the answer to its own. Each change has a template to itself, written before
// by the store, so afterwards the tables show for each case whether it changed anything: exactly the
// allowed ones did. `takeOrigin` has one template for all, its version read before each call.
//
// `checklists.on`, `.get` and `.start` go by the right on the record, so they have a workspace of
// their own with a role for each right on its cars; every start has an id of its own, and the table
// shows afterwards whether there is a checklist with it. So do `.photoLinks` and `.setPhotoAside`:
// each case of the second has a photo to itself, and the table shows whether it is set aside. Every
// `.save` has a note of its own, which is afterwards the answer, the rival or in the history. Each
// case of `.choose`, `.reopen` and `.removeDraft` has a checklist to itself on the same car, in the
// state the procedure needs: afterwards it has another version or is gone.
//
// `checklists.erase` goes by a grant and by read, so it has a third workspace; every case has a
// checklist to itself, half of them locked.
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  publishTemplate,
  readTemplate,
  saveTemplate,
} from '../../../server/src/checklists/index.ts';
import { testApp } from '../../../server/src/testing.ts';
import {
  CAR,
  CAR_NAME,
  type ChecklistOffice,
  checklistOffice,
  docOf,
  giveTo,
  hangOn,
  newTemplate,
  photoOf,
  point,
  putInState,
  setChecklists,
  stored,
} from '../../../server/test/checklists/support.ts';
import { supportSession } from '../../../server/test/device/support.ts';
import type { Workspace } from '../../../server/test/procedures/support.ts';
import { removeSupportStaff } from '../../../server/test/support/staff-member.ts';
import { setStage } from '../../../server/test/tenant-payments/support.ts';
import { GRANT_KEYS } from '../../src/index.ts';
import {
  casesOf,
  changesRecord,
  ERASERS,
  type EraseCase,
  type EraserOf,
  eraseCasesOf,
  expectedAnswer,
  expectedErase,
  expectedOnRecord,
  GRANTS,
  type GrantOf,
  isChange,
  type RecordCase,
  RIGHTS,
  type RightOf,
  recordCasesOf,
  SETTINGS,
  type TemplateCase,
} from './part-50-oracle.ts';

const ORIGIN = 'neutral.arrival';

let office: ChecklistOffice<GrantOf>;
const support = {} as Record<GrantOf, { cookie: string }>;

const keyOf = (c: TemplateCase) => `${c.procedure} ${c.grant} ${c.session}`;
const admin = (of: Pick<ChecklistOffice<string>, 'db'> = office) => ({
  ...{ db: of.db, schema: { types: [] }, limits: { 'checklists.templates': 10_000 } },
  actor: { userId: null, staffId: null, requestId: 'k2-checklists' },
});

/** A template with a published version 1 and a draft; its version is 3. */
async function ownTemplate(): Promise<string> {
  const input = newTemplate();
  await saveTemplate(admin(), input);
  await publishTemplate(admin(), { commandId: newId(), id: input.id, expectedVersion: 1 });
  const doc = docOf(point('damage'), point('keys'));
  await saveTemplate(admin(), { ...input, commandId: newId(), expectedVersion: 2, doc });
  return input.id;
}
const originNow = async () => (await readTemplate(office.db, { originKey: ORIGIN })).template;

beforeAll(async () => {
  const others = GRANT_KEYS.filter((key) => key !== 'customize');
  office = await checklistOffice({
    customize: { customize: true },
    builder: Object.fromEntries(others.map((key) => [key, true])),
    none: {},
  });
  const app = testApp();
  for (const grant of GRANTS) {
    support[grant] = await supportSession(app, office.users[grant], office as unknown as Workspace);
  }
}, 30_000);
// One place removes the staff members `supportSession` made for this file.
afterAll(removeSupportStaff);

it('has at least 216 cases', () => {
  const cases = SETTINGS.flatMap(casesOf);
  expect(cases.length).toBeGreaterThanOrEqual(216);
  // The model says yes and each kind of no.
  expect(new Set(cases.map(expectedAnswer)).size).toBe(5);
});

describe.each(SETTINGS)('stage $stage, feature $feature', (setting) => {
  const cases = casesOf(setting);
  const answers = new Map<string, string>();
  /** By case: whether the template it was about is another one than before. */
  const changed = new Map<string, boolean>();

  beforeAll(async () => {
    await setChecklists(office.tenantId, setting.feature === 'on');
    const templates = new Map<string, string>();
    for (const c of cases) templates.set(keyOf(c), await ownTemplate());
    await setStage(office.tenantId, setting.stage === 'open' ? 'ok' : setting.stage);
    // A new app: one keeps the state of a tenant for half a minute.
    const app = testApp();
    for (const c of cases) {
      const id = templates.get(keyOf(c)) as string;
      const stateOf = async () =>
        c.procedure === 'takeOrigin'
          ? originNow()
          : (await readTemplate(office.db, { id })).template;
      const before = await stateOf();
      const change = { commandId: newId(), id, expectedVersion: 3 };
      const input = {
        list: undefined,
        get: { id },
        save: { ...newTemplate({ name: { en: 'Renamed' } }), ...change },
        publish: change,
        archive: { ...change, archived: true },
        takeOrigin: {
          ...{ commandId: newId(), originKey: ORIGIN, expectedVersion: before.version },
        },
      }[c.procedure];
      const session = c.session === 'member' ? office.sessions[c.grant] : support[c.grant];
      const res = await app
        .as(session, office.host)
        .call(`checklists.templates.${c.procedure}`, input);
      const { code } = (res.data ?? {}) as { code?: string };
      answers.set(keyOf(c), res.status === 200 ? 'ok' : (code ?? String(res.status)));
      changed.set(keyOf(c), (await stateOf()).version !== before.version);
    }
  }, 60_000);

  it.each(cases)('$procedure as $grant in a $session session', (c) => {
    expect(answers.get(keyOf(c))).toBe(expectedAnswer(c));
    expect(changed.get(keyOf(c))).toBe(isChange(c.procedure) && expectedAnswer(c) === 'ok');
  });
});

describe('the checklists of a record', () => {
  let cars: ChecklistOffice<RightOf>;
  const supportOf = {} as Record<RightOf, { cookie: string }>;
  let subject: { typeId: string; id: string };
  let template: { templateId: string };
  let checklistId: string;
  const nameOf = (c: RecordCase) => `${c.procedure} ${c.right} ${c.session}`;

  beforeAll(async () => {
    cars = await checklistOffice(
      { change: {}, given: {}, read: {}, none: {} },
      {
        change: { car: 'change', deal: 'none' },
        given: { car: 'read', deal: 'none' },
        read: { car: 'read', deal: 'none' },
        none: { car: 'none', deal: 'none' },
      },
    );
    const app = testApp();
    for (const right of RIGHTS) {
      supportOf[right] = await supportSession(app, cars.users[right], cars as unknown as Workspace);
    }
    const input = newTemplate();
    await saveTemplate(admin(cars), input);
    await publishTemplate(admin(cars), { commandId: newId(), id: input.id, expectedVersion: 1 });
    template = { templateId: input.id };
    const as = app.as(cars.sessions.change, cars.host);
    const made = await as.call('records.create', { typeId: CAR, values: { [CAR_NAME]: 'Red' } });
    subject = { typeId: CAR, id: (made.data as { id: string }).id };
    checklistId = newId();
    const begun = { commandId: newId(), id: checklistId, template, subject };
    expect((await as.call('checklists.start', begun)).status).toBe(200);
    await giveTo(cars.tenantId, checklistId, cars.users.given);
  }, 60_000);

  /** A checklist of version 1 for one case, like the first one, in the state its procedure needs. */
  async function ownChecklist(procedure: 'choose' | 'reopen' | 'removeDraft'): Promise<string> {
    const id = newId();
    await stored(
      cars.tenantId,
      `insert into tenant.checklists
         (tenant_id, id, template_version_id, title, filler_id, state, completed_at)
       select tenant_id, $3::uuid, template_version_id, title, filler_id,
              case when $4::boolean then 'complete' else 'draft' end,
              case when $4::boolean then now() end
         from tenant.checklists where tenant_id = $1::uuid and id = $2::uuid`,
      [checklistId, id, procedure === 'reopen'],
    );
    await hangOn(cars.tenantId, id, subject);
    if (procedure !== 'choose') return id;
    const at = '2026-05-06T07:08:09.123Z';
    const other = { state: 'fail', value: null, note: null, by: newId(), linkId: null };
    await stored(
      cars.tenantId,
      `insert into tenant.checklist_answers
         (tenant_id, checklist_id, item_key, state, answered_by, answered_at, rival, version)
       values ($1::uuid, $2::uuid, 'damage', 'ok', $3::uuid, $4::timestamptz, $5::text::jsonb, 1)`,
      [id, newId(), at, JSON.stringify({ ...other, at, version: 1 })],
    );
    return id;
  }

  it('has at least 432 cases', () => {
    const all = SETTINGS.flatMap(recordCasesOf);
    expect(all.length).toBeGreaterThanOrEqual(432);
    expect(new Set(all.map(expectedOnRecord)).size).toBe(5);
  });

  describe.each(SETTINGS)('stage $stage, feature $feature', (setting) => {
    const cases = recordCasesOf(setting);
    const answers = new Map<string, string>();
    /** The cases that changed something: a checklist that was started, an answer, a photo set aside. */
    const made = new Set<string>();

    beforeAll(async () => {
      await setChecklists(cars.tenantId, setting.feature === 'on');
      await setStage(cars.tenantId, setting.stage === 'open' ? 'ok' : setting.stage);
      const app = testApp();
      for (const c of cases) {
        const id = newId();
        const photo =
          c.procedure === 'setPhotoAside' || c.procedure === 'photoLinks'
            ? await photoOf(cars.tenantId, checklistId, 'damage')
            : null;
        const photoId = photo?.id;
        const own =
          c.procedure === 'choose' || c.procedure === 'reopen' || c.procedure === 'removeDraft'
            ? await ownChecklist(c.procedure)
            : null;
        const input = {
          on: { subject },
          get: { id: checklistId },
          photoLinks: { id: checklistId, photoIds: [photoId] },
          start: { commandId: newId(), id, template, subject },
          save: {
            ...{ commandId: newId(), id: checklistId, photos: [] },
            answers: [
              {
                ...{ itemKey: 'damage', base: null, state: 'ok', value: null, note: id },
                answeredAt: '2026-05-06T07:08:09.123Z',
              },
            ],
          },
          setPhotoAside: { commandId: newId(), id: checklistId, photoId, reason: 'Blurred' },
          choose: {
            ...{ commandId: newId(), id: own, itemKey: 'damage', take: 'rival' },
            expectedVersion: 1,
          },
          reopen: { commandId: newId(), id: own, reason: 'A mistake', expectedVersion: 1 },
          removeDraft: { commandId: newId(), id: own },
        }[c.procedure];
        const session = c.session === 'member' ? cars.sessions[c.right] : supportOf[c.right];
        const res = await app.as(session, cars.host).call(`checklists.${c.procedure}`, input);
        const { code } = (res.data ?? {}) as { code?: string };
        answers.set(nameOf(c), res.status === 200 ? 'ok' : (code ?? String(res.status)));
        const rows = await stored(
          cars.tenantId,
          `select 1 from tenant.checklists where tenant_id = $1::uuid and id = ($2::text)::uuid
           union all
           select 1 from tenant.checklist_photos
            where tenant_id = $1::uuid and id = $3::uuid and set_aside_at is not null
           union all
           select 1 from tenant.checklist_answers
            where tenant_id = $1::uuid and $2::text in (note, rival ->> 'note')
           union all
           select 1 from tenant.checklist_answer_history
            where tenant_id = $1::uuid and note = $2::text
           union all
           select 1 where $4::uuid is not null and not exists (
             select 1 from tenant.checklists
              where tenant_id = $1::uuid and id = $4::uuid and version = 1)`,
          [id, photoId ?? null, own],
        );
        if (rows.length > 0) made.add(nameOf(c));
      }
    }, 60_000);

    it.each(cases)('$procedure with the right $right in a $session session', (c) => {
      expect(answers.get(nameOf(c))).toBe(expectedOnRecord(c));
      expect(made.has(nameOf(c))).toBe(changesRecord(c.procedure) && expectedOnRecord(c) === 'ok');
    });
  });
});

describe('erasing a checklist', () => {
  let cars: ChecklistOffice<EraserOf>;
  const supportOf = {} as Record<EraserOf, { cookie: string }>;
  let templateId: string;
  let subject: { typeId: string; id: string };
  const nameOf = (c: EraseCase) => `${c.who} ${c.locked} ${c.session}`;

  beforeAll(async () => {
    const manages = { manageMembers: true };
    cars = await checklistOffice(
      { manager_change: manages, manager_read: manages, manager_none: manages, change: {} },
      {
        manager_change: { car: 'change', deal: 'none' },
        manager_read: { car: 'read', deal: 'none' },
        manager_none: { car: 'none', deal: 'none' },
        change: { car: 'change', deal: 'none' },
      },
    );
    const app = testApp();
    for (const who of ERASERS) {
      supportOf[who] = await supportSession(app, cars.users[who], cars as unknown as Workspace);
    }
    const input = newTemplate();
    templateId = input.id;
    await saveTemplate(admin(cars), input);
    await publishTemplate(admin(cars), { commandId: newId(), id: templateId, expectedVersion: 1 });
    const as = app.as(cars.sessions.change, cars.host);
    const made = await as.call('records.create', { typeId: CAR, values: { [CAR_NAME]: 'Red' } });
    subject = { typeId: CAR, id: (made.data as { id: string }).id };
  }, 60_000);

  async function ownChecklist(locked: boolean): Promise<string> {
    const id = newId();
    await stored(
      cars.tenantId,
      `insert into tenant.checklists (tenant_id, id, template_version_id, title)
       select tenant_id, $2::uuid, id, 'Arrival' from tenant.checklist_template_versions
        where tenant_id = $1::uuid and template_id = $3::uuid and published_at is not null`,
      [id, templateId],
    );
    await hangOn(cars.tenantId, id, subject);
    if (locked) await putInState(cars.tenantId, id, 'locked');
    return id;
  }

  it('has at least 96 cases', () => {
    const all = SETTINGS.flatMap(eraseCasesOf);
    expect(all.length).toBeGreaterThanOrEqual(96);
    expect(new Set(all.map(expectedErase)).size).toBe(5);
  });

  describe.each(SETTINGS)('stage $stage, feature $feature', (setting) => {
    const cases = eraseCasesOf(setting);
    const answers = new Map<string, string>();
    const erased = new Set<string>();

    beforeAll(async () => {
      await setChecklists(cars.tenantId, setting.feature === 'on');
      await setStage(cars.tenantId, setting.stage === 'open' ? 'ok' : setting.stage);
      const app = testApp();
      for (const c of cases) {
        const id = await ownChecklist(c.locked);
        const session = c.session === 'member' ? cars.sessions[c.who] : supportOf[c.who];
        const input = { commandId: newId(), id, reason: 'person_asked' };
        const res = await app.as(session, cars.host).call('checklists.erase', input);
        const { code } = (res.data ?? {}) as { code?: string };
        answers.set(nameOf(c), res.status === 200 ? 'ok' : (code ?? String(res.status)));
        const rows = await stored(
          cars.tenantId,
          'select 1 from tenant.checklists where tenant_id = $1::uuid and id = $2::uuid',
          [id],
        );
        if (rows.length === 0) erased.add(nameOf(c));
      }
    }, 60_000);

    it.each(cases)('as $who, locked: $locked, in a $session session', (c) => {
      expect(answers.get(nameOf(c))).toBe(expectedErase(c));
      expect(erased.has(nameOf(c))).toBe(expectedErase(c) === 'ok');
    });
  });
});
