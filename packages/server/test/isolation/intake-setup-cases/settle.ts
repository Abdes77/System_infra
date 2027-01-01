// Case 56 of docs/design/part-40-settings.md section 6 at `intake.setup.settle`: a plan names the new
// things only when exactly these are published. Everything else is refused, and plan, version and
// set-up stay as they are, as does every other row of the workspace.
//
// A set-up is written as a row and its operations are published as the client does. Another project of
// the same person, settled first, shows in each test that `settle` works.
import { newId } from '@erp/db/id';
import type { IntakePlan } from '@erp/intake';
import { expect, it } from 'vitest';
import type { SetupItem } from '../../../src/intake-setup/index.ts';
import {
  ALL,
  type At,
  call,
  docOf,
  draftSetup,
  field,
  fills,
  itemOf,
  makePlace,
  newField,
  newOptions,
  type Place,
  planOf,
  projectOf,
  projectRow,
  publishDraft,
  recordType,
  role,
  type Setup,
  setupOf,
  setupRow,
  TEST_MS,
  table,
  unchangedBy,
  validCall,
  writeSetup,
} from './support.ts';

const ID = {
  person: newId(),
  name: newId(),
  age: newId(),
  mood: newId(),
  shade: newId(),
  ship: newId(),
  shipName: newId(),
  owner: newId(),
};
const DOC = docOf(
  recordType(ID.person, 'x_person', 'Person'),
  field(ID.person, ID.name, 'x_name', 'Name'),
  field(ID.person, ID.age, 'x_age', 'Age', 'number'),
  field(ID.person, ID.mood, 'x_mood', 'Mood', 'choice', { opt_calm: 'Calm' }),
  field(ID.person, ID.shade, 'x_shade', 'Shade', 'choice', {
    opt_dark: 'Dark',
    opt_light: 'Light',
  }),
  recordType(ID.ship, 'x_ship', 'Ship'),
  field(ID.ship, ID.shipName, 'x_ship_name', 'Ship name'),
  role(ID.owner, 'x_owner', { customize: true }, { [ID.person]: ALL, [ID.ship]: ALL }),
);

/**
 * The plan of one more project, with names of its own: a new type with a field, a new text and a new
 * choice field, new options of a field that exists, and a field that is there already (`x_tint`).
 */
let made = 0;
function nextPlan(): IntakePlan {
  const n = ++made;
  return planOf(
    table(
      'boats',
      { newType: { key: 'x_boat', label: `Boat ${n}` } },
      fills('Hull', newField('x_hull', 'Hull')),
    ),
    table(
      'people',
      { typeKey: 'x_person' },
      fills('Remark', newField('x_remark', `Remark ${n}`)),
      fills(
        'State',
        newField('x_state', `State ${n}`, 'choice'),
        newOptions({ a: 'Afloat', s: 'Sunk' }),
      ),
      fills('Mood', { fieldKey: 'x_mood' }, newOptions({ g: `Glad ${n}`, w: `Weary ${n}` })),
      fills('Tint', newField('x_tint', 'Shade', 'choice'), newOptions({ d: 'Dark', l: 'Light' })),
    ),
  );
}
/** The new type alone: no field hangs on it. */
const typePlan = (): IntakePlan =>
  planOf(table('boats', { newType: { key: 'x_boat', label: `Boat ${++made}` } }));

/** The items of `nextPlan` that need something to be published. */
const NEEDY = ['type:x_boat', 'x_hull', 'x_remark', 'x_state', `options:${ID.person}:${ID.mood}`];

/** What makes an item one that uses the object with this id. */
const mapped = (mapTo: string): Partial<SetupItem> => ({ choice: 'map', mapTo });

interface Project {
  projectId: string;
  setup: Setup;
  revision: string;
}

