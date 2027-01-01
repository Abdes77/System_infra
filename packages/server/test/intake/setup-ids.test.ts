// TIMPCS07b: names in the set-up of an import project (docs/design/part-40-settings.md P2, P8, 5.1): an id of the
// old system is never proposed as the name of an option, and what somebody published meanwhile is not
// made a second time. All through the procedures, as a client calls them (`setup-client.ts`).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DraftOp, LiveObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import type { IntakePlan, OptionRef, PlanField } from '@erp/intake';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { templatesDir } from '../../../../tools/seed/templates.mjs';
import { setTemplateSetup } from '../../src/intake/template-setup.ts';
import type { SetupItem } from '../../src/intake-setup/index.ts';
import {
  call,
  draft,
  draftSetup,
  fills,
  liveOf,
  matched,
  newField,
  newOptions,
  type Person,
  planOf,
  publishDraft,
  recordType,
  table,
  validCall,
} from '../isolation/intake-setup-cases/support.ts';
import { DEAL, STAGE } from '../procedures/support.ts';
import {
  type Choice,
  crmPlace,
  type Here,
  projectWith,
  sayWords,
  setUp,
  type View,
  type Words,
  wireOf,
} from './setup-client.ts';
import { type Reply, refusalOf, sql } from './support.ts';

const json = (path: string) => JSON.parse(readFileSync(join(templatesDir, path), 'utf8'));
beforeAll(() => {
  setTemplateSetup({ [json('crm/template.json').id]: json('crm/intake/setup.json') });
});
afterAll(async () => {
  setTemplateSetup({});
  await closeConnections();
});
const TEST_MS = 60_000;

// ---------- the old system ----------

const STAGES = ['4471209', '4471210'];
const each = (...cells: string[]) =>
  newOptions(Object.fromEntries(cells.map((cell) => [cell, cell])));
/** Deals whose stage goes to the field there is, and whose pipeline becomes a new one. */
const DEALS: IntakePlan = planOf({
  ...table(
    'deals',
    { typeKey: 'deal' },
    fills('Name', { fieldKey: 'name' }),
    fills('Stage', { fieldKey: 'stage' }, each(...STAGES)),
    fills('Pipeline', newField('x_pipeline', 'Pipeline', 'choice'), each('1', '2')),
  ),
  sourceId: 'Id',
});
const TABLES = {
  deals: { Id: ['a', 'b'], Name: ['A', 'B'], Stage: STAGES, Pipeline: ['1', '2'] },
};
const said = (column: string, type: string, more: object = {}) => ({
  key: column.toLowerCase(),
  column,
  label: column,
  custom: false,
  type,
  ...more,
});
/** Both columns hold what the platform calls a reference: an id. */
const FIELDS: Words['fields'] = [
  { object: 'deals', items: [said('Stage', 'reference'), said('Pipeline', 'reference')] },
];
const pipeline = (id: string, label: string, ...stages: [id: string, label: string][]) => ({
  id,
  label,
  object: 'deals',
  field: 'pipeline',
  stages: stages.map(([stage, name], i) => ({ id: stage, label: name, order: i, outcome: 'open' })),
});
const PIPELINES: Words['pipelines'] = [
  {
    object: 'deals',
    items: [
      pipeline('1', 'Sales', ['4471209', 'First call']),
      pipeline('2', 'Service', ['4471210', 'Booked']),
    ],
  },
];
const LISTED: Words = { fields: FIELDS, pipelines: PIPELINES };
const UNLISTED: Words = { fields: FIELDS, pipelines: [] };

// ---------- calls ----------

type Answer = { state: string; problems?: View['problems']; batches?: DraftOp[][] };
interface Walk {
  place: Here;
  owner: Person;
  projectId: string;
  view: View;
}
const ask = <T>(
  { place, owner, projectId }: Omit<Walk, 'view'>,
  path: string,
  input: object = {},
) => validCall<T>(place, owner, path, { projectId, ...input });
const propose = (walk: Omit<Walk, 'view'>, planVersion = 1) =>
  ask<View>(walk, 'intake.setup.propose', { planVersion });
const ops = (walk: Walk) =>
  ask<Answer>(walk, 'intake.setup.ops', { expectedRevision: walk.view.revision });
const saving = (walk: Walk, choices: Choice[]) => ({
  projectId: walk.projectId,
  expectedRevision: walk.view.revision,
  choices,
});
const save = async (walk: Walk, ...choices: Choice[]): Promise<Walk> => ({
  ...walk,
  view: await ask<View>(walk, 'intake.setup.save', saving(walk, choices)),
});

