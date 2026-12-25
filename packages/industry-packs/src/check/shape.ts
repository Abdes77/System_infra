// The form of a pack: which members there are and what each value looks like on its own. What
// compares two places of a pack stands in `rules.ts`.
//
// Each object, list and record is judged by itself and not as one schema of the whole: zod hands the
// issues of a part up as the arguments of one call, and with a hundred thousand of them that call
// throws. Here a broken part of any size only fills the list of issues.
import { z } from 'zod';
import { ICON_NAMES } from '../icons.ts';
import {
  CHECK_NAMES,
  FIXED_STATES,
  MODULE_KEYS,
  MODULES_BY_CONSENT,
  PACK_FIELD_TYPES,
  PACK_LIMITS,
  type PackIssueCode,
  RESERVED_PREFIXES,
  UNIT_STATES,
} from '../lists.ts';
import { joinPath } from '../path.ts';
import { parsePattern } from '../pattern.ts';
import { LANGUAGE_TAG, languageMap, refuse, shownText } from '../sections/helpers.ts';
import {
  type IssueList,
  type LeftOut,
  type Place,
  pathOf,
  sectionIssues,
  translated,
} from '../sections/issues.ts';
import type { FormName, PackRefs, Section } from '../types.ts';
import { type WordDefinition, type WordFormFault, wordFormFault } from '../words/define.ts';

/** The words and sections there are. */
export interface Known {
  readonly words: Readonly<Record<string, WordDefinition>>;
  readonly sections: Readonly<Record<string, Section>>;
}

/** What is judged, by what, and where the issues go. */
export interface Judged {
  readonly pack: unknown;
  readonly known: Known;
  readonly refs: PackRefs;
  /** Whether every key the pack defines could be read, so that one can be said to be missing. */
  readonly allKeysRead: boolean;
  readonly found: IssueList;
}

// ---------- small guards ----------

