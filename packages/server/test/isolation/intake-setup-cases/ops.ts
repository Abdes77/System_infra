// Cases 53 to 55 of docs/design/part-40-settings.md section 6 at `intake.setup.ops`.
//
// 53: what the operations do to roles, over generated set-ups on the CRM template. The answer is
//     read here with functions of its own, not with those that make the operations.
// 54: who may not change the workspace gets no operation, and nothing they are told depends on an open
//     draft, on a problem of the set-up or on its size.
// 55: a colleague's draft is neither shown nor touched.
//
// The set-ups are rows: whoever is missing a right has a project of their own with the same set-up.
import { isDeepStrictEqual } from 'node:util';
import type { DraftOp, LiveObject } from '@erp/config';
import { getDraft, getPublished } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { expect, it } from 'vitest';
import { type SetupItem, setupOps, type Wishes } from '../../../src/intake-setup/index.ts';
import { hintsOf, setupCase } from '../../intake-setup/gen.ts';
import { CRM, liveOf as liveOfCase, unsound } from '../../intake-setup/support.ts';
import { crmVersion } from '../../procedures/support.ts';
import {
  ALL,
  type At,
  bytesOf,
  call,
  docOf,
  draft,
  draftSetup,
  dropDraft,
  field,
  fills,
  itemOf,
  liveOf,
  makePlace,
  matched,
  newField,
  type Person,
  type Place,
  planOf,
  projectOf,
  recordType,
  role,
  type Setup,
  TEST_MS,
  table,
  unchangedBy,
  validCall,
  writeSetup,
} from './support.ts';

/** The plan of every project here: the operations come from the row of the set-up alone. */
const PLAN = planOf(
  table(
    'people',
    { newType: { key: 'x_ship', label: 'Ship' } },
    fills('Name', newField('x_note', 'Note')),
  ),
);

/** A project of `who` with this set-up: what its `ops` are asked with. */
async function asked(place: Place, who: Person, setup: Setup) {
  const projectId = await projectOf(place, who, PLAN);
  return { projectId, expectedRevision: await writeSetup(place, projectId, setup) };
}
interface Ready {
  state: string;
  baseVersion: number;
  expectedRev: number;
  batches: DraftOp[][];
}
/** The valid call: the owner may change the workspace and no draft is open. */
async function ready(place: Place, who: Person, setup: Setup): Promise<DraftOp[][]> {
  const input = await asked(place, who, setup);
  const answer = await validCall<Ready>(place, who, 'intake.setup.ops', input);
  expect(answer).toMatchObject({
    state: 'ready',
    baseVersion: expect.any(Number),
    expectedRev: expect.any(Number),
  });
  expect(answer.batches.flat().length).toBeGreaterThan(0);
  return answer.batches;
}

// ---------- 53: generated set-ups ----------

const CASES = 20;

/** Without the character NUL, which no `jsonb` takes and the import takes out of every name. */
const storable = (wishes: Wishes): Wishes =>
  JSON.parse(JSON.stringify(wishes).replaceAll('\\u0000', '')) as Wishes;

/**
 * The first generated set-ups on the CRM template whose workspace can be published (some have a choice
 * field without options), and that fit into a row and give operations.
 */
function* generated(): Generator<{ seed: number; doc: object; setup: Setup }> {
  let given = 0;
  for (let seed = 1; given < CASES; seed++) {
    const { layer, doc, wishes: wished } = setupCase(seed);
    if (layer !== CRM || unsound(layer, doc, doc).length > 0) continue;
    const wishes = storable(wished);
    const live = liveOfCase(layer, doc);
    const setup = matched(wishes, live, hintsOf(layer));
    const { batches, problems } = setupOps(setup.items, wishes, live);
    const isLarge = setup.items.length > 500 || JSON.stringify(wishes).length > 900_000;
    if (isLarge || batches.length === 0 || problems.length > 0) continue;
    given++;
    yield { seed, doc, setup };
  }
}

/** Every member called `grants`, at any depth. */
function grantsIn(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([name, held]) => [
    ...(name === 'grants' ? [held] : []),
    ...grantsIn(held),
  ]);
}

