// The laws of the merge functions (T04S14, design part 4, 3.2), on generated cases of every kind:
// L1 a patch gives back the body it came from, L2 no difference is no patch, L3 patches on
// different units commute, L4 a rebased patch keeps every unit the tenant changed, L5 applying a
// patch of the right shape never throws, whatever the base. With KF9_FULL=1 2000 cases for each
// kind, otherwise 200 (in `pnpm verify`). A fixed seed: a failure names its kind and case.
import { afterAll, describe, expect, it } from 'vitest';
import {
  applyPatch,
  diffBody,
  isObjectPatch,
  type MergeUnit,
  OBJECT_KINDS,
  type ObjectBody,
  type ObjectKind,
  type ObjectPatch,
  parseConfigDoc,
  rebasePatch,
} from '../src/index.ts';
import {
  atPointer,
  canon,
  deepFreeze,
  edit,
  focusOf,
  footprint,
  genBody,
  hashOf,
  independent,
  indexTree,
  oddBases,
  Rng,
  randomPatch,
  rowsOf,
  sayable,
  TABLE_ROWS,
  tenantValueHolds,
  unitNames,
  wholeMembers,
} from './gen.ts';

type Obj = Record<string, unknown>;
const FULL = process.env.KF9_FULL === '1';
const CASES = FULL ? 2000 : 200;
const SEED = 0x0f9a_2026;
const LAWS = ['L1', 'L2', 'L3', 'L4', 'L5'] as const;
/**
 * The statuses an upgrade must reach for each kind; only nodes, options, rules and workflow steps
 * can be gone.
 * `both: v` is a node whose `v` the template changed while the tenant changed its settings.
 */
const STATUSES: Record<ObjectKind, string[]> = {
  record_type: ['tenant', 'both'],
  field: ['tenant', 'both', 'gone'],
  nav_item: ['tenant', 'both'],
  page: ['tenant', 'both', 'gone', 'both: v'],
  role: ['tenant', 'both', 'gone'],
  theme: ['tenant', 'both'],
  workflow: ['tenant', 'both', 'gone'],
  view: ['tenant', 'both'],
  data_source: ['tenant', 'both'],
};

const body = (b: Obj) => b as unknown as ObjectBody;
const ran: Record<string, Record<(typeof LAWS)[number], number>> = {};
const passed = new Set<ObjectKind>();

/** The format accepts the body: the generator writes only what a tenant could store. */
function valid(kind: ObjectKind, b: Obj): void {
  parseConfigDoc({
    schemaVersion: 2,
    objects: [{ id: '0190f914-0000-7000-8000-000000000001', kind, key: 'k', rev: 1, body: b }],
  });
}

function check(ok: boolean, what: string, detail: () => unknown): void {
  if (!ok) throw new Error(`${what}\n${JSON.stringify(detail(), null, 1).slice(0, 4000)}`);
}

