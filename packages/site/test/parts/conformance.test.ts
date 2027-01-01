// @vitest-environment node
// Holds every part a document can name to the rules, those of other tracks too. A part needs
// nothing here but its line in `PARTS` and its samples in `src/examples/samples.ts`.
// The parts of `WRONG_PARTS` prove that each rule bites, the honest test parts that none bites them.
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Inline, parseMarkdown } from '@erp/blocks/blocks/text/markdown';
import { isFeatureKey } from '@erp/config';
import { DomUtils, type parseDocument } from 'htmlparser2';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { createSiteCheck } from '../../src/check/index.ts';
import { DATA_SAMPLES, SAMPLES } from '../../src/examples/samples.ts';
import {
  designFrom,
  type FoundField,
  fieldsOf,
  KEY_PATTERN,
  PARTS,
  type PartDef,
  SITE_COLOR_PAIRS,
  SITE_COLOR_ROLES,
  type SiteDoc,
  type Text,
} from '../../src/index.ts';
import { isBlank } from '../../src/limits.ts';
import { createRenderer } from '../../src/render/page.tsx';
import { byClass, one, read, testBase } from '../render/read.ts';
import { type HostileSite, hostileSite, optionsFor, putAt, valueAt } from '../support/hostile.ts';
import { intrusions } from '../support/read-page.ts';
import {
  ALL_PARTS,
  TEST_DATA,
  TEST_SAMPLES,
  THANKING_PART,
  THANKING_SAMPLES,
  WRONG_PARTS,
} from '../support/test-parts.tsx';

/** The parts of presentation: each has two or three variants. */
const PRESENTATION = new Set([
  ...['area', 'contact', 'cta', 'faq', 'gallery', 'hero'],
  ...['hours', 'legal', 'quotes', 'services', 'team', 'text'],
]);
/**
 * The one text that the ordinary page rightly does not show: a form thanks only after a sending, on
 * the page that answers it. There it must be seen, and before it must not.
 */
const AFTER_SENDING = {
  part: 'form',
  path: 'thanks',
  data: { 'form.answer': { state: 'sent' } },
} as const;
const LANGUAGES = ['en', 'ar'] as const;
const HOSTILE_SEEDS = 6;

type Samples = Readonly<Record<string, readonly unknown[]>>;
type Part = PartDef<unknown>;
const own = (from: Samples, key: string): readonly unknown[] =>
  Object.hasOwn(from, key) ? (from[key] ?? []) : [];
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

// ---------- the CSS of a part ----------

const COLOR_NAMES = new Set(
  (
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue ' +
    'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk ' +
    'crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki ' +
    'darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
    'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue ' +
    'dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite ' +
    'gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
    'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen ' +
    'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen ' +
    'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
    'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
    'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
    'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
    'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
    'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen ' +
    'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen ' +
    // Those of the system of the visitor are no colours of the site either.
    'accentcolor accentcolortext activetext buttonborder buttonface buttontext canvas canvastext ' +
    'field fieldtext graytext highlight highlighttext linktext mark marktext selecteditem ' +
    'selecteditemtext visitedtext'
  ).split(' '),
);
const COLOR_FUNCTION =
  /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|device-cmyk)\(/i;
const HOLDS_COLOR =
  /color|background|border|outline|shadow|fill|stroke|decoration|rule|image|mask|filter|emphasis/;
const isColorLiteral = (value: string): boolean =>
  /#[0-9a-f]{3,8}\b/i.test(value) ||
  COLOR_FUNCTION.test(value) ||
  (value.toLowerCase().match(/(?<![\w-])[a-z]+(?![\w(-])/g) ?? []).some((w) => COLOR_NAMES.has(w));

type Declaration = { name: string; value: string };
/** `selectors`: each of a list by itself, because each stands in an area of its own. */
type Block = { selectors: string[]; declarations: Declaration[] };

/** The pieces of a text between separators, brackets kept together. */
function split(text: string, separator: RegExp): string[] {
  const out = [''];
  let depth = 0;
  for (const c of text) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (depth === 0 && separator.test(c)) out.push('');
    else out[out.length - 1] += c;
  }
  return out.map((piece) => piece.trim()).filter((piece) => piece !== '');
}

/** The blocks of a style sheet with their declarations; a nested one has the selectors above it. */
function blocksOf(css: string): Block[] {
  const out: Block[] = [];
  const open: Block[] = [];
  let from = 0;
  // What stands in quotes is no colour, no direction and no end of anything; that it is empty counts.
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/"[^"]+"|'[^']+'/g, '"x"');
  const declare = (until: number) => {
    const declaration = text.slice(from, until);
    const colon = declaration.indexOf(':');
    if (colon === -1) return;
    open.at(-1)?.declarations.push({
      name: declaration.slice(0, colon).trim(),
      value: declaration.slice(colon + 1).trim(),
    });
  };
  for (const { 0: mark, index } of text.matchAll(/[;{}]/g)) {
    if (mark === '{') {
      const prelude = text.slice(from, index).trim();
      const own = prelude.startsWith('@') ? [prelude] : split(prelude, /,/);
      const above = open.at(-1)?.selectors ?? [''];
      const block = {
        selectors: above.flatMap((a) => own.map((selector) => `${a} ${selector}`.trim())),
        declarations: [],
      };
      open.push(block);
      out.push(block);
    } else {
      declare(index);
      if (mark === '}') open.pop();
    }
    from = index + 1;
  }
  return out;
}

