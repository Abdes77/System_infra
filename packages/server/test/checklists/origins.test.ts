// Templates that come from an origin (step TPREP1S03; docs/design/part-50.md 5.1, 10 and attack
// 10c in 13; autobuild/SPEC.md Q50.103, Q50.104): the neutral ones without a row, a template a
// module makes sure of, eight at once, a newer document of an origin the company did and did not
// change, a key of another module, taking the origin's document as a draft, and the version a
// checklist is started from.
import { CHECKLIST_TEMPLATES_LIMIT } from '@erp/config';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import { type ChecklistDoc, NEUTRAL_CHECKLISTS } from '@erp/preparation';
import { NotFoundError } from '@erp/records';
import { afterEach, describe, expect, it } from 'vitest';
import {
  archiveTemplate,
  ChecklistConflictError,
  type ChecklistModule,
  type ChecklistSource,
  type EnsureTemplateInput,
  ensureChecklistTemplate,
  listTemplates,
  type OriginTemplate,
  publishTemplate,
  readTemplate,
  registerChecklistModule,
  registerChecklistSource,
  registerSubjectClass,
  type SubjectClassContext,
  saveTemplate,
  subjectClassOf,
  type TemplateRef,
  takeOrigin,
  templateOf,
} from '../../src/checklists/index.ts';
import { writeDraft } from '../../src/checklists/templates.ts';
import {
  choice,
  docOf,
  inChange,
  newTemplate,
  point,
  type StoreTenant,
  storeTenant,
  TYPE,
  templateCount,
  trailOf,
  versionsOf,
} from './support.ts';

// What a test registers is taken back after it.
const undo: (() => void)[] = [];
afterEach(() => {
  for (const remove of undo.splice(0)) remove();
});
const source = (key: string, list: ChecklistSource['list']): void => {
  undo.push(registerChecklistSource(key, { list }));
};
const moduleOf = (name: string): ChecklistModule => {
  const made = registerChecklistModule(name);
  undo.push(made.remove);
  return made;
};

const EIGHT = Array.from({ length: 8 }, (_, i) => i);
const ARRIVAL = NEUTRAL_CHECKLISTS[0] as (typeof NEUTRAL_CHECKLISTS)[number];
const KEYS = NEUTRAL_CHECKLISTS.map(({ key }) => key);

const ensure = (
  t: StoreTenant,
  i: EnsureTemplateInput,
  by: typeof ensureChecklistTemplate = ensureChecklistTemplate,
) => inChange(t, async (c) => (await by(c, i)).templateId);
const start = (t: StoreTenant, ref: TemplateRef) => inChange(t, (c) => templateOf(c, ref));
const change = (id: string, expectedVersion: number) => ({
  commandId: newId(),
  id,
  expectedVersion,
});
const take = (t: StoreTenant, originKey: string, expectedVersion: number | null) =>
  takeOrigin(t, { commandId: newId(), originKey, expectedVersion });
const viewOf = (t: StoreTenant, originKey: string) => readTemplate(t.db, { originKey });

async function issuesOf(run: Promise<unknown>) {
  const error = await run.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof ValidationError)) throw new Error(`no refusal: ${String(error)}`);
  return error.issues;
}

/** A pack with one checklist, whose document a test exchanges. */
function packWith(doc: ChecklistDoc, more: Partial<OriginTemplate> = {}) {
  const pack = { key: 'pack.boats.arrival', name: { en: 'Boat arrives' }, doc, ...more };
  source('pack', () => [pack]);
  return pack;
}
const ONE = docOf(point('hull'));
const TWO = docOf(point('hull'), point('engine'));

/** The company changes the template of `key` to `doc` and publishes it. */
async function changeAs(t: StoreTenant, key: string, doc: ChecklistDoc): Promise<string> {
  const { template } = await viewOf(t, key);
  const { id, version } = template as { id: string; version: number };
  await saveTemplate(t, { ...newTemplate({ doc, name: { en: 'Ours' } }), ...change(id, version) });
  return publishTemplate(t, change(id, version + 1));
}

