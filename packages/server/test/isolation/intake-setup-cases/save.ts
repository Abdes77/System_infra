// Case 57 of docs/design/part-40-settings.md section 6 at `intake.setup.save`: a person who guesses the
// id of a hidden field or record type and maps an item to it is told what an id that stands nowhere
// is told, byte for byte, and nothing is saved. What they may only read is no target either.
//
// `full` is the control: they may map to every one of these ids.
import { newId } from '@erp/db/id';
import { expect, it } from 'vitest';
import type { SetupItem } from '../../../src/intake-setup/index.ts';
import {
  ALL,
  type At,
  bytesOf,
  call,
  docOf,
  field,
  fills,
  itemOf,
  makePlace,
  newField,
  type Person,
  type Place,
  planOf,
  projectOf,
  recordType,
  role,
  setupRow,
  TEST_MS,
  table,
  unchangedBy,
  validCall,
} from './support.ts';

const ID = {
  person: newId(),
  motto: newId(),
  salary: newId(),
  born: newId(),
  fixed: newId(),
  boat: newId(),
  vault: newId(),
  archive: newId(),
  limited: newId(),
  full: newId(),
};

function configuration() {
  const { person, boat, vault, archive } = ID;
  const customize = { customize: true };
  return docOf(
    recordType(person, 'x_person', 'Person'),
    field(person, ID.motto, 'x_motto', 'Motto'),
    field(person, ID.salary, 'x_salary', 'Salary'),
    field(person, ID.born, 'x_born', 'Born', 'date'),
    field(person, ID.fixed, 'x_fixed', 'Fixed'),
    recordType(boat, 'x_boat', 'Boat'),
    recordType(vault, 'x_vault', 'Vault'),
    recordType(archive, 'x_archive', 'Old paper'),
    role(ID.limited, 'x_limited', customize, {
      [person]: {
        ...ALL,
        fields: { [ID.salary]: 'hidden', [ID.born]: 'hidden', [ID.fixed]: 'readonly' },
      },
      [boat]: ALL,
      [archive]: { read: { allow: true } },
    }),
    role(ID.full, 'x_full', customize, {
      [person]: ALL,
      [boat]: ALL,
      [vault]: ALL,
      [archive]: ALL,
    }),
  );
}

/** Nothing of it is called like anything of the workspace, so every item is one to create. */
const PLAN = planOf(
  table(
    'people',
    { typeKey: 'x_person' },
    fills('First', newField('x_alias', 'Alias')),
    fills('Second', newField('x_byname', 'Byname')),
  ),
  table('ships', { newType: { key: 'x_ship', label: 'Ship' } }),
);

interface View {
  revision: string;
  items: SetupItem[];
}
/** What an item is tried on: the wish, and the ids it is mapped to. */
type Tries = [what: string, wish: string, mapTo: string][];

/** A project of `who` with its proposal, and a save of the person: `choices` by the wish. */
async function proposed(place: Place, who: Person) {
  const projectId = await projectOf(place, who, PLAN);
  const { items, revision } = await validCall<View>(place, who, 'intake.setup.propose', {
    projectId,
    planVersion: 1,
  });
  expect(items.map(({ choice }) => choice)).toEqual(['create', 'create', 'create']);
  let latest = revision;
  const inputOf = (...choices: { wish: string; choice: string; mapTo?: string }[]) => ({
    projectId,
    expectedRevision: latest,
    choices: choices.map(({ wish, ...rest }) => ({ key: itemOf(items, wish).key, ...rest })),
  });
  return {
    projectId,
    inputOf,
    /** The save of the owner that must work: every item is mapped as asked. */
    async map(...tries: Tries): Promise<void> {
      const view = await validCall<View>(
        place,
        who,
        'intake.setup.save',
        inputOf(...tries.map(([, wish, mapTo]) => ({ wish, choice: 'map', mapTo }))),
      );
      latest = view.revision;
      for (const [what, wish, mapTo] of tries) {
        expect(itemOf(view.items, wish), what).toMatchObject({ choice: 'map', mapTo });
      }
    },
  };
}

