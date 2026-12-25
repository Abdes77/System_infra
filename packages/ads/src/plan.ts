// The check of a plan (design 14.4; Q41.104). A plan is written by an AI, so any value may come in.
import { canonicalJson } from '@erp/workflow/canonical';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { hashHex } from './hash.ts';
import type { AdPlan, AdsPlatform } from './model.ts';
import { planRuleProblems } from './plan-rules.ts';

export type PlanProblemCode =
  | 'shape'
  | 'key_duplicate'
  | 'account_unknown'
  | 'account_platform'
  | 'kind_not_supported'
  | 'goal_not_supported'
  | 'budget_below_minimum'
  | 'dates'
  | 'bid_not_supported'
  | 'place_missing'
  | 'place_radius'
  | 'targeting_restricted'
  | 'political_not_allowed'
  | 'facet_not_supported'
  | 'keywords_missing'
  | 'keywords_not_supported'
  | 'keyword_text'
  | 'ads_count'
  | 'text_count'
  | 'text_length'
  | 'media_missing'
  | 'media_ratio'
  | 'url'
  | 'url_domain'
  | 'lead_form_unknown'
  | 'phone_missing'
  | 'too_large'
  | 'changed_in_place'
  | 'gone_at_platform';

export interface PlanProblem {
  code: PlanProblemCode;
  /** JSON pointer. */
  path: string;
  severity: 'error' | 'warning';
  params: Readonly<Record<string, string | number>>;
}

export interface PlanContext {
  accounts: {
    id: string;
    platform: AdsPlatform;
    currency: string;
    timeZone: string;
    today: string;
  }[];
  /** The tenant's own domains. */
  domains: string[];
  /** US cents to each account currency, decimal text, for the smallest budgets. */
  usdRates: Readonly<Record<string, string>>;
}

// ---------- the shape ----------
// These limits of design 14.4 are `shape`: campaigns 1 to 20, forms 0 to 10, ad groups 1 to 20,
// negative keywords, places and excluded places, keywords and targets up to 200, 100, 100 and 50,
// the key pattern, a campaign name of 1 to 80 characters, the form of a language tag and of a
// place's two-letter code, and ages in whole years. Not `shape`, because Q41.105 and Q41.106 give them a code of their own:
// no place (`place_missing`), no keyword (`keywords_missing`), a keyword's text (`keyword_text`), the
// number of ads (`ads_count`), and the number and length of an ad's and a form's texts and the number
// of a form's fields (`text_count`, `text_length`).

const MAX_AMOUNT = 100_000_000_000;

const whole = z.int();
const amount = whole.min(0).max(MAX_AMOUNT);
const key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
/** YYYY-MM-DD, only days that exist. */
const day = z.iso.date();
const text = z.string();
const texts = z.array(text);

const language = z.string().refine((tag) => {
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
});

/** The lengths of the lists that have limits, for `shapePaths`. */
const LIMITS = new Map<unknown, { min: number; max: number }>();

/** A list of `min` to `max` entries. */
const list = <T extends z.ZodType>(item: T, min: number, max: number) => {
  const schema = z.array(item).min(min).max(max);
  LIMITS.set(schema, { min, max });
  return schema;
};

const media = z.array(
  z.strictObject({ fileId: text, ratio: z.enum(['1:1', '1.91:1', '4:5', '9:16', '16:9']) }),
);

const place = z.strictObject({
  country: z.string().regex(/^[A-Z]{2}$/),
  region: text.nullable(),
  city: text.nullable(),
  postalCode: text.nullable(),
  radiusKm: z.number().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
});

const targeting = z.strictObject({
  places: list(place, 0, 100),
  excludedPlaces: list(place, 0, 100),
  languages: z.array(language),
  ageMin: whole.nullable(),
  ageMax: whole.nullable(),
  gender: z.enum(['all', 'female', 'male']),
  targets: list(
    z.strictObject({
      facet: z.enum(['interest', 'industry', 'job_function', 'seniority', 'firm_size']),
      words: text,
    }),
    0,
    50,
  ),
});

const ad = z.strictObject({
  key,
  finalUrl: text,
  businessName: text,
  headlines: texts,
  longHeadlines: texts,
  descriptions: texts,
  primaryTexts: texts,
  paths: texts,
  callToAction: z.enum([
    'learn_more',
    'contact_us',
    'get_quote',
    'book_now',
    'call_now',
    'shop_now',
    'sign_up',
  ]),
  images: media,
  logos: media,
  videos: media,
  leadFormKey: text.nullable(),
  phone: text.nullable(),
  productIds: texts,
});

const adGroup = z.strictObject({
  key,
  name: text,
  keywords: list(z.strictObject({ text, match: z.enum(['exact', 'phrase', 'broad']) }), 0, 100),
  ads: z.array(ad),
});