/** Waits until somebody waits for a lock the session `pid` holds. */
const blockedBy = (pid: number) =>
  withConn('migrator', 'tenant', (c) =>
    pollUntil(async () => {
      const [row] = await c.query<{ waits: boolean }>(
        `select exists (select 1 from pg_stat_activity a
                         where $1::int = any(pg_blocking_pids(a.pid))) as waits`,
        [pid],
      );
      return row?.waits === true;
    }),
  );

describe('an origin nobody used yet', () => {
  it('is listed and read without a row', async () => {
    const t = await storeTenant();
    const own = newTemplate();
    await saveTemplate(t, own);
    const listed = await listTemplates(t.db);
    expect(listed.map((x) => x.id ?? x.originKey)).toEqual([own.id, ...KEYS]);
    expect(listed[1]).toEqual({
      ...{ id: null, originKey: ARRIVAL.key, name: ARRIVAL.name, typeIds: [], classKeys: [] },
      ...{ from: 'origin', changed: false, newerOrigin: false, version: null, live: null },
      ...{ draft: false, archived: false },
    });
    expect(await viewOf(t, ARRIVAL.key)).toEqual({
      template: listed[1],
      doc: ARRIVAL.doc,
      draft: null,
    });
    expect(await templateCount(t.tenantId)).toBe(1);
    await expect(viewOf(t, 'neutral.nothing')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('is written once by eight that start from it at once', async () => {
    const t = await storeTenant();
    const got = await Promise.all(EIGHT.map(() => start(t, { originKey: ARRIVAL.key })));
    const [version] = await versionsOf(t.tenantId);
    for (const one of got) {
      expect(one).toEqual({
        ...{ templateId: version?.templateId, versionId: version?.id, doc: ARRIVAL.doc },
        ...{ name: ARRIVAL.name, typeIds: [], classKeys: [], archived: false },
      });
    }
    expect(await versionsOf(t.tenantId)).toHaveLength(1);
    expect(await templateCount(t.tenantId)).toBe(1);
    // It takes the place of the one without a row.
    const listed = await listTemplates(t.db);
    expect(listed.map((x) => x.originKey).sort()).toEqual([...KEYS].sort());
    expect(listed[0]).toMatchObject({ from: 'origin', version: 1, live: { number: 1 } });
  });

  it('takes the place it is offered at from its source', async () => {
    packWith(ONE, { typeIds: [TYPE], classKeys: ['boat'] });
    const t = await storeTenant();
    const placed = { typeIds: [TYPE], classKeys: ['boat'] };
    expect((await listTemplates(t.db)).at(-1)).toMatchObject({ id: null, ...placed });
    expect(await start(t, { originKey: 'pack.boats.arrival' })).toMatchObject(placed);
  });
});

describe('a template a module makes sure of', () => {
  it('eight at once make one template and one version, with one audit row and event', async () => {
    const t = await storeTenant();
    const rental = moduleOf('rental');
    const input = { originKey: 'rental.boats.condition', name: { en: 'Condition' }, doc: ONE };
    const ids = await Promise.all(
      EIGHT.map(() => ensure(t, input, rental.ensureChecklistTemplate)),
    );
    expect(new Set(ids).size).toBe(1);
    const versions = await versionsOf(t.tenantId);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ templateId: ids[0], number: 1, by: null });
    const { audit, events } = await trailOf(t.tenantId);
    expect(audit).toEqual([
      {
        ...{ action: 'checklist.template.origin', by: t.userId },
        detail: {
          ...{ templateId: ids[0], version: 1, originKey: input.originKey },
          ...{ versionId: versions[0]?.id, number: 1 },
        },
      },
    ]);
    expect(events.map(({ payload }) => payload)).toEqual([{ id: ids[0], version: 1 }]);
  });

  it('takes a new document while the company has not changed it, and none after', async () => {
    const t = await storeTenant();
    const rental = moduleOf('rental');
    const key = 'rental.condition';
    const say = (doc: ChecklistDoc) =>
      ensure(t, { originKey: key, name: { en: 'Condition' }, doc }, rental.ensureChecklistTemplate);
    const id = await say(ONE);
    expect(await say(TWO)).toBe(id);
    expect((await viewOf(t, key)).template).toMatchObject({ version: 2, live: { number: 2 } });
    // The first document again is its version again.
    await say(ONE);
    expect((await viewOf(t, key)).template).toMatchObject({ version: 3, live: { number: 1 } });

    const ours = docOf(point('hull'), point('sails'));
    await changeAs(t, key, ours);
    const before = await versionsOf(t.tenantId);
    expect(before.map((v) => v.number)).toEqual([1, 2, 3]);
    expect(await say(docOf(point('hull'), point('mast')))).toBe(id);
    expect(await versionsOf(t.tenantId)).toEqual(before);
    const view = await viewOf(t, key);
    expect(view.doc).toEqual(ours);
    expect(view.template).toMatchObject({ changed: true, name: { en: 'Ours' } });
  });

  it('a new document for eight at once is one more version', async () => {
    const t = await storeTenant();
    const input = { originKey: 'neutral.extra', name: { en: 'Extra' } };
    await ensure(t, { ...input, doc: ONE });
    await Promise.all(EIGHT.map(() => ensure(t, { ...input, doc: TWO })));
    expect((await versionsOf(t.tenantId)).map((v) => v.number)).toEqual([1, 2]);
  });

  it('an archived one is left alone', async () => {
    const t = await storeTenant();
    const input = { originKey: 'neutral.extra', name: { en: 'Extra' } };
    const id = await ensure(t, { ...input, doc: ONE });
    await archiveTemplate(t, { ...change(id, 1), archived: true });
    expect(await ensure(t, { ...input, doc: TWO })).toBe(id);
    expect(await versionsOf(t.tenantId)).toHaveLength(1);
  });

  it('refuses a key that would mean something else, and writes nothing', async () => {
    const t = await storeTenant();
    const input = { originKey: 'neutral.extra', name: { en: 'Extra' } };
    await ensure(t, { ...input, doc: docOf(choice('fuel', { full: 'Full', low: 'Low' })) });
    const before = await versionsOf(t.tenantId);
    const other = docOf(choice('fuel', { full: 'Full', low: 'Empty' }));
    expect(await issuesOf(ensure(t, { ...input, doc: other }))).toEqual([
      {
        ...{ path: 'doc.sections.0.items.0.options.1.key', code: 'keys_changed' },
        message: 'option_reused: fuel.low',
      },
    ]);
    expect(await versionsOf(t.tenantId)).toEqual(before);
  });

  it('refuses the key of another module, whoever calls', async () => {
    const t = await storeTenant();
    const [rental, orders] = [moduleOf('rental'), moduleOf('orders')];
    const input = { name: { en: 'Condition' }, doc: ONE };
    const foreign = [{ path: 'originKey', code: 'foreign_key' }];
    await ensure(t, { ...input, originKey: 'rental.a' }, rental.ensureChecklistTemplate);
    for (const originKey of [
      'rental.a',
      'rentals.a',
      'orders',
      'orders.',
      '',
      'packs.a',
      'x.pack.a',
      'orders.\0',
    ]) {
      const run = ensure(t, { ...input, originKey }, orders.ensureChecklistTemplate);
      expect(await issuesOf(run), originKey).toEqual(foreign);
    }
    // Without a handle only the shared keys.
    expect(await issuesOf(ensure(t, { ...input, originKey: 'rental.a' }))).toEqual(foreign);
    const long = `orders.${'x'.repeat(194)}`;
    expect(
      await issuesOf(ensure(t, { ...input, originKey: long }, orders.ensureChecklistTemplate)),
    ).toEqual(foreign);
    for (const originKey of ['pack.boats.a', 'neutral.a']) {
      await ensure(t, { ...input, originKey }, orders.ensureChecklistTemplate);
    }
    expect(await templateCount(t.tenantId)).toBe(3);
  });

  it('a name belongs to one module, and never to one of ours', () => {
    moduleOf('rental');
    expect(() => registerChecklistModule('rental')).toThrow(/there already/);
    for (const name of ['pack', 'neutral', 'Rental', '', 'a.b']) {
      expect(() => registerChecklistModule(name), name).toThrow(TypeError);
    }
  });
});

describe('a source', () => {
  it('is there until it is removed, and gives keys of its own only', async () => {
    const t = await storeTenant();
    const remove = registerChecklistSource('pack', {
      list: async () => [{ key: 'pack.boats.arrival', name: { en: 'Boat' }, doc: ONE }],
    });
    try {
      expect((await listTemplates(t.db)).map((x) => x.originKey)).toEqual([
        ...KEYS,
        'pack.boats.arrival',
      ]);
      expect(() => registerChecklistSource('pack', { list: () => [] })).toThrow(/there already/);
    } finally {
      remove();
    }
    expect((await listTemplates(t.db)).map((x) => x.originKey)).toEqual(KEYS);

    source('orders', () => [{ key: 'neutral.arrival', name: { en: 'Not ours' }, doc: ONE }]);
    await expect(listTemplates(t.db)).rejects.toThrow(/is not its own/);
  });

  it('with a wrong document is an error of the code, not a refusal', async () => {
    const t = await storeTenant();
    packWith(docOf(point('a'), point('a')));
    const error = await listTemplates(t.db).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ValidationError);
    expect(String(error)).toMatch(/pack\.boats\.arrival.*duplicate_key/);
  });

  it('reads through the transaction that is open', async () => {
    const t = await storeTenant();
    const seen: string[] = [];
    source('pack', async ({ db }) => {
      const [row] = await db.read((tx) =>
        tx.query<{ n: number }>(
          `select count(*)::int as n from tenant.checklist_templates where tenant_id = $1::uuid`,
          [tx.tenantId],
        ),
      );
      seen.push(`${db.tenantId === t.tenantId} ${row?.n}`);
      return [];
    });
    await inChange(t, async (c) => {
      await ensureChecklistTemplate(c, { originKey: 'pack.a', name: { en: 'A' }, doc: ONE });
      // Written in this change and not committed: only its own transaction sees it.
      await templateOf(c, { originKey: 'pack.b' });
    });
    expect(seen).toEqual(['true 1']);
  });
});

