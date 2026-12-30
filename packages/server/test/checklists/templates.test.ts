// The templates of checklists (step TPREP1S03; docs/design/part-50.md 4, 5.1, 6.1 and 12;
// autobuild/SPEC.md Q50.103): the draft, publishing, archiving, the limit, two people at once, a
// command sent again, and the same through the API with and without the grant and the feature. What
// a call answers is always compared with what the tables hold.
import { CHECKLIST_TEMPLATES_LIMIT } from '@erp/config';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { CHECKLIST_LIMITS, NEUTRAL_CHECKLISTS } from '@erp/preparation';
import { NotFoundError } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  archiveTemplate,
  ChecklistConflictError,
  offeredFor,
  publishTemplate,
  readTemplate,
  type SaveTemplateInput,
  saveTemplate,
} from '../../src/checklists/index.ts';
import { NAME_BYTES, sha256Of } from '../../src/checklists/templates.ts';
import { testApp } from '../../src/testing.ts';
import {
  type ChecklistOffice,
  checklistOffice,
  choice,
  docOf,
  newTemplate,
  point,
  type StoreTenant,
  setChecklists,
  stored,
  storeTenant,
  TYPE,
  templateCount,
  trailOf,
  versionsOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const LIMIT = CHECKLIST_TEMPLATES_LIMIT.key;

/** What a refused call threw: its issues. */
async function issuesOf(run: Promise<unknown>) {
  const error = await run.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof ValidationError)) throw new Error(`no refusal: ${String(error)}`);
  return error.issues;
}
const change = (id: string, expectedVersion: number) => ({
  commandId: newId(),
  id,
  expectedVersion,
});

/** A new template with this document as its live version 1; answers its input. */
async function published(t: StoreTenant, more: Partial<SaveTemplateInput> = {}) {
  const input = newTemplate(more);
  await saveTemplate(t, input);
  await publishTemplate(t, change(input.id, 1));
  return input;
}
const headOf = async (t: StoreTenant, id: string) => (await readTemplate(t.db, { id })).template;
const versionsFor = async (t: StoreTenant, id: string) =>
  (await versionsOf(t.tenantId)).filter((v) => v.templateId === id);

let t: StoreTenant;
beforeAll(async () => {
  t = await storeTenant();
});

