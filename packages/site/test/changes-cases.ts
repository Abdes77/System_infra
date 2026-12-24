// Generated cases for the changes of a document, from a fixed start: pairs (a document and the same
// after one to ten edits of every kind, made here by hand and not with `applySiteChanges`) and
// random lists. Used by `changes.test.ts` and `changes.slow.test.ts`.
import { canonicalJson } from '@erp/workflow/canonical';
import { DATA_SAMPLES, SAMPLES } from '../src/examples/samples.ts';
import {
  applySiteChanges,
  canonicalSite,
  diffSites,
  PARTS,
  type SiteChange,
  type SiteDoc,
  type SiteSection,
} from '../src/index.ts';
import { hostileSite, valueAt } from './support/hostile.ts';

type Mutable<T> = T extends object ? { -readonly [K in keyof T]: Mutable<T[K]> } : T;
type Doc = Mutable<SiteDoc>;
type Section = Mutable<SiteSection>;

export function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    for (const member of Object.values(value)) freeze(member);
    Object.freeze(value);
  }
  return value;
}

function dice(seed: number) {
  let state = Math.imul(seed, 0x01000193) ^ 0x2545f491 || 1;
  const int = (below: number) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) % below;
  };
  for (let i = 0; i < 16; i++) int(2);
  return {
    int,
    chance: (percent: number) => int(100) < percent,
    pick: <T>(from: readonly T[]): T => from[int(from.length)] as T,
    shuffle<T>(from: readonly T[]): T[] {
      const out = [...from];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        [out[i], out[j]] = [out[j] as T, out[i] as T];
      }
      return out;
    },
  };
}
type Dice = ReturnType<typeof dice>;

interface Pool {
  docs: readonly SiteDoc[];
  sections: readonly SiteSection[];
}

export function makePool(size: number): Pool {
  const input = { parts: PARTS, samples: SAMPLES, loaded: DATA_SAMPLES };
  const docs = Array.from({ length: size }, (_, i) => freeze(hostileSite(i + 1, input).doc));
  return { docs, sections: docs.flatMap((d) => d.pages.flatMap((p) => p.sections)) };
}

const allSections = (doc: Doc) =>
  doc.pages.flatMap((page) => page.sections.map((section) => ({ page, section })));

const slots = (section: Section) =>
  PARTS.find((p) => p.key === section.part)?.texts(section.content) ?? [];

let fresh = 0;
/** A section of the pool under an id no document has. */
const freshSection = (d: Dice, pool: Pool): Section => ({
  ...(structuredClone(d.pick(pool.sections)) as Section),
  id: `n${fresh++}`,
});

const insert = <T>(d: Dice, list: T[], item: T) => list.splice(d.int(list.length + 1), 0, item);

function others(d: Dice, doc: Doc, key: string): true {
  const which = d.int(3);
  if (which === 0) doc.nav = d.shuffle(doc.nav).slice(d.int(2));
  if (which === 1) doc.footer = [...doc.footer, key];
  if (which === 2) doc.languages = d.shuffle(doc.languages);
  return true;
}

/** One random edit; false when this document has nothing for the kind drawn. */
function edit(d: Dice, doc: Doc, pool: Pool): boolean {
  const all = allSections(doc);
  const one = all.length > 0 ? d.pick(all) : undefined;
  const page = d.pick(doc.pages);
  const take = () => {
    const { page: from, section } = one as (typeof all)[number];
    from.sections.splice(from.sections.indexOf(section), 1);
    return section;
  };
  const textSlot = () => {
    const found = one ? slots(one.section) : [];
    if (found.length === 0) return undefined;
    const { path } = d.pick(found);
    return valueAt(one?.section.content, path) as Record<string, string> | undefined;
  };
  switch (d.int(19)) {
    case 0: {
      const text = textSlot();
      const language = text && d.pick(Object.keys(text));
      if (!text || language === undefined) return false;
      text[language] = `changed ${d.int(1000)}`;
      return true;
    }
    case 1: {
      const text = textSlot();
      if (!text || Object.keys(text).length < 2) return false;
      delete text[d.pick(Object.keys(text))];
      return true;
    }
    case 2: {
      const text = textSlot();
      if (!text) return false;
      text[d.pick(['fi', 'nl', 'it'])] = 'added';
      return true;
    }
    case 3: {
      if (!one) return false;
      const same = pool.sections.filter((s) => s.part === one.section.part);
      one.section.content = structuredClone(d.pick(same).content);
      return true;
    }
    case 4: {
      // Another part under the same id.
      if (!one) return false;
      const other = d.pick(pool.sections.filter((s) => s.part !== one.section.part));
      const { part, variant, content } = structuredClone(other);
      Object.assign(one.section, { part, variant, content });
      return true;
    }
    case 5:
      if (!one) return false;
      one.section.variant = d.pick(['plain', 'picture', 'split']);
      return true;
    case 6:
      if (!one) return false;
      one.section.facts = d.chance(50) ? [...one.section.facts, `f${d.int(9)}`] : [];
      return true;
    case 7:
      insert(d, page.sections, freshSection(d, pool));
      return true;
    case 8:
      if (!one) return false;
      take();
      return true;
    case 9:
      if (!one) return false;
      insert(d, d.pick(doc.pages).sections, take());
      return true;
    case 10: {
      if (all.length < 2 || !one) return false;
      const two = d.pick(all);
      const i = one.page.sections.indexOf(one.section);
      const j = two.page.sections.indexOf(two.section);
      one.page.sections[i] = two.section;
      two.page.sections[j] = one.section;
      return true;
    }
    case 11: {
      // A new page, which may take a section from an old one.
      const sections = d.chance(70) ? [freshSection(d, pool)] : [];
      if (one && d.chance(60)) insert(d, sections, take());
      const key = `n${fresh++}`;
      insert(d, doc.pages, { ...structuredClone(page), key, path: key, sections });
      return true;
    }
    case 12: {
      // A page goes; one of its sections may move to another first.
      if (doc.pages.length < 2) return false;
      doc.pages.splice(doc.pages.indexOf(page), 1);
      const [first] = page.sections;
      if (first && d.chance(60)) insert(d, d.pick(doc.pages).sections, first);
      return true;
    }
    case 13:
      doc.pages = d.shuffle(doc.pages);
      return true;
    case 14:
      Object.assign(
        page,
        d.pick([
          { title: { ...page.title, en: `title ${d.int(1000)}` } },
          { description: {} },
          { path: `p${d.int(1000)}` },
          { noindex: !page.noindex },
        ]),
      );
      return true;
    case 15:
      doc.design = structuredClone(d.pick(pool.docs).design) as Doc['design'];
      return true;
    case 16:
      doc.name = `name ${d.int(1000)}`;
      return true;
    case 17:
      doc.legal = structuredClone(d.pick(pool.docs).legal);
      return true;
    default:
      return others(d, doc, page.key);
  }
}

