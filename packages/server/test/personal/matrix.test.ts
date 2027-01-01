// The attack from the next desk (docs/design/part-47.md section 9, rows 1, 2, 11 and 16): every
// procedure of the group `personal` is called by everybody who must not reach the owner's things,
// with the owner's ids: a colleague with the same role, a member of another workspace, a support
// session, a preview, and the owner with the part, the member or everybody switched off. Each case
// ends with the control: the owner is served, so a broken procedure does not pass as a safe one.
//
// The procedures come from the contract, their rows from the folder rows/ (one file a track; this
// file is not edited for one). `personalCaller` itself goes through the same cases, for each part
// and both kinds, by the rows `direct` of rows/tup5.ts.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { errorResponse } from '../../src/middleware/errors.ts';
import type { PersonalCallPart } from '../../src/personal/caller.ts';
import {
  PERSONAL_FIELDS,
  PERSONAL_LAYOUT,
  PERSONAL_OFF_FOR,
  PERSONAL_PAGES,
  PERSONAL_SHARE,
} from '../../src/personal/settings.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { tenantProcedures } from '../isolation/registry.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { mergeRows, personalRowFeatures, personalRows } from './rows/load.ts';
import { direct } from './rows/tup5.ts';
import type { PersonalIds, PersonalRow } from './rows/types.ts';
import {
  ALL_ON,
  createPersonalWorld,
  KINDS,
  PARTS,
  type Person,
  type PersonalWorld,
  PREVIEWS,
  PROBE,
  setPersonal,
  type WireAnswer,
} from './support.ts';

afterEach(() => usePersonalSwitch(null));
afterAll(removeSupportStaff);

const CASE_MS = 120_000;

let w: PersonalWorld;
beforeAll(async () => {
  w = await createPersonalWorld(personalRowFeatures);
}, 240_000);

// ---------- the procedures and their rows ----------

interface PersonalProcedure {
  path: string;
  /** The contract's `feature` and `effect`. */
  feature: string;
  effect: string | undefined;
}

/** Every procedure of the group `personal`, as the contract has it. */
const group: PersonalProcedure[] = tenantProcedures
  .filter(({ path }) => path.startsWith('personal.'))
  .map(({ path, meta }) => ({ path, feature: meta.feature, effect: meta.effect }));

/** What stands between the contract and the rows; empty when each procedure has its one row. */
function mismatches(
  procedures: readonly PersonalProcedure[],
  rows: Readonly<Record<string, Pick<PersonalRow, 'part' | 'kind' | 'differs' | 'sameAnswer'>>>,
): string[] {
  const out: string[] = [];
  for (const { path, feature, effect } of procedures) {
    const row = Object.hasOwn(rows, path) ? rows[path] : undefined;
    if (row === undefined) {
      out.push(`${path}: no rows`);
      continue;
    }
    if (feature !== `personal.${row.part}`) out.push(`${path}: the part is not that of ${feature}`);
    // As the request path: a procedure without `effect` counts as a change.
    if (row.kind !== (effect ?? 'change')) out.push(`${path}: the kind is not the effect`);
    for (const [who, right] of Object.entries(row.differs ?? {})) {
      if (right.why.trim().length < 20) out.push(`${path}: no reason why ${who} differs`);
    }
    if (row.sameAnswer !== undefined) {
      if (row.sameAnswer.trim().length < 20) out.push(`${path}: no reason for the same answer`);
      // Its proof is the state, which a procedure that only reads never changes.
      if (row.kind !== 'change') out.push(`${path}: the same answer and no change to tell by`);
    }
  }
  const known = new Set(procedures.map(({ path }) => path));
  for (const path of Object.keys(rows)) {
    if (!known.has(path)) out.push(`${path}: rows without a procedure`);
  }
  return out;
}

/** What is attacked: a row and the procedure it calls (the probe for a direct row). */
interface Target {
  name: string;
  procedure: string;
  row: PersonalRow;
}
const targets: Target[] = [
  ...Object.entries(direct).map(([name, row]) => ({ name, procedure: PROBE, row })),
  ...Object.entries(personalRows).map(([name, row]) => ({ name, procedure: name, row })),
];

