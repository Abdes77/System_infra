// The form of the sign-in rules: the rules as the server answers them (`signin.policyGet`), as a
// person types them, and back. What the form does not show is sent as it was read, and what nobody
// touched is sent as it was read too, never rounded (order 330).

import type { Issue } from '@erp/ui/problem';
import type { api } from '../../../api';

export type Read = Awaited<ReturnType<typeof api.signin.policyGet>>;
export type Policy = Read['policy'];

export type Unit = 'minutes' | 'hours' | 'days';
export interface Period {
  /** As it is typed. */
  amount: string;
  unit: Unit;
}
export interface Form {
  methods: string[];
  secondFactor: Policy['secondFactor'];
  /** "Stay signed in" is offered; its days stay typed while it is off. */
  stay: boolean;
  days: string;
  idleMinutes: Period;
  absoluteHours: Period;
}

/** The fields a problem can stand at. */
export type Field =
  | 'methods'
  | 'secondFactor'
  | 'idleMinutes'
  | 'rememberIdleDays'
  | 'absoluteHours'
  | 'ssoRequired';
/** The keys under `signin:problem` of each field that is not right. */
export type Problems = Partial<Record<Field, string[]>>;

/** What one of each unit is, in the unit the server keeps the value in; the largest first. */
export const UNITS = {
  idleMinutes: { days: 1440, hours: 60, minutes: 1 },
  absoluteHours: { days: 24, hours: 1 },
} as const satisfies Record<string, Partial<Record<Unit, number>>>;
type PeriodField = keyof typeof UNITS;

export const unitsOf = (field: PeriodField) => Object.keys(UNITS[field]) as Unit[];
const sizeOf = (field: PeriodField, unit: Unit): number =>
  (UNITS[field] as Partial<Record<Unit, number>>)[unit] ?? 1;

/** The days offered when "Stay signed in" is switched on and none were kept (the server's own). */
const USUAL_DAYS = '30';

/** A value in the largest unit it is a whole number of; else exactly as it is, in the smallest. */
export function periodOf(field: PeriodField, value: number): Period {
  const units = unitsOf(field);
  const unit = units.find((u) => Number.isInteger(value / sizeOf(field, u)));
  const smallest = units.at(-1) as Unit;
  return unit
    ? { amount: String(value / sizeOf(field, unit)), unit }
    : { amount: String(value), unit: smallest };
}

export const formOf = (policy: Policy): Form => ({
  methods: policy.methods,
  secondFactor: policy.secondFactor,
  stay: policy.rememberIdleDays !== null,
  days: policy.rememberIdleDays === null ? USUAL_DAYS : String(policy.rememberIdleDays),
  idleMinutes: periodOf('idleMinutes', policy.idleMinutes),
  absoluteHours: periodOf('absoluteHours', policy.absoluteHours),
});

/** The whole number that is typed; NaN for anything else. */
const whole = (text: string): number => (/^\d{1,9}$/.test(text.trim()) ? Number(text) : Number.NaN);

function typedValue(field: PeriodField, typed: Period, read: number): number {
  const stored = periodOf(field, read);
  if (typed.amount === stored.amount && typed.unit === stored.unit) return read;
  return whole(typed.amount) * sizeOf(field, typed.unit);
}

/** The rules the form stands for; a period that is no whole number is NaN. */
export function policyOf(form: Form, read: Policy): Policy {
  const days = form.days === String(read.rememberIdleDays) ? read.rememberIdleDays : null;
  return {
    ...read,
    methods: form.methods,
    secondFactor: form.secondFactor,
    idleMinutes: typedValue('idleMinutes', form.idleMinutes, read.idleMinutes),
    rememberIdleDays: form.stay ? (days ?? whole(form.days)) : null,
    absoluteHours: typedValue('absoluteHours', form.absoluteHours, read.absoluteHours),
  };
}

const outside = (value: number, min: number, max: number) => value < min || value > max;