describe('the version a checklist is started from', () => {
  it('is the live one by id, and exactly the one asked for, older or archived', async () => {
    const t = await storeTenant();
    const input = newTemplate({ doc: ONE });
    await saveTemplate(t, input);
    const { id } = input;
    // Nothing is published yet.
    expect(await start(t, { templateId: id })).toBeNull();
    const [draft] = await versionsOf(t.tenantId);
    expect(await start(t, { versionId: draft?.id as string })).toBeNull();

    await publishTemplate(t, change(id, 1));
    await saveTemplate(t, { ...newTemplate({ doc: TWO }), ...change(id, 2) });
    await publishTemplate(t, change(id, 3));
    const [first, second] = await versionsOf(t.tenantId);
    expect(await start(t, { templateId: id.toUpperCase() })).toMatchObject({
      ...{ templateId: id, versionId: second?.id, doc: TWO, archived: false },
    });
    await archiveTemplate(t, { ...change(id, 4), archived: true });
    expect(await start(t, { versionId: first?.id as string })).toMatchObject({
      ...{ templateId: id, versionId: first?.id, doc: ONE, archived: true },
    });

    const stranger = await storeTenant();
    for (const ref of [
      { templateId: id },
      { versionId: first?.id as string },
      { templateId: 'x' },
      { versionId: newId() },
      { originKey: 'neutral.nothing' },
      { originKey: 'neutral.\0' },
    ]) {
      expect(await start(stranger, ref), JSON.stringify(ref)).toBeNull();
    }
    expect(await templateCount(stranger.tenantId)).toBe(0);
  });

  it('follows the origin while the company has not changed the template', async () => {
    const t = await storeTenant();
    const pack = packWith(ONE);
    const first = await start(t, { originKey: pack.key });
    const templateId = first?.templateId as string;
    pack.doc = TWO;
    expect((await viewOf(t, pack.key)).template).toMatchObject({ newerOrigin: true, version: 1 });
    // By its id too.
    expect(await start(t, { templateId })).toMatchObject({ templateId, doc: TWO });
    expect((await viewOf(t, pack.key)).template).toMatchObject({ newerOrigin: false, version: 2 });
    // The exact version stays what it was.
    expect(await start(t, { versionId: first?.versionId as string })).toMatchObject({ doc: ONE });

    const ours = docOf(point('hull'), point('sails'));
    await changeAs(t, pack.key, ours);
    pack.doc = docOf(point('hull'), point('mast'));
    expect(await start(t, { originKey: pack.key })).toMatchObject({ templateId, doc: ours });
    expect((await viewOf(t, pack.key)).template).toMatchObject({
      changed: true,
      newerOrigin: true,
    });
  });

  it('stays when the pack gives a key another meaning, and when the pack is gone', async () => {
    const t = await storeTenant();
    const pack = packWith(ONE);
    const first = await start(t, { originKey: pack.key });
    pack.doc = docOf(point('hull', 'Hull', { kind: 'text' }));
    expect(await start(t, { originKey: pack.key })).toEqual(first);
    for (const remove of undo.splice(0)) remove();
    expect(await start(t, { originKey: pack.key })).toEqual(first);
    expect(await versionsOf(t.tenantId)).toHaveLength(1);
  });
});

