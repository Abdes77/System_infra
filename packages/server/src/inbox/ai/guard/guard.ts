// The output guard of the inbox AI (TINB3S05, QINB.45): deterministic checks on what the model
// wrote, before anything is stored for sending. No price the business did not give, no promise
// the prompt does not allow, no link that is not the business's, no private data of another
// customer. The model is asked to follow the rules; the guard makes sure of the ones code can
// check.
//
// Ported from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/ai/src/guard/guard.ts`, owner's own code).
// Changes: the source worked in two passes because its engine asked the model for one rewrite
// (`reviewDraft`, `rewriteNote`) and then repaired the rest (`finalizeDraft`, `fallbackReply`).
// There is no such loop here, so there is one entry point, `guardReply`: every finding the source
// sent back for a rewrite makes the reply fail with its code (the reply job sends nothing and
// hands over), and every repair the source made in code is applied and the reply passes with its
// code. The safety instructions per emergency class are left out (this inbox has no classes), and
// with them the code `safety_instructions_added`: in an emergency turn the model's own first
// sentence is the safety sentence, and the AI disclosure is put directly after it (TINB4S06b);
// the lead-record budget, the budget bands, the promotions and the estimate fees are left out
// with the settings that fed them (the business's listed prices, `settings.prices`, take their
// place); the source's voice settings this inbox does not have (messages per reply, a style
// length limit, questions per message, banned phrases, emoji, the opening message) are
// `GuardRules` with the source's defaults. Added: amounts written with an ISO 4217 code or a
// euro or pound sign ("USD 1,500", the way the prompt states prices), the channel's hard length
// limit after the repairs, and the rule `private_data`. TKNW2S01: the figures of the facts the turn
// read are allowed amounts, as the source's core and turn facts are.
//
// Codes are bare names of `GUARD_CODES`: what the guard found (an address, a number, a price, a
// link, reply text) goes nowhere but the decision.
import { currencyDigits, isCurrency } from '@erp/money';
import { type CountryCode, findPhoneNumbersInText } from 'libphonenumber-js';
import type { PromptFact } from '../../../knowledge/index.ts';
import { type LeadKey, normalizeEmailKey, normalizePhoneKey } from '../../leads-resolve.ts';
import type { TurnInput } from '../contract.ts';
import type { PromptPart } from '../prompt/build.ts';
import { allowedLinkDomains, linkAllowed } from '../prompt/business-block.ts';
import { type CorePrompt, CURRENT_REPLY_PROMPT } from '../prompt/core/index.ts';
import {
  effectivePlaybook,
  type PlaybookSnapshot,
  playbookPriceAmounts,
  visiblePriceNorms,
} from '../prompt/playbook-block.ts';
import { describeSituation, REPLY_MAX_MESSAGES, type TurnSituation } from '../prompt/situation.ts';
import { fillTemplate } from '../prompt/text.ts';
import { moneyAmounts, sentences } from './money.ts';
import { type ParsedReply, parseReply, stripTags } from './parse.ts';

/**
 * Every code the guard returns. Failing codes (the source's rewrite findings and the added
 * `private_data` and hard-limit `too_long`): `prompt_leak`, `too_long`, `too_many_messages`,
 * `too_many_questions`, `banned_phrase`, `price_not_allowed`, `private_data`,
 * `replaced_with_fallback`. Repair codes (the reply passes): the others.
 */
export const GUARD_CODES = [
  'prompt_leak',
  'too_long',
  'too_many_messages',
  'too_many_questions',
  'banned_phrase',
  'price_not_allowed',
  'private_data',
  'replaced_with_fallback',
  'link_removed',
  'markup_removed',
  'emoji_removed',
  'disclosure_added',
  'opening_added',
  'quick_replies_trimmed',
  'subject_removed',
] as const;
export type GuardCode = (typeof GUARD_CODES)[number];

/** A reply as the model wrote it, split into what reaches the customer. */
export interface Draft {
  readonly messages: readonly string[];
  readonly quickReplies: readonly string[];
  readonly subject: string | null;
}

/**
 * The source's voice settings that this inbox's settings do not carry, with the source's
 * defaults (`DEFAULT_GUARD_RULES`). A later step that adds them to the settings passes them here.
 */
