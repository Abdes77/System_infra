// What a version may hold (design part 44, section 5.1; Q44.103). `checkContent` takes anything and
// never throws: every member is read once, inside a `try`.
import type { AutomationDef, Content, ContentProblem, PartDef, PartValue } from './contract.ts';
import { textProblems } from './text.ts';

/** The most bytes of UTF-8 a content may take as JSON. */
const MOST_BYTES = 65_536;

interface Checked {
  codes: string[];
  value?: PartValue;
}

const WRONG_KIND: Checked = { codes: ['wrong_kind'] };

function utf8Bytes(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const point = char.codePointAt(0) ?? 0;
    bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** False also for what JSON cannot write (a circle, a getter that throws): that is refused for itself. */
function tooLarge(members: object): boolean {
  let least = 0;
  let over = false;
  try {
    const json = JSON.stringify(members, function (this: unknown, _key, value: unknown) {
      // Every value takes at least one byte, a text one for each unit and a list one for each
      // place, also for a hole (written as `null`): stop before a huge one.
      if (typeof value === 'string') least += value.length || 1;
      else if (value !== undefined || Array.isArray(this)) least += 1;
      if (Array.isArray(value) && value.length > MOST_BYTES) least = value.length;
      if (least > MOST_BYTES) {
        over = true;
        throw new RangeError('too large');
      }
      // A `BigInt` stops nothing: what stands behind it is still counted.
      return typeof value === 'bigint' ? 0 : value;
    });
    return utf8Bytes(json) > MOST_BYTES;
  } catch {
    return over;
  }
}

function checkTexts(
  part: PartDef & { kind: 'texts' },
  value: unknown,
  tools: readonly string[],
): Checked {
  if (!Array.isArray(value)) return WRONG_KIND;
  const length = value.length;
  // Longer than the content may be at all: its items are not read.
  if (length > MOST_BYTES) return { codes: ['too_many_items'] };
  const items: string[] = [];
  const found = new Set<string>();
  for (let at = 0; at < length; at++) {
    const item: unknown = value[at];
    if (typeof item !== 'string') {
      found.add('wrong_kind');
      continue;
    }
    items.push(item);
    if (item.length > part.maxChars) found.add('too_long');
    for (const code of textProblems(item, [], tools)) found.add(code);
  }
  if (length > part.maxItems) found.add('too_many_items');
  // The order of the table.
  const order = [
    'wrong_kind',
    'too_long',
    'too_many_items',
    'link',
    'email',
    'phone',
    'money',
    'placeholder',
    'tool_name',
    'markup',
    'invisible',
    'direction',
  ];
  return { codes: order.filter((code) => found.has(code)), value: Object.freeze(items) };
}

function checkPart(part: PartDef, value: unknown, tools: readonly string[]): Checked {
  switch (part.kind) {
    case 'text': {
      if (typeof value !== 'string') return WRONG_KIND;
      const long = value.length > part.maxChars ? ['too_long'] : [];
      return { codes: [...long, ...textProblems(value, part.placeholders ?? [], tools)], value };
    }
    case 'texts':
      return checkTexts(part, value, tools);
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return WRONG_KIND;
      const codes: string[] = [];
      if (value < part.min || value > part.max) codes.push('out_of_range');
      if (Number(value.toFixed(part.decimals)) !== value) codes.push('too_many_decimals');
      return { codes, value };
    }
    case 'choice':
      if (typeof value !== 'string') return WRONG_KIND;
      return { codes: part.of.includes(value) ? [] : ['not_a_choice'], value };
    case 'switch':
      return typeof value === 'boolean' ? { codes: [], value } : WRONG_KIND;
  }
}

/** Of each content `checkContent` made: the very definition that judged it. */
const judgedBy = new WeakMap<object, AutomationDef>();
interface Rules {
  parts: readonly PartDef[];
  tools: readonly string[];
}
/** The rules of each definition seen to be fixed, as `ownCopy` made them; what is frozen stays so. */
const fixedDefs = new WeakMap<AutomationDef, Rules>();

/** Frozen all the way down: plain values only, nothing inherited, no getter, no iterator of its own. */
function isFixed(value: unknown): boolean {
  if (typeof value === 'function') return false;
  if (typeof value !== 'object' || value === null) return true;
  // Asked first: only of what is frozen can a proxy give no other answer than the true one.
  if (!Object.isFrozen(value)) return false;
  const kind = Object.getPrototypeOf(value);
  return (
    (kind === Object.prototype || kind === Array.prototype) &&
    Object.getOwnPropertySymbols(value).length === 0 &&
    Object.values(Object.getOwnPropertyDescriptors(value)).every(
      (member) => 'value' in member && isFixed(member.value),
    )
  );
}

/**
 * A copy, all the way down, of the data a fixed value holds itself. A member that it inherits, or
 * that a proxy answers without holding it, is not in the copy; an object in it has no prototype.
 */