describe('taking the document of the origin', () => {
  it('writes the template and a draft to go on with', async () => {
    const t = await storeTenant();
    const id = await take(t, ARRIVAL.key, null);
    const view = await viewOf(t, ARRIVAL.key);
    expect(view.template).toMatchObject({ id, version: 2, live: { number: 1 }, draft: true });
    expect(view.draft).toEqual(ARRIVAL.doc);
    // Published as it is, it is the version that is there and still follows the origin.
    await publishTemplate(t, change(id, 2));
    expect((await viewOf(t, ARRIVAL.key)).template).toMatchObject({
      ...{ version: 3, live: { number: 1 }, changed: false, draft: false },
    });
    expect(await versionsOf(t.tenantId)).toHaveLength(1);
  });

  it('gives a changed template the newer document as a draft; its own stays live until then', async () => {
    const t = await storeTenant();
    const pack = packWith(ONE);
    await start(t, { originKey: pack.key });
    const ours = docOf(point('hull'), point('sails'));
    const id = await changeAs(t, pack.key, ours);
    pack.doc = TWO;
    await take(t, pack.key, 3);
    const view = await viewOf(t, pack.key);
    expect(view.template).toMatchObject({
      ...{ id, name: { en: 'Ours' }, version: 4, live: { number: 2 } },
      ...{ draft: true, changed: true, newerOrigin: false },
    });
    expect(view.doc).toEqual(ours);
    expect(view.draft).toEqual(TWO);
    await publishTemplate(t, change(id, 4));
    expect((await viewOf(t, pack.key)).template).toMatchObject({
      ...{ changed: true, newerOrigin: false, live: { number: 3 } },
    });
    // It was the company's once: the next document of the pack waits until somebody takes it.
    pack.doc = docOf(point('hull'), point('mast'));
    expect(await start(t, { originKey: pack.key })).toMatchObject({ doc: TWO });
    expect((await viewOf(t, pack.key)).template).toMatchObject({
      ...{ changed: true, newerOrigin: true, live: { number: 3 } },
    });
  });

  it('never throws away what the caller did not see', async () => {
    const t = await storeTenant();
    const id = await take(t, ARRIVAL.key, null);
    const mine = docOf(point('mine'));
    await saveTemplate(t, { ...newTemplate({ doc: mine }), ...change(id, 2) });
    for (const expected of [null, 2]) {
      const error = await take(t, ARRIVAL.key, expected).catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(ChecklistConflictError);
      expect(error).toMatchObject({ version: 3 });
    }
    expect((await viewOf(t, ARRIVAL.key)).draft).toEqual(mine);
    await take(t, ARRIVAL.key, 3);
    expect((await viewOf(t, ARRIVAL.key)).draft).toEqual(ARRIVAL.doc);
  });

  it('nor a draft somebody writes while the template is being taken', async () => {
    const t = await storeTenant();
    const mine = docOf(point('mine'));
    let taken: Promise<unknown> = Promise.resolve();
    await inChange(t, async (c) => {
      const { key: originKey, name, doc } = ARRIVAL;
      const { templateId } = await ensureChecklistTemplate(c, { originKey, name, doc });
      await writeDraft(c.tx, templateId, mine);
      const [own] = await c.tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      // It saw no template and now waits for the end of this change.
      taken = take(t, ARRIVAL.key, null).catch((thrown: unknown) => thrown);
      await blockedBy(Number(own?.pid));
    });
    expect(await taken).toBeInstanceOf(ChecklistConflictError);
    const view = await viewOf(t, ARRIVAL.key);
    expect(view.template).toMatchObject({ version: 1, draft: true });
    expect(view.draft).toEqual(mine);
  });

  it('refuses an unknown origin, an archived template and one more than the limit', async () => {
    const t = await storeTenant({ [CHECKLIST_TEMPLATES_LIMIT.key]: 0 });
    await expect(take(t, 'neutral.nothing', null)).rejects.toBeInstanceOf(NotFoundError);
    await expect(take(t, ARRIVAL.key, 1)).rejects.toBeInstanceOf(NotFoundError);
    expect(await issuesOf(take(t, ARRIVAL.key, null))).toMatchObject([
      { path: 'templates', code: 'too_large' },
    ]);
    expect(await templateCount(t.tenantId)).toBe(0);
    // Starting from it asks for no room: the work goes on.
    const { templateId } = (await start(t, { originKey: ARRIVAL.key })) ?? {};
    await archiveTemplate(t, { ...change(templateId as string, 1), archived: true });
    expect(await issuesOf(take(t, ARRIVAL.key, 2))).toEqual([
      { path: 'originKey', code: 'archived' },
    ]);
  });

  it('the same command again answers the template', async () => {
    const t = await storeTenant();
    const input = { commandId: newId(), originKey: ARRIVAL.key, expectedVersion: null };
    const id = await takeOrigin(t, input);
    const before = [await versionsOf(t.tenantId), await trailOf(t.tenantId)];
    expect(await takeOrigin(t, input)).toBe(id);
    expect([await versionsOf(t.tenantId), await trailOf(t.tenantId)]).toEqual(before);
  });
});

describe('the class of a record', () => {
  it('is what the first reader that knows it says; without one nobody knows it', async () => {
    const ctx = {} as SubjectClassContext;
    const subject = { typeId: TYPE, id: newId() };
    expect(await subjectClassOf(ctx, subject)).toBeNull();
    undo.push(registerSubjectClass('other', () => null));
    undo.push(registerSubjectClass('unit', async (_ctx, { typeId }) => `class of ${typeId}`));
    expect(await subjectClassOf(ctx, subject)).toBe(`class of ${TYPE}`);
    expect(() => registerSubjectClass('unit', () => null)).toThrow(/there already/);
    for (const remove of undo.splice(0)) remove();
    expect(await subjectClassOf(ctx, subject)).toBeNull();
  });
});
