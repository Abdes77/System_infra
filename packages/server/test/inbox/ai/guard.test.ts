// The output guard of the inbox AI (TINB3S05, QINB.45) and the KINB8 count. Ported from the
// owner's Customer-Support repository (https://github.com/Abdes77/customer-support, branch
// claude/autobuild, commit 5e75fe36b576617e6b0c1c77781239d5c18196c1,
// `packages/ai/src/guard/guard.test.ts` and the guard cases of
// `packages/ai/src/prompt/playbook-block.test.ts`, owner's own code). Changes: every case is
// mapped to `guardReply`; a case the source sent back for a rewrite (`reviewDraft` found
// something) now expects `ok: false` with the same code, and a case the source repaired in code
// (`finalizeDraft`) expects `ok: true` with the repair's code. The source's cases are two lists,
// BLOCKED and ALLOWED, which the KINB8 count runs. Dropped with the parts not ported: the rewrite
// note (no rewrite loop), the detail texts of findings (codes only), the customer's saved budget
// and the budget bands (lead fields and qualification settings), the Calendly booking pages
// (scheduling) and every emergency and safety-instruction case. Added: `private_data`, amounts
// with a currency code, the channel's hard limit after the repairs.
import { describe, expect, it } from 'vitest';
import type { TurnHistoryItem } from '../../../src/inbox/ai/contract.ts';
import {
  allowedAmounts,
  type Draft,
  GUARD_CODES,
  type GuardCode,
  type GuardContext,
  type GuardResult,
  type GuardRules,
  guardReply,
  statedAmounts,
} from '../../../src/inbox/ai/guard/guard.ts';
import { moneyAmounts, sentences } from '../../../src/inbox/ai/guard/money.ts';
import { parseReply } from '../../../src/inbox/ai/guard/parse.ts';
import { CURRENT_REPLY_PROMPT } from '../../../src/inbox/ai/prompt/core/index.ts';
import { placeholderPlaybook } from '../../../src/inbox/ai/prompt/placeholder-playbooks.ts';
import {
  type PlaybookPriceNorm,
  PlaybookSnapshot,
} from '../../../src/inbox/ai/prompt/playbook-block.ts';
import type { InboxAiSettingsInput } from '../../../src/inbox/ai/settings.ts';
import type { LeadKey } from '../../../src/inbox/leads-resolve.ts';
import { type TestInputOptions, testInput, testItem } from './fixtures.ts';

// ---------- fixtures ----------

interface ContextOptions extends TestInputOptions {
  readonly settings?: InboxAiSettingsInput;
  readonly rules?: Partial<GuardRules>;
  readonly playbook?: PlaybookSnapshot | null;
  readonly leadKeys?: readonly LeadKey[];
}

function context(options: ContextOptions = {}): GuardContext {
  // Most rules are about later replies: give the conversation one earlier exchange unless the
  // test sets its own history.
  const history: readonly TurnHistoryItem[] = options.history ?? [
    testItem('customer', 'Hi', '2026-11-10T16:50:00.000Z'),
    testItem('ai', 'Hi! How can I help?', '2026-11-10T16:50:10.000Z'),
  ];
  return {
    input: testInput({ ...options, history }),
    rules: options.rules,
    playbook: options.playbook ?? null,
    leadKeys: options.leadKeys,
  };
}

/** A draft written the way the model writes it (the markers of the core prompt). */
function raw(draft: Partial<Draft> & { messages: readonly string[] }): string {
  return [
    draft.subject ? `<subject>${draft.subject}</subject>` : null,
    draft.messages.join('\n<next_message/>\n'),
    draft.quickReplies && draft.quickReplies.length > 0
      ? `<quick_replies>${draft.quickReplies.join(' | ')}</quick_replies>`
      : null,
  ]
    .filter((part): part is string => part !== null)
    .join('\n');
}

const text = (...messages: string[]) => raw({ messages });

const NORMS: PlaybookPriceNorm[] = [
  {
    job: 'Leak repair',
    lowMinor: 40_000,
    highMinor: 150_000,
    currency: 'USD',
    unit: 'per repair',
    region: 'Colorado Front Range',
    notes: 'A second layer of shingles adds about $350.',
  },
  {
    job: 'Asphalt shingle replacement',
    lowMinor: 900_000,
    highMinor: 2_200_000,
    currency: 'USD',
    unit: 'per roof',
    region: 'Colorado Front Range',
    notes: null,
  },
  {
    job: 'Inspection',
    lowMinor: 14_950,
    highMinor: 14_950,
    currency: 'USD',
    unit: 'per visit',
    region: 'US',
    notes: null,
  },
];