/** A project with these tables, words and plan, and the first proposal for it. */
async function begin(
  place: Here,
  old: { tables: Parameters<typeof projectWith>[2]['tables']; words: Words; plan: IntakePlan },
): Promise<Walk> {
  const { owner } = place.people;
  const at = { place, owner, projectId: await projectWith(place, owner, old) };
  await ask(at, 'intake.plan.save', { expectedVersion: 0, plan: old.plan });
  return { ...at, view: await propose(at) };
}
const deals = (place: Here, words: Words, plan = DEALS) =>
  begin(place, { tables: TABLES, words, plan });

const stageOf = ({ view }: Walk) =>
  view.items.find(({ kind, objectId }) => kind === 'options' && objectId === STAGE) as SetupItem;
const pipelineOf = ({ view }: Walk) => view.items.find(({ kind }) => kind === 'field') as SetupItem;
const openIn = ({ view }: Walk) =>
  view.items.filter(({ notes }) => notes.includes('names_open')).map(({ key }) => key);
const made = (key: string, more: Partial<Choice> = {}): Choice => ({
  key,
  choice: 'create',
  ...more,
});
const en = (texts: Record<string, string>) => texts.en as string;
const labelsIn = (live: readonly LiveObject[], id: string): string[] => {
  const found = live.find((o) => o.id === id);
  return found?.kind === 'field' ? (found.body.options ?? []).map(({ label }) => en(label)) : [];
};
/** What the operations would make of ids of the old system. */
const idsIn = ({ batches }: Answer) => JSON.stringify(batches).match(/"en":"\d+"/g) ?? [];

