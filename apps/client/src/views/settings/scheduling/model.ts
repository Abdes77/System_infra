// The pure part of the page Settings, Scheduling (TUI17S15a, QU17.22 and QU17.23): what is typed,
// its check by the contract's `scheduleRulesSchema`, where each problem stands, how newer stored
// settings meet typed values and which refusals name their cause.
import {
  type ScheduleRules,
  scheduleRulesSchema,
  WEEKDAYS,
  type Weekday,
} from '@erp/api-contract/schedule';
import { meetingRefusalKey } from '@erp/blocks';

export const LENGTH_KEYS = [
  'meetingMinutes',
  'slotStepMinutes',
  'bufferBeforeMinutes',
  'bufferAfterMinutes',
] as const;
export const LIMIT_KEYS = ['minLeadHours', 'maxDaysAhead', 'maxPerDay'] as const;
const NUMBER_KEYS = [...LENGTH_KEYS, ...LIMIT_KEYS] as const;
export type NumberKey = (typeof NUMBER_KEYS)[number];

/**
 * What was read and this form does not know: members of a newer server than the page. They are sent
 * back as they were read, or a save would put the server's defaults over them.
 */
type Unknown = Readonly<Record<string, unknown>>;

const unknownOf = (read: object, known: readonly string[]): Unknown =>
  Object.fromEntries(Object.entries(read).filter(([key]) => !known.includes(key)));

const SPAN_KEYS = ['open', 'close'];
const RULE_KEYS = Object.keys(scheduleRulesSchema.shape);

/** One open span as typed; `key` only tells the rows apart. */
export interface Span {
  key: number;
  open: string;
  close: string;
  unknown: Unknown;
}

/** The form as typed: numbers stay text until they are checked. */
export interface Form {
  timeZone: string;
  weekly: Record<Weekday, Span[]>;
  numbers: Record<NumberKey, string>;
  noLimit: boolean;
  /** Of the rules themselves. */
  unknown: Unknown;
  /** Of `weekly`, beside the seven days. */
  unknownWeekly: Unknown;
}

let spanKeys = 0;
export const spanOf = (open: string, close: string, unknown: Unknown = {}): Span => ({
  key: ++spanKeys,
  open,
  close,
  unknown,
});

/** The hours a closed day opens with. */
export const DEFAULT_SPAN = { open: '09:00', close: '16:00' };

const byDay = <T>(value: (day: Weekday) => T): Record<Weekday, T> =>
  Object.fromEntries(WEEKDAYS.map((day) => [day, value(day)])) as Record<Weekday, T>;

/**
 * The stored rules as a form. The spans of `drawn` keep their rows: a new `key` would draw the
 * inputs anew, and the one in use would lose the keyboard.
 */
export function formOf(rules: ScheduleRules, drawn?: Form): Form {
  return {
    timeZone: rules.timeZone,
    weekly: byDay((day) =>
      rules.weekly[day].map((s, i) => {
        const row = drawn?.weekly[day][i];
        const span = spanOf(s.open, s.close, unknownOf(s, SPAN_KEYS));
        return row ? { ...span, key: row.key } : span;
      }),
    ),
    numbers: Object.fromEntries(
      NUMBER_KEYS.map((key) => [key, rules[key] === null ? '' : String(rules[key])]),
    ) as Record<NumberKey, string>,
    noLimit: rules.maxPerDay === null,
    unknown: unknownOf(rules, RULE_KEYS),
    unknownWeekly: unknownOf(rules.weekly, WEEKDAYS),
  };
}

/** Two forms with the same key say the same (the number behind "no limit" does not count). */
export function keyOf(form: Form): string {
  return JSON.stringify([
    form.timeZone,
    WEEKDAYS.map((day) => form.weekly[day].map((s) => [s.open, s.close, s.unknown])),
    NUMBER_KEYS.map((key) =>
      key === 'maxPerDay' && form.noLimit ? null : form.numbers[key].trim(),
    ),
    form.unknown,
    form.unknownWeekly,
  ]);
}

export const sameRules = (a: ScheduleRules, b: ScheduleRules): boolean =>
  keyOf(formOf(a)) === keyOf(formOf(b));

/** The spans of `day` on Monday to Friday. */
export function copyToWeekdays(form: Form, day: Weekday): Form {
  const spans = form.weekly[day];
  return {
    ...form,
    weekly: byDay((d) =>
      WEEKDAYS.indexOf(d) < 5 && d !== day
        ? spans.map((s) => spanOf(s.open, s.close, s.unknown))
        : form.weekly[d],
    ),
  };
}

// ---------- typed values and the stored settings ----------

export interface Stored {
  rules: ScheduleRules;
  version: number;
}

