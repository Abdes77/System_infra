// KUP1 (docs/design/part-47.md, sections 3 and 12; track TUP1S04): over 10,000 generated apps,
// roles and layers, a layer brings nothing in and breaks no block. Each case is an app of a
// company cut by the roles of one person through the real `resolveConfig`, with a layer that is
// made by operations, made for another role or an older app, or hostile. The rules are read off
// the result by the walk of personal-support.ts. A failure names its seed and case, with the
// smallest inputs that still fail.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRegistry } from '../../blocks/src/registry.ts';
import { registerStandardBlocks } from '../../blocks/src/standard.ts';
import {
  applyPersonalOps,
  type BlockNode,
  mustStay,
  PERSONAL_LIMITS,
  type PersonalBase,
  type PersonalLayout,
  type PersonalOp,
  type PersonalOwn,
  placesBehindLater,
  type ResolvedNavItem,
  reconcileLayout,
} from '../src/index.ts';
import { canon, deepFreeze, type Rng } from './gen.ts';
import {
  type Asked,
  changed,
  filledUp,
  genCompany,
  genHeld,
  genKeepVisible,
  genLayouts,
  genOps,
  genOwn,
  heavy,
  hostileLayout,
  resolved,
} from './personal-gen.ts';
import {
  type App,
  at,
  baseOf,
  draw,
  type Findings,
  LARGEST,
  listsOf,
  MENU,
  mustShow,
  NEVER_EMPTY,
  ownIn,
  prove,
  type Reading,
  readBase,
  Tally,
  type Target,
  targetsOf,
} from './personal-support.ts';

const SEED = 0x47_01;
const CASES = 10_000;

const registry = createRegistry();
registerStandardBlocks(registry);

/** A menu or a page of the app, the layout over it, and a request that comes after it. */
interface Layer {
  target: Target;
  layout: PersonalLayout;
  ops: PersonalOp[];
}
interface Case {
  app: App;
  own: PersonalOwn;
  keepVisible: string[];
  layers: Layer[];
}

const tally = new Tally();
const asked: Asked = { refused: 0, changed: 0, issues: 0 };

const KINDS = ['operations', 'another app', 'hostile'] as const;

function make(rng: Rng, number: number): Case {
  const kind = KINDS[number % 3] as (typeof KINDS)[number];
  const giant = number % 250 === 0;
  const company = genCompany(rng, giant);
  const held = genHeld(rng, company);
  const app = resolved(company, held);
  tally.add('real');
  const own = genOwn(rng, company);
  const keep = rng.chance(0.5)
    ? new Set<string>()
    : mustStay(app, genKeepVisible(rng, app, new Map()));
  let layouts = new Map<Target, PersonalLayout>();
  if (kind === 'operations') layouts = genLayouts(rng, app, { own, keep, most: 3 }, asked);
  if (kind === 'another app') {
    const other = rng.chance(0.4)
      ? resolved(company, genHeld(rng, company))
      : resolved(changed(rng, company, held), held);
    layouts = genLayouts(rng, other, { own, keep, most: 4 }, asked);
  }
  const layers = targetsOf(app).flatMap((target): Layer[] => {
    const base = baseOf(app, target);
    if (!base) return [];
    const on = readBase(base);
    let layout = kind === 'hostile' ? hostileLayout(rng, on, own) : (layouts.get(target) ?? {});
    let focus: string | undefined;
    let last: PersonalOp[] | undefined;
    if (giant && target !== MENU) ({ layout, focus, last } = filledUp(rng, on));
    else if (rng.chance(0.05)) ({ layout, focus } = heavy(rng, on, layout));
    let ops = last ?? genOps(rng, on, own, layout, focus);
    if (placesBehindLater(ops)) {
      asked.refused += 1;
      ops = [];
    }
    return [{ target, layout, ops }];
  });
  if (layers.some(({ layout }) => Object.keys(layout).length > 0)) tally.add(kind);
  return { app, own, keepVisible: genKeepVisible(rng, app, layouts), layers };
}