/** What the server would refuse for what is typed; it checks again, and the rest besides. */
export function check(policy: Policy): Problems {
  const { methods, idleMinutes, rememberIdleDays, absoluteHours } = policy;
  const found: Problems = {};
  if (methods.length === 0) found.methods = ['no_method'];
  if (Number.isNaN(idleMinutes)) found.idleMinutes = ['whole'];
  else if (outside(idleMinutes, 15, 43200) || idleMinutes > absoluteHours * 60) {
    found.idleMinutes = ['idleMinutes'];
  }
  if (rememberIdleDays !== null) {
    if (Number.isNaN(rememberIdleDays)) found.rememberIdleDays = ['whole'];
    else if (outside(rememberIdleDays, 1, 90) || rememberIdleDays * 24 > absoluteHours) {
      found.rememberIdleDays = ['rememberIdleDays'];
    }
  }
  if (Number.isNaN(absoluteHours)) found.absoluteHours = ['whole'];
  else if (outside(absoluteHours, 1, 2160)) found.absoluteHours = ['absoluteHours'];
  return found;
}

/** The field and the text of each issue the server names, by its path and code. */
const ISSUES: Record<string, [Field, string]> = {
  'methods no_method': ['methods', 'no_method'],
  'methods method_unavailable': ['methods', 'method_unavailable'],
  'methods own_session': ['methods', 'own_session'],
  'secondFactor needs_second_factor': ['secondFactor', 'needs_second_factor'],
  'secondFactor second_factor_unavailable': ['secondFactor', 'second_factor_unavailable'],
  'idleMinutes limits': ['idleMinutes', 'idleMinutes'],
  'rememberIdleDays limits': ['rememberIdleDays', 'rememberIdleDays'],
  'absoluteHours limits': ['absoluteHours', 'absoluteHours'],
  'ssoRequired sso_unavailable': ['ssoRequired', 'sso_unavailable'],
  'breakGlassUserId unknown_member': ['ssoRequired', 'unknown_member'],
  // Another way to sign in is what helps.
  'breakGlassUserId no_method': ['methods', 'exempt_no_method'],
};

/** Each issue at its field; null when one of them has no place on the page. */
export function problemsOf(issues: readonly Issue[]): Problems | null {
  const found: Problems = {};
  for (const { path, code } of issues) {
    const at = ISSUES[`${path.replace(/^policy\./, '')} ${code}`];
    if (!at) return null;
    const [field, key] = at;
    found[field] = [...new Set([...(found[field] ?? []), key])];
  }
  return issues.length > 0 ? found : null;
}

/** The parts of the rules a person compares, in the order of the page. */
export const PARTS = [
  'methods',
  'secondFactor',
  'rememberIdleDays',
  'idleMinutes',
  'absoluteHours',
] as const satisfies readonly (keyof Policy)[];
export type Part = (typeof PARTS)[number];

const partText = (policy: Policy, part: Part): string =>
  part === 'methods' ? [...policy.methods].sort().join(' ') : String(policy[part]);

/** The parts in which two rules are not the same; the order of the ways means nothing. */
export const differing = (a: Policy, b: Policy): Part[] =>
  PARTS.filter((part) => partText(a, part) !== partText(b, part));

/** The usual limits (`DEFAULT_POLICY` of the server): what loosening goes back to. */
export const USUAL_LIMITS = { idleMinutes: 720, rememberIdleDays: 30, absoluteHours: 2160 };

export type LoosenPart = 'methods' | 'secondFactor' | 'ssoRequired' | 'limits';

/** Whether loosening this part changes anything (`signin.policyLoosen` never makes a value stricter). */
export function canLoosen(policy: Policy, part: LoosenPart): boolean {
  if (part === 'methods') return !policy.methods.includes('email-code');
  if (part === 'secondFactor') return policy.secondFactor === 'required';
  if (part === 'ssoRequired') return policy.ssoRequired === true;
  return (
    policy.idleMinutes < USUAL_LIMITS.idleMinutes ||
    (policy.rememberIdleDays ?? 0) < USUAL_LIMITS.rememberIdleDays ||
    policy.absoluteHours < USUAL_LIMITS.absoluteHours
  );
}

/** The rules rely on the company's own sign-in: they require it, or take nothing else. */
const relies = ({ methods, ssoRequired }: Policy): boolean =>
  ssoRequired === true || (methods.length > 0 && methods.every((m) => m === 'sso'));

/**
 * Whether this loosening ends the reliance on the company's own sign-in: a workspace that has the
 * connection only because of its rules loses it then, and its sign-ins with it.
 */
export function ssoMayEnd(policy: Policy, part: LoosenPart): boolean {
  if (!relies(policy)) return false;
  const next = { ...policy };
  if (part === 'ssoRequired') next.ssoRequired = false;
  if (part === 'methods') next.methods = [...policy.methods, 'email-code'];
  return !relies(next);
}