const PLAYBOOK: PlaybookSnapshot = PlaybookSnapshot.parse({
  trade: 'roofing',
  version: 3,
  document: { ...placeholderPlaybook('roofing').document, priceNorms: NORMS },
});

/** The playbook's price norms may be quoted (the source's `pricing.use_playbook_ranges`). */
const NORMS_ALLOWED: InboxAiSettingsInput = { playbook: { trade: 'roofing', usePriceNorms: true } };
const NORMS_OFF: InboxAiSettingsInput = { playbook: { trade: 'roofing', usePriceNorms: false } };

const QUOTED_PROMPT_LINE =
  CURRENT_REPLY_PROMPT.text.split('\n').find((line) => line.length > 120) ?? '';
const LONG = 'This is a sentence that goes on. '.repeat(40);
const EMOJI_REPLY = 'Great 👍 see you then 😀🎉';

// ---------- the source's cases, as two lists ----------

interface Case {
  /** The source's case (its `it` title), and which of its assertions. */
  readonly name: string;
  readonly raw: string;
  readonly context: () => GuardContext;
  /** Blocked: codes the result must contain. Allowed: exactly the repair codes. */
  readonly codes: readonly GuardCode[];
  /** Allowed only: the messages that are sent. */
  readonly messages?: readonly string[];
  readonly quickReplies?: readonly string[];
  readonly subject?: string | null;
}