describe('a draft', () => {
  it('is written, changed and published; the live document stays until then', async () => {
    const first = docOf(point('damage'));
    const input = newTemplate({ doc: first, typeIds: [TYPE, TYPE], classKeys: ['van', 'van'] });
    expect(await saveTemplate(t, input)).toBe(input.id);
    expect(await readTemplate(t.db, { id: input.id })).toEqual({
      template: {
        ...{ id: input.id, originKey: null, name: { en: 'Arrival' } },
        ...{ typeIds: [TYPE], classKeys: ['van'], from: 'own', changed: false },
        ...{ newerOrigin: false, version: 1, live: null, draft: true, archived: false },
      },
      doc: null,
      draft: first,
    });

    await publishTemplate(t, change(input.id, 1));
    const [one] = await versionsFor(t, input.id);
    expect(one).toEqual({
      ...{ id: one?.id, templateId: input.id, number: 1, sha256: sha256Of(first) },
      ...{ by: t.userId, published: true },
    });

    const second = docOf(point('damage'), point('keys'));
    await saveTemplate(t, {
      ...newTemplate({ doc: second, name: { en: 'Arrival', sv: 'Ankomst' } }),
      ...change(input.id, 2),
    });
    const between = await readTemplate(t.db, { id: input.id });
    // The name and where it is offered hold at once, the document does not.
    expect(between.template).toMatchObject({
      ...{ name: { en: 'Arrival', sv: 'Ankomst' }, typeIds: [], classKeys: [], version: 3 },
      ...{ live: { id: one?.id, number: 1 }, draft: true },
    });
    expect(between.doc).toEqual(first);
    expect(between.draft).toEqual(second);

    await publishTemplate(t, change(input.id, 3));
    const after = await readTemplate(t.db, { id: input.id });
    expect(after.template).toMatchObject({ version: 4, live: { number: 2 }, draft: false });
    expect(after.doc).toEqual(second);
    expect(after.draft).toBeNull();
    expect((await versionsFor(t, input.id)).map((v) => v.number)).toEqual([1, 2]);
  });

  it('is one for each template, and none when it is the live document', async () => {
    const { id, doc } = await published(t);
    const other = docOf(point('damage', 'Any damage'));
    await saveTemplate(t, { ...newTemplate({ doc: other }), ...change(id, 2) });
    await saveTemplate(t, {
      ...newTemplate({ doc: docOf(point('damage', 'No damage')) }),
      ...change(id, 3),
    });
    expect((await versionsFor(t, id)).filter((v) => !v.published)).toHaveLength(1);
    await saveTemplate(t, { ...newTemplate({ doc }), ...change(id, 4) });
    expect(await headOf(t, id)).toMatchObject({ draft: false, version: 5 });
    expect(await versionsFor(t, id)).toHaveLength(1);
  });

  it('refuses what is no name, no type, no class and no document, and writes nothing', async () => {
    const before = await templateCount(t.tenantId);
    const refused = async (more: Partial<SaveTemplateInput>) =>
      issuesOf(saveTemplate(t, newTemplate(more)));
    for (const name of [{}, { sv: 'Bara' }, { en: ' ' }, { en: 'x'.repeat(201) }, { en: 'a\0' }]) {
      expect(await refused({ name: name as Record<string, string> }), JSON.stringify(name)).toEqual(
        [{ path: 'name', code: 'invalid_name' }],
      );
    }
    for (const typeId of [newId(), 'deal']) {
      expect(await refused({ typeIds: [TYPE, typeId] })).toEqual([
        { path: 'typeIds', code: 'unknown_type' },
      ]);
    }
    expect(await refused({ classKeys: ['van', ' '] })).toEqual([
      { path: 'classKeys', code: 'invalid_class' },
    ]);
    // The place of the fault, below `doc`.
    expect(await refused({ doc: docOf(point('a'), point('a')) })).toEqual([
      { path: 'doc.sections.0.items.1.key', code: 'duplicate_key' },
    ]);
    expect(await refused({ doc: docOf(point('a', 'half \ud800')) })).toEqual([
      { path: 'doc', code: 'characters' },
    ]);
    expect((await refused({ doc: {} })).every(({ path }) => path.startsWith('doc'))).toBe(true);
    expect(await templateCount(t.tenantId)).toBe(before);
  });

  it('keeps a type that is gone since, and takes no new one that is not there', async () => {
    const { id } = await published(t, { typeIds: [TYPE] });
    const later = { ...t, schema: { types: [] } };
    const input = { ...newTemplate({ typeIds: [TYPE] }), ...change(id, 2) };
    await saveTemplate(later, input);
    expect(await headOf(t, id)).toMatchObject({ typeIds: [TYPE], version: 3 });
    const more = { ...input, ...change(id, 3), typeIds: [TYPE, newId()] };
    expect(await issuesOf(saveTemplate(later, more))).toEqual([
      { path: 'typeIds', code: 'unknown_type' },
    ]);
  });
});

describe('two people at once', () => {
  it('one save is written, the other is a conflict with the present version', async () => {
    const { id } = await published(t);
    const docs = ['left', 'right'].map((key) => docOf(point('damage'), point(key)));
    const done = await Promise.allSettled(
      docs.map((doc) => saveTemplate(t, { ...newTemplate({ doc }), ...change(id, 2) })),
    );
    const refused = done.flatMap((d) => (d.status === 'rejected' ? [d.reason] : []));
    expect(refused).toHaveLength(1);
    expect(refused[0]).toBeInstanceOf(ChecklistConflictError);
    expect(refused[0]).toMatchObject({ reason: 'version', version: 3 });
    const { template, draft } = await readTemplate(t.db, { id });
    expect(template.version).toBe(3);
    expect(draft).toEqual(docs[done.findIndex((d) => d.status === 'fulfilled')]);
  });

  it('two new templates with one id are one', async () => {
    const id = newId();
    const done = await Promise.allSettled([1, 2].map(() => saveTemplate(t, newTemplate({ id }))));
    expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await versionsFor(t, id)).toHaveLength(1);
  });

  it('two publish one draft: one version', async () => {
    const { id } = newTemplate();
    await saveTemplate(t, newTemplate({ id }));
    const done = await Promise.allSettled([1, 2].map(() => publishTemplate(t, change(id, 1))));
    expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await versionsFor(t, id)).map((v) => v.number)).toEqual([1]);
  });
});