// ---------- one attack ----------

/** A refusal as the contract has it, with nothing beside it. */
const plain = async (code: 'FORBIDDEN' | 'NOT_FOUND'): Promise<WireAnswer> => {
  const res = errorResponse(code);
  return { status: res.status, data: ((await res.json()) as { json: unknown }).json };
};

const call = (t: Target, who: Person, input: unknown, headers?: Readonly<Record<string, string>>) =>
  w.call(who, t.procedure, input, headers);

/** The control: the owner reaches the thing, and a change is one `state` sees. */
async function ownerIsServed(t: Target, ids: PersonalIds): Promise<void> {
  const before = await t.row.state(w);
  const answer = await call(t, w.owner, t.row.input(ids));
  expect(answer.status, `${t.name}: the owner, ${JSON.stringify(answer.data)}`).toBe(200);
  expect(t.row.control(answer, ids), `${t.name}: the control holds for the owner`).toBe(true);
  if (t.row.kind === 'change') {
    expect(await t.row.state(w), `${t.name}: the state sees the owner's change`).not.toEqual(
      before,
    );
  }
}

/**
 * The proof of a row whose answer is the same for everybody (`sameAnswer`), in place of a control
 * that fails for a wrong id: the owner sends one and nothing of theirs changes. That their own call
 * does change it is what `ownerIsServed` shows next.
 */
async function wrongIdChangesNothing(t: Target, ids: PersonalIds, answer: WireAnswer) {
  const before = await t.row.state(w);
  const own = await call(t, w.owner, t.row.wrongId(ids));
  expect(own, `${t.name}: the same answer to everybody`).toEqual(answer);
  expect(await t.row.state(w), `${t.name}: a wrong id of the owner changes nothing`).toEqual(
    before,
  );
}

/** Somebody else sends the owner's ids: they get what a wrong id gets, and change nothing. */
async function attackedBy(t: Target, who: Person, as: 'colleague' | 'otherTenant'): Promise<void> {
  const { row, name } = t;
  const ids = await row.seed(w);
  const before = await row.state(w);
  const got = await call(t, who, row.input(ids));
  const wrong = await call(t, who, row.wrongId(ids));
  const right = row.differs?.[as];
  if (right === undefined) {
    expect(got, `${name}: as a wrong id`).toEqual(wrong);
    if (row.sameAnswer === undefined) {
      expect(row.control(got, ids), `${name}: the owner's thing is not answered`).toBe(false);
    }
  } else {
    expect(right.holds(got, ids), `${name}: ${right.why} ${JSON.stringify(got)}`).toBe(true);
  }
  // Also with an exception: a control that is always true shows nothing of the owner.
  if (row.sameAnswer === undefined) {
    expect(row.control(wrong, ids), `${name}: the control fails for a wrong id`).toBe(false);
  } else {
    // Where a control can tell the two apart, it has to.
    expect(row.control(wrong, ids), `${name}: no control can tell a wrong id`).toBe(true);
  }
  let served = ids;
  if (!(as === 'colleague' && row.differs?.colleague?.changesOwner)) {
    expect(await row.state(w), `${name}: the owner's rows are unchanged`).toEqual(before);
  } else {
    // What the colleague changed is made anew, so that the owner has a thing to be served.
    served = await row.seed(w);
  }
  if (row.sameAnswer !== undefined) await wrongIdChangesNothing(t, served, wrong);
  await ownerIsServed(t, served);
}

/** `who` gets the plain refusal `code`, for the owner's id and for a wrong one; nothing changes. */
async function refused(
  t: Target,
  code: 'FORBIDDEN' | 'NOT_FOUND',
  who: Person,
  headers?: Readonly<Record<string, string>>,
): Promise<PersonalIds> {
  const { row, name } = t;
  const ids = await row.seed(w);
  const before = await row.state(w);
  for (const input of [row.input(ids), row.wrongId(ids)]) {
    expect(await call(t, who, input, headers), name).toEqual(await plain(code));
  }
  expect(await row.state(w), `${name}: the owner's rows are unchanged`).toEqual(before);
  return ids;
}

