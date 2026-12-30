// Cases 57 and 58 of docs/design/part-40-settings.md section 6 at `intake.setup.propose` and `get`.
//
// 57: what is hidden from the person is not in the proposal. Two workspaces have the same
// configuration, ids included; one has besides a field, a choice field and a record type that the
// role of `limited` hides. `limited` gets the same view in both. `full` is the control: to them the
// hidden things are there, and the proposal uses them.
//
// 58: a name of the old system is text: cleaned, cut and never evaluated, in the row and in the view.
import { newId } from '@erp/db/id';
import type { IntakePlan } from '@erp/intake';
import { expect, it } from 'vitest';
import type { SetupItem } from '../../../src/intake-setup/index.ts';
import { sqlOf } from '../intake-cases/support.ts';
import {
  ALL,
  type At,
  docOf,
  field,
  fills,
  itemOf,
  makePlace,
  newField,
  newOptions,
  type Person,
  type Place,
  planOf,
  projectOf,
  recordType,
  role,
  setupRow,
  TEST_MS,
  table,
  validCall,
} from './support.ts';

interface View {
  revision: string;
  state: string;
  planVersion: number;
  items: SetupItem[];
  problems: unknown[];
  more: number;
  passedOver: number;
}

/** The same in both workspaces, as in two workspaces on one template. */
const ID = {
  person: newId(),
  name: newId(),
  limited: newId(),
  full: newId(),
};
/** What only the one workspace has, and only `full` sees. */
const HIDDEN = {
  salary: newId(),
  grade: newId(),
  vault: newId(),
  code: newId(),
};
const SENIOR = 'opt_senior';

function configuration(withHidden: boolean) {
  const { person, name, limited, full } = ID;
  const { salary, grade, vault, code } = HIDDEN;
  const customize = { customize: true };
  const hides = { fields: { [salary]: 'hidden', [grade]: 'hidden' } };
  return docOf(
    recordType(person, 'x_person', 'Person'),
    field(person, name, 'x_name', 'Name'),
    ...(withHidden
      ? [
          field(person, salary, 'x_salary', 'Salary'),
          field(person, grade, 'x_grade', 'Grade', 'choice', { [SENIOR]: 'Senior' }),
          recordType(vault, 'x_vault', 'Vault'),
          field(vault, code, 'x_code', 'Code'),
        ]
      : []),
    role(limited, 'x_limited', customize, { [person]: { ...ALL, ...(withHidden && hides) } }),
    role(full, 'x_full', customize, { [person]: ALL, ...(withHidden && { [vault]: ALL }) }),
  );
}

interface Places {
  /** The workspace that has what is hidden. */
  hidden: Place<'limited' | 'full'>;
  without: Place<'limited' | 'full'>;
}

const people = 'people';
const person = { typeKey: 'x_person' };
const GRADES = newOptions({ S: 'Senior', J: 'Junior' });

/** A view without the ids made for it: each is replaced by the place it comes first at. */
function comparable(view: View): unknown {
  const known = new Set<string>(Object.values(ID));
  const made = new Map<string, string>();
  const text = JSON.stringify(view).replace(
    /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g,
    (id) => {
      if (known.has(id)) return id;
      if (!made.has(id)) made.set(id, `made ${made.size}`);
      return made.get(id) as string;
    },
  );
  return JSON.parse(text);
}

/** Proposes for a new project of `who` with this plan: the view, which `get` must give as well. */
async function propose(place: Place, who: Person, plan: IntakePlan): Promise<View> {
  const projectId = await projectOf(place, who, plan);
  const view = await validCall<View>(place, who, 'intake.setup.propose', {
    projectId,
    planVersion: 1,
  });
  expect(view).toMatchObject({ state: 'proposed', planVersion: 1, problems: [], more: 0 });
  expect(await validCall<View>(place, who, 'intake.setup.get', { projectId })).toEqual(view);
  return view;
}

/**
 * The view of `limited` is the same in both workspaces and names nothing hidden; that of `full` is
 * not, so the hidden things do meet the plan.
 */
async function alike(places: Places, plan: IntakePlan): Promise<{ limited: View; full: View }> {
  const { hidden, without } = places;
  const none = await propose(without, without.people.limited, plan);
  const limited = await propose(hidden, hidden.people.limited, plan);
  const full = await propose(hidden, hidden.people.full, plan);
  expect(comparable(limited)).toEqual(comparable(none));
  for (const id of [...Object.values(HIDDEN), SENIOR]) {
    expect(JSON.stringify(limited)).not.toContain(id);
  }
  expect(comparable(full), 'the control').not.toEqual(comparable(none));
  return { limited, full };
}