describe('publishing', () => {
  it('the same document again answers the version that is there', async () => {
    const { id, doc } = await published(t);
    const [one] = await versionsFor(t, id);
    const before = await trailOf(t.tenantId);
    // Nothing is waiting: the state is answered and nothing is written.
    expect(await publishTemplate(t, change(id, 2))).toBe(id);
    expect(await headOf(t, id)).toMatchObject({ version: 2, live: { id: one?.id, number: 1 } });
    expect(await trailOf(t.tenantId)).toEqual(before);

    // An older document goes live again as the version it was, without a second one.
    await saveTemplate(t, {
      ...newTemplate({ doc: docOf(point('damage'), point('keys')) }),
      ...change(id, 2),
    });
    await publishTemplate(t, change(id, 3));
    await saveTemplate(t, { ...newTemplate({ doc }), ...change(id, 4) });
    await publishTemplate(t, change(id, 5));
    expect(await headOf(t, id)).toMatchObject({ live: { id: one?.id, number: 1 }, draft: false });
    expect((await versionsFor(t, id)).map((v) => v.number)).toEqual([1, 2]);
  });

  it('refuses a key with another meaning, names it, and writes nothing', async () => {
    const { id } = await published(t, {
      doc: docOf(point('damage'), choice('fuel', { full: 'Full', empty: 'Empty' })),
    });
    // The option and the point go in version 2 ...
    await saveTemplate(t, {
      ...newTemplate({ doc: docOf(choice('fuel', { full: 'Full', half: 'Half' })) }),
      ...change(id, 2),
    });
    await publishTemplate(t, change(id, 3));
    // ... and come back as something else in the third.
    const wrong = docOf(
      point('keys'),
      point('damage', 'Damage', { kind: 'text' }),
      choice('fuel', { full: 'Full', empty: 'Nothing left' }),
    );
    await saveTemplate(t, { ...newTemplate({ doc: wrong }), ...change(id, 4) });
    const before = await versionsFor(t, id);
    expect(await issuesOf(publishTemplate(t, change(id, 5)))).toEqual([
      {
        ...{ path: 'doc.sections.0.items.1.kind', code: 'keys_changed' },
        message: 'kind_changed: damage',
      },
      {
        ...{ path: 'doc.sections.0.items.2.options.1.key', code: 'keys_changed' },
        message: 'option_reused: fuel.empty',
      },
    ]);
    expect(await versionsFor(t, id)).toEqual(before);
    expect(await headOf(t, id)).toMatchObject({ version: 5, live: { number: 2 }, draft: true });
  });

  it('a template of which nothing was published has its draft or nothing', async () => {
    const input = newTemplate();
    await saveTemplate(t, input);
    await stored(
      t.tenantId,
      `delete from tenant.checklist_template_versions
        where tenant_id = $1::uuid and template_id = $2::uuid`,
      [input.id],
    );
    expect(await issuesOf(publishTemplate(t, change(input.id, 1)))).toEqual([
      { path: 'id', code: 'nothing_to_publish' },
    ]);
  });
});