function isPhysical({ name, value }: Declaration): boolean {
  if (/(?:^|-)(?:left|right|top|bottom)(?:-|$)/.test(name)) return true;
  if (/(?<![\w-])(?:left|right)(?![\w-])/.test(value)) return true;
  const said = value.replace(/!\s*important\s*$/i, '');
  if (/^(?:(?:scroll-)?(?:margin|padding)|inset|border-(?:width|style|color))$/.test(name)) {
    const [, end, , start = end] = split(said, /\s/);
    return start !== end;
  }
  // The corners go round from the top left one, and a corner that is not said is as the one opposite.
  const isUneven = (radii: string): boolean => {
    const [a, b = a, c = a, d = b] = split(radii, /\s/);
    return a !== b || c !== d;
  };
  return name === 'border-radius' && split(said, /\//).some(isUneven);
}

const ROLES: ReadonlySet<string> = new Set(SITE_COLOR_ROLES);
/** They follow the area they stand in, and are right in each. */
const FOLLOWING = new Set(['anchor', 'ring', 'edge']);
const OTHERS = new Set(['space', 'radius', 'gutter', 'wide', 'font']);
const variablesIn = (value: string): string[] =>
  [...value.matchAll(/var\(\s*--([\w-]+)/g)].map((m) => m[1] as string);
const isPair = (front: string, back: string, min: number): boolean =>
  SITE_COLOR_PAIRS.some(
    (p) =>
      p.min >= min &&
      ((p.front === front && p.back === back) || (p.front === back && p.back === front)),
  );

/** What the variables of `FOLLOWING` are on the page; in a coloured area all are its text colour. */
const ON_PAGE = new Map([
  ['anchor', 'link'],
  ['ring', 'focus'],
  ['edge', 'line'],
]);
const ON_AREA = new Map([
  ['main', 'onMain'],
  ['accent', 'onAccent'],
]);

function pairFaults(selector: string, declarations: readonly Declaration[]): string[] {
  const faults: string[] = [];
  // The innermost area counts.
  const area = [...selector.matchAll(/\.on-(main|accent|surface)(?![\w-])/g)].at(-1)?.[1];
  const onArea = ON_AREA.get(area ?? '');
  const rolesOf = (is: (name: string) => boolean): string[] =>
    declarations
      .filter(({ name }) => is(name))
      .flatMap(({ value }) => variablesIn(value))
      .map((name) => (FOLLOWING.has(name) ? (onArea ?? ON_PAGE.get(name) ?? name) : name))
      .filter((name) => ROLES.has(name));
  const grounds = declarations
    .filter(({ name }) => /^background(?:-color|-image)?$/.test(name))
    .flatMap(({ value }) => variablesIn(value))
    .filter((name) => ROLES.has(name));
  // What a rule does not say is what the page, or the area it names, has.
  const backs = grounds.length > 0 ? grounds : area ? [area] : ['page', 'surface'];
  const judge = (front: string, min: number) => {
    const back = backs.find((b) => !isPair(front, b, min));
    if (back !== undefined) faults.push(`--${front} on --${back}, which is no pair: ${selector}`);
  };
  const texts = rolesOf((name) => name === 'color');
  for (const front of texts) judge(front, 4.5);
  const inherits = !declarations.some(({ name }) => name === 'color');
  // An empty box before or after an element is an ornament and holds no text.
  const isOrnament =
    /::(?:before|after)$/.test(selector) &&
    declarations.some(({ name, value }) => name === 'content' && /^(?:""|'')$/.test(value));
  if (grounds.length > 0 && inherits && !isOrnament) judge(onArea ?? 'text', 4.5);
  const isLine = (name: string) =>
    /^(?:border|outline|column-rule|text-decoration)/.test(name) || /^(?:fill|stroke)$/.test(name);
  // A border in the colour of its own ground is no line.
  for (const front of rolesOf(isLine)) if (!grounds.includes(front)) judge(front, 3);
  return faults;
}

function cssFaults(css: string): string[] {
  const blocks = blocksOf(css);
  const declared = blocks.flatMap((block) => block.declarations);
  const mine = new Set(
    declared.filter((d) => d.name.startsWith('--')).map((d) => d.name.slice('--'.length)),
  );
  const faults: string[] = [];
  for (const declaration of declared) {
    const { name, value } = declaration;
    const text = `${name}:${value}`;
    if ((HOLDS_COLOR.test(name) || name.startsWith('--')) && isColorLiteral(value)) {
      faults.push(`a colour literal: ${text}`);
    }
    if (isPhysical(declaration)) faults.push(`a physical direction: ${text}`);
    const used = variablesIn(value);
    if (name.startsWith('--')) {
      const variable = name.slice(2);
      const isOurs = ROLES.has(variable) || FOLLOWING.has(variable) || OTHERS.has(variable);
      if (isOurs) faults.push(`sets a variable of the site: ${text}`);
      // Behind a name of its own a colour could stand on any other.
      else if (used.some((v) => ROLES.has(v) || FOLLOWING.has(v))) {
        faults.push(`a colour under a name of its own: ${text}`);
      }
    }
    for (const v of used) {
      if (!ROLES.has(v) && !FOLLOWING.has(v) && !OTHERS.has(v) && !mine.has(v)) {
        faults.push(`no variable --${v}: ${text}`);
      }
    }
  }
  const pairsOf = ({ selectors, declarations }: Block) =>
    selectors.flatMap((selector) => pairFaults(selector, declarations));
  return [...faults, ...blocks.flatMap(pairsOf)].map((fault) => `css: ${fault}`);
}

// ---------- the samples of a part ----------

/** Whether every member a schema knows has a value; of a list one full item is enough. */
function isFilled(schema: z.core.$ZodType, value: unknown): boolean {
  if (value === undefined || value === null) return false;
  const { def } = (schema as z.core.$ZodTypes)._zod;
  switch (def.type) {
    case 'object':
      return Object.entries(def.shape).every(
        ([name, inner]) => isObject(value) && isFilled(inner, value[name]),
      );
    case 'array':
      return Array.isArray(value) && value.some((item) => isFilled(def.element, item));
    case 'union':
      return def.options.some(
        (option) => (option as z.ZodType).safeParse(value).success && isFilled(option, value),
      );
    case 'optional':
    case 'nullable':
      return isFilled(def.innerType, value);
    default:
      return value !== '';
  }
}

const isText = ({ kind }: FoundField) => kind === 'text' || kind === 'markdown';

function sampleFaults(part: Part, samples: readonly unknown[]): string[] {
  if (samples.length === 0) return ['no sample in src/examples/samples.ts'];
  const faults: string[] = [];
  for (const [i, sample] of samples.entries()) {
    const say = (what: string) => faults.push(`sample ${i}: ${what}`);
    const result = part.schema.safeParse(sample);
    if (!result.success) {
      say(`refused, ${result.error.issues.map((x) => `${x.path.join('.')} ${x.message}`)}`);
      continue;
    }
    const fields = fieldsOf(part.schema, sample).filter(isText);
    const slots = new Map(part.texts(sample).map((slot) => [slot.path, slot]));
    for (const { path, value, kind, max } of fields) {
      for (const language of LANGUAGES) {
        if (isBlank((value as Text)[language] ?? '')) say(`${path} has no ${language}`);
      }
      const slot = slots.get(path);
      if (slot === undefined) say(`\`texts\` lacks ${path}`);
      else if (
        slot.text !== value ||
        slot.max > max ||
        (kind === 'markdown') !== (slot.markdown === true)
      ) {
        say(`\`texts\` says something else of ${path} than the schema`);
      }
    }
  }
  if (faults.length === 0 && !samples.some((sample) => isFilled(part.schema, sample))) {
    faults.push('no sample with every member filled');
  }
  return faults;
}

// ---------- a page with one section ----------

/** A site whose front page holds one content of a part, and every page the content leads to. */
function siteWith(part: Part, variant: string, content: unknown): SiteDoc {
  const text = (word: string): Text => ({ en: `The ${word}`, ar: `صفحة ${word}` });
  const page = (key: string, sections: SiteDoc['pages'][0]['sections'] = []) => ({
    key,
    path: key === 'home' ? '/' : `/p-${key}`,
    title: text(key),
    description: text(`words of ${key}`),
    noindex: false,
    sections,
  });
  const keys = fieldsOf(part.schema, content)
    .filter(({ kind, value }) => kind === 'address' && KEY_PATTERN.test(String(value)))
    .map(({ value }) => String(value));
  return {
    format: 1,
    name: 'A site',
    languages: LANGUAGES,
    design: {
      colors: designFrom({ main: null, accent: null, dark: false }),
      radius: 'small',
      font: 'system',
      density: 'normal',
      header: 'bar',
    },
    legal: {
      companyName: 'A company',
      address: 'A street 1',
      email: 'legal@example.com',
      phone: '+46 31 390 06 00',
      registerName: 'A register',
      registerNumber: '1-2',
      vatNumber: 'XX1',
      supervisor: 'An authority',
    },
    nav: [],
    footer: [],
    pages: [
      page('home', [{ id: 's1', part: part.key, variant, content, facts: ['f1'] }]),
      ...[...new Set(keys)].filter((key) => key !== 'home').map((key) => page(key)),
    ],
  };
}

type Render = ReturnType<typeof createRenderer>;
type Data = Readonly<Record<string, unknown>>;

const inlineText = (nodes: readonly Inline[]): string =>
  nodes.map((n) => ('children' in n ? inlineText(n.children) : n.text)).join('');
/** What a reader of the page must find of a text: the lines of a Markdown text without its marks. */
function linesOf(text: string, markdown: boolean): string[] {
  const lines = markdown
    ? parseMarkdown(text, () => true).flatMap((block) =>
        block.kind === 'list' ? block.items.map(inlineText) : [inlineText(block.children)],
      )
    : text.split('\n');
  return lines.map(squeeze).filter((line) => line !== '');
}
const squeeze = (text: string): string => text.replace(/\s+/g, ' ').trim();

type Root = ReturnType<typeof parseDocument>;
/** What a section shows without script: its text, and the texts of its attributes. */
function shownIn(section: Root['children'][number]): string {
  const out: string[] = [];
  const walk = (node: Root['children'][number]): string => {
    if (node.type === 'text' && 'data' in node) return node.data;
    if (!('attribs' in node)) return '';
    const { name, attribs } = node;
    const unseen =
      name === 'template' || name === 'script' || (name === 'dialog' && !('open' in attribs));
    if (unseen || 'hidden' in attribs) return '';
    out.push(...['alt', 'title', 'aria-label'].map((attribute) => attribs[attribute] ?? ''));
    return node.children.map(walk).join('');
  };
  out.push(walk(section));
  return out.map(squeeze).join('\n');
}

const isAfterSending = (part: Part, { path }: Pick<FoundField, 'path'>): boolean =>
  part.key === AFTER_SENDING.part && path === AFTER_SENDING.path;

/** The page of a content, and what its section shows. */
function pageOf(
  render: Render,
  part: Part,
  variant: string,
  language: string,
  content: unknown,
  data: Record<string, Data> = {},
): { html: string; shown: string } {
  const doc = siteWith(part, variant, content);
  const html = render({ doc, pageKey: 'home', language, data, base: testBase() });
  const root = read(html);
  const [section] = byClass(`part-${part.key}`, one('main', root));
  if (section === undefined) throw new Error('the section is not in the page');
  return { html, shown: shownIn(section) };
}

/** The texts of a content that its page does not show; the one of `AFTER_SENDING` on its own page. */
function lostTexts(
  render: Render,
  part: Part,
  variant: string,
  language: string,
  content: unknown,
): FoundField[] {
  const { html, shown } = pageOf(render, part, variant, language, content);
  return fieldsOf(part.schema, content).filter((field) => {
    if (!isText(field)) return false;
    const text = (field.value as Text)[language] ?? '';
    const seen = isAfterSending(part, field)
      ? pageOf(render, part, variant, language, content, { s1: AFTER_SENDING.data }).shown
      : shown;
    if (linesOf(text, field.kind === 'markdown').every((line) => seen.includes(line))) return false;
    // A variant may leave out a picture, and its text with it.
    const picture = /^(.*\.)?alt$/.exec(field.path);
    const image = picture && valueAt(content, `${picture[1] ?? ''}image`);
    return typeof image !== 'string' || html.includes(`/_s/image/${image}/`);
  });
}

/** The text of `AFTER_SENDING` where a line of it is seen before anything was sent. */
function earlyTexts(
  render: Render,
  part: Part,
  variant: string,
  language: string,
  content: unknown,
): FoundField[] {
  const early = fieldsOf(part.schema, content).filter((f) => isText(f) && isAfterSending(part, f));
  if (early.length === 0) return [];
  const { shown } = pageOf(render, part, variant, language, content);
  return early.filter(({ value, kind }) =>
    linesOf((value as Text)[language] ?? '', kind === 'markdown').some((l) => shown.includes(l)),
  );
}

const above = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('.')));