/** What the operations do to roles beyond the allow-all rule of a new type, and what they leave out. */
function roleFaults(ops: readonly DraftOp[], live: readonly LiveObject[]): string[] {
  const published = new Map(live.map((o) => [o.id, o]));
  const newTypes = ops.flatMap((op) =>
    op.op === 'add' && op.object.kind === 'record_type' ? [op.object.id] : [],
  );
  const faults: string[] = [];
  const ruled = new Map<string, Set<string>>();
  for (const op of ops) {
    if (op.op !== 'add' && op.op !== 'update') {
      faults.push(`an operation ${op.op}`);
      continue;
    }
    const was = op.op === 'update' ? published.get(op.id) : undefined;
    if (was?.kind !== 'role') {
      if (op.op === 'add' && (op.object.kind === 'role' || published.has(op.object.id))) {
        faults.push(`adds ${op.object.kind} ${op.object.id}`);
      }
      if (grantsIn(op).length > 0) faults.push(`grants outside a role: ${JSON.stringify(op)}`);
      continue;
    }
    const { rules, ...rest } = op.op === 'update' ? (op.body as typeof was.body) : was.body;
    const { rules: oldRules, ...oldRest } = was.body;
    if (oldRest.grants.customize !== true) faults.push(`${was.key} has no customize`);
    if (!isDeepStrictEqual(rest, oldRest)) faults.push(`${was.key}: another member changed`);
    for (const [typeId, rule] of Object.entries(oldRules)) {
      if (!isDeepStrictEqual(rules[typeId], rule)) faults.push(`${was.key}: the rule of ${typeId}`);
    }
    const added = Object.keys(rules).filter((typeId) => !Object.hasOwn(oldRules, typeId));
    for (const typeId of added) {
      if (!newTypes.includes(typeId)) faults.push(`${was.key}: a rule for ${typeId}`);
      if (!isDeepStrictEqual(rules[typeId], ALL)) faults.push(`${was.key}: not allow-all`);
    }
    // An update replaces the whole body: what an earlier one added stands only if this one has it too.
    ruled.set(was.id, new Set(added));
  }
  // The other half of the rule: with a new type, every role with `customize` gets it.
  for (const o of live) {
    if (o.kind !== 'role' || o.body.grants.customize !== true) continue;
    const lacks = newTypes.filter((typeId) => !ruled.get(o.id)?.has(typeId));
    if (lacks.length > 0) faults.push(`${o.key} gets no rule for ${lacks.join(', ')}`);
  }
  return faults;
}

// ---------- 54 and 55: who asks, and what for ----------

const ID = {
  person: newId(),
  full: newId(),
  colleague: newId(),
  nothing: newId(),
  noPublish: newId(),
  noData: newId(),
  noPages: newId(),
  noCustomize: newId(),
};
/** All the builder's permissions but these; `customize` would give every one of them. */
const allBut = (...missing: string[]) =>
  Object.fromEntries(
    [
      'config.edit.pages',
      'config.edit.data',
      'config.edit.workflows',
      'config.edit.roles',
      'config.publish',
    ].flatMap((grant) => (missing.includes(grant) ? [] : [[grant, true]])),
  );
/** Every role reads and changes the one record type: only their grants differ. */
const GRANTS = {
  full: { customize: true },
  colleague: { customize: true },
  nothing: {},
  noPublish: allBut('config.publish'),
  noData: allBut('config.edit.data'),
  noPages: allBut('config.edit.pages'),
  noCustomize: allBut(),
};
type Name = keyof typeof GRANTS;
const names = Object.keys(GRANTS) as Name[];
const PEOPLE = Object.fromEntries(names.map((name) => [name, ID[name]])) as Record<Name, string>;
const DOC = docOf(
  recordType(ID.person, 'x_person', 'Person'),
  field(ID.person, newId(), 'x_name', 'Name'),
  ...names.map((name) =>
    role(ID[name], `x_${name.toLowerCase()}`, GRANTS[name], { [ID.person]: ALL }),
  ),
);

const NONE: Wishes = { language: 'en', types: [], fields: [], options: [] };
const note = (owner: Wishes['fields'][number]['owner']) =>
  ({ key: 'x_note', owner, label: 'Note', type: 'text' }) as const;
const WISHES = {
  field: { ...NONE, fields: [note({ typeId: ID.person })] },
  type: { ...NONE, types: [{ key: 'x_ship', label: 'Ship', pluralLabel: 'Ships' }] },
  look: { ...NONE, look: { appName: 'Harbour' } },
} satisfies Record<string, Wishes>;

const setupFor = async (place: Place, wish: keyof typeof WISHES): Promise<Setup> =>
  matched(WISHES[wish], await liveOf(place));
