// The set-up of an import, walked as a client would (TIMPCS07; autobuild/SPEC.md Q40.525, Q40.526, KPI
// KIMP44; docs/design/part-40-settings.md P5, 5.1): from the plan to a workspace that has everything
// the old system had, through the API and the builder's own procedures alone. The same end however often
// the client is cut off, and whatever a colleague publishes meanwhile. The client is `setup-client.ts`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { DraftOp, FieldBody, LiveObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { IntakePlan } from '@erp/intake';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { toRows } from '../../../config/src/server/convert.ts';
import { setTemplateSetup } from '../../src/intake/template-setup.ts';
import {
  fills,
  liveOf,
  type Person,
  planOf,
  table,
  validCall,
} from '../isolation/intake-setup-cases/support.ts';
import { DEAL, STAGE } from '../procedures/support.ts';
import {
  type Asks,
  CLOSED,
  Cut,
  crmPlace,
  type End,
  type Here,
  LOOK,
  OLD_SYSTEM,
  type PlanView,
  projectWith,
  STAGE_IDS,
  setUp,
  type View,
  type Wire,
  wireOf,
} from './setup-client.ts';

const json = (path: string) => JSON.parse(readFileSync(join(templatesDir, path), 'utf8'));
beforeAll(() => {
  // As the entry of the client app does (`apps/client/server/index.ts`).
  setTemplateSetup({ [json('crm/template.json').id]: json('crm/intake/setup.json') });
});
afterAll(async () => {
  setTemplateSetup({});
  await closeConnections();
});

/** A test makes a workspace or two and walks through it. */
const TEST_MS = 60_000;
const ASKS: Asks = { plan: () => OLD_SYSTEM.plan, look: () => LOOK };

// ---------- where it ended ----------

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;
const en = (label: Record<string, string>): string => label.en as string;
type Published = { version: number; live: LiveObject[] };

/** What is published, and the number of its version. */
async function publishedIn(place: Here): Promise<Published> {
  const { versions } = await validCall<{ versions: { version: number }[] }>(
    place,
    place.people.owner,
    'builder.versions',
    {},
  );
  return {
    version: Math.max(...versions.map(({ version }) => version)),
    live: await liveOf(place),
  };
}

const fieldsOf = (live: readonly LiveObject[], typeId: string): LiveObject<'field'>[] =>
  live.filter((o): o is LiveObject<'field'> => o.kind === 'field' && o.body.typeId === typeId);

/** A name for every id that was made in this workspace, by what it is; those of the template stay. */
function namesOf(live: readonly LiveObject[]): Map<string, string> {
  const names = new Map<string, string>();
  const keys = new Map(live.map(({ id, key }) => [id, key]));
  for (const { id, kind, key, body } of live) {
    const name = kind === 'field' ? `${keys.get(body.typeId)}.${key}` : key;
    names.set(id, `${kind} ${name}`);
    if (kind !== 'field') continue;
    for (const option of body.options ?? []) names.set(option.id, `${name}: ${en(option.label)}`);
  }
  return names;
}

const viewOf = (place: Here, projectId: string) =>
  validCall<View>(place, place.people.owner, 'intake.setup.get', { projectId });

/** Everything a set-up leaves, without the ids and versions two workspaces differ in. */
async function endOf(place: Here, projectId: string) {
  const { owner } = place.people;
  const { live } = await publishedIn(place);
  const names = namesOf(live);
  const named = <T>(value: T): T =>
    JSON.parse(JSON.stringify(value).replace(UUID, (id) => names.get(id) ?? id));
  const view = await viewOf(place, projectId);
  const { plan, planVersion, needs, issues } = await validCall<PlanView>(
    place,
    owner,
    'intake.plan.get',
    { projectId },
  );
  const { revision: _, undo, ...shown } = view;
  return {
    objects: live
      .map(({ rev: _rev, ...object }) => named(object))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
    view: named(shown),
    undo: undo.next,
    plan: named(plan),
    planVersion,
    needs,
    issues,
  };
}

