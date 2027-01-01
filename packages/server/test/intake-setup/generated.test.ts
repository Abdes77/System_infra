// KIMP40 (autobuild/SPEC.md, KPIs of this track): 200 generated set-ups. The checks read the
// configuration before and after with functions of their own, not with those of `src/intake-setup`:
// a rule that is wrong there would else be wrong here too. No database.

import { isDeepStrictEqual } from 'node:util';
import type { ConfigDoc, ConfigIssue, DraftOp, FieldBody, LiveObject, RoleBody } from '@erp/config';
import { describe, expect, it } from 'vitest';
import { canon, deepFreeze, Rng } from '../../../config/test/gen.ts';
import { proposeSetup, reviseSetup } from '../../src/intake-setup/match.ts';
import { setupOps } from '../../src/intake-setup/ops.ts';
import type { SetupItem, SetupOps, Wishes, WishField } from '../../src/intake-setup/types.ts';
import { hintsOf, LONG, NEW_IDS, type SetupCase, setupCase } from './gen.ts';
import { applyBatches, CRM, ids, liveOf, SMALL, unsound } from './support.ts';

const SEEDS = 200;
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const seeds = range(SEEDS).map((i) => i + 1);

// ---------- reading a configuration ----------

type Of<K extends LiveObject['kind']> = Extract<LiveObject, { kind: K }>;
const ofKind = <K extends LiveObject['kind']>(live: readonly LiveObject[], kind: K): Of<K>[] =>
  live.filter((o): o is Of<K> => o.kind === kind);
const byId = (live: readonly LiveObject[]): Map<string, LiveObject> =>
  new Map(live.map((o) => [o.id, o]));

/** What a function gave for a text, kept: some names have 10,000 characters and come often. */
function keep(of: (text: string) => string): (text: string) => string {
  const had = new Map<string, string>();
  return (text) => {
    let gives = had.get(text);
    if (gives === undefined) {
      gives = of(text);
      had.set(text, gives);
    }
    return gives;
  };
}

/** The words of a name: letters of every script and digits, without case and Latin accents. */
const sameName = keep((text) => {
  const words: string[] = [];
  let word = '';
  let latin = false;
  for (const c of text.normalize('NFKD').toLowerCase().normalize('NFKD')) {
    if (/\p{Variation_Selector}/u.test(c)) continue;
    if (/\p{M}/u.test(c)) {
      if (!latin && word !== '') word += c;
    } else if (/[\p{L}\p{N}]/u.test(c)) {
      word += c;
      latin = /\p{Script=Latin}/u.test(c);
    } else {
      if (word !== '') words.push(word);
      word = '';
      latin = false;
    }
  }
  if (word !== '') words.push(word);
  return words.length > 0 ? words.join(' ') : `signs ${tidy(text)}`;
});

/** An option label as two are compared: signs count, case and blanks do not. */
const tidy = keep((text) => {
  const seen = [...text].map((c) => (/[\p{Cc}\p{Cs}\p{Bidi_Control}\s\uFEFF]/u.test(c) ? ' ' : c));
  return seen.join('').split(' ').filter(Boolean).join(' ').toLowerCase().normalize('NFC');
});

/** The types whose fields hold every value of a type. */
const HOLDS: Readonly<Record<string, readonly string[]>> = {
  email: ['email', 'text'],
  phone: ['phone', 'text'],
  text: ['text', 'longText'],
  url: ['url', 'longText'],
};

// ---------- the checks: each gives what is wrong ----------

const ALLOW_ALL = canon(
  Object.fromEntries(['read', 'create', 'update', 'delete'].map((a) => [a, { allow: true }])),
);

/** Rule 2: a role changes only by the allow-all rule of the new types, and only with `customize`. */
function roleFaults(before: readonly LiveObject[], after: readonly LiveObject[]): string[] {
  const old = byId(before);
  const made = ofKind(after, 'record_type').filter((t) => !old.has(t.id));
  const faults: string[] = [];
  for (const role of ofKind(after, 'role')) {
    const was = old.get(role.id);
    const rules: RoleBody['rules'] = { ...role.body.rules };
    for (const { id } of made) {
      const wanted = role.body.grants.customize === true ? ALLOW_ALL : 'undefined';
      if (canon(rules[id]) !== wanted) faults.push(`role ${role.key}: rule of the new type ${id}`);
      delete rules[id];
    }
    if (canon({ ...role.body, rules }) !== canon(was?.body))
      faults.push(`role ${role.key} changed`);
  }
  return faults;
}