/** What is typed, what is stored as far as it was read, and the version a save sends. */
export interface Held {
  form: Form;
  base: Form;
  version: number;
}

export function heldOf(stored: Stored, drawn?: Form): Held {
  const form = formOf(stored.rules, drawn);
  return { form, base: form, version: stored.version };
}

export const isDirty = (held: Held): boolean => keyOf(held.form) !== keyOf(held.base);

/**
 * Newer settings were read. Typed values are never replaced: when only the version moved (a bind)
 * the next save uses it; when the stored rules changed under typed values the held version stays,
 * so the next save is a conflict and writes nothing over the other save. Stored rules that are what
 * is typed (an unanswered save that arrived after all) leave nothing unsaved.
 */
export function withRead(held: Held, read: Stored): Held {
  if (read.version <= held.version) return held;
  const stored = keyOf(formOf(read.rules));
  if (stored === keyOf(held.base)) return { ...held, version: read.version };
  return isDirty(held) && stored !== keyOf(held.form) ? held : heldOf(read, held.form);
}

/**
 * `sent` was saved and `read` is what is stored now; what was typed meanwhile stays. Members the
 * form does not know are never typed: they are those of `read`, or the page would call them unsaved.
 */
export function afterSave(held: Held, sent: Form, read: Stored): Held {
  const base = formOf(read.rules, held.form);
  const { unknown, unknownWeekly } = base;
  return {
    form: keyOf(held.form) === keyOf(sent) ? base : { ...held.form, unknown, unknownWeekly },
    base,
    version: read.version,
  };
}

// ---------- problems ----------

type ProblemKey =
  | 'timeZone'
  | 'time'
  | 'closeBeforeOpen'
  | 'overlap'
  | 'tooManySpans'
  | 'step'
  | 'tooSmall'
  | 'tooBig'
  | 'whole'
  | 'required';

/** A problem at a field: `path` as the schema names it, `key` under `settings.problem`. */
export interface Problem {
  path: string;
  key: ProblemKey;
  params?: { min?: number; max?: number; step?: number };
}

const isNumberKey = (path: string): path is NumberKey =>
  (NUMBER_KEYS as readonly string[]).includes(path);

/** The smallest or largest value the schema allows for `key`, asked of the schema itself. */
function limitOf(key: NumberKey, bound: 'minimum' | 'maximum'): number {
  const out = bound === 'minimum' ? -1e9 : 1e9;
  const issues = scheduleRulesSchema.shape[key].safeParse(out).error?.issues ?? [];
  for (const issue of issues) {
    const value = (issue as { minimum?: unknown; maximum?: unknown })[bound];
    if (typeof value === 'number') return value;
  }
  return 0;
}

/**
 * The problem an issue stands for. `code` is the schema's issue code, or the message of a custom
 * one (the form the server answers in `VALIDATION`); of the server's `BAD_REQUEST` it is always the
 * message (`issuesOf`). Null for a path that is no field.
 */
export function problemOfIssue(rawPath: string, code: string): Problem | null {
  const path = rawPath.replace(/^rules\./, '');
  const [head, day, ...rest] = path.split('.');
  if (path === 'timeZone') return { path, key: 'timeZone' };
  if (head === 'weekly') {
    if (!(WEEKDAYS as readonly string[]).includes(day ?? '')) return null;
    if (rest.length === 0) return code === 'too_big' ? { path, key: 'tooManySpans' } : null;
    // A span as a whole is no field: a member of it this server does not know.
    if (rest.length === 1) return null;
    if (code === 'close before open') return { path, key: 'closeBeforeOpen' };
    if (code === 'overlap') return { path, key: 'overlap' };
    return { path, key: 'time' };
  }
  if (!isNumberKey(path)) return null;
  if (code === 'too_small' || code.startsWith('Too small'))
    return { path, key: 'tooSmall', params: { min: limitOf(path, 'minimum') } };
  if (code === 'too_big' || code.startsWith('Too big'))
    return { path, key: 'tooBig', params: { max: limitOf(path, 'maximum') } };
  const step = /multiple of (\d+)/.exec(code)?.[1];
  if (step) return { path, key: 'step', params: { step: Number(step) } };
  return { path, key: 'whole' };
}

/** The field paths in the order the page shows them. */
function fieldOrder(form: Form): string[] {
  return [
    'timeZone',
    ...WEEKDAYS.flatMap((day) => [
      `weekly.${day}`,
      ...form.weekly[day].flatMap((_, i) => [
        `weekly.${day}.${i}.open`,
        `weekly.${day}.${i}.close`,
      ]),
    ]),
    ...NUMBER_KEYS,
  ];
}

/** One problem per field, in page order. */
export function ordered(form: Form, problems: Problem[]): Problem[] {
  const order = fieldOrder(form);
  const first = new Map<string, Problem>();
  for (const problem of problems) if (!first.has(problem.path)) first.set(problem.path, problem);
  return [...first.values()].sort((a, b) => order.indexOf(a.path) - order.indexOf(b.path));
}