describe('an archived template', () => {
  it('is offered nowhere, stays readable, takes no change, and can be brought back', async () => {
    const { id, doc } = await published(t);
    expect(offeredFor(await headOf(t, id), TYPE, null)).toBe(true);
    await archiveTemplate(t, { ...change(id, 2), archived: true });
    const view = await readTemplate(t.db, { id });
    expect(view.template).toMatchObject({ archived: true, version: 3, live: { number: 1 } });
    expect(view.doc).toEqual(doc);
    expect(offeredFor(view.template, TYPE, null)).toBe(false);

    const archived = [{ path: 'id', code: 'archived' }];
    const save = { ...newTemplate(), ...change(id, 3) };
    expect(await issuesOf(saveTemplate(t, save))).toEqual(archived);
    expect(await issuesOf(publishTemplate(t, change(id, 3)))).toEqual(archived);
    // The same again changes nothing.
    await archiveTemplate(t, { ...change(id, 3), archived: true });
    expect(await headOf(t, id)).toMatchObject({ archived: true, version: 3 });

    await archiveTemplate(t, { ...change(id, 3), archived: false });
    expect(await headOf(t, id)).toMatchObject({ archived: false, version: 4 });
  });

  it.each([
    ['everywhere without types and classes', [], [], null, true],
    ['on a type it names', [TYPE], [], null, true],
    ['not on another type', ['0190f350-0000-7000-8000-000000000002'], [], null, false],
    ['on a class it names', [], ['van', 'boat'], 'boat', true],
    ['not on another class', [], ['van'], 'boat', false],
    ['not where nobody knows the class', [], ['van'], null, false],
    ['only where type and class both fit', [TYPE], ['van'], 'boat', false],
  ] as const)('is offered %s', (_name, typeIds, classKeys, classKey, offered) => {
    const template = { typeIds: [...typeIds], classKeys: [...classKeys], archived: false };
    expect(offeredFor(template, TYPE, classKey)).toBe(offered);
    expect(offeredFor({ ...template, archived: true }, TYPE, classKey)).toBe(false);
  });
});

describe('the limit', () => {
  it('counts what is not archived, for a new template and for one brought back', async () => {
    const small = await storeTenant({ [LIMIT]: 2 });
    const first = await published(small);
    await published(small);
    const full = [
      { path: 'templates', code: 'too_large', message: expect.stringContaining(LIMIT) },
    ];
    expect(await issuesOf(saveTemplate(small, newTemplate()))).toEqual(full);
    // A template that is there can still be changed.
    await saveTemplate(small, { ...newTemplate({ name: { en: 'New' } }), ...change(first.id, 2) });
    await archiveTemplate(small, { ...change(first.id, 3), archived: true });
    await saveTemplate(small, newTemplate());
    const back = { ...change(first.id, 4), archived: false };
    expect(await issuesOf(archiveTemplate(small, back))).toEqual(full);
    expect(await templateCount(small.tenantId)).toBe(3);

    const raised = { ...small, limits: { [LIMIT]: 3 } };
    await archiveTemplate(raised, back);
    expect(await headOf(small, first.id)).toMatchObject({ archived: false });
  });

  it('two new templates at once are not both the last one', async () => {
    const small = await storeTenant({ [LIMIT]: 1 });
    const done = await Promise.allSettled([1, 2].map(() => saveTemplate(small, newTemplate())));
    expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await templateCount(small.tenantId)).toBe(1);
  });

  it('is the number the document package names', () => {
    expect(CHECKLIST_TEMPLATES_LIMIT.default).toBe(CHECKLIST_LIMITS.templatesPerCompany);
  });
});

describe('a command', () => {
  it('sent again writes nothing and answers the template; its id serves nothing else', async () => {
    const input = newTemplate();
    await saveTemplate(t, input);
    const publish = change(input.id, 1);
    await publishTemplate(t, publish);
    const before = [await versionsOf(t.tenantId), await trailOf(t.tenantId)];
    expect(await saveTemplate(t, input)).toBe(input.id);
    expect(await publishTemplate(t, publish)).toBe(input.id);
    const reused = [{ path: 'commandId', code: 'key_reused' }];
    const other = newTemplate({ commandId: input.commandId });
    expect(await issuesOf(saveTemplate(t, other))).toEqual(reused);
    const archive = { ...change(input.id, 2), commandId: input.commandId, archived: true };
    expect(await issuesOf(archiveTemplate(t, archive))).toEqual(reused);
    expect([await versionsOf(t.tenantId), await trailOf(t.tenantId)]).toEqual(before);
  });

  it('leaves an audit row and an event each, with ids and numbers and no text', async () => {
    const own = await storeTenant();
    const secret = 'Planted label 7c41';
    const doc = docOf(point('damage', secret));
    const { id } = await published(own, { name: { en: secret }, doc });
    await archiveTemplate(own, { ...change(id, 2), archived: true });
    const { audit, events } = await trailOf(own.tenantId);
    expect(audit.map(({ action, by }) => [action, by])).toEqual([
      ['checklist.template.save', own.userId],
      ['checklist.template.publish', own.userId],
      ['checklist.template.archive', own.userId],
    ]);
    expect(events.map(({ payload }) => payload)).toEqual(
      [1, 2, 3].map((version) => ({ id, version })),
    );
    expect(JSON.stringify({ audit, events })).not.toContain(secret);
  });
});