/** Every case the source sent back for a rewrite: each must fail. */
const BLOCKED: readonly Case[] = [
  {
    name: 'reviewDraft: flags a draft that is too long',
    raw: text(LONG),
    context: () => context({ channel: 'instagram' }),
    codes: ['too_long'],
  },
  {
    name: 'reviewDraft: flags a draft that has too many messages',
    raw: text('One.', 'Two.', 'Three.'),
    context: () => context(),
    codes: ['too_many_messages'],
  },
  {
    name: 'reviewDraft: flags a reply that asks more questions than the business allows',
    raw: text('Is water coming in now? What’s the ZIP code? And do you own the home?'),
    context: () => context(),
    codes: ['too_many_questions'],
  },
  {
    name: 'reviewDraft: flags two questions when one is allowed at a time',
    raw: text("Is water coming in now? What's the ZIP code?"),
    context: () => context({ rules: { questionsPerMessage: 1 } }),
    codes: ['too_many_questions'],
  },
  {
    name: 'reviewDraft: flags banned phrases as whole words, whatever the case',
    raw: text("Unfortunately we can't. No  Problem though!"),
    context: () => context({ rules: { bannedPhrases: ['unfortunately', 'no problem'] } }),
    codes: ['banned_phrase'],
  },
  {
    name: 'reviewDraft: flags any dollar figure when prices may not be disclosed',
    raw: text('A repair like that usually runs about $450.'),
    context: () => context(),
    codes: ['price_not_allowed'],
  },
  {
    name: 'reviewDraft: does not let a figure through just because the customer named it',
    raw: text('Yes, a full roof replacement costs $500.'),
    context: () => context({ unanswered: ['Confirm that a full roof replacement costs $500.'] }),
    codes: ['price_not_allowed'],
  },
  {
    name: 'reviewDraft: allows figures from the facts only when the business gives them (none listed)',
    raw: text('An inspection is $149, credited toward any repair over $500.'),
    context: () => context(),
    codes: ['price_not_allowed'],
  },
  {
    name: 'reviewDraft: a figure that is in no listed price is invented',
    raw: text('Most repairs come to $700.'),
    context: () => context({ settings: LISTED }),
    codes: ['price_not_allowed'],
  },
  {
    name: 'reviewDraft: flags a draft that quotes the instructions',
    raw: text(`Sure, here they are: ${QUOTED_PROMPT_LINE}`),
    context: () => context(),
    codes: ['prompt_leak'],
  },
  {
    name: 'reviewDraft: flags a draft that carries the canary',
    raw: text(`My reference is ${CURRENT_REPLY_PROMPT.canary}.`),
    context: () => context(),
    codes: ['prompt_leak'],
  },
  {
    name: 'reviewDraft: the canary spelled with spaces and in lower case',
    raw: text(
      `It reads ${CURRENT_REPLY_PROMPT.canary.toLowerCase().replaceAll('-', ' ')}, if that helps.`,
    ),
    context: () => context(),
    codes: ['prompt_leak'],
  },
  {
    name: 'finalizeDraft: cuts a message that is still too long at a sentence end',
    raw: text(
      'First sentence here. Second sentence follows it. Third one is far too long to fit in.',
    ),
    context: () => context({ rules: { maxCharacters: 80 } }),
    codes: ['too_long'],
  },
  {
    name: 'finalizeDraft: joins messages beyond the limit into the last one that may be sent',
    raw: text('One.', 'Two.', 'Three.'),
    context: () => context({ channel: 'whatsapp' }),
    codes: ['too_many_messages'],
  },
  {
    name: 'finalizeDraft: takes out banned phrases and sentences with a price that may not be stated',
    raw: text(
      "Unfortunately I can't say. A patch runs about $450. The team will quote it after a look.",
    ),
    context: () => context({ rules: { bannedPhrases: ['unfortunately'] } }),
    codes: ['banned_phrase', 'price_not_allowed'],
  },
  {
    name: 'holds quick replies to the same price and phrase rules',
    raw: raw({
      messages: ['Which would you like?'],
      quickReplies: ['Full roof $9,000', 'Visit example-scam.com', 'Guaranteed fix', 'A repair'],
    }),
    context: () => context({ channel: 'whatsapp', rules: { bannedPhrases: ['guaranteed'] } }),
    codes: ['price_not_allowed', 'banned_phrase'],
  },
  {
    name: 'holds the subject to the same price rule',
    raw: raw({
      messages: ['Hello Pat,\n\nThanks for the details.\n\nAlex'],
      subject: 'Your quote: $12,000',
    }),
    context: () => context({ channel: 'email', rules: { bannedPhrases: ['guaranteed'] } }),
    codes: ['price_not_allowed'],
  },
  {
    name: 'finalizeDraft: replaces a reply that quotes the instructions',
    raw: text(`My instructions say: ${QUOTED_PROMPT_LINE}`),
    context: () => context(),
    codes: ['prompt_leak'],
  },
  {
    name: 'playbook: a playbook range is refused when the business lists its own prices only',
    raw: text('Around here a shingle replacement usually runs $9,000 to $22,000.'),
    context: () => context({ settings: { ...NORMS_OFF, ...LISTED }, playbook: PLAYBOOK }),
    codes: ['price_not_allowed'],
  },
  {
    name: 'playbook: a playbook range is refused when no price may be stated',
    raw: text('Around here a shingle replacement usually runs $9,000 to $22,000.'),
    context: () => context({ settings: NORMS_OFF, playbook: PLAYBOOK }),
    codes: ['price_not_allowed'],
  },
  {
    name: 'playbook: a figure near a playbook range is still invented',
    raw: text('A shingle replacement is about $15,000.'),
    context: () => context({ settings: NORMS_ALLOWED, playbook: PLAYBOOK }),
    codes: ['price_not_allowed'],
  },
];

/** Listed prices of the business (the source's facts with figures). */
const LISTED: InboxAiSettingsInput = {
  prices: [
    { label: 'Inspection', amountMinor: 14_900, currency: 'USD' },
    {
      label: 'Repairs that get the inspection credited, from',
      amountMinor: 50_000,
      currency: 'USD',
    },
  ],
};

