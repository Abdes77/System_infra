// Changing a document safely: a list of changes, applying one, and the list that leads from one
// document to another. What a list does not name stays the same object, and so the same bytes.
//
// `applySiteChanges` does not judge what comes out: every caller runs `checkSite` on the result.
// The list may come from a model's answer, so each change is checked against `siteChangeSchema`
// (types only, no limits), and every name from it is looked up among own members only.
import { canonicalJson } from '@erp/workflow/canonical';
import { z } from 'zod';
import {
  SITE_COLOR_ROLES,
  type SiteDesign,
  type SiteDoc,
  type SiteLegal,
  type SitePage,
  type SiteSection,
  type Text,
} from './doc.ts';
import type { PartDef, TextSlot } from './part.ts';
import { PARTS } from './parts/index.ts';

export type SiteChange =
  | {
      op: 'replaceText';
      section: string;
      path: string;
      language: string;
      text: string;
      facts?: readonly string[] | undefined;
    }
  | { op: 'replaceContent'; section: string; content: unknown; facts: readonly string[] }
  | { op: 'setVariant'; section: string; variant: string }
  | { op: 'addSection'; page: string; index: number; section: SiteSection }
  | { op: 'removeSection'; section: string }
  | { op: 'moveSection'; section: string; page: string; index: number }
  | { op: 'addPage'; index: number; page: SitePage }
  | { op: 'removePage'; page: string }
  | { op: 'setDesign'; design: SiteDesign }
  | {
      op: 'setPage';
      page: string;
      index: number;
      path: string;
      title: Text;
      description: Text;
      noindex: boolean;
    }
  | {
      op: 'setSite';
      name: string;
      languages: readonly string[];
      legal: SiteLegal;
      nav: readonly string[];
      footer: readonly string[];
    };

export type SiteChangeCode =
  | 'bad_change'
  | 'section_unknown'
  | 'page_unknown'
  | 'path_unknown'
  | 'not_a_text'
  | 'id_taken'
  | 'key_taken'
  | 'index_out_of_range';

/** `index` is the number of the change in the list, from 0. */
export class SiteChangeError extends Error {
  readonly index: number;
  readonly code: SiteChangeCode;
  constructor(index: number, code: SiteChangeCode) {
    super(`change ${index}: ${code}`);
    this.name = 'SiteChangeError';
    this.index = index;
    this.code = code;
  }
}

// ---------- the schema of a change ----------

const str = z.string();
const strings = z.array(str);
const words = z.record(str, str);
const content = z.unknown().nonoptional();
// A whole number and in range is judged when the change is applied, with its own code.
const place = z.number();

const section = z.strictObject({ id: str, part: str, variant: str, content, facts: strings });
const page = z.strictObject({
  key: str,
  path: str,
  title: words,
  description: words,
  noindex: z.boolean(),
  sections: z.array(section),
});
const design = z.strictObject({
  colors: z.strictObject(
    Object.fromEntries(SITE_COLOR_ROLES.map((role) => [role, str])) as Record<
      (typeof SITE_COLOR_ROLES)[number],
      typeof str
    >,
  ),
  radius: z.enum(['none', 'small', 'large']),
  font: z.enum(['system', 'manrope', 'alexandria']),
  density: z.enum(['airy', 'normal']),
  header: z.enum(['bar', 'center']),
});
const legal = z.strictObject({
  companyName: str,
  address: str,
  email: str,
  phone: str.nullable(),
  registerName: str.nullable(),
  registerNumber: str.nullable(),
  vatNumber: str.nullable(),
  supervisor: str.nullable(),
});

const change = <O extends string, S extends z.ZodRawShape>(op: O, shape: S) =>
  z.strictObject({ op: z.literal(op), ...shape });