// ---------- the rules ----------

const same = (a: unknown, b: unknown) => a === b || canon(a) === canon(b);

/** Settings, checked once: a block in which nothing changed keeps the very same ones. */
const checked = new WeakMap<object, boolean>();
function passes({ type, settings }: BlockNode): boolean {
  const known = checked.get(settings);
  if (known !== undefined) return known;
  const ok = registry.get(type)?.settings.safeParse(settings).success === true;
  checked.set(settings, ok);
  return ok;
}

/** What the settings of a block say beside its list: each member of the list whole, and the rest. */
function strangeSettings(was: BlockNode, now: BlockNode, arranged: boolean, own: Set<string>) {
  if (was.settings === now.settings) return undefined;
  if (!arranged) return same(was.settings, now.settings) ? undefined : 'settings without a list';
  const [a, b] = [listsOf(was), listsOf(now)];
  const rest = (settings: object) => ({
    ...settings,
    ...{ columns: 0, sections: 0, cardFieldIds: 0, tabs: 0 },
  });
  const members = (settings: object) => Object.keys(settings).sort();
  if (!same(rest(a), rest(b)) || !same(members(a), members(b))) return 'settings beside the list';
  for (const column of b.columns ?? []) {
    const old = a.columns?.find(({ field }) => field === column.field);
    if (!same(column, old ?? { field: own.has(column.field) ? column.field : null }))
      return 'a column';
  }
  for (const tab of b.tabs ?? []) {
    if (
      !same(
        tab,
        a.tabs?.find(({ id }) => id === tab.id),
      )
    )
      return 'a tab';
  }
  // Each section is one that was there, with its title and none of another one's fields.
  let next = 0;
  for (const { fields, ...more } of b.sections ?? []) {
    const ofApp = fields.filter((id) => !own.has(id));
    const g = (a.sections ?? []).findIndex((section, i) => {
      const { fields: were, ...title } = section;
      return i >= next && ofApp.every((id) => were.includes(id)) && same(title, more);
    });
    if (g === -1) return `a section [${fields}]`;
    next = g + 1;
  }
  return undefined;
}

/** Rule 1: nothing that was not there, nothing elsewhere, nothing twice, nothing else changed. */
function widened(
  base: PersonalBase,
  on: Reading,
  drawn: PersonalBase,
  now: Reading,
  own: PersonalOwn,
) {
  const mine = new Set([...own.fields, ...own.pages].map(({ id }) => id));
  if ('page' in base && 'page' in drawn) {
    if (!same({ ...base.page, root: 0 }, { ...drawn.page, root: 0 })) return 'the head of the page';
    if (drawn.page.root.id !== base.page.root.id) return 'the root of the page';
  }
  for (const { key, groups } of now.boxes.values()) {
    const was = on.boxes.get(key);
    if (!was) {
      // An own page is an item, and holds nothing.
      if (!mine.has(key) || groups.flat().length > 0) return `the container ${key}`;
      continue;
    }
    const here = groups.flat();
    if (new Set(here).size !== here.length) return `${key} has an id twice`;
    const there = new Set(was.groups.flat());
    const other = here.find((id) => !there.has(id) && !mine.has(id));
    if (other !== undefined) return at(key, other);
  }
  for (const [id, { node, box }] of now.things) {
    const was = on.things.get(id);
    if (!was) {
      if (!mine.has(id)) return `the thing ${id}`;
      if (!same(node, { id, key: id, label: {}, children: [] }))
        return `an own page ${canon(node)}`;
      continue;
    }
    if (box !== was.box) return `${id} in ${box}, not in ${was.box}`;
    if (node === was.node) continue;
    const shell = (one: ResolvedNavItem | BlockNode) => ({
      ...one,
      ...{ settings: 0, children: 'children' in one && one.children !== undefined },
      slots: 'slots' in one ? Object.keys(one.slots ?? {}) : 0,
    });
    if (!same(shell(was.node), shell(node))) return `the block or item ${id}`;
    if ('settings' in node && 'settings' in was.node) {
      const arranged = ['columns', 'fields', 'cardFieldIds', 'tabs'].some((list) =>
        on.boxes.has(`${id}#${list}`),
      );
      const strange = strangeSettings(was.node, node, arranged, mine);
      if (strange) return `${strange} of ${id}`;
    }
  }
  return undefined;
}