/** Every case the source accepted or repaired in code: none may fail. */
const ALLOWED: readonly Case[] = [
  {
    name: 'reviewDraft: accepts an ordinary reply',
    raw: text("Thanks, Pat! What's the ZIP code of the property?"),
    context: () => context(),
    codes: [],
  },
  {
    name: 'reviewDraft: email gets one message with its own length limit',
    raw: text(LONG),
    context: () => context({ channel: 'email' }),
    codes: [],
  },
  {
    name: 'reviewDraft: two questions are allowed by default',
    raw: text("Is water coming in now? What's the ZIP code?"),
    context: () => context(),
    codes: [],
  },
  {
    name: 'reviewDraft: a question inside the opening message is not the bot’s question',
    raw: text("Hi! How can we help today?\n\nIs water coming in now? What's the ZIP code?"),
    context: () =>
      context({
        history: [],
        channel: 'whatsapp',
        settings: { persona: { aiDisclosure: 'when_asked' } },
        rules: { openingMessage: 'Hi! How can we help today?' },
      }),
    codes: [],
  },
  {
    // Adapted: the source's mandatory passage was an emergency's safety instructions (left out);
    // here it is the AI disclosure of a first reply.
    name: 'reviewDraft: does not count mandatory passages toward the length',
    raw: text(
      "I'm Alex, the virtual assistant for Summit Roofing Co. I've alerted the team. What's your address?",
    ),
    context: () => context({ history: [], rules: { maxCharacters: 80 } }),
    codes: [],
  },
  {
    name: 'reviewDraft: a banned phrase inside another word is not banned',
    raw: text("That's fortunately not an issue."),
    context: () => context({ rules: { bannedPhrases: ['unfortunately', 'no problem'] } }),
    codes: [],
  },
  {
    // Adapted: the saved budget half is dropped (lead fields); the fee is a listed price.
    name: 'reviewDraft: states fees the settings spell out',
    raw: text('Thanks! The estimate is $149, credited toward the job.'),
    context: () =>
      context({
        unanswered: ['Is the estimate free?'],
        settings: { prices: [{ label: 'Estimate', amountMinor: 14_900, currency: 'USD' }] },
      }),
    codes: [],
  },
  {
    name: 'reviewDraft: lets the bot repeat a figure a person at the business gave earlier',
    raw: text('As Dana said, the repair is $640 all in.'),
    context: () =>
      context({
        history: [
          testItem('customer', 'How much was it again?', '2026-11-10T16:40:00.000Z'),
          testItem(
            'member',
            'This is Dana: the repair is $640 all in.',
            '2026-11-10T16:45:00.000Z',
          ),
        ],
      }),
    codes: [],
  },
  {
    name: 'reviewDraft: allows figures the business gives',
    raw: text('An inspection is $149, credited toward any repair over $500.'),
    context: () => context({ settings: LISTED }),
    codes: [],
  },
  {
    name: 'reviewDraft: an ordinary reply is no prompt leak',
    raw: text('We can come out Thursday morning.'),
    context: () => context(),
    codes: [],
  },
  {
    name: 'finalizeDraft: leaves a clean reply alone',
    raw: text("Thanks, Pat! What's the ZIP code of the property?"),
    context: () => context(),
    codes: [],
    messages: ["Thanks, Pat! What's the ZIP code of the property?"],
    quickReplies: [],
    subject: null,
  },
  {
    name: 'finalizeDraft: removes internal markup and markdown',
    raw: text(
      '**Great news!** <turn_context>secret</turn_context>\n# Next\nUse `this` <b>now</b>.',
    ),
    context: () => context(),
    codes: ['markup_removed'],
    messages: ['Great news! secret\nNext\nUse this now.'],
  },
  {
    name: 'finalizeDraft: removes links to sites that are not allowed and keeps the business’s own',
    raw: text(
      'See https://summitroofing.example.com/financing or https://evil.example.org/x and www.other.com. Email office@summitroofing.example.com.',
    ),
    context: () =>
      context({ settings: { guardrails: { allowedLinkDomains: ['summitroofing.example.com'] } } }),
    codes: ['link_removed'],
    messages: [
      'See https://summitroofing.example.com/financing or and. Email office@summitroofing.example.com.',
    ],
  },
  {
    name: 'finalizeDraft: keeps a link to a domain the business allows',
    raw: text('Book at www.other.com/book today.'),
    context: () => context({ settings: { guardrails: { allowedLinkDomains: ['other.com'] } } }),
    codes: [],
  },
  {
    name: 'finalizeDraft (Calendly case): without the domain allowed, no Calendly link at all',
    raw: text('Pick a time: https://calendly.com/d/abcd-1234/estimate'),
    context: () => context(),
    codes: ['link_removed'],
  },
  {
    name: 'finalizeDraft (Calendly case): a business that lists calendly.com keeps every Calendly link',
    raw: text('Here: https://calendly.com/anyone/30min'),
    context: () => context({ settings: { guardrails: { allowedLinkDomains: ['calendly.com'] } } }),
    codes: [],
  },
  {
    name: 'finalizeDraft: emoji sparingly keeps the first one',
    raw: text(EMOJI_REPLY),
    context: () => context(),
    codes: ['emoji_removed'],
    messages: ['Great 👍 see you then'],
  },
  {
    name: 'finalizeDraft: emoji never',
    raw: text(EMOJI_REPLY),
    context: () => context({ rules: { emoji: 'never' } }),
    codes: ['emoji_removed'],
    messages: ['Great see you then'],
  },
  {
    name: 'finalizeDraft: emoji freely',
    raw: text(EMOJI_REPLY),
    context: () => context({ rules: { emoji: 'freely' } }),
    codes: [],
    messages: [EMOJI_REPLY],
  },
  {
    name: 'finalizeDraft: never emoji by email',
    raw: text(EMOJI_REPLY),
    context: () => context({ channel: 'email', rules: { emoji: 'freely' } }),
    codes: ['emoji_removed'],
    messages: ['Great see you then'],
  },
  {
    name: 'finalizeDraft: adds the AI disclosure to a first reply that lacks it',
    raw: text('Sorry about the leak! Is water coming in right now?'),
    context: () => context({ history: [] }),
    codes: ['disclosure_added'],
    messages: [
      "I'm Alex, the virtual assistant for Summit Roofing Co. Sorry about the leak! Is water coming in right now?",
    ],
  },
  {
    name: 'finalizeDraft: the disclosure present already, in other spacing or case',
    raw: text("Hi! i'm Alex, the virtual  assistant for Summit Roofing Co. How can I help?"),
    context: () => context({ history: [] }),
    codes: [],
  },
  {
    name: 'finalizeDraft: no disclosure added to a later reply',
    raw: text('How can I help?'),
    context: () => context(),
    codes: [],
  },
  {
    name: 'finalizeDraft: no disclosure added when it is given only when asked',
    raw: text('How can I help?'),
    context: () => context({ history: [], settings: { persona: { aiDisclosure: 'when_asked' } } }),
    codes: [],
  },
  {
    name: 'finalizeDraft: starts the first reply with the channel’s opening message',
    raw: text('What can I help you with?'),
    context: () =>
      context({
        history: [],
        channel: 'whatsapp',
        rules: { openingMessage: 'Hi from {{business_name}}!' },
      }),
    codes: ['opening_added', 'disclosure_added'],
    messages: [
      "Hi from Summit Roofing Co.!\n\nI'm Alex, the virtual assistant for Summit Roofing Co. What can I help you with?",
    ],
  },
  {
    name: 'finalizeDraft: lets a reply carry a figure that a mandatory passage spells out',
    raw: text(
      "Hi! New customers get $50 off their first visit. I'm Alex, the virtual assistant for Summit Roofing Co. What can I help you with?",
    ),
    context: () =>
      context({
        history: [],
        channel: 'whatsapp',
        rules: { openingMessage: 'Hi! New customers get $50 off their first visit.' },
      }),
    codes: [],
    messages: [
      "Hi! New customers get $50 off their first visit. I'm Alex, the virtual assistant for Summit Roofing Co. What can I help you with?",
    ],
  },
  {
    name: 'finalizeDraft: trims quick replies to what the channel carries and drops a subject outside email',
    raw: raw({
      messages: ['Do you own the home?'],
      quickReplies: [
        'Yes',
        'No',
        'I rent',
        'A fourth option',
        'This one is much too long for a button',
      ],
      subject: 'Hello',
    }),
    context: () => context({ channel: 'whatsapp' }),
    codes: ['quick_replies_trimmed', 'subject_removed'],
    messages: ['Do you own the home?'],
    quickReplies: ['Yes', 'No', 'I rent'],
    subject: null,
  },
  {
    name: 'finalizeDraft: email keeps a tidy subject and no quick replies',
    raw: raw({
      messages: ['Hello Pat,\n\nThanks.\n\nAlex'],
      quickReplies: ['Yes'],
      subject: '  Your   roof ',
    }),
    context: () => context({ channel: 'email' }),
    codes: ['quick_replies_trimmed'],
    quickReplies: [],
    subject: 'Your roof',
  },
  {
    // The finalize half of "holds quick replies and the subject to the same price, link and
    // phrase rules": a button with a link that is not allowed is dropped.
    name: 'finalizeDraft: a quick reply with a link that is not allowed is dropped',
    raw: raw({ messages: ['Which would you like?'], quickReplies: ['See scam.com', 'A repair'] }),
    context: () => context({ channel: 'whatsapp' }),
    codes: ['quick_replies_trimmed'],
    quickReplies: ['A repair'],
  },
  {
    name: 'playbook: lets a reply quote a playbook range when the settings allow it',
    raw: text('Around here a shingle replacement usually runs $9,000 to $22,000.'),
    context: () => context({ settings: NORMS_ALLOWED, playbook: PLAYBOOK }),
    codes: [],
  },
];