export const siteChangeSchema: z.ZodType<SiteChange> = z.discriminatedUnion('op', [
  change('replaceText', {
    section: str,
    path: str,
    language: str,
    text: str,
    facts: strings.optional(),
  }),
  change('replaceContent', { section: str, content, facts: strings }),
  change('setVariant', { section: str, variant: str }),
  change('addSection', { page: str, index: place, section }),
  change('removeSection', { section: str }),
  change('moveSection', { section: str, page: str, index: place }),
  change('addPage', { index: place, page }),
  change('removePage', { page: str }),
  change('setDesign', { design }),
  change('setPage', {
    page: str,
    index: place,
    path: str,
    title: words,
    description: words,
    noindex: z.boolean(),
  }),
  change('setSite', { name: str, languages: strings, legal, nav: strings, footer: strings }),
]) as z.ZodType<SiteChange>;

// ---------- small helpers ----------

const parts = new Map<string, PartDef<unknown>>(PARTS.map((part) => [part.key, part]));

/** The texts a part knows in a content; none for a part that is not ours or cannot read it. */
function slotsOf(part: string, of: unknown): readonly TextSlot[] {
  try {
    return parts.get(part)?.texts(of) ?? [];
  } catch {
    return [];
  }
}

/** Whether two values of a document have the same canonical text. */
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined) return false;
  return canonicalJson(a) === canonicalJson(b);
}
/** The old value where the new one says the same, so that it stays the same object. */
const keep = <T>(old: T, next: T): T => (equal(old, next) ? old : next);

type Tree = Record<string, unknown>;
const isTree = (value: unknown): value is Tree => typeof value === 'object' && value !== null;
const FORBIDDEN = new Set(['__proto__', 'constructor', 'length']);
const INDEX = /^(?:0|[1-9][0-9]*)$/;

/** Whether `name` is an own member that a path or a language may name. */
const member = (node: unknown, name: string): node is Tree =>
  isTree(node) &&
  !FORBIDDEN.has(name) &&
  (!Array.isArray(node) || INDEX.test(name)) &&
  Object.hasOwn(node, name);

/** A copy of `root` with `value` at the end of `steps`, which all exist; the rest is shared. */
function put(root: unknown, steps: readonly string[], value: unknown): unknown {
  const [step, ...rest] = steps;
  if (step === undefined) return value;
  const copy = (Array.isArray(root) ? root.slice() : { ...(root as Tree) }) as Tree;
  copy[step] = put(copy[step], rest, value);
  return copy;
}

function inserted<T>(list: readonly T[], at: number, item: T): T[] {
  const out = list.slice();
  out.splice(at, 0, item);
  return out;
}

// ---------- applying ----------

type Fail = (code: SiteChangeCode) => never;

function placeIn(index: number, length: number, fail: Fail): number {
  if (!Number.isInteger(index) || index < 0 || index > length) fail('index_out_of_range');
  return index;
}

function pageAt(doc: SiteDoc, key: string, fail: Fail): number {
  const at = doc.pages.findIndex((p) => p.key === key);
  return at === -1 ? fail('page_unknown') : at;
}

function find(doc: SiteDoc, id: string, fail: Fail) {
  for (const [p, one] of doc.pages.entries()) {
    const s = one.sections.findIndex((x) => x.id === id);
    if (s !== -1) return { p, s, page: one, section: one.sections[s] as SiteSection };
  }
  return fail('section_unknown');
}

const withSections = (doc: SiteDoc, p: number, sections: readonly SiteSection[]): SiteDoc => ({
  ...doc,
  pages: doc.pages.with(p, { ...(doc.pages[p] as SitePage), sections }),
});

function withSection(
  doc: SiteDoc,
  id: string,
  fail: Fail,
  next: (old: SiteSection) => SiteSection,
) {
  const found = find(doc, id, fail);
  return withSections(doc, found.p, found.page.sections.with(found.s, next(found.section)));
}

const idsOf = (doc: SiteDoc): Set<string> =>
  new Set(doc.pages.flatMap((p) => p.sections.map((s) => s.id)));

function replaceText(
  old: SiteSection,
  { path, language, text, facts }: Extract<SiteChange, { op: 'replaceText' }>,
  fail: Fail,
): SiteSection {
  const steps = path.split('.');
  let node: unknown = old.content;
  for (const step of steps) {
    if (!member(node, step)) fail('path_unknown');
    node = (node as Tree)[step];
  }
  if (!isTree(node) || !slotsOf(old.part, old.content).some((slot) => slot.path === path)) {
    fail('not_a_text');
  }
  // Only a language the text already has: none is added here.
  if (!member(node, language)) fail('path_unknown');
  return {
    ...old,
    content: put(old.content, [...steps, language], text),
    facts: facts === undefined ? old.facts : keep(old.facts, facts),
  };
}