/**
 * Rule 2: a block fails its schema only where the role left its list empty; then nothing touched it.
 * And a group of the menu has something left to open.
 */
function broken(on: Reading, now: Reading) {
  for (const [id, { node }] of now.things) {
    // A group that opens nothing. An own page has no page id yet.
    if ('children' in node && !('settings' in node) && !node.pageId && on.things.has(id)) {
      if (node.children?.length === 0) return `the group ${id} has nothing left`;
    }
    if (!('settings' in node) || passes(node)) continue;
    const was = on.things.get(id)?.node as BlockNode | undefined;
    const { columns, sections } = listsOf(node);
    if ((columns ?? sections)?.length !== 0 || !was || !same(was.settings, node.settings)) {
      return `${node.type} ${id}: ${JSON.stringify(node.settings)}`;
    }
    tally.add('a block the role left empty');
  }
  return undefined;
}

/** Rule 4, for every layout: a block keeps one of its list, and a tab that surely shows. */
function lastGone(on: Reading, now: Reading) {
  for (const { key, kind, groups, holder, unsure = [] } of on.boxes.values()) {
    if (!NEVER_EMPTY.has(kind) || !now.things.has(holder ?? '')) continue;
    const left = now.boxes.get(key)?.groups.flat() ?? [];
    if (left.length === 0) return `${key} is empty`;
    const surely = (ids: string[]) => ids.some((id) => !unsure.includes(id));
    if (surely(groups.flat()) && !surely(left))
      return `${key} has only tabs that depend on a feature`;
  }
  return undefined;
}

/** Rule 5: own fields in lists of their type, own pages at the top. */
function misplaced(on: Reading, now: Reading, own: PersonalOwn) {
  const mine = new Set([...own.fields, ...own.pages].map(({ id }) => id));
  for (const [key, { groups }] of now.boxes) {
    const box = on.boxes.get(key);
    const allowed = box ? ownIn(box, own, on) : [];
    for (const id of groups.flat()) {
      if (mine.has(id) && !allowed.includes(id)) return at(key, id);
    }
  }
  return undefined;
}

/** Rule 6, of what is drawn: no list is longer than its block allows. */
function tooLong(now: Reading) {
  for (const { key, kind, groups } of now.boxes.values()) {
    const count = groups.flat().length;
    if (kind === 'fields') {
      if (groups.length > LARGEST.sections || groups.some((ids) => ids.length > LARGEST.section)) {
        return `${key}: ${groups.map((ids) => ids.length)}`;
      }
    } else if (kind !== 'items' && kind !== 'blocks' && count > LARGEST[kind]) {
      return `${key}: ${count}`;
    }
  }
  return undefined;
}

/** The very same menu or page: read once. */
const untouched = (a: PersonalBase, b: PersonalBase) =>
  'nav' in a ? 'nav' in b && a.nav === b.nav : 'page' in b && a.page === b.page;

const bytesOf = (layout: PersonalLayout) => Buffer.byteLength(JSON.stringify(layout), 'utf8');
/** Whether a user can have it: a hostile layout may already be longer than any that is stored. */
const inLimits = (layout: PersonalLayout) =>
  bytesOf(layout) <= PERSONAL_LIMITS.layoutBytes &&
  Object.values(layout).every(({ order, hidden }) => order.length <= 500 && hidden.length <= 500);

type Answer = ReturnType<typeof applyPersonalOps>;