/** Rules 1 and 2: the size of a batch, and one update per object. */
function batchFaults(batches: readonly DraftOp[][]): string[] {
  const faults = batches
    .filter((b) => b.length < 1 || b.length > 200)
    .map((b) => `a batch of ${b.length}`);
  const updated = batches.flat().flatMap((op) => (op.op === 'update' ? [op.id] : []));
  if (new Set(updated).size < updated.length) faults.push('two updates of one object');
  if (batches.flat().some((op) => op.op !== 'add' && op.op !== 'update')) faults.push('a removal');
  return faults;
}

/**
 * Rule 3: the created fields that stand beside one of the same record type and name that would have
 * fitted. Not when some source has wishes in both: it needs two fields, whoever creates the first.
 * `asked`: the fields a person set to `create`.
 */
function doubledFields(
  w: Wishes,
  items: readonly SetupItem[],
  before: readonly LiveObject[],
  after: readonly LiveObject[],
  asked: ReadonlySet<string> = new Set(),
): string[] {
  const old = byId(before);
  const now = byId(after);
  const places = new Map<string, Of<'field'>[]>();
  for (const f of ofKind(after, 'field')) {
    for (const name of new Set(Object.values(f.body.name).map(sameName))) {
      const at = `${f.body.typeId} ${name}`;
      places.set(at, [...(places.get(at) ?? []), f]);
    }
  }
  const own = items.filter((i) => i.kind === 'field');
  /** By field: the owners, as the wishes name them, that use it. */
  const users = new Map<string, Set<string>>();
  for (const [i, item] of own.entries()) {
    const id = item.choice === 'create' ? item.objectId : item.mapTo;
    if (item.choice === 'leave' || id === undefined) continue;
    users.set(id, (users.get(id) ?? new Set()).add(canon(w.fields[i]?.owner)));
  }
  return own.flatMap((item, i) => {
    const made = now.get(item.objectId);
    if (item.choice !== 'create' || made?.kind !== 'field' || old.has(made.id)) return [];
    if (asked.has(made.id)) return [];
    const wished = (w.fields[i]?.options ?? []).map((o) => o.label);
    const mine = [...(users.get(made.id) ?? [])];
    const beside = places.get(`${made.body.typeId} ${sameName(made.body.name.en ?? '')}`) ?? [];
    return beside
      .filter((f) => f.id !== made.id && !asked.has(f.id) && wouldFit(made.body, wished, f.body))
      .filter((f) => !mine.some((source) => users.get(f.id)?.has(source)))
      .map((f) => `field ${made.key} (${made.body.type}) beside ${f.key} (${f.body.type})`);
  });
}

function wouldFit(made: FieldBody, wished: readonly string[], field: FieldBody): boolean {
  if (field.computed || field.autoNumber) return false;
  if (!(HOLDS[made.type] ?? [made.type]).includes(field.type)) return false;
  if (made.targetTypeId !== field.targetTypeId) return false;
  if (!made.options) return true;
  const have = field.options ?? [];
  const labels = new Set(have.flatMap((o) => Object.values(o.label)).map(tidy));
  const missing = new Set(wished.map(tidy).filter((l) => !labels.has(l)));
  // The table of such a field refuses a record with an option the template did not give it.
  if (field.column !== undefined) return missing.size === 0;
  return have.length + missing.size <= 200;
}

/** Rule 3: the labels more than one option of a field has. */
function doubledLabels(field: LiveObject | undefined): string[] {
  if (field?.kind !== 'field') return [];
  const seen = new Map<string, string>();
  const twice = new Set<string>();
  for (const o of field.body.options ?? []) {
    for (const label of new Set(Object.values(o.label).map(tidy))) {
      if (seen.has(label)) twice.add(label);
      seen.set(label, o.id);
    }
  }
  return [...twice];
}