// ---------- names of an old system ----------

const LONG = 10_000;
/** In the order of a plan's columns: what the plan calls a field, and what it must be stored as. */
const FORMULA = '=HYPERLINK("http://example.test/?a=1","Pay")';
const TEMPLATE = '{{ 7*7 }} {{secret:token}} <%= 7*7 %>';
const CONTROL = '\u0007Pay\u001b roll\u202e \u2066now\u200f';
const CLEAN = 'Pay roll now';
/** Control characters, and those that turn the direction of a text. */
const UNSAFE = /[\p{Cc}\p{Bidi_Control}]/u;

/** Every text of a value with the member it stands in, the names of members too. */
function texts(value: unknown, member = ''): [member: string, text: string][] {
  if (typeof value === 'string') return [[member, value]];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([name, held]) => [
    ['a name', name] as [string, string],
    ...texts(held, Array.isArray(value) ? member : name),
  ]);
}

export function cases(at: At): void {
  let made: Promise<Places> | undefined;
  const places = () => {
    const make = (withHidden: boolean) =>
      makePlace(at(), {
        doc: configuration(withHidden),
        people: { limited: ID.limited, full: ID.full },
      });
    made ??= (async () => ({ without: await make(false), hidden: await make(true) }))();
    return made;
  };

  it(
    'TIMPC case 57: a hidden field of the wished name and type is not in the proposal, which says create',
    async () => {
      const plan = planOf(
        table(
          people,
          person,
          fills('Pay', newField('x_salary', 'Salary')),
          fills('Name', { fieldKey: 'x_name' }),
        ),
      );
      const { limited, full } = await alike(await places(), plan);
      expect(limited.items).toHaveLength(1);
      expect(itemOf(limited.items, 'x_salary')).toMatchObject({ choice: 'create', notes: [] });
      expect(itemOf(limited.items, 'x_salary')).not.toHaveProperty('mapTo');
      expect(itemOf(full.items, 'x_salary')).toMatchObject({
        choice: 'map',
        mapTo: HIDDEN.salary,
      });
    },
    TEST_MS,
  );

  it(
    'TIMPC case 57: a hidden record type of the wished name is not in the proposal, which says create',
    async () => {
      const plan = planOf(
        table(
          'vaults',
          { newType: { key: 'x_vault', label: 'Vault' } },
          fills('Code', newField('x_code', 'Code')),
        ),
        table(
          people,
          person,
          fills('Box', newField('x_box', 'Box', 'reference'), {
            kind: 'reference',
            object: 'vaults',
            by: 'sourceId',
          }),
        ),
      );
      const { limited, full } = await alike(await places(), plan);
      expect(limited.items).toHaveLength(3);
      for (const item of limited.items) {
        expect(item, item.key).toMatchObject({ choice: 'create' });
        expect(item, item.key).not.toHaveProperty('mapTo');
      }
      expect(itemOf(full.items, 'type:x_vault')).toMatchObject({
        choice: 'map',
        mapTo: HIDDEN.vault,
      });
    },
    TEST_MS,
  );

  it(
    'TIMPC case 57: an option of a hidden field is not in the proposal: every option is to be made',
    async () => {
      const plan = planOf(
        table(people, person, fills('Grade', newField('x_grade', 'Grade', 'choice'), GRADES)),
      );
      const { limited, full } = await alike(await places(), plan);
      const item = itemOf(limited.items, 'x_grade');
      expect(item).toMatchObject({ choice: 'create', notes: [] });
      expect(Object.keys(item.optionIds ?? {}).sort()).toEqual(['junior', 'senior']);
      expect(itemOf(full.items, 'x_grade')).toMatchObject({
        choice: 'map',
        mapTo: HIDDEN.grade,
        optionIds: { senior: SENIOR },
      });
    },
    TEST_MS,
  );

  it(
    'TIMPC case 57: a plan from before a right was lost names the hidden things by key: as keys that stand nowhere',
    async () => {
      const plan = planOf(
        table(
          people,
          person,
          fills('Note', newField('x_note', 'Note')),
          fills('Pay', { fieldKey: 'x_salary' }),
          fills('Grade', { fieldKey: 'x_grade' }, GRADES),
          // It refers to the hidden type: without that it can only be a text.
          fills('Box', newField('x_box', 'Box', 'reference'), {
            kind: 'reference',
            object: 'vaults',
            by: 'sourceId',
          }),
        ),
        table('vaults', { typeKey: 'x_vault' }, fills('Shelf', newField('x_shelf', 'Shelf'))),
      );
      const { limited, full } = await alike(await places(), plan);
      expect(limited.items.map(({ key }) => key.split(':').at(-1))).toEqual(['x_note', 'x_box']);
      expect(limited.passedOver, 'the options and the field with no place').toBeGreaterThan(0);
      expect(full.items.map(({ objectId }) => objectId)).toContain(HIDDEN.grade);
      expect(full.passedOver).toBe(0);
    },
    TEST_MS,
  );

  it(
    'TIMPC case 58: hostile names are stored cleaned, at most 200 long and as text, and shown so',
    async () => {
      const { without: place } = await places();
      const { full: owner } = place.people;
      const { tenantId } = place.home;
      const projectId = await projectOf(
        place,
        owner,
        planOf(
          table(
            'sheets',
            { newType: { key: 'x_sheet', label: FORMULA } },
            fills('Control', newField('x_control', CONTROL)),
            fills('Braces', newField('x_braces', TEMPLATE)),
            // Its label is still the column's name, so the platform's own label takes its place.
            fills('Long', newField('x_long', 'Long')),
            fills(
              'Kind',
              newField('x_kind', 'Kind', 'choice'),
              newOptions({ a: '=1+1', b: TEMPLATE, c: CONTROL }),
            ),
          ),
        ),
      );
      const said = (column: string, type: string, label: string, options?: object[]) => ({
        key: column.toLowerCase(),
        column,
        type,
        label,
        ...(options && { options }),
      });
      const [run] = await sqlOf(
        tenantId,
        'select id from tenant.intake_runs where project_id = $1::uuid',
        [projectId],
      );
      await sqlOf(
        tenantId,
        `insert into tenant.intake_source_info
           (tenant_id, project_id, kind, object, seq, items, run_id)
         values ($1::uuid, $2::uuid, 'fields', 'sheets', 0, $3::jsonb, $4::uuid)`,
        [
          tenantId,
          projectId,
          JSON.stringify([
            said('Long', 'text', `\u0007${'x'.repeat(LONG)}`),
            said('Kind', 'choice', 'Kind', [{ value: 'd', label: 'y'.repeat(LONG) }]),
          ]),
          run?.id,
        ],
      );

      const view = await validCall<View>(place, owner, 'intake.setup.propose', {
        projectId,
        planVersion: 1,
      });
      expect(view).toMatchObject({ state: 'proposed', planVersion: 1, problems: [], more: 0 });
      const shown = await validCall<View>(place, owner, 'intake.setup.get', { projectId });
      const stored = await setupRow(place, projectId);
      for (const [where, items] of [
        ['the answer', view.items],
        ['the view', shown.items],
        ['the row', stored.items],
      ] as const) {
        const labels = Object.fromEntries(
          items.map(({ key, label }) => [key.split(':').at(-1), label]),
        );
        expect(labels, where).toEqual({
          x_sheet: FORMULA,
          x_control: CLEAN,
          x_braces: TEMPLATE,
          x_long: 'x'.repeat(200),
          x_kind: 'Kind',
        });
      }
      const [type] = stored.wishes.types;
      expect(type).toMatchObject({ label: FORMULA, pluralLabel: FORMULA });
      const kind = stored.wishes.fields.find(({ key }) => key === 'x_kind');
      expect(kind?.options?.map(({ label }) => label).sort()).toEqual(
        ['=1+1', TEMPLATE, CLEAN, 'y'.repeat(200)].sort(),
      );

      for (const [where, value] of [
        ['the answer', view],
        ['the view', shown],
        ['the row', stored],
      ] as const) {
        for (const [member, text] of texts(value)) {
          expect(UNSAFE.test(text), `${where}, ${member}: ${JSON.stringify(text)}`).toBe(false);
          if (/label$/i.test(member)) expect(text.length, where).toBeLessThanOrEqual(200);
        }
        const all = JSON.stringify(value);
        for (const letter of ['x', 'y']) {
          expect(all.includes(letter.repeat(201)), `${where} is cut`).toBe(false);
        }
      }
    },
    TEST_MS,
  );
}