describe('an id is no name', () => {
  it(
    'ids: the list is there: its names are suggested',
    async () => {
      const walk = await deals(await crmPlace(), LISTED);
      expect(openIn(walk)).toEqual([]);
      expect(stageOf(walk).detail).toBe('First call, Booked');
      expect(walk.view.items.every((item) => item.optionNames === undefined)).toBe(true);
      const ready = await ops(walk);
      expect(ready.state).toBe('ready');
      expect(idsIn(ready)).toEqual([]);
      expect(JSON.stringify(ready.batches)).toMatch(/"Sales".*"Service"/);
    },
    TEST_MS,
  );

  it(
    'ids: the list is missing: every name is open, and nothing is made of an id',
    async () => {
      const walk = await deals(await crmPlace(), UNLISTED);
      const [stage, pipelines] = [stageOf(walk), pipelineOf(walk)];
      expect(openIn(walk)).toEqual([pipelines.key, stage.key]);
      expect(stage).toMatchObject({
        choice: 'create',
        detail: '',
        optionNames: { 4471209: null, 4471210: null },
      });
      expect(pipelines.optionNames).toEqual({ 1: null, 2: null });
      const problems = [pipelines.key, stage.key].map((key) => ({ key, code: 'names_open' }));
      expect(walk.view.problems).toEqual(problems);
      expect(await ops(walk)).toEqual({ state: 'not_ready', problems });
      const settle = { projectId: walk.projectId, expectedRevision: walk.view.revision };
      const refused = await call(walk.place, walk.owner, 'intake.setup.settle', settle);
      expect(refusalOf(refused as Reply)).toBe('CONFLICT not_published');
      // A client that has nobody to ask stops there.
      const { send } = wireOf(walk.place, walk.owner);
      expect(await setUp(send, walk.projectId, { plan: () => DEALS })).toEqual({
        state: 'not_ready',
      });
    },
    TEST_MS,
  );

  it(
    'ids: a stage the list does not have, as one deleted since, is the only open one',
    async () => {
      const ids = ['1', '2', '3', '4'];
      const listed = pipeline('1', 'Sales', ...ids.map((id): [string, string] => [id, `S${id}`]));
      const plan = planOf(
        table(
          'deals',
          { typeKey: 'deal' },
          fills('Stage', { fieldKey: 'stage' }, each(...ids, '9')),
        ),
      );
      const words = { fields: FIELDS, pipelines: [{ object: 'deals', items: [listed] }] };
      const walk = await deals(await crmPlace(), words, plan);
      expect(stageOf(walk)).toMatchObject({ detail: 'S1, S2, S3, S4', optionNames: { 9: null } });
      expect((await ops(walk)).state).toBe('not_ready');
    },
    TEST_MS,
  );

  it(
    'ids: an id that is also what another option is called stays open',
    async () => {
      const place = await crmPlace();
      // The person calls one pipeline by the id of the other.
      const first = await deals(place, UNLISTED);
      const { key } = pipelineOf(first);
      const named = await save(first, made(key, { optionNames: { 1: '2' } }));
      expect(pipelineOf(named).optionNames).toEqual({ 1: '2', 2: null });
      expect((await ops(named)).problems).toContainEqual({ key, code: 'names_open' });
      const both = await save(named, made(key, { optionNames: { 2: 'Service' } }));
      expect(pipelineOf(both).optionNames).toEqual({ 1: '2', 2: 'Service' });
      expect(new Set(Object.values(pipelineOf(both).optionIds ?? {})).size).toBe(2);

      // The platform calls a stage by the id of one deleted since.
      const names = Object.entries({ 1: 'S1', 2: 'S2', 3: 'S3', 4: '9' });
      const words = {
        fields: FIELDS,
        pipelines: [{ object: 'deals', items: [pipeline('1', 'Sales', ...names)] }],
      };
      const stages = fills('Stage', { fieldKey: 'stage' }, each('1', '2', '3', '4', '9'));
      const listed = await deals(place, words, planOf(table('deals', { typeKey: 'deal' }, stages)));
      expect(stageOf(listed).optionNames).toEqual({ 9: null });
      expect((await ops(listed)).state).toBe('not_ready');
    },
    TEST_MS,
  );

  it(
    'ids: once the person names them, uses an option there is or leaves the item out, the operations are there',
    async () => {
      const place = await crmPlace();
      const first = await deals(place, UNLISTED);
      const [stage, pipelines] = [stageOf(first).key, pipelineOf(first).key];
      // A part of them is not enough, and an empty name is none.
      const half = await save(
        first,
        made(stage, { optionNames: { 4471209: ' First\ncall ', 4471210: ' ' } }),
        made(pipelines, { optionNames: { 1: 'Sales', 2: '2024' } }),
      );
      expect(stageOf(half).optionNames).toEqual({ 4471209: 'First call', 4471210: null });
      expect(await ops(half)).toEqual({
        state: 'not_ready',
        problems: [{ key: stage, code: 'names_open' }],
      });

      // The template has this stage: it is used. Digits a person writes are a name.
      const all = await save(half, made(stage, { optionNames: { 4471210: 'qualified' } }));
      expect(openIn(all)).toEqual([]);
      const known = (await liveOf(place)).find(({ id }) => id === STAGE) as LiveObject<'field'>;
      const qualified = known.body.options?.find(({ label }) => en(label) === 'Qualified')?.id;
      expect(stageOf(all).optionIds?.['4471210']).toBe(qualified);
      const { state, batches } = await ops(all);
      expect(state).toBe('ready');
      expect(JSON.stringify(batches)).toMatch(/"First call"/);
      expect(JSON.stringify(batches)).toMatch(/"Sales".*"2024"/);
      expect(JSON.stringify(batches)).not.toContain('44712');

      // Left out, or used without adding to it, a field needs no name.
      const left = await save(all, { key: stage, choice: 'map', mapTo: STAGE });
      const out = await save(left, { key: pipelines, choice: 'leave' });
      expect(openIn(out)).toEqual([]);
      expect((await ops(out)).state).toBe('nothing');

      const wrong = saving(out, [made(stage, { optionNames: { lead: 'Mine' } })]);
      const refused = (await call(place, first.owner, 'intake.setup.save', wrong)) as Reply;
      expect(refused.status).not.toBe(200);
      expect(JSON.stringify(refused.data)).toContain('unknown_option');
    },
    TEST_MS,
  );

  it(
    'ids: a client whose person names them comes to the end, and the plan has the options',
    async () => {
      const place = await crmPlace();
      const { owner } = place.people;
      const projectId = await projectWith(place, owner, { tables: TABLES, words: UNLISTED });
      const { send } = wireOf(place, owner);
      const end = await setUp(send, projectId, {
        plan: () => DEALS,
        choices: (items) =>
          items.map(({ key, optionNames = {} }) =>
            made(key, {
              optionNames: Object.fromEntries(
                Object.keys(optionNames).map((id) => [id, `Named ${id}`]),
              ),
            }),
          ),
      });
      expect(end).toMatchObject({ state: 'settled', plan: { needs: { fields: 0, options: 0 } } });
      const live = await liveOf(place);
      expect(labelsIn(live, STAGE)).toEqual(
        expect.arrayContaining(['Named 4471209', 'Named 4471210']),
      );
      expect(JSON.stringify(live)).not.toMatch(/"en":"(4471209|4471210|1|2)"/);
    },
    TEST_MS,
  );

  it(
    'ids: digits in a file, in a column of choices and in one whose list has the names are names as before',
    async () => {
      const place = await crmPlace();
      const digits = (walk: Walk) => {
        expect(openIn(walk)).toEqual([]);
        expect(walk.view.problems).toEqual([]);
        expect(walk.view.items.every((item) => item.optionNames === undefined)).toBe(true);
      };
      const file = await deals(place, { fields: [], pipelines: [] });
      digits(file);
      expect(stageOf(file).detail).toBe('4471209, 4471210');
      expect(idsIn(await ops(file))).toEqual(
        expect.arrayContaining(['"en":"4471209"', '"en":"1"', '"en":"2"']),
      );

      // A platform's own choice, with and without its list, and a text: nothing says these are ids.
      for (const column of [
        said('Stage', 'choice'),
        said('Stage', 'text'),
        said('Stage', 'number'),
        // Rows of a field with a list hold its labels, also those the list lacks.
        said('Stage', 'reference', { options: [{ value: 'x', label: '4471209' }] }),
      ]) {
        const fields = [{ object: 'deals', items: [column] }];
        digits(await deals(place, { fields, pipelines: [] }));
      }
      // The platform calls its pipelines and stages by numbers.
      const named = [
        pipeline('1', '2023', ['4471209', '10']),
        pipeline('2', '2024', ['4471210', '4471210']),
      ];
      const years = await deals(place, {
        fields: FIELDS,
        pipelines: [{ object: 'deals', items: named }],
      });
      digits(years);
      expect(stageOf(years).detail).toBe('10, 4471210');

      // Its rows hold the labels of the list, so what the list lacks is a label too.
      const labels = ['A', 'B', 'C', 'D'];
      const byLabel = pipeline(
        '1',
        'Sales',
        ...labels.map((l, i): [string, string] => [`s${i}`, l]),
      );
      const old = planOf(
        table(
          'deals',
          { typeKey: 'deal' },
          fills('Stage', { fieldKey: 'stage' }, each(...labels, '5')),
        ),
      );
      const words = { fields: FIELDS, pipelines: [{ object: 'deals', items: [byLabel] }] };
      digits(await deals(place, words, old));

      // What a second table holds as a name, in a column of choices, is one.
      const grade = newField('x_grade', 'Grade', 'choice');
      const two = planOf(
        table('deals', { typeKey: 'deal' }, fills('Stage', grade, each('4471209'))),
        table('jobs', { typeKey: 'deal' }, fills('Grade', grade, each('4471209'))),
      );
      const both = await begin(place, {
        tables: { deals: TABLES.deals, jobs: { Grade: ['4471209'] } },
        words: UNLISTED,
        plan: two,
      });
      digits(both);

      // The plan names it: its text is not the cell any more.
      const map = (field: PlanField, refs: Record<string, OptionRef>): PlanField => ({
        ...field,
        transform: { kind: 'choice', map: refs, other: 'new' },
      });
      const stage = fills('Stage', { fieldKey: 'stage' });
      const plan = planOf(
        table('deals', { typeKey: 'deal' }, map(stage, { 4471209: { newOption: '2024' } })),
      );
      digits(await deals(place, UNLISTED, plan));
    },
    TEST_MS,
  );

  it(
    'ids: the list comes later: its names are there at the next proposal, and a name the person gave stays',
    async () => {
      const place = await crmPlace();
      const first = await deals(place, UNLISTED);
      const [stage, pipelines] = [stageOf(first).key, pipelineOf(first).key];
      const mine = await save(first, made(stage, { optionNames: { 4471210: 'My own' } }));
      await sayWords(place, first.projectId, LISTED);
      const later: Walk = { ...mine, view: await propose(mine) };
      expect(openIn(later)).toEqual([]);
      expect(stageOf(later)).toMatchObject({
        detail: 'First call, My own',
        optionNames: { 4471210: 'My own' },
        optionIds: stageOf(first).optionIds,
      });
      expect(later.view.items.find(({ key }) => key === pipelines)?.optionNames).toBeUndefined();
      const ready = await ops(later);
      expect(ready.state).toBe('ready');
      expect(idsIn(ready)).toEqual([]);
      expect(JSON.stringify(ready.batches)).not.toContain('Booked');
    },
    TEST_MS,
  );

  it(
    'ids: what is open, and what the person named, is so too once the words of the platform are deleted',
    async () => {
      const place = await crmPlace();
      const first = await deals(place, UNLISTED);
      const stage = stageOf(first).key;
      const mine = await save(first, made(stage, { optionNames: { 4471210: 'My own' } }));
      await sql(
        { tenantId: place.home.tenantId },
        'delete from tenant.intake_source_info where tenant_id = $1::uuid and project_id = $2::uuid',
        [first.projectId],
      );
      const later: Walk = { ...mine, view: await propose(mine) };
      expect(stageOf(later).optionNames).toEqual({ 4471209: null, 4471210: 'My own' });
      expect(pipelineOf(later).optionNames).toEqual({ 1: null, 2: null });
      expect((await ops(later)).state).toBe('not_ready');
    },
    TEST_MS,
  );
});