function doubledNames(before: readonly LiveObject[], after: readonly LiveObject[]): string[] {
  const old = byId(before);
  const faults: string[] = [];
  for (const f of ofKind(after, 'field')) {
    if ((f.body.options?.length ?? 0) > 200) faults.push(`field ${f.key}: over 200 options`);
    const had = new Set(doubledLabels(old.get(f.id)));
    for (const label of doubledLabels(f)) {
      if (!had.has(label)) faults.push(`field ${f.key}: option "${label.slice(0, 40)}" twice`);
    }
  }
  const keys = after.map((o) => `${o.kind} ${o.kind === 'field' ? o.body.typeId : ''} ${o.key}`);
  if (new Set(keys).size < keys.length) faults.push('a key twice');
  return faults;
}

/**
 * Rule 4: what was there is there and equal; only what a set-up may add is more: nothing to the options
 * of a field in a column of a table.
 */
function lostThings(
  w: Wishes,
  before: readonly LiveObject[],
  after: readonly LiveObject[],
): string[] {
  const now = byId(after);
  return before.flatMap((o) => {
    const is = now.get(o.id);
    if (is === undefined || is.key !== o.key || is.kind !== o.kind) return [`${o.key} is gone`];
    if (isDeepStrictEqual(is.body, o.body)) return [];
    const was: Record<string, unknown> = { ...o.body };
    const body: Record<string, unknown> = { ...is.body };
    if (o.kind === 'field' && is.kind === 'field') {
      const had = new Set(o.body.options?.map((x) => x.id));
      if (o.body.column === undefined) {
        body.options = is.body.options?.filter((x) => had.has(x.id));
      }
    } else if (o.kind === 'record_type' && was.labelFieldId === undefined) {
      const label = now.get(String(body.labelFieldId));
      if (label?.kind === 'field' && label.body.typeId === o.id) delete body.labelFieldId;
    } else if (o.kind === 'role' && is.kind === 'role') {
      // What came instead is judged by `roleFaults`.
      const rules = Object.entries(is.body.rules).filter(([id]) => Object.hasOwn(o.body.rules, id));
      body.rules = Object.fromEntries(rules);
    } else if (o.kind === 'theme') {
      if (w.look?.appName !== undefined) body.appName = was.appName;
      if (w.look?.logoFileId !== undefined) body.logoFileId = was.logoFileId;
    }
    return canon(body) === canon(was) ? [] : [`${o.kind} ${o.key} lost something`];
  });
}

/** Rule 9: an id of an option that its field does not have. */
function unknownOptions(items: readonly SetupItem[], out: SetupOps, after: readonly LiveObject[]) {
  const now = byId(after);
  const refused = new Set(out.problems.map((p) => p.key));
  return items.flatMap((item) => {
    if (item.choice === 'leave' || refused.has(item.key)) return [];
    const of = item.kind === 'field' && item.choice === 'map' ? item.mapTo : item.objectId;
    const field = now.get(of ?? '');
    const has = new Set(field?.kind === 'field' ? field.body.options?.map((o) => o.id) : []);
    const lost = Object.values(item.optionIds ?? {}).filter((id) => !has.has(id));
    return lost.length === 0 ? [] : [`${item.key}: ${lost.length} option ids its field lacks`];
  });
}

/**
 * What the draft checks say for a reason that is not the set-up's:
 * - a choice without options, which the generator puts into the workspace, was refused before;
 * - a formula over the records of another type (`SUM(quote_line.amount)`) has two ways to them when that
 *   type gets a second reference. The builder's own editor lets a person add it too, and publishing
 *   refuses it there as well: `setupOps` judges no formula (TIMPCBS04, "Known limit").
 */
function expectedIssue(
  { path, code }: ConfigIssue,
  before: readonly LiveObject[],
  after: readonly LiveObject[],
): boolean {
  const field = byId(after).get(path.replace('objects.', ''));
  const old = byId(before);
  const was = old.get(field?.id ?? '');
  if (field?.kind !== 'field' || was?.kind !== 'field') return false;
  if (code === 'invalid_options') {
    return was.body.options?.length === 0 && field.body.options?.length === 0;
  }
  const formula = field.body.computed?.formula;
  if (code !== 'invalid_formula' || formula === undefined) return false;
  return ofKind(after, 'record_type').some((type) => {
    const refs = ofKind(after, 'field').filter(
      (f) => f.body.typeId === type.id && f.body.targetTypeId === field.body.typeId,
    );
    return formula.includes(`${type.key}.`) && refs.length > 1;
  });
}

