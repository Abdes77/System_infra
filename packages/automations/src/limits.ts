// The hard limits, looked at before every act (design part 44, section 5.2; Q44.104, plan P3, P4).
// What is odd never opens an act: a fact or a staff value that cannot be compared refuses it.
import type {
  Act,
  ActAnswer,
  AutomationDef,
  LimitDef,
  PartValue,
  StaffLimits,
} from './contract.ts';

type Refusal = 'never' | 'fact_missing' | 'output' | 'most';

/** The most serious first. */
const ORDER: readonly Refusal[] = ['never', 'fact_missing', 'output', 'most'];

/** A list of texts without a hole, as a copy of its own; else null. */
function texts(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const copy: unknown[] = [];
  for (let at = 0; at < value.length; at++) copy.push(value[at]);
  return copy.every((item) => typeof item === 'string') ? (copy as string[]) : null;
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Whether a limit with this comparison can use `value`. */
export function usableBy(op: LimitDef['op'], value: unknown): value is PartValue {
  switch (op) {
    case 'is':
      return (
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        finite(value) ||
        texts(value) !== null
      );
    case 'in':
      return texts(value) !== null;
    case 'below':
    case 'at_most':
      return finite(value);
    default:
      return false;
  }
}

/** Whether the fact keeps the limit; null when the two cannot be compared. */
function holds(op: LimitDef['op'], fact: unknown, value: PartValue): boolean | null {
  switch (op) {
    case 'is': {
      if (typeof value === 'object') {
        const list = texts(fact);
        if (list === null) return null;
        return list.length === value.length && list.every((item, at) => item === value[at]);
      }
      if (typeof fact !== typeof value || (typeof fact === 'number' && !finite(fact))) return null;
      return fact === value;
    }
    case 'in': {
      const list = typeof fact === 'string' ? [fact] : texts(fact);
      const allowed = texts(value);
      if (list === null || allowed === null) return null;
      return list.every((item) => allowed.includes(item));
    }
    case 'below':
    case 'at_most':
      if (!finite(fact) || !finite(value)) return null;
      return op === 'below' ? fact < value : fact <= value;
    default:
      return null;
  }
}

/** An own member of `from`; `there` is false when it has none. */
function own(from: unknown, name: string): { there: boolean; value?: unknown } {
  if (typeof from !== 'object' || from === null || !Object.hasOwn(from, name)) {
    return { there: false };
  }
  return { there: true, value: (from as Record<string, unknown>)[name] };
}

function judge(limit: LimitDef, limits: StaffLimits, act: Act): Refusal | null {
  try {
    let value: unknown;
    if ('fixed' in limit.value) {
      value = limit.value.fixed;
    } else {
      // Staff limits that could not be handed in are not the same as "no value yet".
      if (typeof limits?.values !== 'object' || limits.values === null) return 'fact_missing';
      const staff = own(limits.values, limit.code);
      if (!staff.there) return null;
      value = staff.value;
    }
    const fact = own(act.facts, limit.fact);
    if (!fact.there || !usableBy(limit.op, value)) return 'fact_missing';
    const kept = holds(limit.op, fact.value, value);
    if (kept === null) return 'fact_missing';
    return kept ? null : limit.kind;
  } catch {
    // A fact or a value that throws when it is read.
    return 'fact_missing';
  }
}

export function mayAct(def: AutomationDef, limits: StaffLimits, act: Act): ActAnswer {
  const name = act.name;
  if (!def.acts.includes(name)) return { ok: false, code: 'unknown_act', kind: 'unknown_act' };
  let worst: { code: string; kind: Refusal } | null = null;
  for (const limit of def.limits) {
    if (limit.act !== name) continue;
    const kind = judge(limit, limits, act);
    // Only a more serious kind replaces: inside one kind the first of the definition stays.
    if (kind !== null && (worst === null || ORDER.indexOf(kind) < ORDER.indexOf(worst.kind))) {
      worst = { code: limit.code, kind };
    }
  }
  return worst === null ? { ok: true } : { ok: false, ...worst };
}