function runKind(kind: ObjectKind): { rows: Set<string>; statuses: Set<string> } {
  const rng = new Rng(SEED ^ hashOf(kind));
  const count = { L1: 0, L2: 0, L3: 0, L4: 0, L5: 0 };
  ran[kind] = count;
  const rows = new Set<string>();
  const statuses = new Set<string>();
  const enough = () => LAWS.every((law) => count[law] >= CASES);
  for (let i = 0; !enough() && i < CASES * 6; i++) {
    const where = `${kind} case ${i}`;
    const base = deepFreeze(genBody(kind, rng));
    const mine = deepFreeze(edit(kind, base, rng));
    if (i < 100) {
      valid(kind, base);
      valid(kind, mine);
    }
    // L2
    check(diffBody(kind, body(base), body(base)) === null, `L2 ${where}`, () => base);
    count.L2 += 1;
    // L1
    const patch = diffBody(kind, body(base), body(mine));
    if (patch) deepFreeze(patch);
    check(patch === null || isObjectPatch(kind, patch), `shape of a diff ${where}`, () => patch);
    const applied = applyPatch(kind, body(base), patch);
    check(
      canon(applied.body) === canon(mine) && applied.skipped.length === 0,
      `L1 ${where}`,
      () => ({ base, mine, patch, applied }),
    );
    // Only a difference the units cannot say is written as a member whole.
    check(
      !sayable(kind, base, mine) || wholeMembers(kind, base, patch).length === 0,
      `L1 a member whole where units can say it ${where}`,
      () => ({ base, mine, patch }),
    );
    count.L1 += 1;
    for (const row of rowsOf(kind, base, patch)) rows.add(row);
    // L3: a second edit of the same base; the pair counts when the patches share no unit.
    if (count.L3 < CASES) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const one =
          attempt === 0 ? patch : diffBody(kind, body(base), body(edit(kind, base, rng, 2)));
        const two = diffBody(kind, body(base), body(edit(kind, base, rng, 2)));
        if (!one || !two || !independent(footprint(base, one), footprint(base, two))) continue;
        deepFreeze(one);
        deepFreeze(two);
        const ab = applyPatch(kind, applyPatch(kind, body(base), one).body, two).body;
        const ba = applyPatch(kind, applyPatch(kind, body(base), two).body, one).body;
        check(canon(ab) === canon(ba), `L3 ${where}`, () => ({ base, one, two, ab, ba }));
        count.L3 += 1;
        break;
      }
    }
    // L4: the template's change is a second, independent edit that leans on what the tenant
    // touched; it may also remove a workflow step the tenant changed (`conflicts`: status `gone`).
    if (patch && count.L4 < CASES) {
      const template = deepFreeze(edit(kind, base, rng, 3, { ...focusOf(patch), conflicts: true }));
      if (i < 100) valid(kind, template);
      const rebased = rebasePatch(kind, body(base), body(template), patch);
      const merged = applyPatch(kind, body(template), rebased.patch);
      const detail = () => ({ base, mine, template, patch, rebased, merged });
      check(
        rebased.patch === null || isObjectPatch(kind, rebased.patch),
        `L4 shape ${where}`,
        detail,
      );
      check(merged.skipped.length === 0, `L4 skipped ${where}`, detail);
      const named = new Set(rebased.units.map((u) => u.unit));
      for (const name of unitNames(patch)) {
        const settings = name.replace(/^(node:[^/]+\/settings)\/.*$/, '$1');
        check(named.has(name) || named.has(settings), `L4 unit ${name} missing ${where}`, detail);
      }
      for (const unit of rebased.units) {
        statuses.add(unit.status);
        check(unit.take === 'tenant', `L4 take ${where}`, detail);
        const why = tenantValueHolds(unit, mine, merged.body as unknown as Obj);
        check(why === null, `L4 ${why} ${where}`, detail);
      }
      // A node whose `v` the template changed keeps the tenant's settings whole, at the `v` they
      // were written for (the base's, unless the tenant changed `v` too).
      if (kind === 'page') {
        const [was, theirs, now, ours] = [base, template, merged.body as unknown as Obj, mine].map(
          (b) => indexTree(b.root),
        );
        for (const name of unitNames(patch)) {
          const m = /^node:([^/]+)\/settings(\/|$)/.exec(name);
          const id = m?.[1] as string;
          const [a, b] = [was?.get(id)?.node, theirs?.get(id)?.node];
          if (!m || !a || !b || a.v === b.v) continue;
          check(named.has(`node:${id}/settings`), `L4 v rule unit ${where}`, detail);
          statuses.add('both: v');
          const [kept, wanted] = [now?.get(id)?.node, ours?.get(id)?.node];
          check(
            !!kept && canon([kept.v, kept.settings]) === canon([wanted?.v, wanted?.settings]),
            `L4 v rule ${where}`,
            detail,
          );
        }
      }
      check(
        !sayable(kind, template, merged.body as unknown as Obj) ||
          wholeMembers(kind, template, rebased.patch).length === 0,
        `L4 a member whole where units can say it ${where}`,
        detail,
      );
      count.L4 += 1;
      // Choices: give some changes up and drop some gone units; the result still applies.
      const choices: Record<string, 'template' | 'drop'> = {};
      for (const unit of rebased.units) {
        if (rng.chance(0.4)) choices[unit.unit] = unit.status === 'gone' ? 'drop' : 'template';
      }
      const chosen = rebasePatch(kind, body(base), body(template), patch, choices);
      const given = applyPatch(kind, body(template), chosen.patch);
      check(given.skipped.length === 0, `choices skipped ${where}`, () => ({
        choices,
        chosen,
        given,
      }));
      // A path given up has the template's value.
      for (const unit of chosen.units as MergeUnit[]) {
        if (unit.take !== 'template' || !unit.unit.startsWith('/')) continue;
        check(
          canon(atPointer(template, unit.unit)) === canon(atPointer(given.body, unit.unit)),
          `choice template ${unit.unit} ${where}`,
          () => ({ choices, chosen, given }),
        );
      }
    }
    // L5: patches of the right shape on bodies they were not written for, and on no body at all.
    if (count.L5 < CASES) {
      const other = deepFreeze(genBody(kind, rng));
      const random = deepFreeze(randomPatch(kind, rng, base));
      check(isObjectPatch(kind, random), `L5 shape ${where}`, () => random);
      const patches: (ObjectPatch | null)[] = [patch, random];
      for (const p of patches) {
        for (const b of [base, mine, other, ...oddBases(kind, rng, random).map(deepFreeze)]) {
          try {
            applyPatch(kind, b as ObjectBody, p);
          } catch (error) {
            check(false, `L5 ${where}: ${String(error)}`, () => ({ b, p }));
          }
        }
      }
      count.L5 += 1;
    }
  }
  return { rows, statuses };
}

describe(`merge laws on generated cases (${CASES} for each kind)`, () => {
  for (const kind of OBJECT_KINDS) {
    it(`${kind}: L1 to L5 hold, every row of the unit table and every status is reached`, () => {
      const { rows, statuses } = runKind(kind);
      expect(TABLE_ROWS[kind].filter((row) => !rows.has(row))).toEqual([]);
      expect(STATUSES[kind].filter((s) => !statuses.has(s))).toEqual([]);
      for (const law of LAWS)
        expect(ran[kind]?.[law], `${kind} ${law}`).toBeGreaterThanOrEqual(CASES);
      passed.add(kind);
    }, 120_000);
  }

  it('ran every law for every kind as often as the mode asks', () => {
    const done = OBJECT_KINDS.filter((k) => LAWS.every((law) => (ran[k]?.[law] ?? 0) >= CASES));
    expect(done).toEqual([...OBJECT_KINDS]);
  });

  afterAll(() => {
    if (passed.size === OBJECT_KINDS.length) {
      // Written to stdout itself: the runner shows it whatever its reporter does with console output.
      process.stdout.write(`KF9a: ${passed.size} kinds, ${CASES} cases each, laws L1 to L5 hold\n`);
    }
  });
});