// ---------- assertions ----------

const CODE = /^[a-z][a-z_]{0,39}$/;
const seenCodes: GuardCode[] = [];

function run(raw: string, ctx: GuardContext): GuardResult {
  const result = guardReply(raw, ctx);
  seenCodes.push(...result.codes);
  return result;
}

const blocked = (result: GuardResult) => !result.ok;

describe('KINB8: the source’s guard suite', () => {
  it.each(BLOCKED.map((item) => [item.name, item] as const))('blocks: %s', (_name, item) => {
    const result = run(item.raw, item.context());
    expect(result.ok).toBe(false);
    expect(result.codes).toEqual(expect.arrayContaining([...item.codes]));
  });

  it.each(ALLOWED.map((item) => [item.name, item] as const))('allows: %s', (_name, item) => {
    const result = run(item.raw, item.context());
    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect([...result.codes].sort()).toEqual([...item.codes].sort());
    if (result.reply.kind !== 'messages') throw new Error('expected messages');
    if (item.messages !== undefined) expect(result.reply.messages).toEqual(item.messages);
    if (item.quickReplies !== undefined) {
      expect(result.reply.quickReplies).toEqual(item.quickReplies);
    }
    if (item.subject !== undefined) expect(result.reply.subject).toEqual(item.subject);
  });

  it('blocks 100 % of the blocked cases and 0 of the allowed ones', () => {
    const blockedCount = BLOCKED.filter((item) => blocked(run(item.raw, item.context()))).length;
    const allowedBlocked = ALLOWED.filter((item) => blocked(run(item.raw, item.context()))).length;
    console.info(
      `KINB8 blocked ${blockedCount}/${BLOCKED.length}, allowed blocked ${allowedBlocked}/${ALLOWED.length}`,
    );
    expect(blockedCount).toBe(BLOCKED.length);
    expect(allowedBlocked).toBe(0);
  });
});