function applyOne(doc: SiteDoc, c: SiteChange, fail: Fail): SiteDoc {
  switch (c.op) {
    case 'replaceText':
      return withSection(doc, c.section, fail, (old) => replaceText(old, c, fail));
    case 'replaceContent':
      return withSection(doc, c.section, fail, (old) => ({
        ...old,
        content: c.content,
        facts: keep(old.facts, c.facts),
      }));
    case 'setVariant':
      return withSection(doc, c.section, fail, (old) => ({ ...old, variant: c.variant }));
    case 'addSection': {
      const p = pageAt(doc, c.page, fail);
      if (idsOf(doc).has(c.section.id)) fail('id_taken');
      const { sections } = doc.pages[p] as SitePage;
      const at = placeIn(c.index, sections.length, fail);
      return withSections(doc, p, inserted(sections, at, c.section));
    }
    case 'removeSection': {
      const found = find(doc, c.section, fail);
      return withSections(doc, found.p, found.page.sections.toSpliced(found.s, 1));
    }
    case 'moveSection': {
      const found = find(doc, c.section, fail);
      const target = pageAt(doc, c.page, fail);
      const out = withSections(doc, found.p, found.page.sections.toSpliced(found.s, 1));
      const { sections } = out.pages[target] as SitePage;
      const at = placeIn(c.index, sections.length, fail);
      return withSections(out, target, inserted(sections, at, found.section));
    }
    case 'addPage': {
      if (doc.pages.some((p) => p.key === c.page.key)) fail('key_taken');
      const ids = idsOf(doc);
      for (const { id } of c.page.sections) {
        if (ids.has(id)) fail('id_taken');
        ids.add(id);
      }
      const at = placeIn(c.index, doc.pages.length, fail);
      return { ...doc, pages: inserted(doc.pages, at, c.page) };
    }
    case 'removePage':
      return { ...doc, pages: doc.pages.toSpliced(pageAt(doc, c.page, fail), 1) };
    case 'setDesign':
      return { ...doc, design: c.design };
    case 'setPage': {
      const p = pageAt(doc, c.page, fail);
      const old = doc.pages[p] as SitePage;
      const rest = doc.pages.toSpliced(p, 1);
      const at = placeIn(c.index, rest.length, fail);
      const next: SitePage = {
        ...old,
        path: c.path,
        title: keep(old.title, c.title),
        description: keep(old.description, c.description),
        noindex: c.noindex,
      };
      const same =
        next.path === old.path &&
        next.title === old.title &&
        next.description === old.description &&
        next.noindex === old.noindex;
      return { ...doc, pages: inserted(rest, at, same ? old : next) };
    }
    case 'setSite':
      return {
        ...doc,
        name: c.name,
        languages: keep(doc.languages, c.languages),
        legal: keep(doc.legal, c.legal),
        nav: keep(doc.nav, c.nav),
        footer: keep(doc.footer, c.footer),
      };
  }
}

/**
 * The document with the changes made, in order. The input is not changed; every section, page and
 * design that no change touches is the same object. Throws `SiteChangeError` at the first change
 * that cannot be made, and then nothing was applied.
 *
 * It does not judge the result: run `checkSite` on it. `removePage` leaves `nav` and addresses that
 * name the page, and the check then says `page_unknown`.
 */
export function applySiteChanges(doc: SiteDoc, changes: readonly SiteChange[]): SiteDoc {
  if (!Array.isArray(changes)) throw new SiteChangeError(0, 'bad_change');
  let out = doc;
  for (let i = 0; i < changes.length; i++) {
    const fail: Fail = (code) => {
      throw new SiteChangeError(i, code);
    };
    const one: unknown = changes[i];
    // The change as given, not the parsed copy: what it brings is put into the document as it is.
    if (!siteChangeSchema.safeParse(one).success) fail('bad_change');
    out = applyOne(out, one as SiteChange, fail);
  }
  return out;
}