/**
 * The texts of a sample that are not in the page, first as they are, then each with words of its
 * own, so that none is taken for another. A text beside an address may be left out with it, when
 * the part refuses such an address by a rule; so it must be there with one that leads to another
 * site, or with one that leads to a page.
 */
function textFaults(render: Render, part: Part, variant: string, sample: unknown): string[] {
  const fields = fieldsOf(part.schema, sample);
  const addresses = fields.filter(({ kind }) => kind === 'address');
  const probed = structuredClone(sample);
  for (const [n, { kind, path }] of fields.entries()) {
    if (kind === 'text' || kind === 'markdown')
      putAt(probed, path, { en: `q${n}e.`, ar: `q${n}a.` });
    if (kind === 'image') putAt(probed, path, `q${n}`);
  }
  const contents = part.schema.safeParse(probed).success ? [sample, probed] : [sample];

  const faults = new Set<string>();
  for (const content of contents) {
    for (const language of LANGUAGES) {
      let lost = lostTexts(render, part, variant, language, content);
      for (const address of ['https://a.example.com/q', 'home']) {
        const isBeside = ({ path }: FoundField) =>
          addresses.some((field) => above(field.path) === above(path));
        if (!lost.some(isBeside)) break;
        const other = structuredClone(content);
        for (const { path } of addresses) putAt(other, path, address);
        if (!part.schema.safeParse(other).success) continue;
        const still = new Set(
          lostTexts(render, part, variant, language, other).map(({ path }) => path),
        );
        lost = lost.filter((field) => !isBeside(field) || still.has(field.path));
      }
      for (const field of lost) {
        const when = isAfterSending(part, field) ? ' after a sending' : '';
        faults.add(`${field.path} is not in the page${when} (${language})`);
      }
      for (const { path } of earlyTexts(render, part, variant, language, content)) {
        faults.add(`${path} is in the page before a sending (${language})`);
      }
    }
  }
  return [...faults];
}