/** Rule 5: the wishes that go into another field, or whose options go into others, the second time. */
function moved(items: readonly SetupItem[], again: readonly SetupItem[]): string[] {
  const later = new Map(again.map((i) => [i.key, i]));
  return items.flatMap((item) => {
    if (item.kind === 'options' || item.choice === 'leave') return [];
    const now = later.get(item.key);
    const same =
      now?.mapTo === (item.choice === 'create' ? item.objectId : item.mapTo) &&
      isDeepStrictEqual(now?.optionIds, item.optionIds);
    return same ? [] : [`${item.key} goes elsewhere`];
  });
}

/** Whether two workspaces are equal but for the numbers of their revisions. */
const equal = (a: ConfigDoc, b: ConfigDoc): boolean =>
  isDeepStrictEqual(
    a.objects.map(({ rev: _, ...o }) => o),
    b.objects.map(({ rev: _, ...o }) => o),
  );

// ---------- a set-up ----------

interface First extends SetupCase {
  live: LiveObject[];
  items: SetupItem[];
  out: SetupOps;
}
const kept = new Map<number, First>();

/** The set-up of a seed with what is proposed for it. */
function first(seed: number): First {
  let made = kept.get(seed);
  if (made === undefined) {
    const { layer, doc, wishes } = setupCase(seed);
    const live = deepFreeze(liveOf(layer, doc));
    deepFreeze([doc, wishes]);
    const items = deepFreeze(proposeSetup(wishes, live, hintsOf(layer), ids(NEW_IDS)));
    const out = deepFreeze(setupOps(items, wishes, live));
    made = { layer, doc, wishes, live, items, out };
    kept.set(seed, made);
  }
  return made;
}

function publish({ layer, doc, live, wishes: w }: First, { batches }: SetupOps) {
  const after = applyBatches(layer, doc, batches);
  const now = liveOf(layer, after);
  const issues = unsound(layer, doc, after).filter((i) => !expectedIssue(i, live, now));
  const faults = [
    ...issues.map((i) => `unsound: ${JSON.stringify(i)}`),
    ...batchFaults(batches),
    ...lostThings(w, live, now),
  ];
  return { batches, after, now, faults, roles: roleFaults(live, now) };
}

const reading = { seeds: 0, roles: 0, doubled: 0, again: 0 };