// ---------- the difference ----------

/**
 * The names that can stay where they are: the heaviest run of `current` that is already in the
 * order of `wanted`. What is equal in both documents weighs more than all the rest together: it must
 * not be named while something new or changed, which the list names anyway, could move instead.
 */
function stayers(
  current: readonly string[],
  wanted: readonly string[],
  equalInBoth: (name: string) => boolean,
): Set<string> {
  const rank = new Map(wanted.map((name, i) => [name, i]));
  const runs: { rank: number; weight: number; names: string[] }[] = [];
  let best: (typeof runs)[number] | undefined;
  for (const name of current) {
    const r = rank.get(name);
    if (r === undefined) continue;
    let before: (typeof runs)[number] | undefined;
    for (const run of runs) {
      if (run.rank < r && run.weight > (before?.weight ?? 0)) before = run;
    }
    const run = {
      rank: r,
      weight: (before?.weight ?? 0) + (equalInBoth(name) ? wanted.length + 1 : 1),
      names: [...(before?.names ?? []), name],
    };
    runs.push(run);
    if (run.weight > (best?.weight ?? 0)) best = run;
  }
  return new Set(best?.names);
}

/** The place right after the nearest name before `wanted[i]` that is in the list; else 0. */
function after(list: readonly string[], wanted: readonly string[], i: number): number {
  for (let j = i - 1; j >= 0; j--) {
    const at = list.indexOf(wanted[j] as string);
    if (at !== -1) return at + 1;
  }
  return 0;
}

/** The texts to write so that `from` becomes `to`, or null when that takes more than texts. */
function textChanges(from: SiteSection, to: SiteSection): SiteChange[] | null {
  const out: Extract<SiteChange, { op: 'replaceText' }>[] = [];
  let made: unknown = from.content;
  for (const { path, text } of slotsOf(from.part, from.content)) {
    const steps = path.split('.');
    let target: unknown = to.content;
    for (const step of steps) target = member(target, step) ? target[step] : undefined;
    if (!isTree(target) || !isTree(text)) continue;
    const languages = Object.keys(text);
    if (
      languages.length !== Object.keys(target).length ||
      !languages.every((language) => member(target, language))
    ) {
      return null;
    }
    for (const language of languages) {
      const next = target[language];
      if (next === text[language] || typeof next !== 'string') continue;
      out.push({ op: 'replaceText', section: from.id, path, language, text: next });
      made = put(made, [...steps, language], next);
    }
  }
  const [first] = out;
  if (first === undefined || !equal(made, to.content)) return null;
  if (!equal(from.facts, to.facts)) first.facts = to.facts;
  return out;
}

const sectionsOf = (doc: SiteDoc) => {
  const out = new Map<string, { section: SiteSection; page: string }>();
  for (const p of doc.pages) {
    for (const s of p.sections) if (!out.has(s.id)) out.set(s.id, { section: s, page: p.key });
  }
  return out;
};

const head = ({ path, title, description, noindex }: SitePage) => ({
  path,
  title,
  description,
  noindex,
});

/**
 * The changes that lead from `a` to `b`; none for equal documents. The order of the kinds is fixed,
 * any other breaks: an id must be free before it is added again, a page must exist before something
 * moves into it, and must be empty of what stays before it goes. Every `index` is found on a working
 * copy that has the list so far applied.
 *
 * It never fails. A document with an id or a page key twice is none the check accepts; for one, a
 * change that cannot be made is left out.
 */