export type Checked = { rules: ScheduleRules; problems: [] } | { rules: null; problems: Problem[] };

/** The typed values checked by `scheduleRulesSchema`: the rules to send, or the problems. */
export function check(form: Form): Checked {
  const own: Problem[] = [];
  const number = (key: NumberKey): number | null => {
    if (key === 'maxPerDay' && form.noLimit) return null;
    const text = form.numbers[key].trim();
    if (/^-?\d+$/.test(text)) return Number(text);
    own.push({ path: key, key: text === '' ? 'required' : 'whole' });
    // Never left out: the schema would put its default in place of what is missing.
    return Number.NaN;
  };
  const parsed = scheduleRulesSchema.safeParse({
    timeZone: form.timeZone,
    weekly: byDay((day) => form.weekly[day].map(({ open, close }) => ({ open, close }))),
    ...Object.fromEntries(NUMBER_KEYS.map((key) => [key, number(key)])),
  });
  if (parsed.success) {
    const { weekly } = parsed.data;
    const rules = {
      ...form.unknown,
      ...parsed.data,
      weekly: {
        ...form.unknownWeekly,
        ...byDay((day) => weekly[day].map((s, i) => ({ ...form.weekly[day][i]?.unknown, ...s }))),
      },
    };
    return { rules, problems: [] };
  }
  const found = parsed.error.issues.map((issue) =>
    problemOfIssue(issue.path.join('.'), issue.code === 'custom' ? issue.message : issue.code),
  );
  return { rules: null, problems: ordered(form, [...own, ...found.filter((p) => p !== null)]) };
}

// ---------- refusals ----------

/** A refusal that names its cause; anything else counts as no answer (the save may stand). */
const NAMED = [
  'BAD_REQUEST',
  'VALIDATION',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'UNAUTHENTICATED',
  'SIGNIN_REQUIRED',
  'TENANT_LOCKED',
  'TENANT_READ_ONLY',
  'RATE_LIMITED',
  'QUOTA_EXCEEDED',
  'NETWORK_NOT_ALLOWED',
  'REFRESH_REQUIRED',
];

export const namesCause = (code: string | undefined): boolean => NAMED.includes(code ?? '');

/**
 * The catalog key (in `meetings`) of a refused or unanswered change of these settings: that of any
 * call of the meetings, but for the refusals whose sentence there speaks of a booking.
 */
export function refusalTextKey(code: string | undefined): string {
  if (code === 'FORBIDDEN') return 'settings.forbidden';
  if (code === 'NOT_FOUND' || code === 'CONFLICT') return 'error.general';
  // The window to sign in again stands over the page: this sentence is true before and after it.
  if (code === 'SIGNIN_REQUIRED') return 'settings.signInOld';
  return meetingRefusalKey({ code: code ?? '', noAnswer: !namesCause(code) });
}

export interface BindingIssue {
  code: string;
  key: string;
}

const BINDING_CODES = ['schedule_type_missing', 'schedule_field_missing', 'schedule_field_type'];

/** The catalog key (in `meetings`) of a reason why the meetings cannot be set up; null if none. */
export const bindingTextKey = (code: string): string | null =>
  BINDING_CODES.includes(code) ? `settings.notSetUp.${code}` : null;

/**
 * The issues of a refusal as path and code: `VALIDATION` as it is; `BAD_REQUEST`, which the server
 * answers when the contract's schema refuses the input (a time zone it does not know), names the
 * path as a list and has a message in place of the code.
 */
export function issuesOf(error: unknown): { path: string; code: string }[] {
  const issues = (error as { data?: { issues?: unknown } } | null)?.data?.issues;
  if (!Array.isArray(issues)) return [];
  return issues
    .map((i) => ({
      path: Array.isArray(i?.path) ? i.path.join('.') : i?.path,
      code: i?.code ?? i?.message,
    }))
    .filter((i) => typeof i.path === 'string' && typeof i.code === 'string');
}

// ---------- time zones ----------

/** The zones to choose from: the browser's list, UTC and the ones in `also` (the saved one). */
export function timeZones(...also: string[]): string[] {
  return [...new Set(['UTC', ...Intl.supportedValuesOf('timeZone'), ...also])].sort();
}

/** The zones that hold every word of `search`; "new york" finds `America/New_York`. */
export function matchingZones(zones: string[], search: string): string[] {
  const plain = (text: string) => text.toLowerCase().replace(/[_/]+/g, ' ');
  const words = plain(search).split(' ').filter(Boolean);
  return zones.filter((zone) => words.every((word) => plain(zone).includes(word)));
}