function faultsOf(seed: number): string[] {
  const one = first(seed);
  const { layer, doc, live, wishes: w, items, out } = one;
  const hints = hintsOf(layer);
  const rng = new Rng(seed + 7919);
  const faults: string[] = [];
  const note = (where: string, list: readonly string[]) =>
    faults.push(...list.map((text) => `${where}: ${text}`));

  // 1 to 4: what is proposed, as it is.
  const end = publish(one, out);
  const { after, now } = end;
  /** Different items often give the same operations. */
  const published = [end];
  const publishOnce = (result: SetupOps) => {
    const had = published.find((p) => isDeepStrictEqual(p.batches, result.batches));
    if (had !== undefined) return had;
    published.push(publish(one, result));
    return published.at(-1) as typeof end;
  };
  const doubled = doubledFields(w, items, live, now);
  note('first run', [...end.faults, ...end.roles, ...doubled, ...doubledNames(live, now)]);
  note('first run', unknownOptions(items, out, now));
  note(
    'first run',
    out.problems.map((p) => `${p.key}: ${p.code}`),
  );

  // 5: a second run finds everything.
  const newId = ids(2 * NEW_IDS);
  const again = proposeSetup(w, now, hints, newId);
  const more = setupOps(again, w, now);
  const second = more.batches.flat();
  note(
    'second run',
    second.map((op) => `gives an operation ${op.op}`),
  );
  note(
    'second run',
    again.filter((i) => i.choice === 'create').map((i) => `${i.key} is new`),
  );
  note('second run', moved(items, again));
  reading.seeds++;
  reading.roles += end.roles.length;
  reading.doubled += doubled.length;
  reading.again += second.length;

  // 6: cut after every batch, and at one place inside.
  const ops = out.batches.flat();
  /** Whether the same items give what is missing. */
  const completes = (draft: ConfigDoc): boolean => {
    const left = setupOps(items, w, liveOf(layer, draft));
    return equal(applyBatches(layer, draft, left.batches), after);
  };
  let draft = doc;
  // After the last one nothing is missing: the next line.
  for (const [n, batch] of out.batches.slice(0, -1).entries()) {
    draft = applyBatches(layer, draft, [batch]);
    if (!completes(draft)) note('cut', [`other result after batch ${n + 1}`]);
  }
  if (setupOps(items, w, now).batches.length > 0) note('cut', ['the whole result is not enough']);
  if (ops.length > 1) {
    const place = 1 + rng.int(ops.length - 1);
    const cut: DraftOp[][] = [];
    for (let i = 0; i < place; i += 200) cut.push(ops.slice(i, Math.min(place, i + 200)));
    if (!completes(applyBatches(layer, doc, cut))) {
      note('cut', [`other result after operation ${place}`]);
    }
  }

  // 7: the person does not see some of the fields.
  const hidden = new Set(ofKind(live, 'field').flatMap((f) => (rng.chance(0.25) ? [f.id] : [])));
  const seen = live.filter((o) => !hidden.has(o.id));
  const half = proposeSetup(w, seen, hints, ids(NEW_IDS));
  const blind = publishOnce(setupOps(half, w, live));
  note('hidden fields', [...blind.faults, ...blind.roles]);

  // 8: equal input gives an equal result.
  const twin = setupCase(seed);
  if (!isDeepStrictEqual(twin, { layer, doc, wishes: w })) note('same seed', ['another set-up']);
  const items2 = proposeSetup(twin.wishes, live, hints, ids(NEW_IDS));
  if (!isDeepStrictEqual(items2, items)) note('same seed', ['other items']);
  const out2 = setupOps(items2, twin.wishes, live);
  if (!isDeepStrictEqual(out2, out)) note('same seed', ['other operations']);

  // 9: a person's choices, matched again and as they are.
  const { changed, chosen } = choose(rng, items, live);
  const revised = reviseSetup(changed, w, live, hints, newId, chosen);
  const asked = new Set(
    revised.flatMap((i) => (chosen.has(i.key) && i.choice === 'create' ? [i.objectId] : [])),
  );
  for (const [where, list] of [
    ['choices', revised],
    ['choices as they are', changed],
  ] as const) {
    const result = setupOps(list, w, live);
    const got = publishOnce(result);
    note(where, [...got.faults, ...got.roles]);
    if (list === changed) continue;
    note(where, doubledFields(w, list, live, got.now, asked));
    note(where, doubledNames(live, got.now));
    note(where, unknownOptions(list, result, got.now));
  }
  return faults.map((text) => `seed ${seed}, ${text}`);
}

/** What a person may do with the items, sense or not. */
function choose(rng: Rng, items: readonly SetupItem[], live: readonly LiveObject[]) {
  const chosen = new Set<string>();
  const types = ofKind(live, 'record_type').map((o) => o.id);
  const all = [...live.map((o) => o.id), ...items.map((i) => i.objectId), 'nothing'];
  const fields = [...ofKind(live, 'field').map((o) => o.id), ...items.map((i) => i.objectId)];
  const share = rng.pick([0.05, 0.2, 0.6]);
  const changed = items.map((item): SetupItem => {
    if (!rng.chance(share)) return item;
    chosen.add(item.key);
    const { order, mapTo, ...rest } = item;
    const place = rng.pick([{}, { order: 'last' }, { order: 'first' }] as const);
    switch (rng.int(7)) {
      case 0:
        // As an app may send it: with what the item had.
        return { ...(rng.chance(0.5) ? item : rest), choice: 'leave' };
      case 1:
        return { ...rest, choice: 'create' };
      case 2:
        return { ...rest, choice: 'map', mapTo: rng.pick(all), ...place };
      case 3:
        return {
          ...rest,
          choice: 'map',
          mapTo: rng.pick(item.kind === 'type' ? types : fields),
          ...place,
        };
      case 4:
        return { ...item, label: rng.pick([...items.map((i) => i.label), '\u0000', '= 1']) };
      case 5:
        return { ...item, order: 'first' };
      default:
        return { ...rest, ...(mapTo === undefined ? {} : { mapTo }) };
    }
  });
  return { changed, chosen };
}

