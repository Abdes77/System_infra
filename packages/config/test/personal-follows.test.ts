// KUP9 (docs/design/part-47.md, sections 5 and 12; track TUP1S04): over 5,000 generated pairs of
// an app before and after changes of an admin, the layer a person made on the first follows the
// second: what is new appears, what they hid stays hidden, and their order holds. Both apps are cut
// by the person's roles through the real `resolveConfig`. The rules are read off the result by the
// walk of personal-support.ts. A failure names its seed and case, with the smallest inputs that
// still fail.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  mustStay,
  type PersonalLayout,
  type PersonalOrder,
  type PersonalOwn,
  type ResolvedNavItem,
  reconcileLayout,
} from '../src/index.ts';
import { canon, deepFreeze, type Rng } from './gen.ts';
import {
  type Asked,
  changed,
  genCompany,
  genHeld,
  genKeepVisible,
  genLayouts,
  genOwn,
  resolved,
} from './personal-gen.ts';
import {
  type App,
  at,
  type Box,
  baseOf,
  draw,
  type Findings,
  LARGEST,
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

const SEED = 0x47_09;
const PAIRS = 5000;

interface Pair {
  before: App;
  after: App;
  own: PersonalOwn;
  keepVisible: string[];
  /** Made on `before`, by operations. */
  layers: { target: Target; layout: PersonalLayout }[];
}

const tally = new Tally();
const asked: Asked = { refused: 0, changed: 0, issues: 0 };

function make(rng: Rng): Pair {
  const company = genCompany(rng);
  const held = genHeld(rng, company);
  const before = resolved(company, held);
  const own = genOwn(rng, company);
  const keep = rng.chance(0.6)
    ? new Set<string>()
    : mustStay(before, genKeepVisible(rng, before, new Map()));
  const layouts = genLayouts(rng, before, { own, keep, most: 6 }, asked);
  const arranged = [...layouts.values()].flatMap(Object.keys).map((key) => key.split(/[#/]/)[0]);
  const after = resolved(changed(rng, company, held, new Set(arranged as string[])), held);
  tally.add('real');
  const keepVisible = genKeepVisible(rng, after, layouts);
  const layers = targetsOf(after).map((target) => ({ target, layout: layouts.get(target) ?? {} }));
  return { before, after, own, keepVisible, layers };
}

// ---------- the rules ----------

const NOTHING: PersonalOrder = { order: [], hidden: [] };
const NO_READING: Reading = { boxes: new Map(), things: new Map() };

/** One menu or page of a pair, as the rules read it. */
interface View {
  /** The role's app before and after. */
  was: Reading;
  on: Reading;
  own: PersonalOwn;
  /** What the user said of a container, on the app before. */
  said(key: string): PersonalOrder;
  /** What the user saw before, and what they see now, by the layout as the server answers it. */
  saw: Reading;
  now: Reading;
  /** What they would see now had they hidden nothing: where each thing has its place. */
  open: Reading;
  /** The places that must be drawn now. */
  must: Set<string>;
}
const idsOf = (reading: Reading, key: string) => reading.boxes.get(key)?.groups.flat() ?? [];

/** Whether a container is drawn at all: what holds it is. */
const isDrawn = ({ now }: View, { holder }: Box) => holder === null || now.things.has(holder);

/** A group without a page in which nothing is left: the user hid each, or it is such a group again. */
function emptied(view: View, id: string): boolean {
  const node = view.on.things.get(id)?.node as ResolvedNavItem | undefined;
  if (!node) return false;
  const { children, pageId } = node;
  const { hidden } = view.said(id);
  return (
    pageId === undefined &&
    children.length > 0 &&
    children.every((child) => hidden.includes(child.id) || emptied(view, child.id))
  );
}

/** Rule 1: what is new to the person is drawn, where the app of the admin has it. */
function newThing(view: View, box: Box, seen: Set<string>) {
  const { was, on, now, open, own, said } = view;
  const { key, kind, groups } = box;
  const before = new Set(idsOf(was, key));
  const drawn = new Set(idsOf(now, key));
  if (isDrawn(view, box)) {
    for (const id of groups.flat()) {
      if (before.has(id)) continue;
      seen.add('a new thing');
      if (!drawn.has(id) && !(kind === 'items' && emptied(view, id))) {
        return `${at(key, id)} is new and not drawn`;
      }
    }
  }
  // What is hidden keeps its place, so all that is drawn stands as it would with nothing hidden:
  // the place below is judged there, and a new thing behind a hidden one is drawn where that one was.
  const placesOpen = idsOf(open, key);
  const stands = idsOf(now, key).filter((id) => placesOpen.includes(id));
  if (canon(stands) !== canon(placesOpen.filter((id) => drawn.has(id)))) {
    return `${key}: [${stands}] stands otherwise than with nothing hidden, [${placesOpen}]`;
  }
  // The place: behind the nearest one before it that the user placed, or behind others that are new.
  const { order } = said(key);
  const mine = new Set(ownIn(box, own, on));
  const there = open.boxes.get(key)?.groups ?? [];
  if (there.length !== groups.length) return `${key} has ${there.length} sections`;
  for (const [g, ids] of groups.entries()) {
    const laid = there[g] as string[];
    const isNew = (id: string | undefined) =>
      id !== undefined && ids.includes(id) && !order.includes(id);
    for (const [i, id] of ids.entries()) {
      if (order.includes(id)) continue;
      const behind = ids.slice(0, i).findLast((other) => order.includes(other));
      let place = laid.indexOf(id) - 1;
      while (isNew(laid[place])) {
        const other = ids.indexOf(laid[place] as string);
        if (other > i || (behind !== undefined && other < ids.indexOf(behind))) {
          return `${at(key, id)} stands behind the new ${laid[place]}`;
        }
        place -= 1;
      }
      if (behind !== undefined) seen.add('a new thing behind a placed one');
      if (laid[place] === behind) continue;
      // Own fields with no field of the app before them stand first in the last section.
      const leading = laid.slice(0, place + 1);
      const first = order.findIndex((one) => on.boxes.get(key)?.groups.flat().includes(one));
      const ahead = first === -1 ? order : order.slice(0, first);
      const allowed =
        behind === undefined &&
        kind === 'fields' &&
        g === groups.length - 1 &&
        leading.every((one) => mine.has(one) && ahead.includes(one));
      if (!allowed) return `${at(key, id)} stands behind ${laid[place]}, not behind ${behind}`;
      seen.add('a new field behind own ones');
    }
  }
  return undefined;
}

/** Whether `id` is all that is left in a group that must stay, however deep. */
function lastInKept({ on, now, must }: View, id: string): boolean {
  let here = id;
  for (;;) {
    const key = on.things.get(here)?.box;
    const group = on.things.get(key ?? '');
    if (!key || !group?.box || (group.node as ResolvedNavItem).pageId !== undefined) return false;
    if (idsOf(now, key).length !== 1) return false;
    if (must.has(at(group.box, key))) return true;
    here = key;
  }
}

/** Rule 2: what the user hid is drawn only as the last one, or because it must stay now. */
function backAgain(view: View, box: Box, seen: Set<string>) {
  const { now, must, said } = view;
  const { key, kind, groups, unsure = [] } = box;
  const drawn = idsOf(now, key);
  for (const id of said(key).hidden) {
    if (groups.flat().includes(id)) seen.add('a hidden thing that is still there');
    if (!drawn.includes(id)) continue;
    if (must.has(at(key, id))) {
      seen.add('a hidden thing that must stay now');
      continue;
    }
    if (NEVER_EMPTY.has(kind)) {
      const surely = (ids: string[]) => ids.filter((one) => !unsure.includes(one));
      const left = surely(groups.flat()).length > 0 ? surely(drawn) : drawn;
      if (left.length === 1 && left[0] === id) {
        seen.add('a hidden thing that is the last one');
        continue;
      }
    }
    if (kind === 'items' && lastInKept(view, id)) {
      seen.add('the last item of a kept group');
      continue;
    }
    return `${at(key, id)} was hidden and is drawn`;
  }
  return undefined;
}

/** Rule 3: what the user placed stands in their order, fields within each section. */
function reordered(view: View, box: Box, seen: Set<string>) {
  const { on, saw, now, open, own, said } = view;
  const { key, kind, groups } = box;
  const { order } = said(key);
  if (order.length === 0) return undefined;
  const before = idsOf(saw, key);
  const mine = ownIn(box, own, on);
  for (const ids of now.boxes.get(key)?.groups ?? []) {
    const placed = ids.filter((id) => order.includes(id));
    if (placed.length > 1) seen.add('an order that holds');
    if (canon(placed) !== canon(order.filter((id) => ids.includes(id)))) {
      return `${key}: [${ids}] is not in the order [${order}]`;
    }
    // And by what the user saw, without a look into the layout.
    const ofApp = ids.filter((id) => before.includes(id) && !mine.includes(id));
    if (canon(ofApp) !== canon(before.filter((id) => ofApp.includes(id)))) {
      return `${key}: [${ids}] was [${before}]`;
    }
  }
  if (kind !== 'fields') return undefined;
  // An own field belongs to the section of the field of the app before it, else to the last one.
  const sectionOf = (reading: Reading, id: string) =>
    reading.boxes.get(key)?.groups.findIndex((ids) => ids.includes(id));
  let section = groups.length - 1;
  for (const id of order) {
    const home = groups.findIndex((ids) => ids.includes(id));
    if (home !== -1) section = home;
    else if (mine.includes(id)) {
      const stands = sectionOf(open, id);
      if (stands !== undefined && stands !== -1 && stands !== section) {
        return `${at(key, id)} stands in section ${stands}, not in ${section}`;
      }
      if (section < groups.length - 1) seen.add('an own field in a section before the last');
    }
  }
  return undefined;
}

/** Rule 4: what is in the app and not drawn, the user hid, or it went with what they hid. */
function lost(view: View, box: Box) {
  const { on, now, own, said } = view;
  if (!isDrawn(view, box)) return undefined;
  const { key, kind, groups } = box;
  const { order, hidden } = said(key);
  const drawn = new Set(idsOf(now, key));
  for (const id of groups.flat()) {
    if (drawn.has(id) || hidden.includes(id) || (kind === 'items' && emptied(view, id))) continue;
    return `${at(key, id)} is lost`;
  }
  const full = (now.boxes.get(key)?.groups ?? []).some(
    (ids) => ids.length >= (kind === 'columns' ? LARGEST.columns : LARGEST.section),
  );
  for (const id of ownIn(box, own, on)) {
    if (drawn.has(id) || hidden.includes(id) || (full && kind !== 'items')) continue;
    if (kind === 'columns' && !order.includes(id)) continue;
    return `the own ${at(key, id)} is lost`;
  }
  return undefined;
}

/** Rule 5: the cut layout names only what is there, draws the same, and is cut once. */
function cutDiffers(pair: Pair, layer: Pair['layers'][number], view: View) {
  const base = baseOf(pair.after, layer.target);
  if (!base) return undefined;
  const { own } = pair;
  const { on, now } = view;
  const none: ReadonlySet<string> = new Set();
  const cut = deepFreeze(reconcileLayout(base, layer.layout, own, none));
  for (const [key, { order, hidden }] of Object.entries(cut)) {
    const box = on.boxes.get(key);
    if (!box) return `${key} is not in the app`;
    const here = new Set([...box.groups.flat(), ...ownIn(box, own, on)]);
    const other = [...order, ...hidden].find((id) => !here.has(id));
    if (other !== undefined) return `${at(key, other)} is not in the app`;
  }
  const uncut = draw(base, layer.layout, own);
  if (canon(uncut) !== canon(draw(base, cut, own))) return `the cut ${canon(cut)} draws another`;
  if (canon(reconcileLayout(base, cut, own, none)) !== canon(cut)) return 'cutting twice';
  // With things the company keeps, what was drawn and not hidden is drawn still.
  for (const [key, { groups }] of readBase(uncut).boxes) {
    const left = new Set(idsOf(now, key));
    const gone = groups.flat().find((id) => !left.has(id) && !view.said(key).hidden.includes(id));
    if (gone !== undefined) return `${at(key, gone)} went by the cut`;
  }
  return undefined;
}

/** What a pair reaches, for the counts. */
function count(pair: Pair, view: View, seen: Set<string>) {
  const { was, on, now, own, said } = view;
  const mine = new Set(own.fields.map(({ id }) => id));
  const shownTo = (app: App) =>
    new Set(app.recordTypes.flatMap(({ fields }) => fields.map(({ id }) => id)));
  const known = shownTo(pair.after);
  for (const box of on.boxes.values()) {
    const { key, kind, groups } = box;
    const all = groups.flat();
    if (kind === 'items' && all.length > 0 && !isDrawn(view, box)) seen.add('a hidden group');
    if (!isDrawn(view, box)) continue;
    if (kind !== 'items' && idsOf(now, key).some((id) => mine.has(id))) {
      seen.add('an own field drawn');
    }
    const before = was.boxes.get(key)?.groups;
    if (kind !== 'fields' || !before) continue;
    const arranged = said(key).order.length > 0;
    if (arranged && before.some((ids) => ids.every((id) => !known.has(id)))) {
      seen.add('a section emptied by a role, in an order');
    }
    if ((now.boxes.get(key)?.groups.length ?? 0) < groups.length) seen.add('an emptied section');
    if (!arranged) continue;
    if (groups.some((ids) => ids.every((id) => !before.flat().includes(id)))) {
      seen.add('a section added');
    }
    const home = (id: string) => before.findIndex((ids) => ids.includes(id));
    if (groups.some((ids) => new Set(ids.map(home).filter((g) => g !== -1)).size > 1)) {
      seen.add('a field moved to another section');
    }
  }
}

function judge(pair: Pair): Findings {
  const found: Findings = new Map();
  const { before, after, own, keepVisible } = pair;
  const keep = mustStay(after, keepVisible);
  const seen = new Set<string>();
  for (const layer of pair.layers) {
    const base = baseOf(after, layer.target);
    if (!base) continue;
    const { layout } = layer;
    const past = baseOf(before, layer.target);
    const unhidden = Object.entries(layout).map(([key, { order }]) => [key, { order, hidden: [] }]);
    const on = readBase(base);
    const cut = deepFreeze(reconcileLayout(base, layout, own, keep));
    const view: View = {
      ...{ on, own, was: past ? readBase(past) : NO_READING },
      said: (key) => (Object.hasOwn(layout, key) ? (layout[key] ?? NOTHING) : NOTHING),
      saw: past ? readBase(draw(past, layout, own)) : NO_READING,
      now: readBase(draw(base, cut, own)),
      open: readBase(draw(base, Object.fromEntries(unhidden), own)),
      must: new Set(mustShow(on, after, keepVisible).map(({ key, id }) => at(key, id))),
    };
    const note = (rule: number, wrong: string | undefined) => {
      if (wrong !== undefined && !found.has(rule)) found.set(rule, wrong);
    };
    for (const box of on.boxes.values()) {
      note(1, newThing(view, box, seen));
      note(2, backAgain(view, box, seen));
      note(3, reordered(view, box, seen));
      note(4, lost(view, box));
    }
    note(5, cutDiffers(pair, layer, view));
    count(pair, view, seen);
  }
  for (const name of seen) tally.add(name);
  return found;
}

describe('a layer and 5,000 generated changes of the app under it', () => {
  let found: Findings = new Map();
  let counts: Record<string, number> = {};
  beforeAll(() => {
    found = prove({ seed: SEED, count: PAIRS, thrown: 1 }, make, judge);
    counts = { ...tally.counts };
  }, 240_000);
  const nothing = (rule: number) => expect(found.get(rule) ?? 'nothing').toBe('nothing');
  const reached = (name: string, least: number) =>
    expect(counts[name] ?? 0, name).toBeGreaterThanOrEqual(least);

  it('follows 1: what is new is drawn, behind its nearest neighbour of the order of the admin', () => {
    nothing(1);
    reached('real', PAIRS);
    reached('a new thing', 1000);
    reached('a new thing behind a placed one', 500);
    reached('a new field behind own ones', 10);
  });

  it('follows 2: nothing hidden is back, but the last one and what must stay now', () => {
    nothing(2);
    reached('a hidden thing that is still there', 1000);
    for (const why of ['that must stay now', 'that is the last one']) {
      reached(`a hidden thing ${why}`, 50);
    }
    reached('the last item of a kept group', 5);
  });

  it('follows 3: what the user placed keeps its order, fields in each section', () => {
    nothing(3);
    reached('an order that holds', 1000);
    reached('a section emptied by a role, in an order', 500);
    reached('a section added', 100);
    reached('a field moved to another section', 50);
    reached('an own field in a section before the last', 100);
  });

  it('follows 4: nothing is lost that the user did not hide', () => {
    nothing(4);
    reached('an own field drawn', 1000);
    reached('a hidden group', 1000);
    reached('an emptied section', 500);
  });

  it('follows 5: the cut layout draws the same as the uncut one', () => {
    nothing(5);
  });
});