const campaign = z.strictObject({
  key,
  accountId: text,
  platform: z.enum(['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon']),
  kind: z.enum(['search', 'performance_max', 'demand_gen', 'feed', 'product']),
  /** `min` and `max` count code points. */
  name: z.string().min(1).max(80),
  dailyMinor: amount,
  startDay: day,
  endDay: day.nullable(),
  bid: z.strictObject({
    strategy: z.enum(['max_clicks', 'max_conversions', 'target_cost']),
    targetMinor: amount.nullable(),
    maxClickMinor: amount.nullable(),
  }),
  targeting,
  categories: z.array(z.enum(['housing', 'employment', 'credit', 'political'])),
  localServices: z.boolean(),
  negativeKeywords: list(text, 0, 200),
  adGroups: list(adGroup, 1, 20),
});

const leadForm = z.strictObject({
  key,
  accountId: text,
  name: text,
  headline: text,
  description: text,
  privacyUrl: text,
  thankYouUrl: text,
  fields: z.array(z.enum(['full_name', 'email', 'phone', 'postal_code', 'city', 'message'])),
});

/** The members stand in the order of design 14.4: `shapePaths` and `inPlanOrder` go by it. */
const planSchema = z.strictObject({
  version: z.literal(1),
  goal: z.enum(['leads', 'calls', 'sales', 'visits']),
  language,
  campaigns: list(campaign, 1, 20),
  leadForms: list(leadForm, 0, 10),
}) satisfies z.ZodType<AdPlan>;

// ---------- the order of the problems ----------

/** The codes in the order of `PlanProblemCode`; the type makes sure that none is missing. */
const CODES: Record<PlanProblemCode, true> = {
  shape: true,
  key_duplicate: true,
  account_unknown: true,
  account_platform: true,
  kind_not_supported: true,
  goal_not_supported: true,
  budget_below_minimum: true,
  dates: true,
  bid_not_supported: true,
  place_missing: true,
  place_radius: true,
  targeting_restricted: true,
  political_not_allowed: true,
  facet_not_supported: true,
  keywords_missing: true,
  keywords_not_supported: true,
  keyword_text: true,
  ads_count: true,
  text_count: true,
  text_length: true,
  media_missing: true,
  media_ratio: true,
  url: true,
  url_domain: true,
  lead_form_unknown: true,
  phone_missing: true,
  too_large: true,
  changed_in_place: true,
  gone_at_platform: true,
};
const CODE_ORDER = Object.keys(CODES);

/** A JSON pointer (RFC 6901). */
export function pointer(steps: readonly PropertyKey[]): string {
  return steps
    .map((step) => `/${String(step).replaceAll('~', '~0').replaceAll('/', '~1')}`)
    .join('');
}

/** Per step of a path its place in the plan: the index in a list, the member's number in the type. */
function position(path: string): number[] {
  let at: unknown = planSchema;
  return path
    .split('/')
    .slice(1)
    .map((step) => {
      if (at instanceof z.ZodArray) {
        at = at.element;
        return Number(step);
      }
      if (!(at instanceof z.ZodObject)) return 0;
      const names = Object.keys(at.shape);
      const index = names.indexOf(step);
      at = index < 0 ? undefined : at.shape[step];
      // Unknown members come after the known ones.
      return index < 0 ? names.length : index;
    });
}

function comparePositions(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length && i < b.length; i++) {
    const difference = (a[i] as number) - (b[i] as number);
    if (difference !== 0) return difference;
  }
  // A list or an object comes before what is in it.
  return a.length - b.length;
}

/** The problems in the order of the plan, at one path in the order of `PlanProblemCode`. */
export function inPlanOrder(problems: readonly PlanProblem[]): PlanProblem[] {
  return problems
    .map((problem) => ({
      problem,
      position: position(problem.path),
      code: CODE_ORDER.indexOf(problem.code),
    }))
    .sort((a, b) => comparePositions(a.position, b.position) || a.code - b.code)
    .map(({ problem }) => problem);
}

// ---------- reading a value nobody can trust ----------

const MAX_BYTES = 262_144;
/** A plan is 8 levels deep. A limit of our own, so that the answer does not hang on the stack. */
const MAX_DEPTH = 100;

/** Known by identity: `instanceof` asks the value thrown, and a revoked `Proxy` throws again. */
const TOO_LARGE = new Error('too large');

/**
 * A plain copy of `value`; every member is read once, so a getter or a `Proxy` cannot answer
 * differently later. As in JSON, a member that is `undefined` is left out. `TOO_LARGE` as soon as the
 * canonical JSON must be over the limit: a list of a billion holes or an object that repeats itself
 * a billion times is never walked to its end. Throws for a cycle, for what JSON does not have, and
 * whatever the value itself throws.
 */