// The limits are only for a machine that is busy with other suites.
describe('KIMP40', { timeout: 60_000 }, () => {
  for (const n of range(SEEDS / 10)) {
    it(`KIMP40: set-ups ${n * 10 + 1} to ${n * 10 + 10}`, () => {
      const faults = seeds.slice(n * 10, n * 10 + 10).flatMap((seed) => {
        try {
          return faultsOf(seed);
        } catch (error) {
          return [`seed ${seed} threw ${(error as Error).stack}`];
        }
      });
      expect(faults).toEqual([]);
    });
  }

  it('KIMP40: reading', () => {
    expect(reading).toEqual({ seeds: SEEDS, roles: 0, doubled: 0, again: 0 });
    const { seeds: n, roles, doubled, again } = reading;
    process.stdout.write(
      `KIMP40 ${n} set-ups: ${roles} role changes, ${doubled} doubled fields, ${again} operations on a second run\n`,
    );
  });
});

// ---------- what the generator makes, read from the set-ups ----------

type Feature = (one: First) => boolean;

/** Every feature occurs in at least five of the seeds; else the list says in how many. */
function often(features: Record<string, Feature>): void {
  const rare = Object.entries(features).flatMap(([name, has]) => {
    const n = seeds.filter((seed) => has(first(seed))).length;
    return n >= 5 ? [] : [`${name}: ${n}`];
  });
  expect(rare).toEqual([]);
}

const entries = (one: First, kind: LiveObject['kind']) =>
  one.doc.objects.filter((o) => o.kind === kind);
/** The entries a workspace added itself, not those that change an object of the template. */
const own = (one: First, kind: LiveObject['kind']) => entries(one, kind).filter((o) => !o.base);
const optionCounts = (list: readonly { options?: readonly unknown[] }[]): number[] =>
  list.map((x) => x.options?.length ?? -1);
/** Whether two of a list fit. */
const pair = <T>(list: readonly T[], fits: (a: T, b: T) => boolean): boolean =>
  list.some((a, i) => list.slice(i + 1).some((b) => fits(a, b)));
const names = ({ wishes: w }: First): string[] => [...w.types, ...w.fields].map((x) => x.label);
const labels = ({ wishes: w }: First): string[] =>
  [...w.fields, ...w.options].flatMap((x) => x.options ?? []).map((o) => o.label);

/** What a wished name has in common with the names and the key of what exists. */
function meeting(one: First): { how: Set<string>[]; names: number } {
  const types = ofKind(one.live, 'record_type');
  const about = (
    label: string,
    there: readonly (Of<'field'> | Of<'record_type'>)[],
    type?: string,
  ) => {
    const how = new Set<string>();
    for (const o of there) {
      const key = o.key.replace(/^x_/, '');
      if (label === key && key !== o.body.name.en) how.add('key');
      for (const name of Object.values(o.body.name)) {
        if (sameName(name) !== sameName(label)) continue;
        if (name === label) how.add('label');
        else if (name.toLowerCase() === label.toLowerCase()) how.add('case');
        else if (name.length === label.length && /[áéíöú]/.test(label)) how.add('accents');
        else how.add('signs');
        if (type !== undefined && o.kind === 'field' && o.body.type !== type) how.add('other type');
      }
    }
    return how;
  };
  const how = [
    ...one.wishes.types.map((t) => about(t.label, types)),
    ...one.wishes.fields.map((f) => {
      const typeId = 'typeId' in f.owner ? f.owner.typeId : '';
      const there = ofKind(one.live, 'field').filter((o) => o.body.typeId === typeId);
      return about(f.label, there, f.type);
    }),
  ];
  return { how: how.filter((h) => h.size > 0), names: how.length };
}