/** Rule 6, of a request: its limits, an issue that changes nothing, and the same one sent twice. */
function wrongAnswer(
  answer: Answer,
  { layout, ops }: Layer,
  again: (layout: PersonalLayout, ops: PersonalOp[]) => Answer,
) {
  if ('issue' in answer) {
    tally.add(answer.issue);
    if (answer.issue === 'too_large') {
      if (bytesOf(layout) > 60_000) tally.add('too many bytes');
      if (Object.values(layout).some(({ order }) => order.length >= 498)) tally.add('too many ids');
      if (Object.values(layout).some(({ hidden }) => hidden.length >= 499)) {
        tally.add('too many marks');
      }
    }
    return same(Object.keys(answer), ['issue']) ? undefined : 'an issue and a layout';
  }
  if (inLimits(layout) && !inLimits(answer.layout)) return 'an answer above the limits';
  const twice = again(deepFreeze(answer.layout), ops);
  if ('issue' in twice) tally.add('an issue the second time');
  else if (!same(twice.layout, answer.layout)) {
    return `twice: ${canon(answer.layout)}, then ${canon(twice.layout)}`;
  }
  return undefined;
}

/** Rule 6, of one own field put somewhere: it is drawn there, or there was no room. */
function wrongRoom(
  base: PersonalBase,
  { layout, ops }: Layer,
  own: PersonalOwn,
  again: (layout: PersonalLayout, ops: PersonalOp[]) => Answer,
) {
  const op = ops.find((one) => one.op === 'place' && own.fields.some(({ id }) => id === one.id));
  if (!op) return undefined;
  const { container, id } = op;
  const entryOf = (from: PersonalLayout) =>
    (Object.hasOwn(from, container) ? from[container] : undefined) ?? { order: [], hidden: [] };
  const drawn = (from: PersonalLayout) => readBase(draw(base, from, own)).boxes.get(container);
  const answer = again(layout, [op]);
  if ('layout' in answer) {
    // What was hidden stays so, and has its room for when it is shown.
    const hidden = entryOf(answer.layout).hidden.includes(id);
    if (hidden) tally.add('a hidden own field placed');
    const shown = hidden ? again(answer.layout, [{ op: 'show', container, id }]) : answer;
    if ('issue' in shown) return `${at(container, id)} was placed, and cannot be shown`;
    const now = drawn(shown.layout)?.groups.flat();
    if (!now) return undefined;
    if (!now.includes(id)) return `${at(container, id)} was taken and is not drawn`;
    // It had its room: nothing that was drawn went for it.
    const gone = drawn(layout)
      ?.groups.flat()
      .find((one) => !now.includes(one));
    return gone === undefined ? undefined : `${at(container, gone)} went for ${id}`;
  }
  if (answer.issue !== 'too_large') return undefined;
  // Where the block is hidden nothing is drawn to count.
  const groups = drawn(layout)?.groups;
  if (!groups) return undefined;
  const full =
    groups.some((ids) => ids.length >= LARGEST.section) || groups.flat().length >= LARGEST.columns;
  if (full) tally.add('no room for an own field');
  return full || entryOf(layout).order.length > 400 || bytesOf(layout) > 60_000
    ? undefined
    : `${at(container, id)} is too large, and there is room`;
}

/** A menu or a page drawn as if nothing were hidden: what is hidden has its place too. */
function readOpen(base: PersonalBase, layout: PersonalLayout, own: PersonalOwn): Reading {
  const open = Object.entries(layout).map(([key, { order }]) => [key, { order, hidden: [] }]);
  return readBase(draw(base, Object.fromEntries(open), own));
}