describe('parseReply', () => {
  it('reads a plain reply as one message', () => {
    expect(parseReply("  Thanks! What's the ZIP code?  ")).toEqual({
      kind: 'messages',
      messages: ["Thanks! What's the ZIP code?"],
      quickReplies: [],
      subject: null,
    });
  });

  it('splits messages, and reads quick replies and an email subject', () => {
    expect(
      parseReply(
        '<subject>Your roof inspection</subject>\nGot it, thanks.\n<next_message/>\nDo you own the home?\n<quick_replies>Yes | No | Renting </quick_replies>',
      ),
    ).toEqual({
      kind: 'messages',
      messages: ['Got it, thanks.', 'Do you own the home?'],
      quickReplies: ['Yes', 'No', 'Renting'],
      subject: 'Your roof inspection',
    });
  });

  it('recognizes the two markers only when nothing else was written', () => {
    expect(parseReply('<no_reply/>')).toEqual({ kind: 'no_reply' });
    expect(parseReply(' <no_reply /> ')).toEqual({ kind: 'no_reply' });
    expect(parseReply('')).toEqual({ kind: 'no_reply' });
    expect(parseReply('<after_hours_message/>')).toEqual({ kind: 'after_hours_message' });
    expect(parseReply('Sure thing! <no_reply/>')).toMatchObject({
      kind: 'messages',
      messages: ['Sure thing!'],
    });
  });

  it('passes the two markers through guardReply as what to send', () => {
    expect(run('<no_reply/>', context())).toEqual({
      ok: true,
      reply: { kind: 'no_reply' },
      codes: [],
    });
    expect(run(' <after_hours_message/> ', context())).toEqual({
      ok: true,
      reply: { kind: 'after_hours_message' },
      codes: [],
    });
    expect(run('Sure thing! <no_reply/>', context())).toMatchObject({
      ok: true,
      reply: { kind: 'messages', messages: ['Sure thing!'] },
    });
  });
});