function plainCopy(value: unknown): unknown {
  let bytes = 0;
  const parents = new Set<object>();
  // Counts never more than the canonical JSON has: no commas, one byte per UTF-16 unit.
  const count = (n: number) => {
    bytes += n;
    if (bytes > MAX_BYTES) throw TOO_LARGE;
  };
  const copy = (v: unknown): unknown => {
    if (typeof v === 'string') count(v.length + 2);
    else count(1);
    if (typeof v === 'function' || typeof v === 'symbol') throw new TypeError('not JSON');
    if (typeof v !== 'object' || v === null) return v;
    if (parents.has(v)) throw new TypeError('a cycle');
    if (parents.size >= MAX_DEPTH) throw new TypeError('too deep');
    parents.add(v);
    let out: unknown;
    if (Array.isArray(v)) {
      const items: unknown[] = [];
      for (let i = 0; i < v.length; i++) {
        const item: unknown = v[i];
        items.push(copy(item === undefined ? null : item));
      }
      out = items;
    } else {
      // No prototype: `__proto__` is a member like any other.
      const members: Record<string, unknown> = Object.create(null);
      for (const name of Object.keys(v)) {
        const member = (v as Record<string, unknown>)[name];
        if (member === undefined) continue;
        count(name.length + 3);
        members[name] = copy(member);
      }
      out = members;
    }
    parents.delete(v);
    return out;
  };
  return copy(value);
}

const problem = (code: PlanProblemCode, path: string): PlanProblem => ({
  code,
  path,
  severity: 'error',
  params: {},
});

/** A schema as `shapePaths` walks it: what kind it is does not have to be asked again at every value. */
type Shape =
  | { kind: 'list'; entry: Shape; min: number; max: number }
  | { kind: 'members'; members: { name: string; step: string; shape: Shape }[]; names: Set<string> }
  | { kind: 'leaf'; schema: z.ZodType };

function shapeOf(schema: unknown): Shape {
  if (schema instanceof z.ZodArray) {
    const { min, max } = LIMITS.get(schema) ?? { min: 0, max: Number.POSITIVE_INFINITY };
    return { kind: 'list', entry: shapeOf(schema.element), min, max };
  }
  if (schema instanceof z.ZodObject) {
    const members = Object.entries(schema.shape).map(([name, member]) => {
      return { name, step: pointer([name]), shape: shapeOf(member) };
    });
    return { kind: 'members', members, names: new Set(members.map(({ name }) => name)) };
  }
  return { kind: 'leaf', schema: schema as z.ZodType };
}
const PLAN_SHAPE = shapeOf(planSchema);

/**
 * The paths where parsed JSON does not have the shape, in the order of the plan, each once. Not from
 * Zod's own issues: Zod hands the issues of a member on as the arguments of one call, which throws a
 * `RangeError` from about 120,000 of them, and it does not look into a list that is too long.
 */
function shapePaths(shape: Shape, value: unknown, path = '', paths: string[] = []): string[] {
  if (shape.kind === 'list') {
    if (!Array.isArray(value)) {
      paths.push(path);
      return paths;
    }
    if (value.length < shape.min || value.length > shape.max) paths.push(path);
    for (const [i, entry] of value.entries()) shapePaths(shape.entry, entry, `${path}/${i}`, paths);
  } else if (shape.kind === 'members') {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      paths.push(path);
      return paths;
    }
    const members = value as Record<string, unknown>;
    for (const { name, step, shape: member } of shape.members) {
      const at = path + step;
      if (Object.hasOwn(members, name)) shapePaths(member, members[name], at, paths);
      else paths.push(at);
    }
    const unknown = Object.keys(members).filter((name) => !shape.names.has(name));
    for (const name of unknown.sort()) paths.push(path + pointer([name]));
  } else if (!shape.schema.safeParse(value).success) {
    paths.push(path);
  }
  return paths;
}

/** The plan as plain data of our own, or why it is none. */
function readPlan(value: unknown): { plan: AdPlan } | { plan: null; problems: PlanProblem[] } {
  let json: string;
  try {
    json = canonicalJson(plainCopy(value));
  } catch (error) {
    return {
      plan: null,
      problems: [problem(error === TOO_LARGE ? 'too_large' : 'shape', '')],
    };
  }
  if (utf8ToBytes(json).length > MAX_BYTES) {
    return { plan: null, problems: [problem('too_large', '')] };
  }
  const data: unknown = JSON.parse(json);
  const paths = shapePaths(PLAN_SHAPE, data);
  if (paths.length > 0)
    return { plan: null, problems: paths.map((path) => problem('shape', path)) };
  const read = planSchema.safeParse(data);
  // Never false: `shapePaths` asks the same schema.
  return read.success ? { plan: read.data } : { plan: null, problems: [problem('shape', '')] };
}

/** Never throws. A plan with an 'error' is never applied. */
export function checkPlan(
  value: unknown,
  ctx: PlanContext,
): { plan: AdPlan | null; problems: PlanProblem[] } {
  const read = readPlan(value);
  if (read.plan === null) return read;
  return { plan: read.plan, problems: inPlanOrder(planRuleProblems(read.plan, ctx)) };
}

/** SHA-256 (hex) of the plan's canonical JSON. */
export function planHash(plan: AdPlan): string {
  return hashHex(plan);
}