function ownCopy(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const own = (name: PropertyKey) => ownCopy(Object.getOwnPropertyDescriptor(value, name)?.value);
  if (Array.isArray(value)) {
    return Array.from({ length: own('length') as number }, (_, at) => own(at));
  }
  const copy: Record<string, unknown> = Object.create(null);
  for (const name of Object.getOwnPropertyNames(value)) copy[name] = own(name);
  return copy;
}

/**
 * The rules `checkContent` reads in `def` when they can never change, as `defineAutomation` leaves
 * them; else null. They are read from the definition's own data only.
 */
function fixedRules(def: AutomationDef): Rules | null {
  const known = fixedDefs.get(def);
  if (known !== undefined) return known;
  try {
    if (!Object.isFrozen(def) || Object.getPrototypeOf(def) !== Object.prototype) return null;
    const parts = Object.getOwnPropertyDescriptor(def, 'parts');
    const toolNames = Object.getOwnPropertyDescriptor(def, 'toolNames');
    if (parts === undefined || !Array.isArray(parts.value)) return null;
    for (const member of [parts, toolNames]) {
      if (member !== undefined && !('value' in member && isFixed(member.value))) return null;
    }
    const rules: Rules = {
      parts: ownCopy(parts.value) as PartDef[],
      tools: (ownCopy(toolNames?.value) as string[] | undefined) ?? [],
    };
    fixedDefs.set(def, rules);
    return rules;
  } catch {
    // A circle, or a proxy that does not let itself be looked at.
    return null;
  }
}

/**
 * Whether `content` is the very object `checkContent` made when `def` itself accepted it. Such an
 * object is frozen with everything in it, so the answer would be the same again. A copy of it, or
 * another definition with the same key, is not known here. Inside this package only.
 */
export function isJudged(def: AutomationDef, content: unknown): content is Content {
  return typeof content === 'object' && content !== null && judgedBy.get(content) === def;
}

export function checkContent(
  def: AutomationDef,
  content: unknown,
): { ok: true; content: Content } | { ok: false; problems: ContentProblem[] } {
  const refused = (problems: ContentProblem[]) => ({ ok: false as const, problems });
  // Asked before the content is read: a getter in it could change the rules and freeze them then.
  const rules = fixedRules(def);
  // Every own member, read once. No prototype, so `__proto__` is a member like any other.
  const members: Record<string, unknown> = Object.create(null);
  const names = new Set<string>();
  const unreadable = new Set<string>();
  try {
    if (typeof content !== 'object' || content === null || Array.isArray(content)) {
      return refused([{ part: '', code: 'not_an_object' }]);
    }
    for (const name of Object.getOwnPropertyNames(content)) {
      names.add(name);
      try {
        members[name] = (content as Record<string, unknown>)[name];
      } catch {
        unreadable.add(name);
      }
    }
  } catch {
    // A proxy that does not let itself be looked at.
    return refused([{ part: '', code: 'not_an_object' }]);
  }

  const problems: ContentProblem[] = [];
  const out: Record<string, PartValue> = {};
  const tools = rules?.tools ?? def.toolNames ?? [];
  const parts = rules?.parts ?? def.parts;
  for (const part of parts) {
    if (!names.has(part.key)) {
      problems.push({ part: part.key, code: 'missing_part' });
      continue;
    }
    let checked = WRONG_KIND;
    try {
      if (!unreadable.has(part.key)) checked = checkPart(part, members[part.key], tools);
    } catch {
      // A list that throws when it is read.
    }
    for (const code of checked.codes) problems.push({ part: part.key, code });
    // The size is that of the copy, so a list cannot say something else when it is written as JSON.
    if (checked.value !== undefined && !checked.codes.includes('wrong_kind')) {
      members[part.key] = checked.value;
    }
    if (checked.value !== undefined) {
      Object.defineProperty(out, part.key, { value: checked.value, enumerable: true });
    }
  }
  const declared = new Set(parts.map((part) => part.key));
  for (const name of [...names].filter((n) => !declared.has(n)).sort()) {
    problems.push({ part: name, code: 'unknown_part' });
  }
  if (tooLarge(members)) problems.unshift({ part: '', code: 'too_large' });

  if (problems.length > 0) return refused(problems);
  const accepted: Content = Object.freeze(out);
  // A definition that can still change may refuse tomorrow what it accepts today.
  if (rules !== null) judgedBy.set(accepted, def);
  return { ok: true, content: accepted };
}

const same = (a: PartValue, b: PartValue): boolean =>
  typeof a === 'object' && typeof b === 'object'
    ? a.length === b.length && a.every((item, at) => item === b[at])
    : a === b;

export function differences(
  a: Content,
  b: Content,
): { part: string; before: PartValue; after: PartValue }[] {
  const parts = Object.keys(a);
  if (parts.length !== Object.keys(b).length || !parts.every((part) => Object.hasOwn(b, part))) {
    throw new TypeError('differences: the two contents do not have the same parts');
  }
  const found: { part: string; before: PartValue; after: PartValue }[] = [];
  for (const part of parts) {
    const before = a[part] as PartValue;
    const after = b[part] as PartValue;
    if (!same(before, after)) found.push({ part, before, after });
  }
  return found;
}