/** A set-up whose one item has a problem: the record type its field is to stand in is gone. */
async function broken(place: Place): Promise<Setup> {
  const gone = { ...NONE, fields: [note({ typeId: newId() })] };
  const { items } = matched(gone, await liveOf(place));
  return { wishes: gone, items: items.map((item): SetupItem => ({ ...item, choice: 'create' })) };
}

/** What only a colleague's draft holds. */
const SECRET = 'Colleague plan';
const secretOps = (): DraftOp[] => {
  const { rev: _, ...object } = recordType(newId(), 'x_colleague_plan', SECRET);
  return [{ op: 'add', object } as unknown as DraftOp];
};

/**
 * `who` asks for the operations of `setup` without and with a colleague's open draft: `not_allowed`,
 * what they lack, and not a byte of difference.
 */
async function notAllowed(
  place: Place<Name>,
  who: Name,
  setup: Setup,
  missing: { features?: string[]; grants?: string[] },
): Promise<void> {
  const lacks = { features: [] as string[], grants: [] as string[], ...missing };
  const input = await asked(place, place.people[who], setup);
  const ask = () => call(place, place.people[who], 'intake.setup.ops', input);
  const without = await ask();
  expect(without, who).toMatchObject({ status: 200, data: { state: 'not_allowed' } });
  // Exactly these members, so no operation and no version; the order of a list says nothing.
  const { missing: told, ...rest } = without.data as { missing: typeof lacks };
  expect(rest, who).toEqual({ state: 'not_allowed' });
  const sorted = Object.entries(told).map(([name, list]) => [name, [...list].sort()]);
  expect(Object.fromEntries(sorted), who).toEqual(lacks);
  try {
    await draft(place, place.people.colleague, secretOps());
    expect((await getDraft(place.db))?.open, 'a draft is open').toBe(true);
    const during = await unchangedBy(place, who, ask);
    expect(bytesOf(during), `${who}, with an open draft`).toBe(bytesOf(without));
  } finally {
    await dropDraft(place);
  }
}

