// The AI settings of a tenant's inbox (TINB3S01, QINB.41; docs/design/part-36.md 4.3): one zod
// schema for `tenant.inbox_settings.ai`. Ported from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/settings/src/registry/{persona,hours,
// guardrails,conversation,handoff,follow-up}.ts`): the same settings as camelCase keys with the
// source's defaults, bounds and choices; labels and help text are not ported (no screen yet), nor
// the registry machinery (`defineCategory`, `setting`, `f.*`). Added here: `enabled`, `business`,
// `prices` and `optOut`. Left out, as no step of TINB3 reads them (docs/DECISIONS.md, TINB3):
// `conversation.idle_close_hours`, `hours.quiet_hours`, `quiet_hours_cover_replies`,
// `customer_time_zone` and `handoff.on_release`. Later steps may add optional keys with defaults;
// nothing is removed. TINB3S04 added the optional `playbook` section (the trade whose playbook the
// prompt carries, and whether its price norms may be quoted).
//
// Every string and list is bounded, and the whole value, stored as jsonb, is at most
// `AI_SETTINGS_MAX_BYTES` bytes of `ai::text` (the check of migration 3620).
import { type TenantDb, ValidationError, type ValidationIssue } from '@erp/db';
import { isCurrency, isTimeZone } from '@erp/money';
import { z } from 'zod';

/** The most bytes of `tenant.inbox_settings.ai` as jsonb text (`octet_length(ai::text)`). */
export const AI_SETTINGS_MAX_BYTES = 16_384;

// ---------- shared shapes ----------

/** A custom issue with a stable code, read by `issuesOf`. */
const fail = (ctx: z.RefinementCtx, code: string, path: (string | number)[] = []) =>
  ctx.addIssue({ code: 'custom', message: code, params: { code }, path });

/**
 * A NUL character or a lone surrogate: `JSON.stringify` writes them as `\u0000` or `\ud800`,
 * which PostgreSQL's jsonb refuses, so such a value would fail the write instead of being refused
 * here.
 */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const isStorable = (value: string) => !value.includes('\u0000') && !LONE_SURROGATE.test(value);
/** A string of `min` to `max` characters that jsonb can store. */
const storable = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .refine(isStorable, {
      message: 'not_storable',
      params: { code: 'not_storable' },
    });

/** Text of `min` to `max` characters; `{{name}}` placeholders only of `variables` when given. */
export const text = (min: number, max: number, variables?: readonly string[]) => {
  const base = storable(min, max);
  if (variables === undefined) return base;
  return base.superRefine((value, ctx) => {
    for (const [, name] of value.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)) {
      if (!variables.includes(name ?? '')) fail(ctx, 'unknown_variable');
    }
  });
};

/** A list of distinct short texts (the source's `f.stringList`). */
export const stringList = (opts: { min?: number; max: number; itemMax?: number }) =>
  z
    .array(storable(1, opts.itemMax ?? 120))
    .min(opts.min ?? 0)
    .max(opts.max)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((item, i) => {
        const key = item.toLowerCase();
        if (seen.has(key)) fail(ctx, 'duplicate', [i]);
        seen.add(key);
      });
    });

/** A choice of `values` (the source's `f.select`). */
const choice = <const T extends readonly [string, ...string[]]>(values: T) => z.enum(values);

const int = (min: number, max: number) => z.number().int().min(min).max(max);

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const time = z.string().regex(TIME);
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

const interval = z.strictObject({ open: time, close: time }).superRefine((v, ctx) => {
  if (minutesOf(v.close) <= minutesOf(v.open)) fail(ctx, 'close_before_open', ['close']);
});
/** The open intervals of one day, in order and not overlapping; empty: closed. */
const dayHours = z
  .array(interval)
  .max(4)
  .superRefine((list, ctx) => {
    let previousClose = -1;
    list.forEach((entry, i) => {
      if (minutesOf(entry.open) < previousClose) fail(ctx, 'overlap', [i, 'open']);
      previousClose = Math.max(previousClose, minutesOf(entry.close));
    });
  });