// ---------- the same name ----------

/** A record type the template has not. */
const BOILER = { newType: { key: 'x_boilers', label: 'Boiler' } };
const BOILERS = {
  tables: { boilers: { Name: ['Combi 24'], Size: ['4'] } },
  words: { fields: [], pipelines: [] },
  plan: planOf(table('boilers', BOILER, fills('Name', newField('x_name', 'Name')))) as IntakePlan,
};
const COLOUR = {
  tables: { deals: { Colour: ['Red'] } },
  words: { fields: [], pipelines: [] },
  plan: planOf(
    table('deals', { typeKey: 'deal' }, fills('Colour', newField('x_colour', 'Colour'))),
  ) as IntakePlan,
};
/** A colleague has the builder make a record type or a field, with the rules it gives these. */
async function theirs(
  place: Here,
  what: { type: string } | { field: string; on?: string; options?: string[] },
): Promise<string> {
  const wishes = {
    language: 'en',
    types:
      'type' in what ? [{ key: 'theirs', label: what.type, pluralLabel: `${what.type}s` }] : [],
    fields:
      'field' in what
        ? [
            {
              key: 'theirs',
              owner: { typeId: what.on ?? DEAL },
              label: what.field,
              type: what.options ? ('choice' as const) : ('text' as const),
              options: what.options?.map((label, order) => ({ key: label, label, order })),
            },
          ]
        : [],
    options: [],
  };
  const setup = matched(wishes, await liveOf(place));
  await draftSetup(place, place.people.colleague, setup);
  await publishDraft(place, place.people.colleague);
  return (setup.items[0] as SetupItem).objectId;
}
const calledIn = async (place: Here, kind: 'record_type' | 'field', name: string) =>
  (await liveOf(place)).filter(
    (o) => o.kind === kind && en(o.body.name as Record<string, string>) === name,
  );