export function cases(at: At): void {
  const made = new Map<string, Promise<Place<Name>>>();
  const place = (
    name: 'plain' | 'without the builder' | 'full up' | 'full up without the builder',
    more: { features?: Record<string, boolean>; limits?: Record<string, number> } = {},
  ): Promise<Place<Name>> => {
    const had = made.get(name) ?? makePlace(at(), { doc: DOC, people: PEOPLE, ...more });
    made.set(name, had);
    return had;
  };
  const plain = () => place('plain');
  const withoutBuilder = () => place('without the builder', { features: { builder: false } });

  it(
    `TIMPC case 53: over ${CASES} generated set-ups a role only gets the allow-all rule of a new type, and only one with customize`,
    async () => {
      const pin = { templateId: CRM.id, version: await crmVersion() };
      const admin = CRM.doc.objects.find((o) => o.kind === 'role' && o.key === 'admin');
      if (!admin) throw new Error('the CRM template has no role admin');
      let withTypes = 0;
      let checked = 0;
      for (const { seed, doc, setup } of generated()) {
        const one = await makePlace(at(), { doc, pins: [pin], people: { owner: admin.id } });
        const ops = (await ready(one, one.people.owner, setup)).flat();
        expect(roleFaults(ops, await liveOf(one)), `seed ${seed}`).toEqual([]);
        checked++;
        if (ops.some((op) => op.op === 'add' && op.object.kind === 'record_type')) withTypes++;
      }
      expect(checked).toBe(CASES);
      expect(withTypes, 'set-ups with a new record type').toBeGreaterThanOrEqual(CASES / 4);
    },
    2 * TEST_MS,
  );

  it(
    'TIMPC case 54: without the feature builder there is no operation, and an open draft is not told',
    async () => {
      const on = await plain();
      const off = await withoutBuilder();
      for (const wish of ['field', 'type', 'look'] as const) {
        const setup = await setupFor(on, wish);
        await ready(on, on.people.full, setup);
        await notAllowed(off, 'full', setup, { features: ['builder'] });
      }
    },
    TEST_MS,
  );

  it(
    'TIMPC case 54: without a needed grant there is no operation, and an open draft is not told',
    async () => {
      const here = await plain();
      const setup = await setupFor(here, 'field');
      await ready(here, here.people.full, setup);
      await notAllowed(here, 'noPublish', setup, { grants: ['config.publish'] });
      await notAllowed(here, 'noData', setup, { grants: ['config.edit.data'] });
      await notAllowed(here, 'nothing', setup, { grants: ['config.edit.data', 'config.publish'] });
      // The same set-up without the grant for pages: a field needs none.
      await ready(here, here.people.noPages, setup);
      const look = await setupFor(here, 'look');
      await ready(here, here.people.full, look);
      await notAllowed(here, 'noPages', look, { grants: ['config.edit.pages'] });
    },
    TEST_MS,
  );

  it(
    'TIMPC case 54: a new record type needs customize, which every other grant together is not',
    async () => {
      const here = await plain();
      const setup = await setupFor(here, 'type');
      await ready(here, here.people.full, setup);
      await notAllowed(here, 'noCustomize', setup, { grants: ['customize'] });
      // With the same grants a field is added: only the new type asks for more.
      await ready(here, here.people.noCustomize, await setupFor(here, 'field'));
    },
    TEST_MS,
  );

  it(
    'TIMPC case 54: a problem of the set-up is told to nobody without the rights: not_allowed, never not_ready',
    async () => {
      const here = await plain();
      const { full } = here.people;
      await ready(here, full, await setupFor(here, 'field'));
      const setup = await broken(here);
      const { key } = itemOf(setup.items, 'x_note');
      expect(
        await validCall(here, full, 'intake.setup.ops', await asked(here, full, setup)),
        'the control: there is a problem',
      ).toEqual({ state: 'not_ready', problems: [{ key, code: 'unknown_type' }] });
      await notAllowed(here, 'noPublish', setup, { grants: ['config.publish'] });
      await notAllowed(here, 'noData', setup, { grants: ['config.edit.data'] });
      await notAllowed(here, 'nothing', setup, { grants: ['config.edit.data', 'config.publish'] });
      await notAllowed(await withoutBuilder(), 'full', setup, { features: ['builder'] });
    },
    TEST_MS,
  );

  it(
    'TIMPC case 54: a set-up that is too large is told to nobody without the rights: not_allowed, never not_ready',
    async () => {
      const here = await plain();
      const limits = { 'config.objects': DOC.objects.length };
      const full = await place('full up', { limits });
      const off = await place('full up without the builder', {
        limits,
        features: { builder: false },
      });
      for (const [wish, who, grant] of [
        ['field', 'noPublish', 'config.publish'],
        ['field', 'noData', 'config.edit.data'],
        ['type', 'noCustomize', 'customize'],
        ['look', 'noPages', 'config.edit.pages'],
      ] as const) {
        const setup = await setupFor(here, wish);
        await ready(here, here.people.full, setup);
        const owner = full.people.full;
        expect(
          await validCall(full, owner, 'intake.setup.ops', await asked(full, owner, setup)),
          'the control: there is no room',
        ).toEqual({
          state: 'not_ready',
          problems: [{ key: setup.items[0]?.key, code: 'too_large' }],
        });
        await notAllowed(full, who, setup, { grants: [grant] });
        await notAllowed(off, 'full', setup, { features: ['builder'] });
      }
    },
    TEST_MS,
  );

  /** With a colleague's draft of these operations open: that one is, and no more. */
  async function draftIsTheirs(here: Place<Name>, setup: Setup, open: () => Promise<void>) {
    const { full } = here.people;
    const input = await asked(here, full, setup);
    try {
      await open();
      const state = async () => [await getDraft(here.db), await getPublished(here.db)];
      const before = await state();
      expect(before[0]).toMatchObject({ open: true });
      const answer = await unchangedBy(here, 'ops', () =>
        call(here, full, 'intake.setup.ops', input),
      );
      expect(answer).toEqual({ status: 200, data: { state: 'draft_open', own: false } });
      expect(await state()).toEqual(before);
    } finally {
      await dropDraft(here);
    }
  }

  it(
    "TIMPC case 55: a colleague's open draft is told as open and not one's own, with nothing of it, and stays",
    async () => {
      const here = await plain();
      const setup = await setupFor(here, 'type');
      await ready(here, here.people.full, setup);
      await draftIsTheirs(here, setup, () => draft(here, here.people.colleague, secretOps()));
    },
    TEST_MS,
  );

  it(
    "TIMPC case 55: a colleague's draft that holds these very operations is not one's own either",
    async () => {
      const here = await plain();
      const setup = await setupFor(here, 'type');
      await ready(here, here.people.full, setup);
      await draftIsTheirs(here, setup, () => draftSetup(here, here.people.colleague, setup));
    },
    TEST_MS,
  );
}