describe('generator', { timeout: 60_000 }, () => {
  const size = (seed: number): number => first(seed).out.batches.flat().length;

  it('generator: big set-ups, with more than one batch', () => {
    const sizes = seeds.map(size);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(600);
    const big = seeds.filter((seed) => size(seed) > 200);
    expect(big.length).toBeGreaterThanOrEqual(20);
    expect(seeds.filter((seed) => first(seed).out.batches.length > 1)).toEqual(big);
    const types = big.filter((seed) => {
      const added = first(seed)
        .out.batches.flat()
        .filter((op) => op.op === 'add');
      return added.filter((op) => op.object.kind === 'record_type').length > 200;
    });
    expect(types.length).toBeGreaterThanOrEqual(5);
  });

  it('generator: workspaces', () => {
    const roles = (one: First) => {
      const mine = new Set(own(one, 'role').map((o) => o.id));
      return ofKind(one.live, 'role').filter((o) => mine.has(o.id) && o.body.grants.customize);
    };
    const rules = (one: First) => roles(one).flatMap((o) => Object.values(o.body.rules));
    const fields = (one: First) => ofKind(one.live, 'field').map((f) => f.body);
    often({
      'the CRM template alone': (one) => one.layer === CRM && one.doc.objects.length === 0,
      'the small template alone': (one) => one.layer === SMALL && one.doc.objects.length === 0,
      'the CRM template with own things': (one) =>
        one.layer === CRM && own(one, 'record_type').length > 0 && own(one, 'field').length > 0,
      'the small template with own things': (one) =>
        one.layer === SMALL && own(one, 'record_type').length > 0 && own(one, 'field').length > 0,
      'an overridden field': (one) => entries(one, 'field').some((o) => o.base),
      'an overridden type': (one) => entries(one, 'record_type').some((o) => o.base),
      'an overridden role': (one) => entries(one, 'role').some((o) => o.base),
      'one role': (one) => roles(one).length === 1,
      'two roles': (one) => roles(one).length === 2,
      'three roles': (one) => roles(one).length === 3,
      'a condition': (one) => rules(one).some((r) => r.read?.when !== undefined),
      'a field rule': (one) => rules(one).some((r) => r.fields !== undefined),
      'a theme': (one) => own(one, 'theme').length === 1,
      'no theme': (one) => own(one, 'theme').length === 0,
      'a choice without options': (one) => optionCounts(fields(one)).includes(0),
      'a choice with a few options': (one) =>
        optionCounts(fields(one)).some((n) => n > 0 && n < 10),
      'a choice with 200 options': (one) => optionCounts(fields(one)).includes(200),
    });
  });

  it('generator: how much is wished', () => {
    often({
      'no type': ({ wishes: w }) => w.types.length === 0,
      'six types': ({ wishes: w }) => w.types.length === 6,
      'no field': ({ wishes: w }) => w.fields.length === 0,
      '40 to 60 fields': ({ wishes: w }) => w.fields.length >= 40 && w.fields.length <= 60,
      'options of a field that exists': ({ wishes: w }) => w.options.length > 0,
      'a look': ({ wishes: w }) => w.look !== undefined,
      'no look': ({ wishes: w }) => w.look === undefined,
    });
  });

  it('generator: a third of the names meets something that exists', () => {
    const met = new Map(seeds.map((seed) => [seed, meeting(first(seed))]));
    // Not of the big ones: their many columns and tables have to be new.
    const small = seeds.filter((seed) => size(seed) <= 200).map((seed) => met.get(seed));
    const sum = (n: (m: ReturnType<typeof meeting> | undefined) => number) =>
      small.reduce((all, m) => all + n(m), 0);
    expect(sum((m) => m?.how.length ?? 0) / sum((m) => m?.names ?? 0)).toBeGreaterThan(1 / 3);
    const hows = ['label', 'key', 'case', 'accents', 'signs', 'other type'];
    const seen = hows.map((how) => [...met.values()].filter((m) => m.how.some((h) => h.has(how))));
    expect(seen.filter((list) => list.length < 5)).toEqual([]);
  });

  it('generator: names that several wishes share', () => {
    const twins = (one: First, fits: (a: WishField, b: WishField) => boolean) =>
      pair(one.wishes.fields, (a, b) => sameName(a.label) === sameName(b.label) && fits(a, b));
    const owner = (f: WishField) => canon(f.owner);
    /** The letters and digits a key keeps. */
    const rest = (f: WishField) => f.label.toLowerCase().replace(/[^a-z0-9]/g, '');
    often({
      'of one type and owner': (one) =>
        twins(one, (a, b) => a.type === b.type && owner(a) === owner(b)),
      'of one type, other owners': (one) =>
        twins(one, (a, b) => a.type === b.type && owner(a) !== owner(b)),
      'of other types': (one) => twins(one, (a, b) => a.type !== b.type && owner(a) === owner(b)),
      'types of one name': ({ wishes: w }) =>
        pair(w.types, (a, b) => sameName(a.label) === sameName(b.label)),
      'names that differ only in what a key drops': ({ wishes: w }) =>
        pair(
          w.fields.filter((f) => /[^\p{Script=Latin}\P{L}]/u.test(f.label)),
          (a, b) =>
            owner(a) === owner(b) && rest(a) === rest(b) && sameName(a.label) !== sameName(b.label),
        ),
    });
  });

  it('generator: stages, pipelines and tags', () => {
    const stages = ({ wishes: w }: First) => w.fields.filter((f) => f.role === 'stage');
    /** How many stage wishes the owner with most of them has. */
    const most = (one: First, of: (f: WishField) => boolean = () => true) => {
      const owners = stages(one)
        .filter(of)
        .map((f) => canon(f.owner));
      return Math.max(0, ...owners.map((o) => owners.filter((x) => x === o).length));
    };
    const outcome = (which?: string) => (one: First) =>
      stages(one).some((f) => f.options?.some((o) => o.outcome === which));
    often({
      'one pipeline': (one) => most(one) === 1,
      'two pipelines': (one) => most(one) === 2,
      'three pipelines': (one) => most(one) === 3,
      'two pipelines on a new type': (one) => most(one, (f) => 'newType' in f.owner) >= 2,
      'a stage of two pipelines': (one) =>
        pair(stages(one), (a, b) =>
          (a.options ?? []).some((o) => b.options?.some((p) => p.label === o.label)),
        ),
      'a stage with two outcomes': (one) =>
        pair(
          stages(one).flatMap((f) => f.options ?? []),
          (a, b) => a.label === b.label && a.outcome !== b.outcome,
        ),
      'an open stage': outcome('open'),
      'a won stage': outcome('won'),
      'a lost stage': outcome('lost'),
      'a stage without an outcome': outcome(undefined),
      'a pipeline field': ({ wishes: w }) => w.fields.some((f) => f.role === 'pipeline'),
      tags: ({ wishes: w }) => w.fields.some((f) => f.role === 'tags'),
    });
  });

  it('generator: references', () => {
    const targets = ({ wishes: w }: First) => w.fields.flatMap((f) => (f.target ? [f.target] : []));
    const known = (one: First, t: WishField['owner']) =>
      'typeId' in t
        ? ofKind(one.live, 'record_type').some((o) => o.id === t.typeId)
        : one.wishes.types.some((x) => x.key === t.newType);
    often({
      'to an existing type': (one) => targets(one).some((t) => 'typeId' in t && known(one, t)),
      'to a new type': (one) => targets(one).some((t) => 'newType' in t && known(one, t)),
      'to an unknown type': (one) => targets(one).some((t) => !known(one, t)),
      'a field of an unknown owner': (one) => one.wishes.fields.some((f) => !known(one, f.owner)),
    });
  });

  it('generator: languages', () => {
    const some = (letter: RegExp) => (one: First) => names(one).some((n) => letter.test(n));
    often({
      'a Swedish name': some(/[åäö]/i),
      'a Cyrillic name': some(/\p{Script=Cyrillic}/u),
      'a Japanese name': some(/[\p{Script=Han}\p{Script=Katakana}]/u),
      'a Swedish option': (one) => labels(one).some((l) => /[åäö]/i.test(l)),
      'a Cyrillic option': (one) => labels(one).some((l) => /\p{Script=Cyrillic}/u.test(l)),
      'a Japanese option': (one) => labels(one).some((l) => /\p{Script=Han}/u.test(l)),
      'a workspace in Swedish': (one) => one.wishes.language === 'sv',
      'a language that is none': (one) => one.wishes.language === '__proto__',
    });
  });

  it('generator: hostile names', () => {
    const hostile: Record<string, (text: string) => boolean> = {
      'control characters': (t) => /\p{Cc}/u.test(t),
      '10,000 characters': (t) => t.length >= LONG,
      'no letter': (t) => !/[\p{L}\p{N}]/u.test(t),
      'a member of every object': (t) => t === '__proto__',
      'a formula': (t) => t.startsWith('='),
    };
    for (const texts of [names, labels]) {
      often(
        Object.fromEntries(
          Object.entries(hostile).map(([k, is]): [string, Feature] => [
            k,
            (one) => texts(one).some(is),
          ]),
        ),
      );
    }
  });

  it('generator: numbers of wished options', () => {
    const count = (n: number) => (one: First) =>
      optionCounts(one.wishes.fields.filter((f) => /choice/i.test(f.type))).includes(n);
    often({ none: count(0), one: count(1), '200': count(200), '201': count(201) });
  });
});