export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const WORKDAY = [{ open: '08:00', close: '17:00' }];
const weeklyHours = z.strictObject({
  monday: dayHours.default(WORKDAY),
  tuesday: dayHours.default(WORKDAY),
  wednesday: dayHours.default(WORKDAY),
  thursday: dayHours.default(WORKDAY),
  friday: dayHours.default(WORKDAY),
  saturday: dayHours.default([]),
  sunday: dayHours.default([]),
});

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = z
  .string()
  .regex(DATE)
  .refine((d) => {
    const parsed = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
  }, 'invalid_date');

/** An amount in minor units with its ISO 4217 code, as everywhere in the platform. */
const MAX_AMOUNT_MINOR = 1_000_000_000_000;
export const currency = z
  .string()
  .refine((c) => isCurrency(c), { message: 'currency', params: { code: 'currency' } });
export const money = z.strictObject({ amountMinor: int(0, MAX_AMOUNT_MINOR), currency });

/** A language tag such as `en` or `pt-BR`. */
const language = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$/);
const DOMAIN = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

// ---------- the sections ----------

/** The business the AI speaks for (new here; the source kept it on the business row). */
const business = z.strictObject({
  name: text(0, 100).default(''),
  description: text(0, 1200).default(''),
  languages: stringList({ min: 1, max: 10, itemMax: 20 }).pipe(z.array(language)).default(['en']),
  timeZone: z
    .string()
    .max(64)
    .refine((tz) => isTimeZone(tz), { message: 'time_zone', params: { code: 'time_zone' } })
    .default('UTC'),
});

/** The prices the AI may quote, each as written by the business. */
const price = z.strictObject({
  label: text(1, 100),
  amountMinor: int(0, MAX_AMOUNT_MINOR),
  currency,
});

/**
 * The trade playbook of the prompt (new here; the source kept the trade on the business's
 * segment and the choice in `pricing.use_playbook_ranges`). `trade` names the published
 * playbook with `knowledge.playbooks` on, else a built-in one ("roofing", "hvac", ...); empty or
 * unknown: the general one. `usePriceNorms`: the playbook's
 * typical price ranges may reach the customer, as general figures (off: the model never sees them).
 */
const playbook = z.strictObject({
  trade: text(0, 60).default(''),
  usePriceNorms: z.boolean().default(false),
});

const DISCLOSURE_VARIABLES = ['bot_name', 'business_name'] as const;

/** Source: `persona.ts`. */
const persona = z.strictObject({
  botName: text(1, 40).default('Alex'),
  roleTitle: text(1, 60).default('virtual assistant'),
  description: text(1, 1200).default(
    'A sharp, friendly member of the office team who has helped hundreds of homeowners and knows the trade well. Practical, warm and never pushy: listens first, explains things in plain words and always moves the customer one step closer to getting their problem solved.',
  ),
  speaksAs: choice(['team_member', 'business']).default('team_member'),
  aiDisclosure: choice(['upfront', 'when_asked']).default('upfront'),
  aiDisclosureWording: text(1, 300, DISCLOSURE_VARIABLES).default(
    "I'm {{bot_name}}, the virtual assistant for {{business_name}}.",
  ),
  aiQuestionAnswer: text(1, 400, DISCLOSURE_VARIABLES).default(
    "I'm an AI assistant for {{business_name}}. I can take down everything the team needs and bring in a person whenever you'd like.",
  ),
});

/** Source: `guardrails.ts`. */
const guardrails = z.strictObject({
  unknownAnswer: choice(['team_will_confirm', 'offer_handoff']).default('team_will_confirm'),
  forbiddenTopics: stringList({ max: 40 }).default([
    'legal advice',
    'medical advice',
    'whether an insurance policy covers the damage',
    'politics and religion',
  ]),
  competitors: choice(['no_comment', 'differentiators_only']).default('no_comment'),
  diyAdvice: choice(['none', 'safe_first_steps']).default('safe_first_steps'),
  allowedLinkDomains: stringList({ max: 40, itemMax: 253 })
    .pipe(z.array(z.string().regex(DOMAIN)))
    .default([]),
  claimsNeedKnowledge: choice(['knowledge_only', 'never_discuss']).default('knowledge_only'),
  extraRules: text(0, 1500).default(''),
});

