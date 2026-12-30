// The definition of an automation, checked when the code starts (Q44.102, Q44.104, plan P30).
// The checks look at the frozen copy that is returned, so nothing can change after it passed.
import { checkContent } from './content.ts';
import type { AutomationDef } from './contract.ts';
import { usableBy } from './limits.ts';

const KEY = /^[a-z]+(\.[a-z_]+)+$/;
/** Small letters and `_`, no digit: an id or a hash in hex does not have this form. */
const FAILURE_CODE = /^[a-z][a-z_]{0,39}$/;
const PART_KEY = /^[a-z][a-zA-Z0-9_]*$/;

type Members = Record<string, unknown>;
type Need = (holds: boolean, wrong: string) => asserts holds;

/** A deeply frozen copy; a function (`upgrade`) stays itself. */
function frozenCopy(value: unknown, depth: number, need: Need): unknown {
  if (typeof value !== 'object' || value === null) return value;
  need(depth <= 10, 'the definition is nested too deeply');
  if (Array.isArray(value)) {
    return Object.freeze(Array.from(value, (item) => frozenCopy(item, depth + 1, need)));
  }
  const copy: Members = {};
  for (const key of Object.keys(value)) {
    Object.defineProperty(copy, key, {
      value: frozenCopy((value as Members)[key], depth + 1, need),
      enumerable: true,
    });
  }
  return Object.freeze(copy);
}

const isObject = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isTextList = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isText);
const whole = (value: unknown, least: number, most: number): boolean =>
  Number.isInteger(value) && (value as number) >= least && (value as number) <= most;
const oneOf = (value: unknown, of: readonly unknown[]): boolean => of.includes(value);

function checkParts(parts: unknown, need: Need): void {
  need(Array.isArray(parts) && parts.length >= 1 && parts.length <= 24, 'it needs 1 to 24 parts');
  const keys = new Set<string>();
  for (const part of parts as unknown[]) {
    need(isObject(part), 'a part is no object');
    const key = part.key;
    need(isText(key) && key.length <= 60 && PART_KEY.test(key), `part key "${String(key)}"`);
    need(!keys.has(key), `two parts have the key "${key}"`);
    keys.add(key);
    const at = `part "${key}":`;
    need(isText(part.purpose), `${at} no purpose`);
    switch (part.kind) {
      case 'text':
        need(whole(part.maxChars, 1, 8000), `${at} maxChars is a whole number from 1 to 8000`);
        need(
          part.placeholders === undefined || isTextList(part.placeholders),
          `${at} placeholders are a list of names`,
        );
        break;
      case 'texts':
        need(whole(part.maxChars, 1, 8000), `${at} maxChars is a whole number from 1 to 8000`);
        need(
          whole(part.maxItems, 1, Number.MAX_SAFE_INTEGER),
          `${at} maxItems is a whole number from 1`,
        );
        break;
      case 'number':
        need(
          Number.isFinite(part.min) && Number.isFinite(part.max),
          `${at} a number needs a finite range`,
        );
        need((part.min as number) <= (part.max as number), `${at} min is over max`);
        need(whole(part.decimals, 0, 6), `${at} decimals are a whole number from 0 to 6`);
        break;
      case 'choice':
        need(isTextList(part.of) && part.of.length > 0, `${at} a choice needs options`);
        break;
      case 'switch':
        break;
      default:
        need(false, `${at} unknown kind "${String(part.kind)}"`);
    }
  }
}