it('a template of another workspace is not found, and nothing of it changes', async () => {
  const { id } = await published(t);
  const stranger = await storeTenant();
  const before = [await headOf(t, id), await versionsFor(t, id)];
  for (const wrong of [id, newId(), 'x']) {
    const tries = await Promise.allSettled([
      readTemplate(stranger.db, { id: wrong }),
      saveTemplate(stranger, { ...newTemplate(), ...change(wrong, 2) }),
      publishTemplate(stranger, change(wrong, 2)),
      archiveTemplate(stranger, { ...change(wrong, 2), archived: true }),
    ]);
    expect(tries.map((d) => d.status === 'rejected' && d.reason instanceof NotFoundError)).toEqual([
      ...[true, true, true, true],
    ]);
  }
  expect([await headOf(t, id), await versionsFor(t, id)]).toEqual(before);
  expect(await templateCount(stranger.tenantId)).toBe(0);
});

describe('over the API', () => {
  let office: ChecklistOffice<'admin' | 'member'>;
  beforeAll(async () => {
    office = await checklistOffice({ admin: { customize: true }, member: {} });
  }, 30_000);

  /** A new app: one keeps the state of a tenant for half a minute. */
  const as = (who: 'admin' | 'member', app = testApp()) => {
    const client = app.as(office.sessions[who], office.host);
    return async (name: string, input?: unknown) => {
      const { status, data } = await client.call(`checklists.templates.${name}`, input);
      return { status, data: data as Record<string, unknown> };
    };
  };
  const calls = (id: string, version: number): [string, unknown][] => [
    ['save', { ...newTemplate(), ...change(id, version) }],
    ['publish', change(id, version)],
    ['archive', { ...change(id, version), archived: true }],
    ['takeOrigin', { commandId: newId(), originKey: 'neutral.arrival', expectedVersion: null }],
  ];

  it('a member reads, and only who may customize changes', async () => {
    const [admin, member] = [as('admin'), as('member')];
    const input = newTemplate();
    const made = await admin('save', input);
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    expect(made.data).toMatchObject({ id: input.id, version: 1, draft: true, live: null });

    const { status, data } = await member('list');
    expect(status).toBe(200);
    const templates = data.templates as { id: string | null; originKey: string | null }[];
    expect(templates.map((x) => x.id ?? x.originKey)).toEqual([
      input.id,
      ...NEUTRAL_CHECKLISTS.map(({ key }) => key),
    ]);
    const shown = await member('get', { id: input.id });
    expect(shown.data).toMatchObject({ doc: null, draft: input.doc });
    for (const [name, given] of calls(input.id, 1)) {
      expect((await member(name, given)).status, name).toBe(403);
    }
    expect((await admin('get', { id: input.id })).data).toEqual(shown.data);
    for (const [index, [name]] of calls(input.id, 1).entries()) {
      const [, given] = calls(input.id, Math.min(index + 1, 3))[index] as [string, unknown];
      const answer = await admin(name, given);
      expect(answer.status, `${name} ${JSON.stringify(answer.data)}`).toBe(200);
    }
  });

  it('answers a stale version as CONFLICT, a fault as VALIDATION, a stranger as NOT_FOUND', async () => {
    const admin = as('admin');
    const input = newTemplate();
    await admin('save', input);
    await admin('publish', change(input.id, 1));
    const stale = await admin('save', { ...input, ...change(input.id, 1) });
    expect(stale).toMatchObject({ status: 409, data: { code: 'CONFLICT' } });
    expect(stale.data.data).toEqual({ reason: 'version' });
    const wrong = await admin('save', newTemplate({ doc: docOf(point('a'), point('a')) }));
    expect(wrong.status).toBe(422);
    expect(wrong.data.data).toEqual({
      issues: [{ path: 'doc.sections.0.items.1.key', code: 'duplicate_key' }],
    });
    for (const [name, given] of calls(newId(), 1).slice(0, 3)) {
      expect((await admin(name, given)).status, name).toBe(404);
    }
    expect((await admin('get', { id: newId() })).status).toBe(404);
    expect((await admin('get', { originKey: 'neutral.nothing' })).status).toBe(404);
    expect((await admin('get', { originKey: 'neutral.\0' })).status).toBe(404);
  });

  it('two editors save at once: one is a CONFLICT and reads the present version', async () => {
    const app = testApp();
    const admin = as('admin', app);
    const input = newTemplate();
    await admin('save', input);
    const answers = await Promise.all(
      ['Left', 'Right'].map((en) =>
        admin('save', { ...input, ...change(input.id, 1), name: { en } }),
      ),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const saved = answers.find(({ status }) => status === 200)?.data;
    expect(saved).toMatchObject({ version: 2 });
    expect((await admin('get', { id: input.id })).data.template).toEqual(saved);
  });

  // The columns have no limit of their own, or one that would be an error of the server.
  it('takes the most types, classes and languages there may be, and refuses one more', async () => {
    const admin = as('admin');
    const there = await templateCount(office.tenantId);
    const save = async (more: Partial<SaveTemplateInput>) => {
      const { status, data } = await admin('save', newTemplate(more));
      return [status, (data as { data?: unknown }).data];
    };
    const many = (n: number, one: (i: number) => string) =>
      Array.from({ length: n }, (_, i) => one(i));
    expect((await save({ typeIds: many(101, () => newId()) }))[0]).toBe(400);
    expect((await save({ classKeys: many(101, (i) => `class ${i}`) }))[0]).toBe(400);
    expect((await save({ classKeys: ['x'.repeat(101)] }))[0]).toBe(400);
    // A name of so many bytes as JSON: the tag of a language may be long.
    const nameOf = (bytes: number) => {
      const spare = bytes - '{"en":"Arrival","sv":""}'.length;
      const text = 1 + ((spare - 1) % 3);
      const tag = `sv${'-xx'.repeat((spare - text) / 3)}`;
      return { en: 'Arrival', [tag]: 'x'.repeat(text) };
    };
    expect(Buffer.byteLength(JSON.stringify(nameOf(NAME_BYTES)))).toBe(NAME_BYTES);
    expect(await save({ name: nameOf(NAME_BYTES + 1) })).toEqual([
      422,
      { issues: [{ path: 'name', code: 'too_large' }] },
    ]);
    expect(await templateCount(office.tenantId)).toBe(there);
    const most = newTemplate({
      name: nameOf(NAME_BYTES),
      classKeys: many(100, (i) => `class ${i}`),
    });
    expect((await admin('save', most)).status).toBe(200);
  });

  it('refuses the 201st template and takes it once staff raised the limit', async () => {
    const there = await templateCount(office.tenantId);
    // Archived ones do not count, so the rows are filled up to 200 that do.
    const [used] = await stored<{ n: number }>(
      office.tenantId,
      `select count(*)::int as n from tenant.checklist_templates
        where tenant_id = $1::uuid and archived_at is null`,
    );
    const missing = 200 - Number(used?.n);
    await stored(
      office.tenantId,
      `insert into tenant.checklist_templates (tenant_id, id, name)
       select $1::uuid, id, '{"en":"Filler"}'::jsonb from unnest($2::uuid[]) as id`,
      [Array.from({ length: missing }, () => newId())],
    );
    const refused = await as('admin')('save', newTemplate());
    expect(refused.status).toBe(422);
    expect(refused.data.data).toEqual({
      issues: [{ path: 'templates', code: 'too_large', message: expect.stringContaining(LIMIT) }],
    });
    expect(await templateCount(office.tenantId)).toBe(there + missing);

    await setChecklists(office.tenantId, true, { [LIMIT]: 201 });
    expect((await as('admin')('save', newTemplate())).status).toBe(200);
    expect((await as('admin')('save', newTemplate())).status).toBe(422);
  });

  it('is not there without the feature', async () => {
    await setChecklists(office.tenantId, false);
    const admin = as('admin');
    const all: [string, unknown][] = [
      ['list', undefined],
      ['get', { originKey: 'neutral.arrival' }],
      ...calls(newId(), 1),
    ];
    for (const [name, given] of all) expect((await admin(name, given)).status, name).toBe(404);
    await setChecklists(office.tenantId, true);
    expect((await as('admin')('list')).status).toBe(200);
  });
});