const holiday = z.strictObject({
  date,
  name: text(0, 80).default(''),
  hours: z.array(interval).max(4).default([]),
});

/** Source: `hours.ts`, without the quiet hours. Times are in `business.timeZone`. */
const hours = z.strictObject({
  weekly: weeklyHours.prefault({}),
  usFederalHolidays: z.boolean().default(true),
  holidays: z
    .array(holiday)
    .max(120)
    .superRefine((list, ctx) => {
      const seen = new Set<string>();
      list.forEach((h, i) => {
        if (seen.has(h.date)) fail(ctx, 'duplicate', [i, 'date']);
        seen.add(h.date);
      });
    })
    .default([]),
  afterHoursMode: choice([
    'normal',
    'set_expectations',
    'take_message',
    'auto_reply',
    'silent',
  ]).default('set_expectations'),
  afterHoursMessage: text(1, 500, ['business_name', 'bot_name']).default(
    'Thanks for reaching out to {{business_name}}! The office is closed right now. I can take down the details so the team can pick this up first thing when we open.',
  ),
});

/**
 * Source: `conversation.ts`, without `idle_close_hours`. The per-channel reply wait is one
 * `replyWaitSeconds` (the spec's 5-second debounce); `historyMessages` is capped at 30 (QINB.53).
 */
const conversation = z.strictObject({
  replyWaitSeconds: int(0, 900).default(5),
  maxWaitSeconds: int(5, 1800).default(180),
  typingIndicator: z.boolean().default(true),
  markAsRead: z.boolean().default(true),
  maxBotReplies: int(5, 200).default(40),
  historyMessages: int(10, 30).default(30),
  offTopic: choice(['redirect', 'brief_answer_then_redirect']).default('redirect'),
  spam: choice(['no_reply', 'one_polite_reply']).default('no_reply'),
  existingCustomerRequests: choice(['take_message', 'handoff']).default('take_message'),
  otherLanguage: choice(['reply_in_english', 'handoff']).default('reply_in_english'),
  profanity: choice(['stay_calm', 'warn_then_end']).default('stay_calm'),
});

export const HANDOFF_TRIGGERS = [
  'customer_asks_for_person',
  'angry_customer',
  'complaint_about_past_work',
  'legal_threat',
  'billing_dispute',
  'bot_is_stuck',
  'high_value_job',
] as const;

/**
 * Source: `handoff.ts`, without `on_release`. `highValue` replaces `high_value_usd` with an
 * amount and its currency; `autoReleaseMinutes` defaults to the spec's 24 hours.
 */
const handoff = z.strictObject({
  triggers: z
    .array(z.enum(HANDOFF_TRIGGERS))
    .max(HANDOFF_TRIGGERS.length)
    .refine((list) => new Set(list).size === list.length, {
      message: 'duplicate',
      params: { code: 'duplicate' },
    })
    .default([
      'customer_asks_for_person',
      'angry_customer',
      'complaint_about_past_work',
      'legal_threat',
      'billing_dispute',
      'bot_is_stuck',
    ]),
  personRequest: choice(['immediately', 'after_contact_details']).default('after_contact_details'),
  stuckAfterTurns: int(1, 6).default(2),
  calmAttempts: int(0, 3).default(1),
  highValue: money.nullable().default(null),
  message: text(1, 500).default(
    'Say that you are bringing in a member of the team, that they will pick up right here, and that the customer does not need to repeat anything.',
  ),
  afterHoursMessage: text(1, 500).default(
    'Say that you have passed everything to the team and that someone will reply when the office opens. Give the opening time if you know it.',
  ),
  autoReleaseMinutes: int(5, 10_080).nullable().default(1440),
  providerInboxTakeover: z.boolean().default(true),
});

/** Source: `follow-up.ts` `follow_up.opt_out_keywords` and `opt_in_keywords`. */
const optOut = z.strictObject({
  stopWords: stringList({ min: 1, max: 40, itemMax: 40 }).default([
    'stop',
    'unsubscribe',
    'cancel',
    'quit',
    'end',
    'opt out',
    'remove me',
  ]),
  startWords: stringList({ min: 1, max: 40, itemMax: 40 }).default([
    'start',
    'unstop',
    'subscribe',
  ]),
});