const settledPlan = (end: End): PlanView & { plan: IntakePlan } => {
  if (end.state !== 'settled' || end.plan.plan === null) {
    throw new Error(`the client ended with ${end.state}`);
  }
  return end.plan as PlanView & { plan: IntakePlan };
};

/** Every label that stands more than once beside its like: types, fields of a type, options of a field. */
function doubled(live: readonly LiveObject[]): string[] {
  const labels = live.flatMap(({ id, kind, body }) => {
    if (kind === 'record_type') return [`type ${en(body.name)}`];
    if (kind !== 'field') return [];
    return [
      `field ${body.typeId} ${en(body.name)}`,
      ...(body.options ?? []).map(({ label }) => `option ${id} ${en(label)}`),
    ];
  });
  return labels.filter((label, i) => labels.indexOf(label) !== i);
}

// ---------- the uncut way ----------

/** The calls of a client nobody disturbs. Each is one place where it can be cut off. */
const CALLS = [
  'intake.plan.get',
  'intake.plan.save',
  'intake.setup.get',
  'intake.setup.propose',
  'intake.setup.save',
  'intake.setup.ops',
  'builder.draftApply',
  'builder.publish',
  'intake.setup.settle',
  'intake.plan.get',
];

/** The whole way once, for all tests that look at it or compare with it. */
async function walkOnce() {
  const place = await crmPlace();
  const before = await publishedIn(place);
  const projectId = await projectWith(place, place.people.owner, OLD_SYSTEM);
  const { send, trace } = wireOf(place, place.people.owner);
  const end = await setUp(send, projectId, ASKS);
  const after = await publishedIn(place);
  return {
    place,
    before,
    after,
    trace,
    plan: settledPlan(end),
    end: await endOf(place, projectId),
  };
}
let walked: ReturnType<typeof walkOnce> | undefined;
const whole = () => {
  walked ??= walkOnce();
  return walked;
};

const typeOf = ({ live }: Published, key: string) => {
  const found = live.find((o) => o.kind === 'record_type' && o.key === key);
  if (found?.kind !== 'record_type') throw new Error(`${key} is not published`);
  return found;
};
const optionsOf = (live: readonly LiveObject[], fieldId: string) => {
  const found = live.find(({ id }) => id === fieldId);
  return (found?.kind === 'field' && found.body.options) || [];
};

/** What the printed line says. */
const count = { types: 0, fields: 0, options: 0, cuts: 0, open: -1, doubled: -1 };
afterAll(() => {
  const { types, fields, options, cuts, open, doubled: twice } = count;
  console.log(
    `KIMP44: ${types} types, ${fields} fields, ${options} options, ${cuts} cuts, ${open} open, ${twice} doubled`,
  );
});