function checkLimits(limits: unknown, acts: readonly string[], need: Need): void {
  need(Array.isArray(limits), 'limits are a list');
  const seen = new Set<string>();
  for (const limit of limits as unknown[]) {
    need(isObject(limit), 'a limit is no object');
    const { code, kind, act, fact, op, value, why } = limit;
    need(isText(code) && code !== '', 'a limit has no code');
    const at = `limit "${code}":`;
    need(oneOf(kind, ['never', 'output', 'most']), `${at} unknown kind "${String(kind)}"`);
    need(isText(act) && acts.includes(act), `${at} its act "${String(act)}" is not in acts`);
    need(isText(fact) && fact !== '', `${at} no fact`);
    need(oneOf(op, ['is', 'in', 'below', 'at_most']), `${at} unknown op "${String(op)}"`);
    need(isObject(value) && Object.keys(value).length === 1, `${at} a value is fixed or staff`);
    if (kind === 'never') {
      need(isText(why) && why.trim() !== '', `${at} a never needs a why`);
      need(Object.hasOwn(value, 'fixed'), `${at} the value of a never is fixed in code`);
    }
    if (Object.hasOwn(value, 'fixed')) {
      need(
        usableBy(op as 'is' | 'in' | 'below' | 'at_most', value.fixed),
        `${at} "${String(op)}" cannot use its fixed value`,
      );
    } else {
      need(value.staff === true, `${at} a value is fixed or staff`);
    }
    const same = JSON.stringify([code, act, fact, op]);
    need(!seen.has(same), `${at} twice with the same act, fact and op`);
    seen.add(same);
  }
}

function checkFigures(figures: unknown, unit: 'case' | 'tenant', need: Need): void {
  need(Array.isArray(figures) && figures.length <= 4, 'it has at most four figures');
  const keys = new Set<string>();
  let winners = 0;
  let early = 0;
  const most = unit === 'tenant' ? 720 : 72;
  for (const figure of figures as unknown[]) {
    need(isObject(figure), 'a figure is no object');
    const key = figure.key;
    need(isText(key) && key !== '', 'a figure has no key');
    const at = `figure "${key}":`;
    need(!keys.has(key), `${at} two figures have this key`);
    keys.add(key);
    need(oneOf(figure.type, ['share', 'ratio', 'grade']), `${at} unknown type`);
    need(oneOf(figure.better, ['more', 'less']), `${at} better is more or less`);
    const after = figure.after;
    need(Number.isFinite(after) && (after as number) > 0, `${at} after is a number above 0`);
    need(oneOf(figure.names, [undefined, 'winner']), `${at} names only the winner`);
    need(oneOf(figure.early, [undefined, true]), `${at} early is true or left out`);
    if (figure.names === 'winner') winners++;
    if (figure.early === true) {
      early++;
      need((after as number) <= most, `${at} an early figure is finished within ${most} hours`);
    }
  }
  need(winners === 1, 'exactly one figure names the winner');
  need(early > 0, 'it needs an early figure');
}

/** Throws on a bad definition. */
export function defineAutomation(def: AutomationDef): AutomationDef {
  const key: unknown = isObject(def) ? def.key : undefined;
  const name = isText(key) ? key : '?';
  const need: Need = (holds, wrong) => {
    if (!holds) throw new Error(`defineAutomation "${name}": ${wrong}`);
  };
  need(isObject(def), 'the definition is no object');
  const copy = frozenCopy(def, 0, need) as AutomationDef;
  need(isText(copy.key) && copy.key.length <= 60 && KEY.test(copy.key), 'the key has another form');
  need(whole(copy.format, 1, Number.MAX_SAFE_INTEGER), 'format is a whole number from 1');
  need(oneOf(copy.unit, ['case', 'tenant']), 'unit is case or tenant');
  checkParts(copy.parts, need);
  need(isTextList(copy.acts), 'acts are a list of names');
  checkLimits(copy.limits, copy.acts, need);
  const quiet: unknown = copy.quietEnds;
  need(
    quiet === undefined ||
      (isTextList(quiet) && quiet.length <= 2 && new Set(quiet).size === quiet.length),
    'quietEnds are at most two different reasons',
  );
  const failures: unknown = copy.failureCodes;
  need(
    failures === undefined ||
      (isTextList(failures) &&
        failures.every((code) => FAILURE_CODE.test(code)) &&
        new Set(failures).size === failures.length),
    'failureCodes are different codes of small letters and _, at most 40 long',
  );
  checkFigures(copy.figures, copy.unit, need);
  need(copy.toolNames === undefined || isTextList(copy.toolNames), 'toolNames are a list');
  need(copy.needsRelease === undefined || isText(copy.needsRelease), 'needsRelease is a text');
  need(copy.upgrade === undefined || typeof copy.upgrade === 'function', 'upgrade is a function');
  const base = checkContent(copy, copy.base);
  if (!base.ok) {
    const first = base.problems[0];
    need(false, `the base is refused: part "${first?.part}" ${first?.code}`);
  }
  return copy;
}