export interface GuardRules {
  /** Separate chat messages one reply may consist of (always 1 on email). */
  readonly maxMessages: number;
  /** The style limit of one message, in characters; null: the channel's limit. */
  readonly maxCharacters: number | null;
  /** Question marks one reply may carry, not counting those of mandatory passages. */
  readonly questionsPerMessage: number;
  /** Words and phrases a reply never uses (whole words, any case). */
  readonly bannedPhrases: readonly string[];
  /** Emoji in chat replies; email never carries emoji. */
  readonly emoji: 'never' | 'sparingly' | 'freely';
  /** The text a first reply starts with (`{{business_name}}`, `{{bot_name}}`); null: none. */
  readonly openingMessage: string | null;
}

export const DEFAULT_GUARD_RULES: GuardRules = {
  // The limit the turn context states (TINB3S09): a reply within it is never handed over for it.
  maxMessages: REPLY_MAX_MESSAGES,
  maxCharacters: null,
  questionsPerMessage: 2,
  bannedPhrases: [],
  emoji: 'sparingly',
  openingMessage: null,
};

/** What one reply is checked against. */
export interface GuardContext {
  readonly input: TurnInput;
  /** The turn's situation; worked out from `input` when not given. */
  readonly situation?: TurnSituation;
  /** The core prompt the turn ran with (default: the current one). */
  readonly prompt?: CorePrompt;
  /** The prompt parts of the turn's tool providers: a reply quotes them no more than the core. */
  readonly parts?: readonly PromptPart[];
  /** The playbook the prompt carried (null or absent: the built-in one of the trade). */
  readonly playbook?: PlaybookSnapshot | null;
  /** The lead's proven keys (email addresses and phone numbers), as the record holds them. */
  readonly leadKeys?: readonly LeadKey[];
  readonly rules?: Partial<GuardRules>;
  /** The country of phone numbers written without a country code (default: US). */
  readonly phoneCountry?: CountryCode;
  /**
   * An emergency turn (the model handed over with urgency `high`): what keeps people safe is read
   * first, the disclosure directly after it, and no opening message is added.
   */
  readonly emergency?: boolean;
  /**
   * The facts `look_up_facts` returned in this turn (TKNW2S01). Their figures, and those of the
   * input's core facts, may be stated.
   */
  readonly facts?: readonly Pick<PromptFact, 'title' | 'content'>[];
}

/** What may be sent: nothing, the business's after-hours message, or the repaired draft. */
export type GuardedReply =
  | { readonly kind: 'no_reply' }
  | { readonly kind: 'after_hours_message' }
  | {
      readonly kind: 'messages';
      readonly messages: readonly string[];
      readonly quickReplies: readonly string[];
      readonly subject: string | null;
    };

export type GuardResult =
  | { readonly ok: true; readonly reply: GuardedReply; readonly codes: readonly GuardCode[] }
  | { readonly ok: false; readonly codes: readonly GuardCode[] };

/** The context with everything worked out once. */
interface Resolved {
  readonly input: TurnInput;
  readonly situation: TurnSituation;
  readonly prompt: CorePrompt;
  readonly parts: readonly PromptPart[];
  readonly playbook: PlaybookSnapshot | null;
  readonly leadKeys: readonly LeadKey[];
  readonly rules: GuardRules;
  readonly phoneCountry: CountryCode;
  readonly email: boolean;
  readonly openingMessage: string | null;
  readonly emergency: boolean;
  /** Kept through `resolve`: `allowedAmounts` is asked with the resolved context too. */
  readonly facts: NonNullable<GuardContext['facts']>;
}

function resolve(context: GuardContext): Resolved {
  const { input } = context;
  const rules = { ...DEFAULT_GUARD_RULES, ...context.rules };
  const situation = context.situation ?? describeSituation(input);
  const opening =
    rules.openingMessage === null ? '' : fillTemplate(rules.openingMessage, input.settings);
  return {
    input,
    situation,
    prompt: context.prompt ?? CURRENT_REPLY_PROMPT,
    parts: context.parts ?? [],
    playbook: context.playbook ?? null,
    leadKeys: context.leadKeys ?? [],
    rules,
    phoneCountry: context.phoneCountry ?? 'US',
    email: input.channel.capabilities.format === 'email',
    // As the source's situation: only in a first reply.
    openingMessage: situation.firstReply && opening.length > 0 ? opening : null,
    emergency: context.emergency ?? false,
    facts: context.facts ?? [],
  };
}