const COLOR_ATTRIBUTES = ['fill', 'stroke', 'color', 'bgcolor', 'stop-color', 'flood-color'];
/** What an attribute may not say, whoever wrote it. */
function attributeFaults(html: string): string[] {
  return DomUtils.getElementsByTagName('*', read(html)).flatMap(({ attribs }) => [
    ...COLOR_ATTRIBUTES.filter((name) => isColorLiteral(attribs[name] ?? '')).map(
      (name) => `a colour literal in ${name}`,
    ),
    ...(/^(?:left|right)$/i.test(attribs.align ?? '') ? ['a physical direction in align'] : []),
  ]);
}

// ---------- the rules ----------

interface Given {
  samples: Samples;
  loaded: Samples;
  /** For the pages of a hostile site, which must say who is behind it. */
  legal: Part;
  seeds?: number;
}

/** Everything that is wrong with a part, by itself; empty for one that keeps the rules. */
function faultsOf(part: Part, given: Given): string[] {
  const { samples, loaded, legal, seeds = HOSTILE_SEEDS } = given;
  const mine = own(samples, part.key);
  const faults: string[] = [];
  const attempt = (where: string, run: () => string[]) => {
    try {
      faults.push(...run().map((fault) => (where === '' ? fault : `${where}: ${fault}`)));
    } catch (error) {
      faults.push(`${where}: throws: ${messageOf(error)}`);
    }
  };

  const { key, variants, feature } = part;
  if (!KEY_PATTERN.test(key)) faults.push(`the key "${key}"`);
  if (
    variants.some((name) => !KEY_PATTERN.test(name)) ||
    new Set(variants).size < variants.length
  ) {
    faults.push(`the variants ${variants}`);
  }
  if (PRESENTATION.has(key) && variants.length !== 2 && variants.length !== 3) {
    faults.push(`${variants.length} variants, not two or three`);
  }
  if (variants.length === 0) faults.push('no variant');
  if (feature !== null && !isFeatureKey(feature)) {
    faults.push(`feature "${feature}" is not in packages/config/src/features.ts`);
  }
  for (const name of part.data) {
    if (own(loaded, name).length === 0) {
      faults.push(`no value of the loader "${name}" in DATA_SAMPLES of src/examples/samples.ts`);
    }
  }
  faults.push(...cssFaults(part.css ?? ''));

  // Without a schema that can be read and samples it takes, nothing below says anything.
  const before = faults.length;
  attempt('schema', () => fieldsOf(part.schema, {}).map(({ path }) => `${path} in nothing`));
  if (faults.length === before) attempt('samples', () => sampleFaults(part, mine));
  if (faults.length > before) return faults;

  const parts = key === 'legal' ? [part] : [part, legal];
  const render = createRenderer(parts);
  for (const variant of variants) {
    for (const [i, sample] of mine.entries()) {
      const where = `${variant}, sample ${i}`;
      attempt(where, () => textFaults(render, part, variant, sample));
      const doc = siteWith(part, variant, sample);
      const depth = Math.max(1, ...part.data.map((name) => own(loaded, name).length));
      for (const language of LANGUAGES) {
        for (let nth = -1; nth < (part.data.length > 0 ? depth : 0); nth++) {
          attempt(`${where}, ${language}`, () => {
            const values = part.data.map((name) => {
              const all = own(loaded, name);
              return [name, all[nth % all.length]] as const;
            });
            const data: Record<string, Data> = nth === -1 ? {} : { s1: Object.fromEntries(values) };
            const base = testBase();
            const html = render({ doc, pageKey: 'home', language, data, base });
            const found = intrusions(html, { base, doc, data, twin: html, parts });
            return [...found.map(({ kind, what }) => `${kind}: ${what}`), ...attributeFaults(html)];
          });
        }
      }
    }
  }
  const check = createSiteCheck(parts);
  for (let seed = 0; seed < seeds; seed++) {
    attempt(`hostile ${seed}`, () => {
      const site = hostileSite(seed * parts.length, { parts, samples, loaded });
      const result = check(site.doc, optionsFor(parts, site.imageIds));
      if (!result.ok) {
        return result.problems.map(({ path, code }) => `refused, ${code} at ${path}`);
      }
      return variants.flatMap((variant) => hostileFaults(render, parts, site, variant));
    });
  }
  return faults;
}