describe('the whole way', () => {
  it(
    'KIMP44: the workspace has what the old system had, and nothing of the plan is open',
    async () => {
      const { before, after, trace, plan, end } = await whole();
      expect(trace).toEqual(CALLS);
      expect(after.version).toBe(before.version + 1);
      expect(plan.needs).toEqual({ types: 0, fields: 0, options: 0 });
      expect(plan.issues.filter(({ level }) => level === 'error')).toEqual([]);
      expect(end.view).toMatchObject({ state: 'settled', current: true, problems: [], look: LOOK });
      expect([end.view.more, end.view.passedOver]).toEqual([0, 0]);

      const fieldsIn = (key: string) => {
        const { id, body } = typeOf(after, key);
        const fields = fieldsOf(after.live, id).map(({ body: field }) => [
          en(field.name),
          field.type,
          ...(field.options ?? []).map(({ label }) => en(label)),
          ...(field.targetTypeId ? [field.targetTypeId] : []),
        ]);
        return [en(body.name), ...fields];
      };
      const product = ['Product', ['Name', 'text'], ['Price', 'number']];
      expect(fieldsIn('x_product')).toEqual([
        ...product,
        ['Category', 'choice', 'Heating', 'Parts', 'Supplies'],
      ]);
      expect(fieldsIn('x_property')).toEqual([
        'Property',
        ['Address', 'text'],
        ['Rooms', 'number'],
        ['Use', 'choice', 'Home', 'Office'],
      ]);
      expect(fieldsIn('x_job')).toEqual([
        'Job',
        ['Title', 'text'],
        ['Starts', 'date'],
        ['Property', 'reference', typeOf(after, 'x_property').id],
      ]);
      const pipeline = fieldsOf(after.live, DEAL).find(({ key }) => key === 'x_pipeline');
      expect(pipeline?.body).toMatchObject({ type: 'choice', name: { en: 'Pipeline' } });
      expect(pipeline?.body.options?.map(({ label }) => en(label))).toEqual(['Sales', 'Service']);
      expect(after.live.find(({ kind }) => kind === 'theme')?.body).toMatchObject(LOOK);

      const had = new Set(before.live.map(({ id }) => id));
      const made = after.live.filter(({ id }) => !had.has(id));
      expect(made.map(({ kind }) => kind).sort()).toEqual([
        ...Array(10).fill('field'),
        ...Array(3).fill('record_type'),
        'theme',
      ]);
      const optionsIn = (live: readonly LiveObject[]) =>
        live.reduce((sum, { id }) => sum + optionsOf(live, id).length, 0);
      Object.assign(count, {
        types: made.filter(({ kind }) => kind === 'record_type').length,
        fields: made.filter(({ kind }) => kind === 'field').length,
        options: optionsIn(after.live) - optionsIn(before.live),
        open: Object.values(plan.needs).reduce((a, b) => a + b),
      });
    },
    TEST_MS,
  );

  it(
    'KIMP44: twelve stages of two pipelines go to one field, won and lost to the closing options of the template',
    async () => {
      const { before, after, plan } = await whole();
      const had = optionsOf(before.live, STAGE).map(({ id }) => id);
      const now = optionsOf(after.live, STAGE);
      const added = now.filter(({ id }) => !had.includes(id)).map(({ label }) => en(label));
      expect(added).toEqual([
        'First call',
        'Quote sent',
        'Talks',
        'Booked',
        'Planned',
        'Under way',
      ]);
      expect(now.map(({ id }) => id)).toEqual(expect.arrayContaining(had));

      const [stage] = plan.plan.objects.flatMap(({ source, fields }) =>
        fields.filter(
          ({ to }) => source === 'deals' && 'fieldKey' in to && to.fieldKey === 'stage',
        ),
      );
      const transform = stage?.transform;
      const map: Record<string, object> = transform?.kind === 'choice' ? transform.map : {};
      expect(Object.keys(map).sort()).toEqual([...STAGE_IDS].sort());
      for (const outcome of ['won', 'lost'] as const) {
        expect(CLOSED[outcome].map((id) => map[id])).toEqual([
          { optionId: outcome },
          { optionId: outcome },
        ]);
      }
      const labelAt = (id: string) =>
        now.flatMap((option) =>
          isDeepStrictEqual(map[id], { optionId: option.id }) ? [en(option.label)] : [],
        )[0];
      expect([labelAt('102'), labelAt('103'), labelAt('202')]).toEqual([
        'Qualified',
        'Quote sent',
        'Quote sent',
      ]);
    },
    TEST_MS,
  );

  it(
    'KIMP44: a role changes by the rules of the new record types alone, and only one that may customize',
    async () => {
      const { before, after, plan } = await whole();
      const newTypes = ['x_product', 'x_property', 'x_job'].map((key) => typeOf(after, key).id);
      const rolesIn = ({ live }: Published) =>
        new Map(live.flatMap((o) => (o.kind === 'role' ? [[o.id, o.body]] : [])));
      const [was, now] = [rolesIn(before), rolesIn(after)];
      expect([...now.keys()].sort()).toEqual([...was.keys()].sort());
      for (const [id, body] of now) {
        const rules = Object.entries(body.rules);
        const own = rules.filter(([typeId]) => newTypes.includes(typeId));
        const others = rules.filter(([typeId]) => !newTypes.includes(typeId));
        expect({ ...body, rules: Object.fromEntries(others) }).toEqual(was.get(id));
        expect(own.length, body.name.en).toBe(body.grants.customize === true ? 3 : 0);
      }

      const targets = new Map(plan.targets.map((target) => [target.key, target.fields]));
      for (const key of ['x_product', 'x_property', 'x_job']) {
        expect(targets.get(key)?.map(({ writable }) => writable)).toEqual([true, true, true]);
      }
      expect(targets.get('x_job')?.at(-1)).toMatchObject({ referenceTo: 'x_property' });
    },
    TEST_MS,
  );

  it(
    'KIMP44: a record of each new record type is written and read back',
    async () => {
      const { place, after } = await whole();
      const { owner } = place.people;
      /** Writes the record of a type by the labels of its fields and answers its id. */
      const write = async (key: string, given: Record<string, unknown>): Promise<string> => {
        const { id: typeId } = typeOf(after, key);
        const fields = fieldsOf(after.live, typeId);
        const values = Object.fromEntries(
          Object.entries(given).map(([label, value]) => {
            const field = fields.find(({ body }) => en(body.name) === label);
            const option = field?.body.options?.find((o) => en(o.label) === value);
            return [field?.id, option?.id ?? value];
          }),
        );
        const { id } = await validCall<{ id: string }>(place, owner, 'records.create', {
          typeId,
          values,
        });
        const read = await validCall<{ values: object }>(place, owner, 'records.get', {
          typeId,
          id,
        });
        expect(read.values).toMatchObject(values);
        const labels = await validCall(place, owner, 'records.labels', { typeId, ids: [id] });
        // The label of a record is its first text.
        expect(labels).toEqual({ [id]: Object.values(given)[0] });
        return id;
      };
      await write('x_product', { Name: 'Boiler', Price: 1200, Category: 'Heating' });
      const property = await write('x_property', { Address: '1 Pier', Rooms: 4, Use: 'Home' });
      await write('x_job', { Title: 'Fit it', Starts: '2026-03-01', Property: property });
    },
    TEST_MS,
  );

  it(
    'KIMP44: a second round from the same source finds all of it there, and nothing is doubled',
    async () => {
      const { place, before, after, plan } = await whole();
      const projectId = await projectWith(place, place.people.owner, OLD_SYSTEM);
      const { send, trace } = wireOf(place, place.people.owner);
      let items: View['items'] = [];
      const seen: Wire['send'] = async (path, input) => {
        const answer = await send(path, input);
        if (path === 'intake.setup.save') ({ items } = answer.data as View);
        return answer;
      };
      const second = settledPlan(await setUp(seen, projectId, ASKS));
      expect(items.length).toBeGreaterThan(0);
      expect(items.filter(({ choice }) => choice !== 'map')).toEqual([]);
      // `ops` said `nothing`: the client asked, and had nothing to apply.
      expect(trace).toEqual(CALLS.filter((path) => !path.startsWith('builder.')));
      expect(second.needs).toEqual({ types: 0, fields: 0, options: 0 });
      expect(second.plan).toEqual(plan.plan);
      expect(await publishedIn(place)).toEqual(after);
      const twice = doubled(after.live);
      expect(twice).toEqual(doubled(before.live));
      count.doubled = twice.length - doubled(before.live).length;
    },
    TEST_MS,
  );
});