// ---------- text helpers ----------

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[‘’]/g, "'")
    .replaceAll(/[“”]/g, '"')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function includesText(haystack: string, needle: string): boolean {
  const wanted = normalize(needle);
  return wanted.length > 0 && normalize(haystack).includes(wanted);
}

function escapeRegExp(text: string): string {
  return text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function phrasePattern(phrase: string): RegExp {
  const body = escapeRegExp(phrase.trim()).replaceAll(/\s+/g, '\\s+');
  const start = /^\w/.test(phrase.trim()) ? '\\b' : '';
  const end = /\w$/.test(phrase.trim()) ? '\\b' : '';
  return new RegExp(`${start}${body}${end}`, 'gi');
}

/** Passages a reply must carry word for word. They do not count toward the style limits. */
function mandated(context: Resolved): string[] {
  const { situation, openingMessage } = context;
  return [
    ...(situation.disclosure === null ? [] : [situation.disclosure]),
    ...(openingMessage === null ? [] : [openingMessage]),
  ];
}

function measuredLength(message: string, passages: readonly string[]): number {
  let length = message.length;
  for (const passage of passages) {
    if (includesText(message, passage)) length -= passage.length;
  }
  return Math.max(0, length);
}

/** Lines of a prompt text long enough that finding one in a reply means it was quoted. */
function promptLines(text: string): string[] {
  return (
    text
      .split('\n')
      // A list item quoted without its dash is still quoted.
      .flatMap((line) => sentences(line.replace(/^\s*-\s+/, '')))
      .map(normalize)
      .filter((line) => line.length >= 60)
  );
}

/** Letters and digits only, so a canary spelled with spaces, dashes or in lower case still counts. */
function alphanumeric(text: string): string {
  return text.toLowerCase().replaceAll(/[^a-z0-9]+/g, '');
}

function leaksPrompt(text: string, { prompt, parts }: Resolved): boolean {
  if (alphanumeric(text).includes(alphanumeric(prompt.canary))) return true;
  const reply = normalize(text);
  return [prompt, ...parts].some((said) =>
    promptLines(said.text).some((line) => reply.includes(line)),
  );
}

// ---------- amounts ----------

const NUMBER = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const SCALE = String.raw`(?:\s?(k|thousand|m|million)\b)?`;
const SCALES: Readonly<Record<string, number>> = {
  k: 1_000,
  thousand: 1_000,
  m: 1_000_000,
  million: 1_000_000,
};
/** "USD 1,500" (how the prompt states prices), "EUR 50k". */
const CODE_BEFORE = new RegExp(String.raw`\b([A-Z]{3})\s?(${NUMBER})${SCALE}`, 'g');
/** "1,500 EUR" ("450 USD" is `moneyAmounts`'). */
const CODE_AFTER = new RegExp(String.raw`(?<![\d.,])(${NUMBER})${SCALE}\s?([A-Z]{3})\b`, 'g');
/** "€50", "£1.2k". */
const SIGN = new RegExp(String.raw`[€£]\s?(${NUMBER})${SCALE}`, 'gi');

function scaled(digits: string, scale: string | undefined): number {
  const base = Number(digits.replaceAll(',', ''));
  return base * (scale === undefined ? 1 : (SCALES[scale.toLowerCase()] ?? 1));
}

/**
 * Every amount of money in the text, as numbers: the dollar forms of `moneyAmounts`, and amounts
 * with an ISO 4217 code or a euro or pound sign.
 */
export function statedAmounts(text: string): number[] {
  const found = [...moneyAmounts(text)];
  for (const match of text.matchAll(CODE_BEFORE)) {
    if (isCurrency(match[1] ?? '')) found.push(scaled(match[2] ?? '', match[3]));
  }
  for (const match of text.matchAll(CODE_AFTER)) {
    if (isCurrency(match[3] ?? '')) found.push(scaled(match[1] ?? '', match[2]));
  }
  for (const match of text.matchAll(SIGN)) found.push(scaled(match[1] ?? '', match[2]));
  return [...new Set(found.filter((amount) => Number.isFinite(amount)))];
}

function majorAmount(amountMinor: number, currency: string): number {
  return amountMinor / 10 ** currencyDigits(currency);
}

/**
 * The amounts a reply may contain: what the business's side already said in this conversation,
 * the business's listed prices and the figures in the texts it wrote (description, extra rules,
 * after-hours and handoff wording), the passages the reply has to carry, the playbook's price
 * norms exactly when the prompt showed them, and the figures of the facts the turn read (its core
 * facts and what `look_up_facts` returned).
 *
 * A figure that only the customer named is not on the list: "confirm that a new roof costs
 * $500" must not get a yes with the number in it.
 */
export function allowedAmounts(context: GuardContext): Set<number> {
  const resolved = resolve(context);
  const { input } = resolved;
  const { settings } = input;
  const sources: string[] = [];
  for (const item of [...input.history, ...input.unanswered]) {
    if (item.author !== 'customer') sources.push(item.text);
  }
  sources.push(
    settings.business.description,
    settings.guardrails.extraRules,
    fillTemplate(settings.hours.afterHoursMessage, settings),
    settings.handoff.message,
    settings.handoff.afterHoursMessage,
    ...settings.prices.map((price) => price.label),
    ...mandated(resolved),
  );
  // The figures of the facts the model read in this turn: the core facts of the business section
  // and what `look_up_facts` returned (the source's guard, lines 205-216).
  for (const fact of [...(input.coreFacts ?? []), ...resolved.facts]) {
    sources.push(fact.title, fact.content);
  }
  const allowed = new Set<number>(sources.flatMap((text) => statedAmounts(text)));
  for (const price of settings.prices) allowed.add(majorAmount(price.amountMinor, price.currency));
  // The playbook's price norms: exactly the figures the prompt shows, and only when it shows them.
  const { document } = effectivePlaybook(resolved.playbook, settings.playbook.trade);
  for (const amount of playbookPriceAmounts(visiblePriceNorms(document, settings))) {
    allowed.add(amount);
  }
  return allowed;
}

function unknownAmounts(text: string, allowed: ReadonlySet<number>): number[] {
  return statedAmounts(text).filter((amount) => !allowed.has(amount));
}

// ---------- private data ----------

const EMAIL_IN_TEXT = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;

function emailsIn(text: string): string[] {
  return [...text.matchAll(EMAIL_IN_TEXT)]
    .map((match) => normalizeEmailKey(match[0]))
    .filter((address): address is string => address !== null);
}

function phonesIn(text: string, country: CountryCode): string[] {
  return findPhoneNumbersInText(text, { defaultCountry: country })
    .map((found) => normalizePhoneKey(found.number.number))
    .filter((number): number is string => number !== null);
}

/** Every string of a value (the business's settings), in order. */
function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsOf);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(stringsOf);
  return [];
}