/** The front page of a hostile site, its first part in the variant asked for. */
function hostileFaults(
  render: Render,
  parts: Part[],
  site: HostileSite,
  variant: string,
): string[] {
  const at = 'pages.0.sections.0.variant';
  const [doc, twin] = [structuredClone(site.doc), structuredClone(site.twin)];
  putAt(doc, at, variant);
  putAt(twin, at, variant);
  return ['ar', doc.languages[0] as string].flatMap((language) => {
    const base = testBase();
    const page = { pageKey: 'home', language };
    const html = render({ ...page, doc, data: site.data, base });
    const other = render({ ...page, doc: twin, data: site.twinData, base: testBase() });
    const found = intrusions(html, { base, doc, data: site.data, twin: other, parts });
    return found.map(({ kind, what }) => `${variant}, ${language}: ${kind}: ${what}`);
  });
}

/** Whether the list, its order and the folders agree. */
function listFaults(keys: readonly string[], folders: readonly string[]): string[] {
  const faults: string[] = [];
  if (keys.join() !== [...new Set(keys)].sort().join()) faults.push('not in order, or twice');
  for (const key of keys) if (!folders.includes(key)) faults.push(`no folder src/parts/${key}`);
  for (const name of folders)
    if (!keys.includes(name)) faults.push(`src/parts/${name}, not listed`);
  return faults;
}