/** Rule 6, of the last thing a request put somewhere: it stands directly behind the one it names. */
function wrongPlace(
  base: PersonalBase,
  on: Reading,
  { ops }: Layer,
  answer: Answer,
  own: PersonalOwn,
) {
  const op = ops.findLast((one) => one.op === 'place');
  if (op?.op !== 'place' || !('layout' in answer)) return undefined;
  const { container, id, after } = op;
  const now = readOpen(base, answer.layout, own).boxes.get(container);
  const groups = now?.groups ?? [];
  const here = groups.find((ids) => ids.includes(id));
  // Own fields that do not fit are left out, the one it names too.
  const isOwn = (one: string | null) => own.fields.some((field) => field.id === one);
  if ((!here && isOwn(id)) || (isOwn(after) && !groups.flat().includes(after as string))) {
    return undefined;
  }
  const before = here?.[here.indexOf(id) - 1] ?? null;
  const home = on.boxes.get(container)?.groups.some((ids) => ids.includes(id));
  if (before !== after) return `${at(container, id)} stands behind ${before}, not behind ${after}`;
  return after !== null || home || here === groups.at(-1)
    ? undefined
    : `the own ${at(container, id)} is not first in the last section`;
}

/**
 * Rule 6, of the own fields in a `detail`: each stays in its section when others are put elsewhere,
 * and one that is put behind another stands in the section of that one.
 */
function wrongSection(
  base: PersonalBase,
  on: Reading,
  { layout, ops }: Layer,
  answer: Answer,
  own: PersonalOwn,
) {
  if (!('layout' in answer)) return undefined;
  const placed = ops.filter((op) => op.op === 'place');
  for (const key of new Set(placed.map(({ container }) => container))) {
    const box = on.boxes.get(key);
    const last = (box?.groups.length ?? 0) - 1;
    const mine = box?.kind === 'fields' && last > 0 ? ownIn(box, own, on) : [];
    if (mine.length === 0) continue;
    const sectionsOf = (from: PersonalLayout) => {
      const groups = readOpen(base, from, own).boxes.get(key)?.groups ?? [];
      return new Map(groups.flatMap((ids, g) => ids.map((id) => [id, g] as const)));
    };
    // Where each is to stand; one that did not fit before stands nowhere, and nothing is said of it.
    const due = sectionsOf(layout);
    let moved = false;
    for (const { container, id, after } of placed) {
      if (container !== key) continue;
      if (!mine.includes(id)) moved = true;
      else {
        const section = after === null ? last : due.get(after);
        if (section === undefined) due.delete(id);
        else due.set(id, section);
      }
    }
    const now = sectionsOf(answer.layout);
    for (const id of mine) {
      const [want, stands] = [due.get(id), now.get(id)];
      if (want === undefined || stands === undefined) continue;
      if (stands !== want) return `${at(key, id)} went from section ${want} to ${stands}`;
      if (moved && want < last) tally.add('own fields before the last section, a field moved');
    }
  }
  return undefined;
}

/** What a drawn layout reaches, for the counts. */
function count(on: Reading, now: Reading, own: PersonalOwn, seen: Set<string>) {
  const mine = new Set(own.fields.map(({ id }) => id));
  for (const { key, kind, groups, holder } of on.boxes.values()) {
    if (!now.things.has(holder ?? '') && holder !== null) {
      if (kind === 'items' && groups.flat().length > 0) seen.add('a hidden group');
      continue;
    }
    if (kind !== 'columns' && kind !== 'fields') continue;
    const drawn = now.boxes.get(key)?.groups ?? [];
    if (drawn.flat().some((id) => mine.has(id))) seen.add('an own field drawn');
    if (drawn.length < groups.length) seen.add('an emptied section');
    const most = kind === 'columns' ? LARGEST.columns : LARGEST.section;
    if (drawn.some((ids) => ids.length === most && ids.some((id) => mine.has(id)))) {
      seen.add('a full list with own fields');
    }
  }
}