// ---------- cut off ----------

/** The calls of a client that change something; a cut must not make one of them be done twice. */
const changes = (trace: readonly string[]) =>
  trace.filter((call) => !/\.(get|ops)$/.test(call)).sort();

describe('cut off anywhere', () => {
  for (const [n, path] of CALLS.entries()) {
    it(
      `cut: after call ${n + 1}, ${path}, and started anew`,
      async () => {
        const place = await crmPlace();
        const { owner } = place.people;
        const { version } = await publishedIn(place);
        const projectId = await projectWith(place, owner, OLD_SYSTEM);
        const first = wireOf(place, owner, { cutAfter: n + 1 });
        await expect(setUp(first.send, projectId, ASKS)).rejects.toThrow(Cut);
        expect(first.trace).toEqual(CALLS.slice(0, n + 1));

        const again = wireOf(place, owner);
        await setUp(again.send, projectId, ASKS);
        const uncut = await whole();
        expect(await endOf(place, projectId)).toEqual(uncut.end);
        expect((await publishedIn(place)).version).toBe(version + 1);
        // Nothing was asked or done twice, but for a draft that was not published: it is made anew.
        const anew =
          path === 'builder.draftApply' ? ['builder.draftApply', 'builder.draftDiscard'] : [];
        expect(changes([...first.trace, ...again.trace])).toEqual(
          [...changes(CALLS), ...anew].sort(),
        );
        count.cuts += 1;
      },
      TEST_MS,
    );
  }

  // The same call again: refused where what it was made for is over, else answered as before.
  for (const [path, second] of [
    ['intake.plan.save', 'intake.plan.save 409'],
    ['intake.setup.propose', 'intake.setup.propose'],
    ['intake.setup.save', 'intake.setup.save 409'],
    ['builder.draftApply', 'builder.draftApply 409'],
    ['builder.publish', 'builder.publish 409'],
    ['intake.setup.settle', 'intake.setup.settle'],
  ] as const) {
    it(
      `cut: the answer of ${path} is lost and the same call sent again`,
      async () => {
        const place = await crmPlace();
        const { owner } = place.people;
        const { version } = await publishedIn(place);
        const projectId = await projectWith(place, owner, OLD_SYSTEM);
        const { send, trace } = wireOf(place, owner, { lose: [path] });
        await setUp(send, projectId, ASKS);
        const at = trace.indexOf(path);
        expect(trace.slice(at, at + 2)).toEqual([path, second]);
        const uncut = await whole();
        expect(await endOf(place, projectId)).toEqual(uncut.end);
        expect((await publishedIn(place)).version).toBe(version + 1);
        count.cuts += 1;
      },
      TEST_MS,
    );
  }

  it(
    'cut: with a draft of its own half applied it discards it and begins again',
    async () => {
      const place = await crmPlace();
      const { owner } = place.people;
      const { version, live } = await publishedIn(place);
      // As many columns as a table of a plan may have: the operations need two calls.
      const columns = Array.from({ length: 200 }, (_, i) => `Column ${i}`);
      const wide = {
        tables: { parts: Object.fromEntries(['Id', ...columns].map((name) => [name, ['1']])) },
        words: { fields: [], pipelines: [] },
      };
      const plan = planOf(
        table(
          'parts',
          { newType: { key: 'x_part', label: 'Part' } },
          ...columns.map((name, i) =>
            fills(name, { newField: { key: `x_c${i}`, type: 'text', label: name } }),
          ),
        ),
      );
      const projectId = await projectWith(place, owner, wide);
      const applied = CALLS.indexOf('builder.draftApply');
      // Without a look there is one call less before it.
      const first = wireOf(place, owner, { cutAfter: applied });
      await expect(setUp(first.send, projectId, { plan: () => plan })).rejects.toThrow(Cut);
      expect(first.trace.at(-1)).toBe('builder.draftApply');

      const again = wireOf(place, owner);
      const end = settledPlan(await setUp(again.send, projectId, { plan: () => plan }));
      expect(again.trace).toEqual([
        'intake.plan.get',
        'intake.setup.get',
        'intake.setup.ops',
        'builder.draftDiscard',
        'intake.setup.ops',
        'builder.draftApply',
        'builder.draftApply',
        'builder.publish',
        'intake.setup.settle',
        'intake.plan.get',
      ]);
      expect(end.needs).toEqual({ types: 0, fields: 0, options: 0 });
      const now = await publishedIn(place);
      expect(now.version).toBe(version + 1);
      const labels = fieldsOf(now.live, typeOf(now, 'x_part').id).map(({ body }) => en(body.name));
      expect(labels).toEqual(columns);
      expect(now.live).toHaveLength(live.length + 1 + columns.length);
      count.cuts += 1;
    },
    TEST_MS,
  );
});