export function isMembers(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The own member of an object; `undefined` when there is none or the value is no object. */
export function memberOf(value: unknown, key: string): unknown {
  return isMembers(value) && Object.hasOwn(value, key) ? value[key] : undefined;
}

const includes = (list: readonly string[], text: unknown) =>
  typeof text === 'string' && list.includes(text);

// ---------- forms of keys ----------

const PACK_KEY = /^[a-z][a-z0-9_]{0,29}$/;
const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const PREFIX = /^[a-z]{2,5}$/;
const PLAYBOOK = /^[a-z][a-z0-9-]{0,39}$/;
const FIELD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const fits =
  (form: RegExp) =>
  (value: unknown): value is string =>
    typeof value === 'string' && form.test(value);

export const isKey = fits(KEY);

const isPrefix = (value: unknown): value is string =>
  fits(PREFIX)(value) && !RESERVED_PREFIXES.includes(value);

/** The prefix of the pack; null when it has none that is good. */
export function prefixOf(pack: unknown): string | null {
  const prefix = memberOf(pack, 'prefix');
  return isPrefix(prefix) ? prefix : null;
}

/** Whether a key the pack defines has its form. */
export function isOwnKey(key: unknown, prefix: string): key is string {
  return isKey(key) && key.startsWith(`${prefix}_`) && key.length > prefix.length + 1;
}

/** The two parts of a role `<module>.<role>`; `crm` stands for the base. Null: it is no role. */
export function roleParts(value: unknown): { module: string; role: string } | null {
  if (typeof value !== 'string') return null;
  const dot = value.indexOf('.');
  if (dot < 0) return null;
  const module = value.slice(0, dot);
  const role = value.slice(dot + 1);
  return (module === 'crm' || includes(MODULE_KEYS, module)) && isKey(role)
    ? { module, role }
    : null;
}

// ---------- the parts a form is made of ----------

/** Judges the value at a place of the pack. */
type Part = (value: unknown, place: Place, judged: Judged) => void;

const say = ({ found }: Judged, place: Place, code: PackIssueCode) =>
  found.add({ path: pathOf(place), code });

/** What one schema of zod says. */
const by =
  (schema: z.ZodType): Part =>
  (value, place, { pack, found }) => {
    const parsed = schema.safeParse(value);
    if (parsed.success) return;
    for (const issue of parsed.error.issues) {
      if (found.full) return;
      for (const said of translated(issue, pack, place, new Map())) found.add(said);
    }
  };

const never: Part = (_value, place, judged) => say(judged, place, 'format');
/** A value something else decides about; only the walk for addresses reads it. */
const notJudged: Part = () => {};

const orNull =
  (part: Part): Part =>
  (value, place, judged) => {
    if (value !== null) part(value, place, judged);
  };

const THERE = z.custom((value) => value !== undefined);
const MAYBE = z.unknown().optional();

/** An object with exactly these members. */
function members(
  required: Readonly<Record<string, Part>>,
  optional: Readonly<Record<string, Part>> = {},
): Part {
  const parts = Object.entries({ ...required, ...optional });
  const names = parts.map(([key]) => [key, Object.hasOwn(required, key) ? THERE : MAYBE] as const);
  const form = by(z.strictObject(Object.fromEntries(names)));
  return (value, place, judged) => {
    form(value, place, judged);
    if (!isMembers(value)) return;
    for (const [key, part] of parts) {
      if (Object.hasOwn(value, key)) part(value[key], [...place, key], judged);
    }
  };
}

function list(part: Part, { least = 0, most = Number.POSITIVE_INFINITY } = {}): Part {
  return (value, place, judged) => {
    if (!Array.isArray(value)) {
      say(judged, place, 'format');
      return;
    }
    if (value.length < least || value.length > most) say(judged, place, 'format');
    for (const [index, entry] of value.entries()) {
      if (judged.found.full) return;
      part(entry, [...place, index], judged);
    }
  };
}

/** A record; `fault` is what is wrong with a key, and what stands under a refused key is not read. */
function record(fault: (key: string, known: Known) => PackIssueCode | null, part: Part): Part {
  return (value, place, judged) => {
    if (!isMembers(value)) {
      say(judged, place, 'format');
      return;
    }
    for (const [key, member] of Object.entries(value)) {
      if (judged.found.full) return;
      const code = fault(key, judged.known);
      if (code === null) part(member, [...place, key], judged);
      else say(judged, [...place, key], code);
    }
  };
}

// ---------- single values ----------

const text = by(z.string());
const flag = by(z.boolean());
const textThat = (isGood: (value: string) => boolean, code: PackIssueCode = 'format') =>
  by(
    z.string().superRefine((value, ctx) => {
      if (!isGood(value)) refuse(ctx, code);
    }),
  );
const oneOf = (values: readonly string[], code?: PackIssueCode) =>
  textThat((value) => values.includes(value), code);

const key = textThat(isKey);
const BOTH = ['en', 'sv'];
const name = by(languageMap({ length: 100, languages: BOTH }));
const languageFault = (tag: string) => (LANGUAGE_TAG.test(tag) ? null : 'format');

// ---------- words ----------

const FORM_NAMES = ['one', 'many', 'a', 'the', 'theMany'] as const satisfies readonly FormName[];

const FORM_CODES = {
  empty: 'format',
  long: 'word_too_long',
  placeholder: 'placeholder_in_word',
  format: 'format',
} as const satisfies Record<Exclude<WordFormFault, null>, PackIssueCode>;

const wordForm = by(
  z.string().superRefine((value, ctx) => {
    const fault = wordFormFault(value);
    if (fault !== null) refuse(ctx, FORM_CODES[fault]);
  }),
);
const wordLanguages = record(
  languageFault,
  members({}, Object.fromEntries(FORM_NAMES.map((one) => [one, wordForm]))),
);

const word: Part = (value, place, judged) => {
  wordLanguages(value, place, judged);
  if (!isMembers(value)) return;
  for (const language of BOTH) {
    if (!Object.hasOwn(value, language)) {
      say(judged, [...place, language], 'missing_language');
      continue;
    }
    const forms = value[language];
    if (!isMembers(forms)) continue;
    for (const one of FORM_NAMES) {
      if (!Object.hasOwn(forms, one)) say(judged, [...place, language, one], 'missing_language');
    }
  }
};

// ---------- units ----------

const identifier = members(
  {
    key: text,
    name,
    pattern: textThat((value) => parsePattern(value) !== null, 'pattern'),
    scan: flag,
  },
  { check: orNull(oneOf(CHECK_NAMES, 'unknown_check')), retired: flag },
);

const CLASS = {
  key: text,
  name,
  namePlural: name,
  icon: oneOf(ICON_NAMES, 'unknown_icon'),
  measure: orNull(oneOf(['distance', 'hours', 'count'])),
  identifiers: list(text),
  main: orNull(text),
  fields: list(text),
  required: list(text),
  publicFields: list(text),
  storable: flag,
};
const classCounted = (measureUnit: Part) => members({ ...CLASS, measureUnit }, { retired: flag });
const CLASS_BY_MEASURE = new Map<unknown, Part>([
  ['distance', classCounted(oneOf(['km', 'mi']))],
  ['hours', classCounted(oneOf(['h']))],
  ['count', classCounted(by(shownText({ length: 20 })))],
  [null, classCounted(by(z.null()))],
]);
const classOfNoMeasure = members(CLASS, { retired: flag, measureUnit: notJudged });

const unitClass: Part = (value, place, judged) => {
  const part = CLASS_BY_MEASURE.get(memberOf(value, 'measure')) ?? classOfNoMeasure;
  part(value, place, judged);
};

const state = oneOf(UNIT_STATES);

const hiddenState: Part = (value, place, judged) => {
  state(value, place, judged);
  if (includes(FIXED_STATES, value)) say(judged, place, 'state_not_hideable');
};

const forbiddenMove: Part = (value, place, judged) => {
  if (!Array.isArray(value) || value.length !== 2) {
    say(judged, place, 'format');
    return;
  }
  list(state)(value, place, judged);
  if (includes(UNIT_STATES, value[0]) && value[0] === value[1]) say(judged, place, 'format');
};

const unit = members({
  identifiers: list(identifier),
  classes: list(unitClass),
  states: members({
    words: record((one) => (includes(UNIT_STATES, one) ? null : 'unknown_member'), name),
    hidden: list(hiddenState),
    forbidden: list(forbiddenMove),
  }),
  equipment: list(members({ key: text, name, group: key, important: flag }, { retired: flag })),
});

// ---------- fields ----------

const FIELD = {
  id: textThat(fits(FIELD_ID)),
  on: key,
  key: text,
  type: oneOf(PACK_FIELD_TYPES, 'field_type'),
  name,
  order: by(z.number()),
  group: orNull(key),
};
const FIELD_FLAGS = { indexed: flag, retired: flag };
const options = list(members({ id: key, label: name }, { retired: flag }), { least: 1 });
const noUnit = by(z.null());

const choiceField = members({ ...FIELD, options, unitOf: noUnit }, FIELD_FLAGS);
const numberField = members({ ...FIELD, unitOf: orNull(name) }, { ...FIELD_FLAGS, options: never });
const plainField = members({ ...FIELD, unitOf: noUnit }, { ...FIELD_FLAGS, options: never });
const fieldOfNoType = members(FIELD, { ...FIELD_FLAGS, options: notJudged, unitOf: notJudged });

/** Whether a field of this type is one that has options. */
export const hasOptions = (type: unknown) => type === 'choice' || type === 'multiChoice';

const field: Part = (value, place, judged) => {
  const type = memberOf(value, 'type');
  let part = plainField;
  if (!includes(PACK_FIELD_TYPES, type)) part = fieldOfNoType;
  else if (hasOptions(type)) part = choiceField;
  else if (type === 'number') part = numberField;
  part(value, place, judged);
};

// ---------- modules ----------

export const needsConsent = (module: string) => includes(MODULES_BY_CONSENT, module);

/** A module a pack names itself. */
const moduleKey = by(
  z.string().superRefine((value, ctx) => {
    if (!includes(MODULE_KEYS, value)) refuse(ctx, 'unknown_module');
    else if (needsConsent(value)) refuse(ctx, 'module_needs_consent');
  }),
);

/** A role of a role set, `<module>.<role>`. */
const role = by(
  z.string().superRefine((value, ctx) => {
    const parts = roleParts(value);
    if (parts === null) refuse(ctx, 'format');
    else if (needsConsent(parts.module)) refuse(ctx, 'module_needs_consent');
  }),
);

// ---------- the pack ----------

const section: Part = (value, place, { known, refs, allKeysRead, found }) => {
  const defined = known.sections[place.at(-1) as string] as Section;
  const path = pathOf(place);
  const passedOver = allKeysRead ? undefined : 'not_defined';
  for (const issue of sectionIssues(defined, value, refs, passedOver)) {
    found.add({ ...issue, path: joinPath(path, issue.path) });
  }
};

const packForm = members({
  format: by(z.literal(1)),
  key: textThat(fits(PACK_KEY)),
  prefix: textThat(isPrefix),
  name,
  description: by(languageMap({ length: 300, languages: BOTH, lineBreaks: true })),
  words: record((one, known) => (Object.hasOwn(known.words, one) ? null : 'unknown_word'), word),
  ai: members({
    about: by(languageMap({ length: PACK_LIMITS.about, languages: ['en'], lineBreaks: true })),
    avoid: record(languageFault, list(by(shownText({ length: 40 })), { most: PACK_LIMITS.avoid })),
  }),
  playbook: orNull(textThat(fits(PLAYBOOK))),
  modules: list(moduleKey),
  roleSets: list(members({ key, name, roles: list(role) })),
  unit: orNull(unit),
  fields: list(field),
  sections: record(
    (one, known) => (Object.hasOwn(known.sections, one) ? null : 'unknown_section'),
    section,
  ),
});

/** Every value of the pack that has not its form, and every issue of its sections. */
export function judgeForm(judged: Judged): void {
  packForm(judged.pack, [], judged);
}

// ---------- what the walk for addresses leaves out ----------

type IsGood = (value: unknown) => boolean;
/** By member, `entry` for each entry of a list: the form a value has there when it is good. */
type Closed = IsGood | { readonly entry: Closed } | { readonly members: ClosedMembers };
type ClosedMembers = Readonly<Record<string, Closed>>;

function closedAt(closed: Closed | undefined, member: string | number): Closed | undefined {
  if (typeof closed !== 'object') return undefined;
  if ('entry' in closed) return typeof member === 'number' ? closed.entry : undefined;
  return typeof member === 'string' && Object.hasOwn(closed.members, member)
    ? closed.members[member]
    : undefined;
}

function leftOutBy(closed: Closed | undefined): LeftOut {
  return (_holder, member, value) => {
    const inner = closedAt(closed, member);
    return typeof inner === 'function' && inner(value) ? true : leftOutBy(inner);
  };
}

const each = (entry: Closed): Closed => ({ entry });
const eachWith = (closed: ClosedMembers): Closed => each({ members: closed });

/**
 * Leaves out the values that have the closed form the format gives them, and the sections there
 * are, because `sectionIssues` walks through those itself. An entry of a closed list of our own
 * needs no line here: none of them reads as an address.
 */
export function closedValues(pack: unknown, known: Known): LeftOut {
  const prefix = prefixOf(pack);
  const own: IsGood = prefix === null ? isKey : (value) => isOwnKey(value, prefix);
  const isPattern: IsGood = (value) => parsePattern(value) !== null;
  const isRole: IsGood = (value) => roleParts(value) !== null;
  return leftOutBy({
    members: {
      key: fits(PACK_KEY),
      playbook: fits(PLAYBOOK),
      roleSets: eachWith({ key: isKey, roles: each(isRole) }),
      unit: {
        members: {
          identifiers: eachWith({ key: own, pattern: isPattern }),
          classes: eachWith({
            key: own,
            identifiers: each(isKey),
            main: isKey,
            fields: each(isKey),
            required: each(isKey),
            publicFields: each(isKey),
          }),
          equipment: eachWith({ key: own, group: isKey }),
        },
      },
      fields: eachWith({ on: isKey, key: own, group: isKey, options: eachWith({ id: isKey }) }),
      sections: {
        members: Object.fromEntries(Object.keys(known.sections).map((one) => [one, () => true])),
      },
    },
  });
}