function judge({ app, own, keepVisible, layers }: Case): Findings {
  const found: Findings = new Map();
  const note = (rule: number, wrong: string | undefined) => {
    if (wrong !== undefined && !found.has(rule)) found.set(rule, wrong);
  };
  const keep = mustStay(app, keepVisible);
  const kept = [...keep];
  const seen = new Set<string>();
  for (const layer of layers) {
    const base = baseOf(app, layer.target);
    if (!base) continue;
    const on = readBase(base);
    const again = (layout: PersonalLayout, ops: PersonalOp[]) =>
      applyPersonalOps(base, layout, ops, own, keep);
    const answer = again(layer.layout, layer.ops);
    if (layer.ops.length > 0) {
      note(6, wrongAnswer(answer, layer, again));
      note(6, wrongRoom(base, layer, own, again));
      note(6, wrongPlace(base, on, layer, answer, own));
      note(6, wrongSection(base, on, layer, answer, own));
    }
    const after = 'layout' in answer ? deepFreeze(answer.layout) : layer.layout;
    // The layout as it is, and the one after the request as the server answers it.
    const cut = deepFreeze(reconcileLayout(base, after, own, keep));
    for (const layout of [layer.layout, cut]) {
      const drawn = draw(base, layout, own);
      const now = untouched(base, drawn) ? on : readBase(drawn);
      note(1, widened(base, on, drawn, now, own));
      note(2, broken(on, now));
      note(4, lastGone(on, now));
      note(5, misplaced(on, now, own));
      note(6, tooLong(now));
      count(on, now, own, seen);
      if (layout !== cut) continue;
      for (const { key, id } of mustShow(on, app, keepVisible)) {
        // A form needs its fields where it is drawn.
        const form = key.endsWith('#fields') ? key.slice(0, -'#fields'.length) : null;
        const shown = now.boxes.get(key)?.groups.some((ids) => ids.includes(id));
        if (!shown && (form === null || now.things.has(form))) {
          note(4, `${at(key, id)} must be drawn`);
        }
        if (Object.hasOwn(after, key) && after[key]?.hidden.includes(id)) {
          seen.add('a mark of what must stay');
        }
      }
    }
  }
  if (!same([...keep], kept)) note(3, 'the set of what must stay was changed');
  for (const name of seen) tally.add(name);
  return found;
}

describe('a layer over 10,000 generated apps', () => {
  let found: Findings = new Map();
  let counts: Record<string, number> = {};
  beforeAll(() => {
    found = prove({ seed: SEED, count: CASES, thrown: 3 }, make, judge);
    counts = { ...tally.counts };
  }, 240_000);
  const nothing = (rule: number) => expect(found.get(rule) ?? 'nothing').toBe('nothing');
  const reached = (name: string, least: number) =>
    expect(counts[name] ?? 0, name).toBeGreaterThanOrEqual(least);

  it('never wider 1: all that is drawn was there or is own, once and in its own container', () => {
    nothing(1);
    reached('real', CASES);
    for (const kind of KINDS) reached(kind, CASES / 4);
    reached('a hidden group', 1000);
    reached('an emptied section', 500);
  });

  it('never wider 2: every block passes the schema of its own settings, no group is left with nothing', () => {
    nothing(2);
  });

  it('never wider 3: nothing throws, hostile layers included, and no input is changed', () => {
    // Every input is frozen, so a write into one throws.
    nothing(3);
    reached('hostile', CASES / 4);
    expect(asked.refused).toBeGreaterThan(0);
  });

  it('never wider 4: what must stay is drawn with all that holds it, and the last one of a list', () => {
    nothing(4);
    reached('a mark of what must stay', 500);
  });

  it('never wider 5: an own field only in lists of its type, an own page only at the top', () => {
    nothing(5);
    reached('an own field drawn', 1000);
  });

  it('never wider 6: no list and no layout above its limits; the same request twice is once', () => {
    nothing(6);
    for (const name of [
      'a full list with own fields',
      'no room for an own field',
      'too many ids',
      'too many marks',
      'a hidden own field placed',
    ]) {
      reached(name, 50);
    }
    reached('own fields before the last section, a field moved', 50);
    reached('too many bytes', 20);
    for (const issue of ['unknown_id', 'not_here', 'must_stay', 'too_large']) reached(issue, 100);
  });
});