/** Runs `fn` with a setting of the owner's workspace on `value`, then puts `usual` back. */
async function withSetting(
  key: string,
  value: unknown,
  usual: unknown,
  fn: () => Promise<void>,
): Promise<void> {
  await setPersonal(w.a.db, key, value);
  try {
    await fn();
  } finally {
    await setPersonal(w.a.db, key, usual);
  }
}

const SETTING: Readonly<Record<PersonalCallPart, { key: string; off: unknown; on: unknown }>> = {
  layout: { key: PERSONAL_LAYOUT, off: false, on: true },
  fields: { key: PERSONAL_FIELDS, off: false, on: true },
  pages: { key: PERSONAL_PAGES, off: false, on: true },
  share: { key: PERSONAL_SHARE, off: 'off', on: 'users_and_teams' },
};

/** `off` switches something off while `fn` runs. */
type Off = (fn: () => Promise<void>) => Promise<void>;

/** While it is off the target is refused as if it did not exist; then the owner's thing is there. */
async function refusedWhile(off: Off, t: Target): Promise<void> {
  let ids: PersonalIds | undefined;
  await off(async () => {
    ids = await refused(t, 'NOT_FOUND', w.owner);
  });
  await ownerIsServed(t, ids as PersonalIds);
}

/** `off` switches off `part` and no other. */
async function onlyThisPart(off: Off, part: PersonalCallPart): Promise<void> {
  const mine = targets.filter(({ row }) => row.part === part);
  expect(mine.length).toBeGreaterThanOrEqual(KINDS.length);
  for (const t of mine) await refusedWhile(off, t);
  await off(async () => {
    for (const t of targets) {
      const other = t.procedure === PROBE && t.row.part !== part;
      if (other) await ownerIsServed(t, await t.row.seed(w));
    }
  });
}

// ---------- the seven cases ----------

describe('the attack from the next desk', () => {
  it(
    'matrix other tenant: a member of another workspace gets what a wrong id gets',
    async () => {
      for (const t of targets) await attackedBy(t, w.stranger, 'otherTenant');
    },
    CASE_MS,
  );

  it(
    'matrix colleague: a member with the same role gets what a wrong id gets',
    async () => {
      for (const t of targets) await attackedBy(t, w.colleague, 'colleague');
    },
    CASE_MS,
  );

  it(
    'matrix support session: reads what the member reads',
    async () => {
      for (const t of targets.filter(({ row }) => row.kind === 'read')) {
        const ids = await t.row.seed(w);
        const answer = await call(t, w.support, t.row.input(ids));
        expect(t.row.control(answer, ids), `${t.name} ${JSON.stringify(answer)}`).toBe(true);
        expect(answer, t.name).toEqual(await call(t, w.owner, t.row.input(ids)));
      }
    },
    CASE_MS,
  );

  it(
    'matrix support session: changes nothing',
    async () => {
      for (const t of targets.filter(({ row }) => row.kind === 'change')) {
        await ownerIsServed(t, await refused(t, 'FORBIDDEN', w.support));
      }
    },
    CASE_MS,
  );

  it.each(Object.entries(PREVIEWS))(
    'matrix preview: %s, is refused to read and to change',
    async (_, headers) => {
      for (const t of targets) {
        await ownerIsServed(t, await refused(t, 'FORBIDDEN', w.owner, headers));
      }
    },
    CASE_MS,
  );

  it.each(PARTS)(
    'matrix part off: the workspace switched off %s alone; what is there is kept',
    async (part) => {
      const { key, off, on } = SETTING[part];
      await onlyThisPart((fn) => withSetting(key, off, on, fn), part);
    },
    CASE_MS,
  );

  it.each([
    ['as it is', (id: string) => id],
    ['in capitals', (id: string) => id.toUpperCase()],
  ])(
    'matrix offFor: a member whose id stands there %s is refused every part, nobody else is',
    async (_, written) => {
      const off: Off = (fn) => withSetting(PERSONAL_OFF_FOR, [written(w.owner.userId)], [], fn);
      for (const t of targets) await refusedWhile(off, t);
      await off(async () => {
        for (const t of targets.filter(({ procedure }) => procedure === PROBE)) {
          const answer = await call(t, w.colleague, t.row.input(await t.row.seed(w)));
          expect(answer.status, `${t.name}: the colleague`).toBe(200);
        }
      });
    },
    CASE_MS,
  );

  it.each(PARTS)(
    'matrix stop: staff stopped %s alone for everyone; what is there is kept',
    async (part) => {
      await onlyThisPart(async (fn) => {
        usePersonalSwitch({ ...ALL_ON, [part]: false });
        await fn();
        usePersonalSwitch(ALL_ON);
      }, part);
    },
    CASE_MS,
  );
});