/** `tenant.inbox_settings.ai`. Every key has a default, so `{}` parses to the defaults. */
export const inboxAiSettingsSchema = z.strictObject({
  enabled: z.boolean().default(false),
  business: business.prefault({}),
  prices: z.array(price).max(50).default([]),
  persona: persona.prefault({}),
  guardrails: guardrails.prefault({}),
  hours: hours.prefault({}),
  conversation: conversation.prefault({}),
  handoff: handoff.prefault({}),
  optOut: optOut.prefault({}),
  playbook: playbook.prefault({}),
});

export type InboxAiSettings = z.output<typeof inboxAiSettingsSchema>;
export type InboxAiSettingsInput = z.input<typeof inboxAiSettingsSchema>;

// ---------- size ----------

/**
 * The bytes of `value` as PostgreSQL prints jsonb (`ai::text`): JSON with `": "` between a key
 * and its value and `", "` between items, the same escapes as `JSON.stringify`.
 */
export function jsonbTextBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8') + separators(value);
}
function separators(value: unknown): number {
  if (Array.isArray(value)) {
    return Math.max(value.length - 1, 0) + value.reduce((n: number, v) => n + separators(v), 0);
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined);
    return (
      entries.length +
      Math.max(entries.length - 1, 0) +
      entries.reduce((n, [, v]) => n + separators(v), 0)
    );
  }
  return 0;
}

// ---------- parse and read ----------

export function issuesOf(error: z.ZodError): ValidationIssue[] {
  return error.issues.map((issue) => {
    const custom = (issue as { params?: { code?: unknown } }).params?.code;
    return {
      path: issue.path.map(String).join('.'),
      code: typeof custom === 'string' ? custom : issue.code,
      message: issue.message,
    };
  });
}

/**
 * `value` as `InboxAiSettings`, every missing key filled with its default. Refused with a
 * `ValidationError` whose issues carry the dotted path: a bad value, an unknown key, or a value
 * larger than `AI_SETTINGS_MAX_BYTES` once stored (path '', code `too_large`).
 */
export function parseAiSettings(value: unknown): InboxAiSettings {
  const tooLarge = (): ValidationError =>
    new ValidationError([
      { path: '', code: 'too_large', message: `over ${AI_SETTINGS_MAX_BYTES} bytes` },
    ]);
  // The stored form is never smaller than the compact input: refuse before parsing a huge value.
  if (Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8') > AI_SETTINGS_MAX_BYTES) {
    throw tooLarge();
  }
  const parsed = inboxAiSettingsSchema.safeParse(value);
  if (!parsed.success) throw new ValidationError(issuesOf(parsed.error));
  if (jsonbTextBytes(parsed.data) > AI_SETTINGS_MAX_BYTES) throw tooLarge();
  return parsed.data;
}

/** The defaults of every AI setting (the value of `{}`); AI replies off. */
export function defaultAiSettings(): InboxAiSettings {
  return inboxAiSettingsSchema.parse({});
}

export interface AiSettingsState {
  settings: InboxAiSettings;
  /** Why the stored value was not used; empty when it was (or when none is stored). */
  issues: ValidationIssue[];
}

/**
 * The tenant's AI settings. Never throws for a bad stored value: it answers the defaults with
 * `enabled: false` and the issues, so a broken value switches the AI off instead of failing the
 * caller. A tenant without a settings row has the defaults (AI off).
 */
export async function readAiSettings(db: TenantDb): Promise<AiSettingsState> {
  const [row] = await db.read((tx) =>
    tx.query<{ ai: unknown }>('select ai from tenant.inbox_settings where tenant_id = $1::uuid', [
      tx.tenantId,
    ]),
  );
  if (row === undefined) return { settings: defaultAiSettings(), issues: [] };
  try {
    return { settings: parseAiSettings(row.ai), issues: [] };
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return { settings: { ...defaultAiSettings(), enabled: false }, issues: error.issues };
  }
}