export function cases(at: At): void {
  let made: Promise<Place<'limited' | 'full'>> | undefined;
  const workspace = () => {
    made ??= makePlace(at(), {
      doc: configuration(),
      people: { limited: ID.limited, full: ID.full },
    });
    return made;
  };

  /** Each id is refused as one that stands nowhere, and is a good one to `full`. */
  async function refusedAsUnknown(tries: Tries): Promise<void> {
    const place = await workspace();
    const { limited, full } = place.people;
    const mine = await proposed(place, limited);
    await mine.map(['a field', 'x_alias', ID.motto], ['a type', 'x_ship', ID.boat]);
    for (const [what, wish, mapTo] of tries) {
      const save = (id: string) =>
        call(place, limited, 'intake.setup.save', mine.inputOf({ wish, choice: 'map', mapTo: id }));
      const unknown = await save(newId());
      expect(unknown, what).toMatchObject({
        status: 422,
        data: {
          code: 'VALIDATION',
          data: { issues: [{ path: 'choices.0', code: 'not_fitting' }] },
        },
      });
      const answer = await unchangedBy(place, what, () => save(mapTo));
      expect(bytesOf(answer), what).toBe(bytesOf(unknown));
    }
    for (const one of tries) await (await proposed(place, full)).map(one);
  }

  it(
    'TIMPC case 57: an item mapped to the id of a hidden field is refused as one mapped to an unknown id',
    async () => {
      await refusedAsUnknown([['a hidden field of the wished type', 'x_byname', ID.salary]]);
    },
    TEST_MS,
  );

  it(
    'TIMPC case 57: whether a hidden field would hold the values is not said',
    async () => {
      const place = await workspace();
      const { limited } = place.people;
      const mine = await proposed(place, limited);
      await mine.map(['a field', 'x_alias', ID.motto]);
      const answers: string[] = [];
      for (const mapTo of [ID.salary, ID.born, newId()]) {
        const choice = mine.inputOf({ wish: 'x_byname', choice: 'map', mapTo });
        const answer = await call(place, limited, 'intake.setup.save', choice);
        expect(answer).toMatchObject({ status: 422, data: { code: 'VALIDATION' } });
        answers.push(bytesOf(answer));
      }
      expect(new Set(answers).size, answers.join('\n')).toBe(1);
    },
    TEST_MS,
  );

  it(
    'TIMPC case 57: an item mapped to the id of a hidden record type is refused as one mapped to an unknown id',
    async () => {
      await refusedAsUnknown([['a hidden record type', 'x_ship', ID.vault]]);
    },
    TEST_MS,
  );

  it(
    'TIMPC case 57: an item mapped to what the person may only read is refused as one mapped to an unknown id',
    async () => {
      await refusedAsUnknown([
        ['a read-only field', 'x_byname', ID.fixed],
        ['a read-only record type', 'x_ship', ID.archive],
      ]);
    },
    TEST_MS,
  );

  it(
    'TIMPC case 57: with one hidden target among good choices nothing of the save is kept',
    async () => {
      const place = await workspace();
      const { limited } = place.people;
      const mine = await proposed(place, limited);
      await mine.map(['a type', 'x_ship', ID.boat]);
      const was = await setupRow(place, mine.projectId);
      const save = (id: string) =>
        call(
          place,
          limited,
          'intake.setup.save',
          mine.inputOf(
            { wish: 'x_alias', choice: 'map', mapTo: ID.motto },
            { wish: 'x_ship', choice: 'leave' },
            { wish: 'x_byname', choice: 'map', mapTo: id },
          ),
        );
      const unknown = await save(newId());
      expect(unknown).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: 'choices.2', code: 'not_fitting' }] } },
      });
      const answer = await unchangedBy(place, 'a hidden field', () => save(ID.salary));
      expect(bytesOf(answer)).toBe(bytesOf(unknown));
      expect(await setupRow(place, mine.projectId)).toEqual(was);
    },
    TEST_MS,
  );
}