const typeIn = ({ view }: Walk) => view.items.find(({ kind }) => kind === 'type') as SetupItem;

describe('what somebody published meanwhile', () => {
  it(
    'same name: a record type a colleague published since is not made twice; the next proposal uses it',
    async () => {
      const place = await crmPlace();
      const first = await begin(place, BOILERS);
      const { key } = typeIn(first);
      expect((await ops(first)).state).toBe('ready');
      // Compared as a proposal compares it: case and signs do not count.
      const id = await theirs(place, { type: 'BOILER' });
      expect(await ops(first)).toEqual({ state: 'not_ready', problems: [{ key, code: 'stale' }] });
      const again: Walk = { ...first, view: await propose(first) };
      expect(typeIn(again)).toMatchObject({ choice: 'map', mapTo: id });
      expect((await ops(again)).state).toBe('ready');

      // The client finds its way by itself.
      const end = await setUp(wireOf(place, first.owner).send, first.projectId, {
        plan: () => BOILERS.plan,
      });
      expect(end.state).toBe('settled');
      expect(await calledIn(place, 'record_type', 'Boiler')).toEqual([]);
    },
    TEST_MS,
  );

  it(
    'same name: a field a colleague published since is not made twice; the next proposal uses it',
    async () => {
      const place = await crmPlace();
      const first = await begin(place, COLOUR);
      const { key } = pipelineOf(first);
      expect((await ops(first)).state).toBe('ready');
      const id = await theirs(place, { field: 'Colour' });
      expect(await ops(first)).toEqual({ state: 'not_ready', problems: [{ key, code: 'stale' }] });
      const { send } = wireOf(place, first.owner);
      const end = await setUp(send, first.projectId, { plan: () => COLOUR.plan });
      expect(end.state).toBe('settled');
      expect((await calledIn(place, 'field', 'Colour')).map((o) => o.id)).toEqual([id]);
    },
    TEST_MS,
  );

  it(
    'same name: what the person chose and named is compared by that name; shown theirs, they may still make their own',
    async () => {
      const place = await crmPlace();
      const first = await begin(place, BOILERS);
      const { key } = typeIn(first);
      const named = await save(first, made(key, { label: 'Goods' }));
      // Not the name it will have.
      await theirs(place, { type: 'Boiler' });
      expect((await ops(named)).state).toBe('ready');
      const id = await theirs(place, { type: 'Goods' });
      expect(await ops(named)).toEqual({ state: 'not_ready', problems: [{ key, code: 'stale' }] });

      // Said again before they were shown it, and proposed again: theirs is used.
      const blind = await save(named, made(key, { label: 'Goods' }));
      expect(typeIn(blind)).toMatchObject({ choice: 'map', mapTo: id });
      const again: Walk = { ...blind, view: await propose(blind) };
      expect(typeIn(again)).toMatchObject({ choice: 'map', mapTo: id });

      const own = await save(again, made(key));
      expect(typeIn(own)).toMatchObject({ choice: 'create', label: 'Goods' });
      expect((await ops(own)).state).toBe('ready');
      const still: Walk = { ...own, view: await propose(own) };
      expect(typeIn(still)).toMatchObject({ choice: 'create' });
      expect((await ops(still)).state).toBe('ready');
    },
    TEST_MS,
  );

  it(
    'same name: a field the person chose to have made leaves none of its options out when theirs is used',
    async () => {
      const place = await crmPlace();
      const colour = newField('x_colour', 'Colour', 'choice');
      const plan = planOf(
        table('deals', { typeKey: 'deal' }, fills('Colour', colour, each('Red', 'Blue'))),
      );
      const tables = { deals: { Colour: ['Red', 'Blue'] } };
      const first = await begin(place, { ...COLOUR, tables, plan });
      const { key } = pipelineOf(first);
      const mine = await save(first, made(key));
      const id = await theirs(place, { field: 'Colour', options: ['Red'] });
      expect(await ops(mine)).toEqual({ state: 'not_ready', problems: [{ key, code: 'stale' }] });

      const again: Walk = { ...mine, view: await propose(mine) };
      expect(pipelineOf(again)).toMatchObject({ choice: 'map', mapTo: id, detail: 'Blue' });
      const end = await setUp(wireOf(place, first.owner).send, first.projectId, {
        plan: () => plan,
      });
      expect(end).toMatchObject({ state: 'settled', plan: { needs: { fields: 0, options: 0 } } });
      expect(labelsIn(await liveOf(place), id)).toEqual(['Red', 'Blue']);
    },
    TEST_MS,
  );

  it(
    'same name: a field of a record type of their own is not compared with those of another one of that name',
    async () => {
      const place = await crmPlace();
      const on = await theirs(place, { type: 'Boiler' });
      const first = await begin(place, BOILERS);
      expect(typeIn(first)).toMatchObject({ choice: 'map', mapTo: on });
      // Shown theirs, the person has a second one made, with this field.
      const own = await save(first, made(typeIn(first).key), made(pipelineOf(first).key));
      expect((await ops(own)).state).toBe('ready');
      await theirs(place, { field: 'Name', on });
      expect((await ops(own)).state).toBe('ready');
      const again: Walk = { ...own, view: await propose(own) };
      expect(again.view.items).toEqual(own.view.items);
    },
    TEST_MS,
  );

  it(
    'same name: of a record type the person does not see nothing is told, as in a proposal',
    async () => {
      const place = await crmPlace();
      const first = await begin(place, BOILERS);
      const before = await ops(first);
      // Without a rule in any role nobody sees it.
      const { rev: _, ...object } = recordType(newId(), 'x_hidden', 'Boiler');
      await draft(place, place.people.colleague, [{ op: 'add', object } as unknown as DraftOp]);
      await publishDraft(place, place.people.colleague);
      const { state, batches } = await ops(first);
      expect({ state, batches }).toEqual({ state: 'ready', batches: before.batches });
      const again: Walk = { ...first, view: await propose(first) };
      expect(again.view.items).toEqual(first.view.items);
      expect(again.view.problems).toEqual([]);
    },
    TEST_MS,
  );
});