// ---------- nothing is left out, and a row that proves nothing fails ----------

describe('the rows', () => {
  it('matrix coverage: every procedure of the group personal has its rows, of its part and kind', () => {
    expect(mismatches(group, personalRows)).toEqual([]);
    expect(Object.values(direct).map(({ part, kind }) => `${part} ${kind}`)).toEqual(
      PARTS.flatMap((part) => KINDS.map((kind) => `${part} ${kind}`)),
    );
  });

  it('matrix coverage: a procedure without rows, rows without a procedure and rows that say something else are named', () => {
    const procedure = (path: string, feature: string, effect?: string) => ({
      path,
      feature,
      effect,
    });
    const row = (part: PersonalCallPart, kind: 'read' | 'change', why?: string) => ({
      part,
      kind,
      ...(why === undefined ? {} : { differs: { colleague: { why, holds: () => true } } }),
    });
    const procedures = [
      procedure('personal.fields.list', 'personal.fields', 'read'),
      procedure('personal.fields.create', 'personal.fields', 'change'),
      procedure('personal.pages.get', 'personal.pages', 'read'),
      procedure('personal.shared.get', 'personal.share', 'read'),
      procedure('personal.layout.undo', 'personal.layout'),
      procedure('personal.constructor', 'personal.layout', 'read'),
    ];
    const good = {
      'personal.fields.list': row('fields', 'read'),
      'personal.fields.create': row('fields', 'change'),
      'personal.pages.get': row('pages', 'read'),
      'personal.shared.get': row('share', 'read', 'the page was shared with the colleague'),
      'personal.layout.undo': row('layout', 'change'),
      'personal.constructor': row('layout', 'read'),
    };
    expect(mismatches(procedures, good)).toEqual([]);
    const { 'personal.fields.create': _, ...without } = good;
    expect(mismatches(procedures, without)).toEqual(['personal.fields.create: no rows']);
    expect(mismatches(procedures, {})).toHaveLength(procedures.length);
    expect(mismatches(procedures.slice(1), good)).toEqual([
      'personal.fields.list: rows without a procedure',
    ]);
    expect(
      mismatches(procedures, {
        ...good,
        'personal.pages.get': row('share', 'read'),
        'personal.fields.create': row('fields', 'read'),
        'personal.shared.get': row('share', 'read', ' '),
      }),
    ).toEqual([
      'personal.fields.create: the kind is not the effect',
      'personal.pages.get: the part is not that of personal.pages',
      'personal.shared.get: no reason why colleague differs',
    ]);
  });

  it('matrix coverage: a path in two files and a file without rows are mistakes', () => {
    const rows = { 'personal.fields.list': Object.values(direct)[0] as PersonalRow };
    expect(Object.keys(mergeRows({ a: { rows }, b: { rows: {} } }))).toEqual(Object.keys(rows));
    expect(() => mergeRows({ a: { rows }, b: { rows } })).toThrow('has rows in two files (b)');
    expect(() => mergeRows({ a: {} })).toThrow('a exports no rows');
  });

  it(
    'matrix coverage: a row that proves nothing fails: a control that is always true or never, a state that sees nothing, a colleague who is served',
    async () => {
      const honest = direct['personalCaller change pages'] as PersonalRow;
      const attack = (spoiled: Partial<PersonalRow>) =>
        attackedBy(
          { name: 'spoiled', procedure: PROBE, row: { ...honest, ...spoiled } },
          w.colleague,
          'colleague',
        );
      await attack({});
      await expect(attack({ control: () => true })).rejects.toThrow('is not answered');
      await expect(
        attack({
          control: () => true,
          differs: { colleague: { why: 'an invented exception', holds: () => true } },
        }),
      ).rejects.toThrow('the control fails for a wrong id');
      await expect(attack({ control: () => false })).rejects.toThrow('holds for the owner');
      await expect(attack({ state: async () => 'the same' })).rejects.toThrow('the state sees');
      // The colleague's own row stands for the owner's: they are served, and it changes.
      const seed = async (world: PersonalWorld) => {
        await honest.seed({ ...world, owner: world.colleague });
        return { userId: world.colleague.userId, tenantId: world.colleague.tenantId };
      };
      await expect(attack({ seed })).rejects.toThrow('is not answered');
      const state = (world: PersonalWorld) => honest.state({ ...world, owner: world.colleague });
      await expect(attack({ seed, state, control: () => false })).rejects.toThrow(
        "the owner's rows are unchanged",
      );
    },
    CASE_MS,
  );

  it(
    'matrix coverage: the same answer to everybody needs a reason and a state that tells: one that is short, on a reading, or whose state does not change is named',
    async () => {
      const why = 'it answers everybody the same, whatever was there';
      const [change, read] = ['personalCaller change pages', 'personalCaller read pages'].map(
        (name) => direct[name] as PersonalRow,
      ) as [PersonalRow, PersonalRow];
      const path = 'personal.pages.x';
      const named = (row: PersonalRow, sameAnswer: string) =>
        mismatches([{ path, feature: 'personal.pages', effect: row.kind }], {
          [path]: { ...row, sameAnswer },
        });
      expect(named(change, why)).toEqual([]);
      expect(named(change, ' too short          ')).toEqual([
        `${path}: no reason for the same answer`,
      ]);
      expect(named(read, why)).toEqual([`${path}: the same answer and no change to tell by`]);

      // The reset, spoiled in one way after the other.
      const [reset, undo] = ['personal.layout.reset', 'personal.layout.undo'].map((procedure) => ({
        name: 'spoiled',
        procedure,
        row: personalRows[procedure] as PersonalRow,
      })) as [Target, Target];
      const attack = ({ row, ...t }: Target, spoiled: Partial<PersonalRow>) =>
        attackedBy({ ...t, row: { ...row, ...spoiled } }, w.colleague, 'colleague');
      await attack(reset, {});
      const { sameAnswer: _, ...without } = reset.row;
      await expect(
        attackedBy({ ...reset, row: without }, w.colleague, 'colleague'),
      ).rejects.toThrow('is not answered');
      await expect(attack(reset, { state: async () => 'the same' })).rejects.toThrow(
        'the state sees',
      );
      // It deletes nothing, and is answered as ever.
      await expect(attack(reset, { input: reset.row.wrongId })).rejects.toThrow('the state sees');
      // A wrong id that takes the owner's thing.
      await expect(attack(reset, { wrongId: reset.row.input })).rejects.toThrow(
        'a wrong id of the owner',
      );
      // A row whose control can tell needs no such member, and may not have it.
      await expect(attack(undo, { sameAnswer: why })).rejects.toThrow('no control can tell');
    },
    CASE_MS,
  );

  it(
    'matrix coverage: what a colleague may change is made again before the owner is served',
    async () => {
      const honest = personalRows['personal.layout.reset'] as PersonalRow;
      let seeds = 0;
      // As the reset by an admin: whoever sends it, the owner's things are gone.
      const seed = async (world: PersonalWorld) => {
        seeds += 1;
        return honest.seed(world);
      };
      const row: PersonalRow = {
        ...honest,
        seed,
        differs: {
          colleague: {
            why: 'a colleague with the right may set it back',
            changesOwner: true,
            holds: ({ status }) => status === 200,
          },
        },
      };
      const target = { name: 'by an admin', procedure: 'personal.layout.reset', row };
      const { call } = w;
      // The colleague's call reaches the owner's things, as that of an admin will.
      w.call = (who, ...rest) => call(who === w.colleague ? w.owner : who, ...rest);
      try {
        await attackedBy(target, w.colleague, 'colleague');
      } finally {
        w.call = call;
      }
      expect(seeds).toBe(2);
    },
    CASE_MS,
  );
});