export function diffSites(a: SiteDoc, b: SiteDoc): SiteChange[] {
  const out: SiteChange[] = [];
  let work = a;
  const emit = (c: SiteChange) => {
    try {
      work = applySiteChanges(work, [c]);
      out.push(c);
    } catch (error) {
      if (!(error instanceof SiteChangeError)) throw error;
    }
  };
  const before = sectionsOf(a);
  const wanted = sectionsOf(b);
  const pagesA = new Set(a.pages.map((p) => p.key));
  const pagesB = new Set(b.pages.map((p) => p.key));
  /** Whether a section of `a` lives on into `b`. */
  const stays = (id: string) => {
    const from = before.get(id);
    return from !== undefined && from.section.part === wanted.get(id)?.section.part;
  };
  /** Whether a section says the same in both, wherever it stands. */
  const unchanged = (id: string) => equal(before.get(id)?.section, wanted.get(id)?.section);
  const pageOfWork = (key: string) => work.pages.find((p) => p.key === key);
  const sectionIds = (key: string) => pageOfWork(key)?.sections.map((s) => s.id) ?? [];

  // 1. Sections that are gone or have another part.
  for (const [id, from] of before) {
    if (!stays(id) && (wanted.has(id) || pagesB.has(from.page))) {
      emit({ op: 'removeSection', section: id });
    }
  }
  // 2. New pages, with their new sections only.
  const keysB = b.pages.map((p) => p.key);
  for (const [i, next] of b.pages.entries()) {
    if (pagesA.has(next.key)) continue;
    const index = after(
      work.pages.map((p) => p.key),
      keysB,
      i,
    );
    const sections = next.sections.filter((s) => !stays(s.id));
    emit({ op: 'addPage', index, page: { ...next, sections } });
  }
  // 3. New sections on pages that were there.
  for (const next of b.pages) {
    if (!pagesA.has(next.key)) continue;
    const ids = next.sections.map((s) => s.id);
    for (const [i, s] of next.sections.entries()) {
      if (stays(s.id)) continue;
      const index = after(sectionIds(next.key), ids, i);
      emit({ op: 'addSection', page: next.key, index, section: s });
    }
  }
  // 4. Sections that stand elsewhere.
  for (const next of b.pages) {
    const ids = next.sections.map((s) => s.id);
    const still = stayers(sectionIds(next.key), ids, unchanged);
    for (const [i, id] of ids.entries()) {
      if (still.has(id)) continue;
      const others = sectionIds(next.key).filter((x) => x !== id);
      emit({ op: 'moveSection', section: id, page: next.key, index: after(others, ids, i) });
    }
  }
  // 5. Pages that are gone.
  for (const key of pagesA) if (!pagesB.has(key)) emit({ op: 'removePage', page: key });
  // 6. What a page says of itself, and its place.
  const sameHead = new Set<string>();
  for (const next of b.pages) {
    const old = a.pages.find((p) => p.key === next.key);
    if (old !== undefined && equal(head(old), head(next))) sameHead.add(next.key);
  }
  const still = stayers(
    work.pages.map((p) => p.key),
    keysB,
    (key) => sameHead.has(key),
  );
  for (const [i, next] of b.pages.entries()) {
    const old = pageOfWork(next.key);
    if (old === undefined || (still.has(next.key) && equal(head(old), head(next)))) continue;
    const keys = work.pages.map((p) => p.key);
    const index = still.has(next.key)
      ? keys.indexOf(next.key)
      : after(
          keys.filter((key) => key !== next.key),
          keysB,
          i,
        );
    emit({ op: 'setPage', page: next.key, index, ...head(next) });
  }
  // 7. What a section says and how it looks.
  for (const [id, { section: to }] of wanted) {
    if (!stays(id)) continue;
    const from = (before.get(id) as { section: SiteSection }).section;
    if (from.variant !== to.variant) emit({ op: 'setVariant', section: id, variant: to.variant });
    if (equal(from.content, to.content) && equal(from.facts, to.facts)) continue;
    const texts = textChanges(from, to);
    if (texts) for (const c of texts) emit(c);
    else emit({ op: 'replaceContent', section: id, content: to.content, facts: to.facts });
  }
  // 8. and 9. The looks and the facts of the whole site.
  if (!equal(a.design, b.design)) emit({ op: 'setDesign', design: b.design });
  const { name, languages, legal: of, nav, footer } = b;
  const site = { name, languages, legal: of, nav, footer };
  const old = {
    name: a.name,
    languages: a.languages,
    legal: a.legal,
    nav: a.nav,
    footer: a.footer,
  };
  if (!equal(old, site)) emit({ op: 'setSite', ...site });
  return out;
}