// ---------- a colleague ----------

/** What a colleague does in the builder, through the API as well. */
async function edits(place: Here, ops: readonly unknown[], who: Person = place.people.colleague) {
  const { draft } = await validCall<{ draft: { rev: number; baseVersion: number } }>(
    place,
    who,
    'builder.draftGet',
    {},
  );
  const { rev } = await validCall<{ rev: number }>(place, who, 'builder.draftApply', {
    expectedRev: draft.rev,
    ops: ops as DraftOp[],
  });
  return { baseVersion: draft.baseVersion, expectedRev: rev };
}
/** They add a stage of their own to the very field the set-up adds its stages to. */
async function theirStage(place: Here, label = 'Theirs'): Promise<DraftOp> {
  const stage = (await liveOf(place)).find(({ id }) => id === STAGE) as LiveObject<'field'>;
  const options = [...(stage.body.options ?? []), { id: 'theirs', label: { en: label } }];
  return { op: 'update', id: STAGE, body: { ...stage.body, options } as FieldBody } as DraftOp;
}
const publishTheirs = async (place: Here, label?: string) => {
  const input = await edits(place, [await theirStage(place, label)]);
  await validCall(place, place.people.colleague, 'builder.publish', input);
};
const stagesIn = async (place: Here) =>
  optionsOf(await liveOf(place), STAGE).map(({ label }) => en(label));