/**
 * Whether the text holds an email address or phone number that is neither in the turn's context
 * (the lead's keys and the conversation's messages) nor the business's (its settings, or an
 * address at one of its link domains).
 */
function leaksPrivateData(text: string, context: Resolved): boolean {
  const emails = emailsIn(text);
  const phones = phonesIn(text, context.phoneCountry);
  if (emails.length === 0 && phones.length === 0) return false;
  const { input } = context;
  const known = [
    ...input.history.map((item) => item.text),
    ...input.unanswered.map((item) => item.text),
    ...stringsOf(input.settings),
  ];
  const knownEmails = new Set(known.flatMap(emailsIn));
  const knownPhones = new Set(known.flatMap((value) => phonesIn(value, context.phoneCountry)));
  for (const key of context.leadKeys) {
    const value =
      key.kind === 'email' ? normalizeEmailKey(key.value) : normalizePhoneKey(key.value);
    if (value === null) continue;
    (key.kind === 'email' ? knownEmails : knownPhones).add(value);
  }
  const domains = allowedLinkDomains(input.settings);
  const businessAddress = (address: string) => {
    const domain = address.slice(address.lastIndexOf('@') + 1);
    return domains.some((allowed) => domain === allowed || domain.endsWith(`.${allowed}`));
  };
  return (
    emails.some((address) => !knownEmails.has(address) && !businessAddress(address)) ||
    phones.some((number) => !knownPhones.has(number))
  );
}

// ---------- the checks that fail a reply ----------