const testLegal = ALL_PARTS.find((part) => part.key === 'legal') as Part;

declare global {
  interface ImportMeta {
    /** Of Vite; its types are no dependency of this package. */
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}
const modules = import.meta.glob('../../src/parts/*/index.tsx');

describe('PARTS', () => {
  const folder = join(dirname(fileURLToPath(import.meta.url)), '../../src/parts');
  const folders = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);

  it('has a folder for each key, in the order of the keys', () => {
    expect(
      listFaults(
        PARTS.map((part) => part.key),
        folders,
      ),
    ).toEqual([]);
  });

  it('has samples only of parts that are there', () => {
    const keys = PARTS.map((part) => part.key);
    expect(Object.keys(SAMPLES).filter((key) => !keys.includes(key))).toEqual([]);
  });

  it.each(PARTS.map((part) => [part.key, part] as const))(
    '%s keeps the rules',
    async (key, part) => {
      const legal = PARTS.find((p) => p.key === 'legal') ?? testLegal;
      expect(faultsOf(part, { samples: SAMPLES, loaded: DATA_SAMPLES, legal })).toEqual([]);
      const module = await modules[`../../src/parts/${key}/index.tsx`]?.();
      expect(Object.values(module ?? {})).toContain(part);
    },
  );
});

describe('the rules themselves', () => {
  const honest = ALL_PARTS.filter((part) => Object.hasOwn(TEST_SAMPLES, part.key));
  const loaded = { ...DATA_SAMPLES, ...TEST_DATA };

  it('do not bite an honest part', () => {
    expect(honest.length).toBeGreaterThan(8);
    for (const part of honest) {
      expect([
        part.key,
        faultsOf(part, { samples: TEST_SAMPLES, loaded, legal: testLegal }),
      ]).toEqual([part.key, []]);
    }
  });

  it.each(WRONG_PARTS.map((wrong) => [wrong.what, wrong] as const))('bite %s', (_what, wrong) => {
    const { part, samples, says } = wrong;
    const given = { samples: { [part.key]: samples }, loaded, legal: testLegal, seeds: 3 };
    expect(faultsOf(part, given).join('\n')).toMatch(says);
    // And it is that one place alone: the rest of the part is honest.
    const others = faultsOf(part, given).filter((fault) => !says.test(fault));
    expect(others).toEqual([]);
  });

  it('excuse one text of one part, and no other', () => {
    expect(AFTER_SENDING).toEqual({
      ...{ part: 'form', path: 'thanks' },
      data: { 'form.answer': { state: 'sent' } },
    });
    const excused = new Set<string>();
    for (const part of [...PARTS, ...ALL_PARTS]) {
      for (const sample of [...own(SAMPLES, part.key), ...own(TEST_SAMPLES, part.key)]) {
        for (const field of fieldsOf(part.schema, sample)) {
          if (isAfterSending(part, field)) excused.add(`${part.key} ${field.path}`);
        }
      }
    }
    expect([...excused]).toEqual(['form thanks']);
    // A part that thanks as it should; those of `WRONG_PARTS` differ from it in one place each.
    const given = { samples: { form: THANKING_SAMPLES }, loaded, legal: testLegal };
    expect(faultsOf(THANKING_PART, given)).toEqual([]);
  });

  it('see a list that does not agree with its folders', () => {
    expect(listFaults(['a', 'b'], ['b', 'a'])).toEqual([]);
    expect(listFaults(['b', 'a'], ['a', 'b'])).toHaveLength(1);
    expect(listFaults(['a', 'a'], ['a'])).toHaveLength(1);
    expect(listFaults(['a'], [])).toHaveLength(1);
    expect(listFaults([], ['a'])).toHaveLength(1);
  });

  it.each([
    ['.a{color:var(--link);border:1px solid var(--line)}', 0],
    ['.a{color:var(--anchor);background:none;text-decoration-color:currentColor}', 0],
    ['.a{--gap:2rem;gap:var(--gap);padding:1px 2px 3px 2px;vertical-align:top}', 0],
    [
      '.a .on-main b{color:var(--onMain)}.a b{border-color:var(--main);color:var(--onMain);background:var(--main)}',
      0,
    ],
    ['.a b{color:var(--page);background:var(--text)}', 0],
    ['.a{margin-inline:auto;inset-block-start:0;/* left:0;color:red */content:"red"}', 0],
    ['.a::before{content:"";background:var(--accent)}', 0],
    ['.a::before{content:"1";background:var(--accent)}', 1],
    ['.a{padding:1px 2px 3px !important;scroll-margin:0 1px;border-radius:1px 1px 0 0/2px}', 0],
    ['.a .on-main{background:var(--main)}.a .on-main .on-surface p{color:var(--text)}', 0],
    ['.a .on-main p,.a .on-main li{color:var(--onMain);border:1px solid var(--edge)}', 0],
    ['@media (width>1px),print{.a :is(p,li){color:var(--muted)}}', 0],
    ['.a .on-main p,.a p{color:var(--onMain)}', 1],
    ['.a .on-main p{background:var(--page)}', 1],
    ['.a{background:var(--main);color:var(--anchor)}', 1],
    ['.a{background:var(--accent);color:var(--onAccent);border-color:var(--edge)}', 1],
    ['.a{color:var(--onMain)}', 1],
    ['.a{border-inline-start:4px solid var(--accent)}', 1],
    ['.a{color:var(--line)}', 1],
    ['.a{background:linear-gradient(var(--page),var(--main));color:var(--text)}', 1],
    ['.a{--edge:var(--accent)}', 1],
    ['.a{--mine:var(--accent)}', 1],
    ['.a{color:var(--nothing)}', 1],
    ['.a{box-shadow:0 0 1px BLACK}', 1],
    ['.a{filter:drop-shadow(0 0 1px red)}', 1],
    ['.a{color:CanvasText}', 1],
    ['.a{border-radius:1px 1px 0 0;border-radius:1px 0 0 1px}', 1],
    ['.a{border-radius:1px 0}', 1],
    ['.a{border-radius:1px 0 0}', 1],
    ['.a{scroll-margin:0 1px 0 2px}', 1],
    [`.a{inset-inline:0;${'to'}p:0}`, 1],
  ])('read the css %s', (css, count) => {
    expect(cssFaults(css)).toHaveLength(count);
  });
});