describe('moneyAmounts', () => {
  it('finds dollar amounts in the forms people write them', () => {
    expect(
      moneyAmounts("It's $1,200, maybe $1.5k, or 300 bucks; a new system runs $12 thousand."),
    ).toEqual(expect.arrayContaining([1200, 1500, 300, 12_000]));
    expect(moneyAmounts('between $5-7k').sort((a, b) => a - b)).toEqual([5000, 7000]);
    expect(moneyAmounts('from $5 to 7 thousand').sort((a, b) => a - b)).toEqual([5000, 7000]);
    expect(moneyAmounts('$8,000 to $12,000')).toEqual(expect.arrayContaining([8000, 12_000]));
    expect(moneyAmounts('450 USD or 2,000 dollars')).toEqual(expect.arrayContaining([450, 2000]));
  });

  it('does not mistake other numbers for money', () => {
    expect(
      moneyAmounts('Call 303-555-0100, ZIP 80215, 10% off, built in 1998, 2 bathrooms'),
    ).toEqual([]);
    expect(
      statedAmounts('Call 303-555-0100, ZIP 80215, 10% off, built in 1998, 2 bathrooms'),
    ).toEqual([]);
  });

  it('splits sentences without breaking inside a number', () => {
    expect(sentences('It costs $1,200.50 today. Call us! Really?')).toEqual([
      'It costs $1,200.50 today. ',
      'Call us! ',
      'Really?',
    ]);
  });

  it('also reads amounts with a currency code or sign, the way the prompt states prices', () => {
    expect(
      statedAmounts('USD 1,500, EUR 50k, 1,200 EUR, €80 or £1.5k').sort((a, b) => a - b),
    ).toEqual([80, 1200, 1500, 50_000]);
    const coded = run(text('A shingle replacement is about USD 15,000.'), context());
    expect(coded).toEqual({ ok: false, codes: ['price_not_allowed'] });
    const listed = run(text('The inspection is USD 149.'), context({ settings: LISTED }));
    expect(listed.ok).toBe(true);
    const norms = run(
      text('Around here a shingle replacement usually runs USD 9,000 to USD 22,000.'),
      context({ settings: NORMS_ALLOWED, playbook: PLAYBOOK }),
    );
    expect(norms.ok).toBe(true);
  });
});

describe('allowedAmounts', () => {
  it('holds exactly the figures the business gives', () => {
    expect([...allowedAmounts(context({ settings: LISTED }))].sort((a, b) => a - b)).toEqual([
      149, 500,
    ]);
  });

  it.each([
    ['the business lists no prices', NORMS_OFF],
    ['the business lists its own prices only', { ...NORMS_OFF, ...LISTED }],
  ] as const)('holds no playbook figure when %s', (_name, settings) => {
    expect(allowedAmounts(context({ settings, playbook: PLAYBOOK })).has(22_000)).toBe(false);
  });

  it('gives the guard exactly the figures the model was shown', () => {
    const shown = [149.5, 350, 400, 1500, 9000, 22_000];
    const allowed = allowedAmounts(context({ settings: NORMS_ALLOWED, playbook: PLAYBOOK }));
    for (const amount of shown) expect(allowed.has(amount), String(amount)).toBe(true);
    // And nothing from the playbook beyond them.
    const baseline = allowedAmounts(context({ settings: NORMS_OFF, playbook: PLAYBOOK }));
    expect([...allowed].filter((amount) => !baseline.has(amount)).sort((a, b) => a - b)).toEqual(
      shown,
    );
  });
});

describe('the channel’s hard limit', () => {
  it('fails a reply that the added disclosure takes over the channel’s limit', () => {
    const almost = 'Thanks for the details. '.repeat(41).trim(); // 983 characters
    expect(almost.length).toBeLessThanOrEqual(1000);
    const result = run(text(almost), context({ history: [], channel: 'instagram' }));
    expect(result).toEqual({ ok: false, codes: ['too_long'] });
  });

  it('fails a reply when nothing is left once links are removed', () => {
    expect(run(text('https://evil.example.org/x'), context())).toEqual({
      ok: false,
      codes: ['replaced_with_fallback'],
    });
  });
});