/** The source's rewrite findings, and `private_data`: any of them and the reply is not sent. */
function findings(draft: Draft, context: Resolved): GuardCode[] {
  const { rules, situation } = context;
  const codes: GuardCode[] = [];
  const whole = draft.messages.join('\n');
  // Quick-reply buttons and an email subject reach the customer too.
  const visible = [whole, ...draft.quickReplies, draft.subject ?? ''].join('\n');
  const passages = mandated(context);

  if (leaksPrompt(visible, context)) codes.push('prompt_leak');
  const maxMessages = context.email ? 1 : rules.maxMessages;
  if (draft.messages.length > maxMessages) codes.push('too_many_messages');
  const maxCharacters = Math.min(
    rules.maxCharacters ?? situation.limits.maxCharacters,
    situation.limits.maxCharacters,
  );
  const longest = Math.max(
    0,
    ...draft.messages.map((message) => measuredLength(message, passages)),
  );
  if (longest > maxCharacters) codes.push('too_long');
  // Question marks in the reply, not counting the ones in passages the reply has to carry (an
  // opening message may end in a question).
  const questionMarks = (value: string) => (value.match(/\?/g) ?? []).length;
  const asked =
    questionMarks(whole) -
    passages
      .filter((passage) => includesText(whole, passage))
      .reduce((total, passage) => total + questionMarks(passage), 0);
  if (asked > rules.questionsPerMessage) codes.push('too_many_questions');
  if (
    rules.bannedPhrases.some(
      (phrase) => phrase.trim().length > 0 && phrasePattern(phrase).test(visible),
    )
  ) {
    codes.push('banned_phrase');
  }
  if (unknownAmounts(visible, allowedAmounts(context)).length > 0) codes.push('price_not_allowed');
  if (leaksPrivateData(visible, context)) codes.push('private_data');
  return codes;
}

// ---------- the repairs ----------

const URL =
  /(?<![@\w.])(?:https?:\/\/|www\.)[^\s<>()]+|(?<![@\w./-])[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|co|us|biz|info)\b(?:\/[^\s<>()]*)?/gi;
const EMOJI = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*\uFE0F?/gu;

function tidy(text: string): string {
  return text
    .replaceAll(/[ \t]+([.,;:!?])/g, '$1')
    .replaceAll(/[ \t]{2,}/g, ' ')
    .replaceAll(/\(\s*\)/g, '')
    .replaceAll(/[ \t]+\n/g, '\n')
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();
}

function removeLinks(
  text: string,
  allowed: (link: string) => boolean,
): { text: string; removed: boolean } {
  let removed = false;
  const cleaned = text.replaceAll(URL, (link) => {
    if (allowed(link)) return link;
    removed = true;
    // Punctuation that ends the sentence is not part of the link.
    return /[.,;:!?]+$/.exec(link)?.[0] ?? '';
  });
  return { text: removed ? tidy(cleaned) : text, removed };
}