describe('a colleague in the builder', () => {
  it(
    'colleague: publishes between the operations and their first call, which is refused; both have their stages',
    async () => {
      const place = await crmPlace();
      const { owner } = place.people;
      const projectId = await projectWith(place, owner, OLD_SYSTEM);
      const { send, trace } = wireOf(place, owner, {
        before: { 'builder.draftApply': () => publishTheirs(place) },
      });
      const { needs } = settledPlan(await setUp(send, projectId, ASKS));
      expect(trace).toEqual([
        ...CALLS.slice(0, 6),
        'builder.draftApply 409',
        'intake.plan.get',
        'intake.setup.get',
        ...CALLS.slice(5),
      ]);
      expect(needs).toEqual({ types: 0, fields: 0, options: 0 });
      expect(await stagesIn(place)).toEqual(
        expect.arrayContaining(['Theirs', 'First call', 'Under way']),
      );
      const uncut = await whole();
      expect((await stagesIn(place)).filter((label) => label !== 'Theirs').sort()).toEqual(
        optionsOf(uncut.after.live, STAGE)
          .map(({ label }) => en(label))
          .sort(),
      );
      // What the round made can be taken back without what the colleague made.
      expect((await viewOf(place, projectId)).undo).toMatchObject({ next: 'rollback' });
    },
    TEST_MS,
  );

  it(
    'colleague: publishes between publishing and settling; it settles, and cannot be taken back',
    async () => {
      const place = await crmPlace();
      const { owner } = place.people;
      const projectId = await projectWith(place, owner, OLD_SYSTEM);
      const { send, trace } = wireOf(place, owner, {
        before: { 'intake.setup.settle': () => publishTheirs(place) },
      });
      const { needs } = settledPlan(await setUp(send, projectId, ASKS));
      expect(trace).toEqual(CALLS);
      expect(needs).toEqual({ types: 0, fields: 0, options: 0 });
      expect(await stagesIn(place)).toContain('Theirs');
      expect((await viewOf(place, projectId)).undo).toEqual({
        possible: false,
        toVersion: null,
        expectedVersion: null,
        next: null,
        reason: 'later_version',
      });
    },
    TEST_MS,
  );

  it(
    'colleague: publishes a stage the set-up was to make: it is proposed anew, and theirs is used',
    async () => {
      const place = await crmPlace();
      const { owner } = place.people;
      const projectId = await projectWith(place, owner, OLD_SYSTEM);
      const { send, trace } = wireOf(place, owner, {
        before: { 'builder.draftApply': () => publishTheirs(place, 'Quote sent') },
      });
      const { needs, plan } = settledPlan(await setUp(send, projectId, ASKS));
      expect(trace).toEqual([
        ...CALLS.slice(0, 6),
        'builder.draftApply 409',
        'intake.plan.get',
        'intake.setup.get',
        // It has problems now, which only a new proposal ends.
        'intake.setup.ops',
        'intake.setup.propose',
        ...CALLS.slice(5),
      ]);
      expect(needs).toEqual({ types: 0, fields: 0, options: 0 });
      expect((await stagesIn(place)).filter((label) => label === 'Quote sent')).toHaveLength(1);
      expect(JSON.stringify(plan)).toContain('"103":{"optionId":"theirs"}');
    },
    TEST_MS,
  );

  // A workspace keeps its versions in one of two forms.
  for (const form of ['documents', 'rows'] as const) {
    it(
      `colleague: rolls the version back before it is settled: all is made anew with other ids (versions stored as ${form})`,
      async () => {
        const place = await crmPlace();
        if (form === 'rows') await toRows(place.db);
        const { owner, colleague } = place.people;
        const { version: toVersion } = await publishedIn(place);
        const projectId = await projectWith(place, owner, OLD_SYSTEM);
        let taken: Published | undefined;
        const { send, trace } = wireOf(place, owner, {
          before: {
            'intake.setup.settle': async () => {
              taken = await publishedIn(place);
              await validCall(place, colleague, 'builder.rollback', { toVersion });
            },
          },
        });
        await setUp(send, projectId, ASKS);
        expect(trace).toEqual([
          ...CALLS.slice(0, 8),
          'intake.setup.settle 409',
          'intake.plan.get',
          'intake.setup.get',
          'intake.setup.ops',
          'intake.setup.propose',
          ...CALLS.slice(5),
        ]);
        const uncut = await whole();
        expect(await endOf(place, projectId)).toEqual(uncut.end);
        const now = await publishedIn(place);
        for (const key of ['x_product', 'x_property', 'x_job']) {
          expect(typeOf(now, key).id).not.toBe(typeOf(taken as Published, key).id);
        }
      },
      TEST_MS,
    );
  }

  it(
    'colleague: has a draft open: the client stops and says so, and ends the same once it is gone',
    async () => {
      const place = await crmPlace();
      const { owner, colleague } = place.people;
      const projectId = await projectWith(place, owner, OLD_SYSTEM);
      const { expectedRev } = await edits(place, [await theirStage(place)]);
      const theirs = () => validCall(place, colleague, 'builder.draftGet', {});
      const draft = await theirs();
      const first = wireOf(place, owner);
      expect(await setUp(first.send, projectId, ASKS)).toEqual({ state: 'draft_open' });
      expect(first.trace).toEqual(CALLS.slice(0, 6));
      expect(await theirs()).toEqual(draft);

      await validCall(place, colleague, 'builder.draftDiscard', { expectedRev });
      await setUp(wireOf(place, owner).send, projectId, ASKS);
      const uncut = await whole();
      expect(await endOf(place, projectId)).toEqual(uncut.end);
    },
    TEST_MS,
  );
});