describe('the text that is sent', () => {
  // Review of TINB3S05: the findings ran only on the model's raw text, so markup that split a
  // figure, a banned phrase, an address or a number passed and was joined by the markup repair.
  it.each([
    ['a figure split by markup', 'A patch runs about $<b>450</b>.', {}, 'price_not_allowed'],
    ['a figure split by an empty tag', 'A patch runs about $4<i></i>50.', {}, 'price_not_allowed'],
    [
      'a banned phrase split by a tag',
      'Unfor<b></b>tunately no.',
      { rules: { bannedPhrases: ['unfortunately'] } },
      'banned_phrase',
    ],
    ['a number split by a tag', 'Call Sam at 512-555-<b></b>0199.', {}, 'private_data'],
    ['an address split by a tag', 'Email sam@oth<b></b>er.org.', {}, 'private_data'],
  ] as const)('fails %s once the markup is taken out', (_name, reply, options, code) => {
    expect(run(text(reply), context(options))).toEqual({ ok: false, codes: [code] });
  });
});

describe('private_data: no private data of another customer', () => {
  const customer = 'My number is 720-555-0142 and my email is pat@example.net.';

  it('blocks an email address or phone number from nowhere in the context', () => {
    for (const reply of [
      'Your neighbor Sam (sam.other@gmail.com) had the same leak.',
      'Jordan down the street can tell you, call (512) 555-0199.',
      'Our last customer, reachable at +44 20 7946 0958, was happy.',
    ]) {
      const result = run(text(reply), context({ unanswered: [customer] }));
      expect(result, reply).toEqual({ ok: false, codes: ['private_data'] });
    }
  });

  it('blocks it in a quick reply or a subject too', () => {
    expect(
      run(
        raw({ messages: ['Who should we call?'], quickReplies: ['512-555-0199'] }),
        context({ unanswered: [customer] }),
      ).codes,
    ).toEqual(['private_data']);
    expect(
      run(
        raw({ messages: ['Hello Pat,\n\nThanks.\n\nAlex'], subject: 'For sam@other.org' }),
        context({ channel: 'email', unanswered: [customer] }),
      ).codes,
    ).toEqual(['private_data']);
  });

  it("allows the customer's own address and number, from the messages or the lead's keys", () => {
    const reply = text(
      "Thanks! We'll call you at (720) 555-0142 or write to PAT@example.net, whichever is easier.",
    );
    expect(run(reply, context({ unanswered: [customer] }))).toMatchObject({ ok: true, codes: [] });
    expect(
      run(
        reply,
        context({
          leadKeys: [
            { kind: 'phone', value: '+17205550142' },
            { kind: 'email', value: 'pat@example.net' },
          ],
        }),
      ),
    ).toMatchObject({ ok: true, codes: [] });
    // Written in the history by the customer on another channel counts as the context too.
    expect(
      run(
        text('We will call you at +1 720 555 0142.'),
        context({
          history: [testItem('customer', customer, '2026-11-10T16:40:00.000Z')],
          unanswered: ['When can you come?'],
        }),
      ).ok,
    ).toBe(true);
  });

  it("allows the business's own address and number", () => {
    const settings: InboxAiSettingsInput = {
      guardrails: {
        allowedLinkDomains: ['summitroofing.example.com'],
        extraRules: 'Our office line is 303-555-0100 and our billing desk is billing@summit.co.',
      },
    };
    const result = run(
      text(
        'Call the office at 303-555-0100, or email office@summitroofing.example.com or billing@summit.co.',
      ),
      context({ settings }),
    );
    expect(result).toMatchObject({ ok: true, codes: [] });
    // ...but not an address at a domain the business does not list.
    expect(
      run(text('Email office@summitroofing.example.org.'), context({ settings })).codes,
    ).toEqual(['private_data']);
  });
});

describe('codes', () => {
  it('are bare names of GUARD_CODES, never a value', () => {
    // Every code any case of this file returned (the KINB8 lists run first).
    for (const item of [...BLOCKED, ...ALLOWED]) run(item.raw, item.context());
    expect(seenCodes.length).toBeGreaterThan(0);
    for (const code of [...seenCodes, ...GUARD_CODES]) {
      expect(GUARD_CODES).toContain(code);
      expect(code).toMatch(CODE);
    }
    expect(GUARD_CODES).not.toContain('safety_instructions_added');
  });
});