export function makePair(seed: number, pool: Pool): [SiteDoc, SiteDoc] {
  const d = dice(seed);
  const a = d.pick(pool.docs);
  const b = structuredClone(a) as Doc;
  for (let n = 1 + d.int(10); n > 0; ) if (edit(d, b, pool)) n--;
  return [a, freeze(b as SiteDoc)];
}

/** How many of `from` cannot stay where they are when the order becomes that of `to`. */
function movers(from: readonly string[], to: readonly string[]): number {
  const both = from.filter((x) => to.includes(x));
  const runs: number[] = [];
  for (const [i, x] of both.entries()) {
    const shorter = runs.filter((_, j) => to.indexOf(both[j] as string) < to.indexOf(x));
    runs[i] = 1 + Math.max(0, ...shorter);
  }
  return both.length - Math.max(0, ...runs);
}

/** Null when the list names what is equal in both documents only to move it, and only if it must. */
function needlessFault(a: SiteDoc, b: SiteDoc, changes: readonly SiteChange[]): string | null {
  const same = (x: unknown, y: unknown) =>
    x !== undefined && y !== undefined && canonicalJson(x) === canonicalJson(y);
  const inB = new Map(
    allSections(b as Doc).map(({ page, section }) => [section.id, { page, section }]),
  );
  const equalOnes = allSections(a as Doc).filter((x) =>
    same(x.section, inB.get(x.section.id)?.section),
  );
  const ids = new Set(equalOnes.map((x) => x.section.id));
  let needed = equalOnes.filter((x) => inB.get(x.section.id)?.page.key !== x.page.key).length;
  const heads: string[] = [];
  for (const page of a.pages) {
    const next = b.pages.find((p) => p.key === page.key);
    if (!next) continue;
    if (same({ ...page, sections: [] }, { ...next, sections: [] })) heads.push(page.key);
    const equalIds = (of: typeof page) => of.sections.map((s) => s.id).filter((id) => ids.has(id));
    needed += movers(equalIds(page), equalIds(next));
  }
  let moved = 0;
  let placed = 0;
  for (const c of changes) {
    if (c.op === 'setPage' && heads.includes(c.page)) placed++;
    if (!('section' in c) || !ids.has(typeof c.section === 'string' ? c.section : c.section.id)) {
      continue;
    }
    if (c.op !== 'moveSection') return `${c.op} names an equal section`;
    moved++;
  }
  if (moved !== needed) return `moves ${moved} equal sections, not ${needed}`;
  const pages = movers(
    heads,
    b.pages.map((p) => p.key),
  );
  if (placed !== pages) return `names ${placed} equal pages, not ${pages}`;
  if (same(a.design, b.design) && changes.some((c) => c.op === 'setDesign')) return 'equal design';
  return null;
}

/**
 * Null when the list from `a` to `b` leads there without naming what it need not, and `a` to itself
 * takes none.
 */
export function pairFault(seed: number, pool: Pool): string | null {
  const [a, b] = makePair(seed, pool);
  const before = canonicalSite(a);
  const changes = freeze(diffSites(a, b));
  const made = applySiteChanges(a, changes);
  if (canonicalSite(made) !== canonicalSite(b)) return `pair ${seed}: another document`;
  if (canonicalSite(a) !== before) return `pair ${seed}: the input changed`;
  const needless = needlessFault(a, b, changes);
  if (needless) return `pair ${seed}: ${needless}`;
  if (diffSites(a, a).length > 0) return `pair ${seed}: changes from a document to itself`;
  if (diffSites(b, structuredClone(b)).length > 0) return `pair ${seed}: changes to an equal one`;
  return null;
}