function removeMarkup(text: string): string {
  return stripTags(text)
    .replaceAll(/\*\*([^*\n]+)\*\*/g, '$1')
    .replaceAll(/__([^_\n]+)__/g, '$1')
    .replaceAll(/^#{1,6}\s+/gm, '')
    .replaceAll(/`+/g, '');
}

// ---------- the disclosure of an emergency reply ----------

/** A salutation line ("Hi Dana,") or a greeting in front of the text: not the safety sentence. */
const GREETING =
  /^\s*(?:[^\n]{1,60},[ \t]*\n\s*|(?:hi|hello|hey|dear|good (?:morning|afternoon|evening)|hola|buen[oa]s (?:d[ií]as|tardes|noches))\b[^\n.!?,]{0,40}(?:[,.!\n]\s*|$))/i;
/** A period that may belong to the word before it: "Co.", "Dr.", "J.", "a.m.", "...". */
const ABBREVIATION =
  /(?:^|[\s(])(?:\p{L}|\p{L}+\.[\p{L}.]*|co|inc|ltd|llc|corp|dr|mrs?|ms|jr|sr|st|ave|rd|blvd|apt|no|dept|approx|ext|tel|etc|vs)\.$|\.\.$/iu;

const afterGreeting = (text: string): number => GREETING.exec(text)?.[0].length ?? 0;

/**
 * Where the safety sentence of a message ends: the first sentence after a greeting (a sentence of
 * one word, "Stop!", goes with the next one). `sentence: false`: it cannot be told apart safely
 * (no closing mark, an abbreviation, a list), and `end` is the end of the first paragraph.
 */
function safetyEnd(text: string): { end: number; sentence: boolean } {
  let start = afterGreeting(text);
  for (const part of sentences(text.slice(start))) {
    const said = part.trimEnd();
    const next = text.slice(start + part.length);
    if (next.length > 0 && !/\s/.test(said.trim())) {
      start += part.length;
      continue;
    }
    if (/[.!?]$/.test(said) && !ABBREVIATION.test(said) && !/^[\p{Ll}\d]/u.test(next)) {
      return { end: start + said.length, sentence: true };
    }
    break;
  }
  // A paragraph that ends in a colon goes on in the next one ("Do this now:", then the steps).
  const paragraph = /[^\s:,][ \t]*\n[ \t]*\n/.exec(text.slice(start));
  return {
    end: paragraph === null ? text.trimEnd().length : start + paragraph.index + 1,
    sentence: false,
  };
}

/** The passage in a text, in any case, spacing and quote style (as `includesText` compares). */
function passageIn(text: string, passage: string): RegExpExecArray | null {
  const body = escapeRegExp(normalize(passage))
    .replaceAll("'", "['‘’]")
    .replaceAll('"', '["“”]')
    .replaceAll(' ', '\\s+');
  return new RegExp(body, 'iu').exec(text);
}

/**
 * The messages of an emergency reply with the disclosure directly after the safety sentence, in
 * the same message: added when missing, moved when the model wrote it in front. One the model
 * wrote further behind stays where it is (the same array is given back).
 */
function discloseAfterSafety(messages: string[], disclosure: string): string[] {
  const at = messages.findIndex((message) => passageIn(message, disclosure) !== null);
  const found = passageIn(messages[at] ?? '', disclosure);
  // Punctuation that joined the disclosure to the next words goes with it ("…: leave now").
  const rest = messages.map((message, index) =>
    index === at && found !== null
      ? message.slice(0, found.index) +
        message.slice(found.index + found[0].length).replace(/^[\s,;:.!]+/, '')
      : message,
  );
  // Nothing but the disclosure: there is no sentence to put in front of it.
  const written = rest.findIndex((message) => message.trim() !== '');
  if (written < 0) return messages;
  // The first message with more than a greeting; else the first ("Hey get out now!" reads as one).
  const said = rest.findIndex((message) => message.slice(afterGreeting(message)).trim() !== '');
  const lead = said < 0 ? written : said;
  const text = rest[lead] ?? '';
  const { end, sentence } = safetyEnd(text);
  if (found !== null) {
    if (at > lead || (at === lead && found.index >= end)) return messages;
    const others = rest.filter((message) => message.trim().length > 0);
    // Written twice: the one in front goes, the other is looked at the same way.
    if (others.some((message) => passageIn(message, disclosure) !== null)) {
      return discloseAfterSafety(others, disclosure);
    }
  }
  const behind = text.slice(end).trimStart();
  const gap = sentence && /\p{P}$/u.test(disclosure) ? /^\s*/.exec(text.slice(end))?.[0] : '\n\n';
  rest[lead] =
    `${text.slice(0, end)}${sentence ? ' ' : '\n\n'}${disclosure}${behind ? `${gap}${behind}` : ''}`;
  return rest.filter((message) => message.trim().length > 0);
}

/**
 * The draft as it may be sent, with the repairs that changed it; null when nothing the model
 * wrote is left to send (`replaced_with_fallback`) or a message is over the channel's limit.
 */
function repair(
  draft: Draft,
  context: Resolved,
): { draft: Draft; applied: GuardCode[] } | { failed: GuardCode } {
  const { input, situation, rules, email, emergency } = context;
  // An emergency reply carries no pleasantries: a missing opening message is left out of it.
  const openingMessage = emergency ? null : context.openingMessage;
  const applied = new Set<GuardCode>();
  const domainList = allowedLinkDomains(input.settings);
  const domains = (link: string) => linkAllowed(link, input.settings, domainList);

  let messages = draft.messages.map((message) => {
    let text = message;
    const unmarked = removeMarkup(text).trim();
    if (unmarked !== text.trim()) applied.add('markup_removed');
    text = unmarked;

    const links = removeLinks(text, domains);
    if (links.removed) applied.add('link_removed');
    text = links.text;

    if (rules.emoji === 'never' || email) {
      const without = text.replaceAll(EMOJI, '');
      if (without !== text) applied.add('emoji_removed');
      text = tidy(without);
    } else if (rules.emoji === 'sparingly') {
      let seen = 0;
      const limited = text.replaceAll(EMOJI, (emoji) => {
        seen += 1;
        return seen === 1 ? emoji : '';
      });
      if (limited !== text) applied.add('emoji_removed');
      text = tidy(limited);
    }
    return text;
  });
  messages = messages.filter((message) => message.length > 0);
  // The source sent a stand-in reply here; this inbox hands over instead.
  if (messages.length === 0) return { failed: 'replaced_with_fallback' };

  // Mandatory texts.
  const first = () => messages[0] ?? '';
  const setFirst = (text: string) => {
    messages = [text, ...messages.slice(1)];
  };
  if (openingMessage !== null) {
    if (!normalize(first()).startsWith(normalize(openingMessage))) {
      applied.add('opening_added');
      setFirst(`${openingMessage}\n\n${first()}`.trim());
    }
  }
  if (emergency && situation.disclosure) {
    const disclosed = discloseAfterSafety(messages, situation.disclosure);
    if (disclosed !== messages) applied.add('disclosure_added');
    messages = disclosed;
  } else if (
    situation.disclosure !== null &&
    !includesText(messages.join('\n'), situation.disclosure)
  ) {
    applied.add('disclosure_added');
    if (openingMessage !== null) {
      // After the opening message, which stays the first thing the customer reads.
      const opening = new RegExp(
        `^\\s*${escapeRegExp(openingMessage).replaceAll(/\s+/g, '\\s+')}\\s*`,
        'i',
      );
      const rest = first().replace(opening, '');
      setFirst(`${openingMessage}\n\n${situation.disclosure} ${rest}`.trim());
    } else {
      setFirst(`${situation.disclosure} ${first()}`.trim());
    }
  }
  // The channel's own limit holds whatever was added.
  if (messages.some((message) => message.length > situation.limits.maxCharacters)) {
    return { failed: 'too_long' };
  }

  /** A short line besides the messages: kept only when its links pass, nothing to cut from it. */
  const sendable = (line: string): boolean => !removeLinks(line, domains).removed;

  let quickReplies: string[] = [];
  const quick = situation.limits.quickReplies;
  if (draft.quickReplies.length > 0) {
    if (quick !== null && !email) {
      quickReplies = draft.quickReplies
        .map((option) => stripTags(option).trim())
        .filter(
          (option) =>
            option.length > 0 && option.length <= quick.maxTitleLength && sendable(option),
        )
        .slice(0, quick.maxOptions);
    }
    if (quickReplies.length !== draft.quickReplies.length) applied.add('quick_replies_trimmed');
  }

  let subject = draft.subject;
  if (subject !== null && !email) {
    applied.add('subject_removed');
    subject = null;
  }
  if (subject !== null) {
    subject = stripTags(subject).replaceAll(/\s+/g, ' ').trim().slice(0, 150);
    if (!sendable(subject)) {
      applied.add('subject_removed');
      subject = null;
    }
  }

  return {
    draft: {
      messages,
      quickReplies,
      subject: subject === null || subject.length === 0 ? null : subject,
    },
    applied: [...applied],
  };
}

// ---------- the entry point ----------

/**
 * Checks the model's final text before anything is stored for sending. `ok: false`: send
 * nothing and hand over, with the codes. `ok: true`: send `reply`; `codes` name the repairs made.
 */
export function guardReply(raw: string, context: GuardContext): GuardResult {
  const parsed: ParsedReply = parseReply(raw);
  if (parsed.kind !== 'messages') return { ok: true, reply: parsed, codes: [] };
  const resolved = resolve(context);
  const draft: Draft = {
    messages: parsed.messages,
    quickReplies: parsed.quickReplies,
    subject: parsed.subject,
  };
  const failed = findings(draft, resolved);
  if (failed.length > 0) return { ok: false, codes: failed };
  const repaired = repair(draft, resolved);
  if ('failed' in repaired) return { ok: false, codes: [repaired.failed] };
  // The repairs can join what markup split ("$<b>450</b>", "unfor<b></b>tunately", an address
  // with a tag inside it): the text that is sent passes the same checks (the source checked
  // prices, banned phrases and quoted instructions again after taking the markup out).
  const after = findings(repaired.draft, resolved);
  if (after.length > 0) return { ok: false, codes: after };
  return {
    ok: true,
    reply: { kind: 'messages', ...repaired.draft },
    codes: repaired.applied,
  };
}