export function cases(at: At): void {
  let workspace: Promise<Place<'owner'>> | undefined;
  const place = () => {
    workspace ??= makePlace(at(), { doc: DOC, people: { owner: ID.owner } });
    return workspace;
  };

  /** A project with its set-up, whose operations are in no draft. */
  async function project(plan: IntakePlan): Promise<Project> {
    const here = await place();
    const projectId = await projectOf(here, here.people.owner, plan);
    const setup = await setupOf(here, plan);
    return { projectId, setup, revision: await writeSetup(here, projectId, setup) };
  }
  async function published(plan: IntakePlan): Promise<Project> {
    const here = await place();
    const one = await project(plan);
    await draftSetup(here, here.people.owner, one.setup);
    await publishDraft(here, here.people.owner);
    return one;
  }

  /** The valid call: the next version of the plan, which names nothing new any more. */
  async function settled({ projectId, revision }: Project): Promise<void> {
    const here = await place();
    const input = { projectId, expectedRevision: revision };
    const answer = await validCall(here, here.people.owner, 'intake.setup.settle', input);
    expect(answer).toEqual({ planVersion: 2 });
    const { plan, version } = await projectRow(here, projectId);
    expect(version).toBe(2);
    expect(JSON.stringify(plan)).not.toMatch(/"new(Type|Field|Option)"/);
    expect((await setupRow(here, projectId)).state).toBe('settled');
  }

  /** The call is refused for this reason, and no row of the workspace changes. */
  async function refused(
    { projectId, revision }: Project,
    what: string,
    data: { reason: string; fields?: string[] },
  ): Promise<void> {
    const here = await place();
    const plan = await projectRow(here, projectId);
    const answer = await unchangedBy(here, what, () =>
      call(here, here.people.owner, 'intake.setup.settle', {
        projectId,
        expectedRevision: revision,
      }),
    );
    expect(answer, `${what}: ${JSON.stringify(answer.data)}`).toMatchObject({
      status: 409,
      data: { code: 'CONFLICT', data },
    });
    expect(await projectRow(here, projectId), what).toEqual(plan);
    expect((await setupRow(here, projectId)).state, what).toBe('proposed');
  }

  /** The project with one item of its set-up changed: refused, and it names that item alone. */
  async function refusedWith(
    one: Project,
    wish: string,
    what: string,
    change: (item: SetupItem) => Partial<SetupItem>,
  ): Promise<void> {
    const { items, wishes } = one.setup;
    const item = itemOf(items, wish);
    const changedItem = { ...item, ...change(item) };
    expect(changedItem, `${what}: the item is changed`).not.toEqual(item);
    const revision = await writeSetup(await place(), one.projectId, {
      wishes,
      items: items.map((had) => (had === item ? changedItem : had)),
    });
    const attacked = { ...one, revision };
    await refused(attacked, what, { reason: 'not_published', fields: [item.key] });
  }
  /** With its own set-up again the project settles: only what was changed stood in the way. */
  async function settledAsItWas(one: Project): Promise<void> {
    const revision = await writeSetup(await place(), one.projectId, one.setup);
    await settled({ ...one, revision });
  }

  it(
    'TIMPC case 56: settle before publishing is refused, also while the operations stand in the draft',
    async () => {
      await settled(await published(nextPlan()));
      const here = await place();
      const one = await project(nextPlan());
      expect(itemOf(one.setup.items, 'x_tint')).toMatchObject({ choice: 'map', mapTo: ID.shade });
      const fields = NEEDY.map((wish) => itemOf(one.setup.items, wish).key).sort();
      await refused(one, 'nothing applied', { reason: 'not_published', fields });
      await draftSetup(here, here.people.owner, one.setup);
      await refused(one, 'only in the draft', { reason: 'not_published', fields });
      await publishDraft(here, here.people.owner);
      await settled(one);
    },
    TEST_MS,
  );

  it(
    'TIMPC case 56: settle with the revision of another project of the same person is refused',
    async () => {
      const first = await published(nextPlan());
      await settled(first);
      const [one, other] = [await published(nextPlan()), await published(nextPlan())];
      await refused({ ...one, revision: other.revision }, 'one of a proposal', {
        reason: 'version',
      });
      const { revision } = await setupRow(await place(), first.projectId);
      await refused({ ...one, revision }, 'one of a settled set-up', { reason: 'version' });
      await settled(one);
      await settled(other);
    },
    TEST_MS,
  );

  it(
    'TIMPC case 56: an object of the same id but another kind does not count as published',
    async () => {
      await settled(await published(nextPlan()));
      const type = await published(typePlan());
      await refusedWith(type, 'type:x_boat', 'a role for a type', () => ({ objectId: ID.owner }));
      await refusedWith(type, 'type:x_boat', 'a field for a type', () => ({ objectId: ID.name }));
      await refusedWith(type, 'type:x_boat', 'mapped to a role', () => mapped(ID.owner));
      await refusedWith(type, 'type:x_boat', 'mapped to a field', () => mapped(ID.name));
      await settledAsItWas(type);
      const one = await published(nextPlan());
      await refusedWith(one, 'x_remark', 'a type for a field', () => ({ objectId: ID.ship }));
      await refusedWith(one, 'x_remark', 'mapped to a type', () => mapped(ID.ship));
      await settledAsItWas(one);
    },
    TEST_MS,
  );

  it(
    'TIMPC case 56: a field of the same id but another type, or of another record type, does not count as published',
    async () => {
      await settled(await published(nextPlan()));
      const one = await published(nextPlan());
      await refusedWith(one, 'x_remark', 'a number for a text', () => ({ objectId: ID.age }));
      await refusedWith(one, 'x_remark', 'a text of another record type', () => ({
        objectId: ID.shipName,
      }));
      await refusedWith(one, 'x_remark', 'mapped to a number', () => mapped(ID.age));
      await refusedWith(one, 'x_remark', 'mapped to a text of another record type', () =>
        mapped(ID.shipName),
      );
      await refusedWith(one, 'x_remark', 'mapped to what stands nowhere', () => mapped(newId()));
      await settledAsItWas(one);
    },
    TEST_MS,
  );

  it(
    'TIMPC case 56: a missing option of a created and of a mapped item is refused',
    async () => {
      await settled(await published(nextPlan()));
      const one = await published(nextPlan());
      // With each an option that is published, in another field.
      for (const [wish, choice, elsewhere] of [
        ['x_state', 'create', 'opt_dark'],
        ['x_tint', 'map', 'opt_calm'],
        [`options:${ID.person}:${ID.mood}`, 'create', 'opt_dark'],
      ] as const) {
        const { optionIds = {} } = itemOf(one.setup.items, wish);
        const keys = Object.keys(optionIds);
        expect(keys, wish).toHaveLength(2);
        expect(itemOf(one.setup.items, wish)).toMatchObject({ choice });
        const last = keys.at(-1) as string;
        await refusedWith(one, wish, `${wish}: an option that stands nowhere`, () => ({
          optionIds: { ...optionIds, [last]: newId() },
        }));
        await refusedWith(one, wish, `${wish}: an option of another field`, () => ({
          optionIds: { ...optionIds, [last]: elsewhere },
        }));
      }
      await settledAsItWas(one);
    },
    TEST_MS,
  );
}