/** One change that can be made to `doc`, or null when the kind drawn has nothing to act on. */
function randomChange(d: Dice, doc: SiteDoc, pool: Pool): SiteChange | null {
  const all = allSections(doc as Doc);
  const one = all.length > 0 ? d.pick(all).section : undefined;
  const page = d.pick(doc.pages);
  const places = (list: readonly unknown[]) => d.int(list.length + 1);
  switch (d.int(11)) {
    case 0: {
      const found = one ? slots(one) : [];
      if (!one || found.length === 0) return null;
      const { path, text } = d.pick(found);
      const languages = Object.keys(text);
      if (languages.length === 0) return null;
      const language = d.pick(languages);
      return { op: 'replaceText', section: one.id, path, language, text: `new ${d.int(99)}` };
    }
    case 1:
      return one
        ? {
            op: 'replaceContent',
            section: one.id,
            content: d.pick(pool.sections).content,
            facts: [],
          }
        : null;
    case 2:
      return one ? { op: 'setVariant', section: one.id, variant: 'plain' } : null;
    case 3: {
      const section = freshSection(d, pool);
      return { op: 'addSection', page: page.key, index: places(page.sections), section };
    }
    case 4:
      return one ? { op: 'removeSection', section: one.id } : null;
    case 5: {
      if (!one) return null;
      const index = places(page.sections.filter((s) => s.id !== one.id));
      return { op: 'moveSection', section: one.id, page: page.key, index };
    }
    case 6: {
      const sections = [freshSection(d, pool)];
      const added = { ...page, key: `n${fresh++}`, sections };
      return { op: 'addPage', index: places(doc.pages), page: added };
    }
    case 7:
      return doc.pages.length > 1 ? { op: 'removePage', page: page.key } : null;
    case 8:
      return { op: 'setDesign', design: d.pick(pool.docs).design };
    case 9: {
      const { path, title, description, noindex } = d.chance(50) ? page : d.pick(doc.pages);
      const index = d.int(doc.pages.length);
      return { op: 'setPage', page: page.key, index, path, title, description, noindex };
    }
    default: {
      const { languages, legal, nav, footer } = doc;
      return { op: 'setSite', name: `n${d.int(9)}`, languages, legal, nav, footer };
    }
  }
}

/** Null when a random list leaves what it does not name as the same object with the same text. */
export function listFault(seed: number, pool: Pool): string | null {
  const d = dice(~seed);
  const a = d.pick(pool.docs);
  const before = canonicalSite(a);
  const changes: SiteChange[] = [];
  let work = a;
  for (let n = 1 + d.int(8); n > 0; ) {
    const next = randomChange(d, work, pool);
    if (!next) continue;
    changes.push(next);
    work = applySiteChanges(work, [next]);
    n--;
  }
  const made = applySiteChanges(a, freeze(changes));
  if (canonicalSite(made) !== canonicalSite(work)) return `list ${seed}: at once is not in steps`;
  if (canonicalSite(a) !== before) return `list ${seed}: the input changed`;

  const sections = new Set<string>();
  const pages = new Set<string>();
  for (const c of changes) {
    if ('section' in c) sections.add(typeof c.section === 'string' ? c.section : c.section.id);
    if (c.op === 'addSection' || c.op === 'removePage' || c.op === 'setPage') pages.add(c.page);
    if (c.op === 'moveSection') pages.add(c.page);
    if (c.op === 'addPage') pages.add(c.page.key);
  }
  const madeSections = new Map(made.pages.flatMap((p) => p.sections.map((s) => [s.id, s])));
  for (const { section } of allSections(a as Doc)) {
    const now = madeSections.get(section.id);
    if (sections.has(section.id) || !now) continue;
    if (now !== section || canonicalJson(now) !== canonicalJson(section)) {
      return `list ${seed}: section ${section.id} is another`;
    }
  }
  for (const page of a.pages) {
    const now = made.pages.find((p) => p.key === page.key);
    if (!now || pages.has(page.key)) continue;
    if ([...page.sections, ...now.sections].some((s) => sections.has(s.id))) continue;
    if (now !== page) return `list ${seed}: page ${page.key} is another`;
  }
  const named = (op: SiteChange['op']) => changes.some((c) => c.op === op);
  if (!named('setDesign') && made.design !== a.design) return `list ${seed}: another design`;
  if (!named('setSite') && (made.legal !== a.legal || made.nav !== a.nav)) {
    return `list ${seed}: another site`;
  }
  return null;
}

/** The faults of `count` pairs and `count` lists. */
export function faults(pool: Pool, count: number, one: typeof pairFault): string[] {
  const out: string[] = [];
  for (let seed = 1; seed <= count; seed++) {
    const fault = one(seed, pool);
    if (fault) out.push(fault);
  }
  return out;
}
