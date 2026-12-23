// Who can approve the work (TINB4S06c, QINB.67): a fact a business may ask for. The rule for every
// role and action, the fact unknown, declined or guessed; a business that does not use it is
// assessed as before, for every lead of `leads.test.ts`; the settings' bounds; the extraction and
// the reply turn's tool, which name the fact only for a business that uses it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { templatesDir } from '../../../../../tools/seed/templates.mjs';
import { modelHooks } from '../../../src/adapters/model.ts';
import { inboxModelHooks } from '../../../src/inbox/ai/model.ts';
import { replyHooks } from '../../../src/inbox/ai/reply/claim.ts';
import { INBOX_REPLY_JOB, runReply } from '../../../src/inbox/ai/reply/job.ts';
import { INBOX_MESSAGE_STORED, ingestStaged } from '../../../src/inbox/ingest.ts';
import { assessLead } from '../../../src/inbox/leads/assess/assess.ts';
import { bindLeads } from '../../../src/inbox/leads/binding.ts';
import {
  type LeadAssessment,
  LeadFact,
  type LeadFactKey,
} from '../../../src/inbox/leads/contract.ts';
import { extractLeadFacts, leadFieldCatalogue } from '../../../src/inbox/leads/fields.ts';
import {
  assessedFacts,
  DECISION_ROLES,
  type InboxLeadSettingsInput,
  inboxLeadSettingsSchema,
  parseLeadSettings,
} from '../../../src/inbox/leads/settings.ts';
import { stageInbound } from '../../../src/inbox/stage.ts';
import type { TenantState } from '../../../src/middleware/tenant-state.ts';
import { callTools, say } from '../ai/conversations.ts';
import { TEST_BUSINESS, testItem } from '../ai/fixtures.ts';
import {
  addChannel,
  grantFeatures,
  inboxTenant,
  inChange,
  jobContext,
  messageRow,
  testMessage,
} from '../support.ts';

type AssessInput = Parameters<typeof assessLead>[0];
/** Every call of the rules in this file: the leads of `leads.test.ts`, by the name of their test. */
const recorded = vi.hoisted(
  () => new Map<string, { input: AssessInput; assessment: LeadAssessment }>(),
);
vi.mock('../../../src/inbox/leads/assess/assess.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/inbox/leads/assess/assess.ts')>();
  return {
    ...real,
    assessLead: (input: AssessInput) => {
      const assessment = real.assessLead(input);
      recorded.set(expect.getState().currentTestName ?? '', { input, assessment });
      return assessment;
    },
  };
});
// Its 15 leads under two settings are registered here too, and so recorded.
await import('./leads.test.ts');

const { runtime, writeUsage } = inboxModelHooks;
const { now } = replyHooks;
beforeEach(() => {
  inboxModelHooks.writeUsage = async () => {};
  inboxModelHooks.runtime = { get: async () => ({ limits: {} }) as unknown as TenantState };
});
afterEach(() => {
  modelHooks.languageModel = null;
  Object.assign(inboxModelHooks, { runtime, writeUsage });
  replyHooks.now = now;
});

const QUALIFIED = 'Every required detail is known and the score reaches the qualifying score.';
const TOO_LOW = 'The score is below the qualifying score.';
const CANNOT_APPROVE = 'The customer cannot approve the work.';
const LABEL = 'who can approve the work';

const fact = (key: LeadFactKey, value: LeadFact['value'], more: Partial<LeadFact> = {}): LeadFact =>
  LeadFact.parse({ key, value, confidence: 1, quote: 'As said.', ...more });
const role = (value: string | null, more?: Partial<LeadFact>) => fact('decisionMaker', value, more);
/** The facts required by default; the budget stays unknown. */
const COMPLETE = [
  fact('service', 'Roof repair'),
  fact('address', '78704'),
  fact('urgency', 'high'),
];
const REQUIRED = [
  'address',
  'service',
  'urgency',
  'decisionMaker',
] satisfies InboxLeadSettingsInput['requiredFacts'];

function assess(
  settings: InboxLeadSettingsInput,
  extra: readonly LeadFact[] = [],
  facts: readonly LeadFact[] = COMPLETE,
) {
  return assessLead({ settings: parseLeadSettings(settings), facts: [...facts, ...extra] });
}

// ---------- the rule ----------

describe('the rule, with the weight of the source', () => {
  const ACTIONS = ['accept', 'contact_later', 'disqualify'] as const;
  const ACCEPTED: readonly string[] = [
    'homeowner',
    'landlord',
    'property_manager',
    'business_owner',
  ];
  const cases = DECISION_ROLES.flatMap((value) =>
    ACTIONS.map((action) => [value, action] as const),
  );

  it.each(cases)('%s with %s', (value, action) => {
    const assessment = assess(
      {
        weights: { decisionMaker: 10 },
        decisionMaker: { notDecisionMakerAction: action },
      },
      [role(value)],
    );
    expect(assessment.facts.map((entry) => entry.key)).toContain('decisionMaker');
    expect(assessment.missing).toEqual([]);
    const { score, status, qualified, disqualifyCode, reasons } = assessment;
    const outcome = { score, status, qualified, disqualifyCode, reasons };
    if (ACCEPTED.includes(value) || action === 'accept') {
      // 20 + 15 + 15 + 10, and half of the unknown budget: 65 of 70.
      expect(outcome).toEqual({
        score: 93,
        status: 'qualified',
        qualified: true,
        disqualifyCode: null,
        reasons: [QUALIFIED],
      });
    } else if (action === 'contact_later') {
      // The role earns nothing: 55 of 70. The team follows up; the lead still qualifies.
      expect(outcome).toEqual({
        score: 79,
        status: 'qualified',
        qualified: true,
        disqualifyCode: null,
        reasons: [CANNOT_APPROVE, QUALIFIED],
      });
    } else {
      expect(outcome).toEqual({
        score: 79,
        status: 'not_a_fit',
        qualified: false,
        disqualifyCode: 'not_decision_maker',
        reasons: [CANNOT_APPROVE],
      });
    }
  });

  it('accepts the roles the business chose, and no other', () => {
    const settings = {
      weights: { decisionMaker: 10 },
      decisionMaker: { acceptedRoles: ['tenant' as const] },
    };
    expect(assess(settings, [role('tenant')]).score).toBe(93);
    expect(assess(settings, [role('homeowner')])).toMatchObject({
      score: 79,
      reasons: [CANNOT_APPROVE, QUALIFIED],
    });
  });

  it('required without a weight: it changes no score, only what is missing and the reasons', () => {
    expect(assess({ requiredFacts: REQUIRED }, [role('homeowner')])).toMatchObject({
      score: 92,
      qualified: true,
      reasons: [QUALIFIED],
    });
    expect(assess({ requiredFacts: REQUIRED }, [role('tenant')])).toMatchObject({
      score: 92,
      qualified: true,
      reasons: [CANNOT_APPROVE, QUALIFIED],
    });
  });

  it('a lead outside the area is turned away for that, before the role', () => {
    const settings: InboxLeadSettingsInput = {
      requiredFacts: REQUIRED,
      serviceArea: { mode: 'postal_codes', postalCodes: ['78701'] },
      decisionMaker: { notDecisionMakerAction: 'disqualify' },
    };
    expect(assess(settings, [role('tenant')]).disqualifyCode).toBe('out_of_area');
  });
});

describe('the role is not known', () => {
  const settings = { requiredFacts: REQUIRED, weights: { decisionMaker: 10 } };
  const unknown = { qualified: false, status: null, missing: [LABEL], score: 86 } as const;

  it('required: the lead waits for it (it earns half the weight, 60 of 70)', () => {
    expect(assess(settings)).toMatchObject({ ...unknown, reasons: [] });
  });

  it('required and declined: a reason says so', () => {
    expect(assess(settings, [role(null)])).toMatchObject({
      ...unknown,
      reasons: [`Required detail not given: ${LABEL}.`],
    });
  });

  it.each([
    ['without a quote', { quote: null }],
    ['with an empty quote', { quote: ' ' }],
    ['with little confidence', { confidence: 0.4 }],
  ])('a guess %s counts as unknown, whatever the role', (_name, more) => {
    for (const value of ['homeowner', 'tenant']) {
      const guess = { ...role(value), ...more };
      const assessment = assess(
        { ...settings, decisionMaker: { notDecisionMakerAction: 'disqualify' } },
        [guess],
      );
      expect(assessment).toMatchObject({ ...unknown, reasons: [], disqualifyCode: null });
      expect(assessment.facts.map((entry) => entry.key)).not.toContain('decisionMaker');
    }
  });

  it('with a weight and not required: the lead does not wait for it', () => {
    expect(assess({ weights: { decisionMaker: 10 } })).toMatchObject({
      score: 86,
      qualified: true,
      missing: [],
    });
  });
});

// ---------- a business that does not use it ----------

/** The leads of `leads.test.ts` as assessed before this fact existed: number and settings, score,
 * status, code, reasons and missing facts. */
const BEFORE: readonly (readonly [
  string,
  number,
  LeadAssessment['status'],
  string | null,
  readonly string[],
  readonly string[],
])[] = [
  ['1 defaults', 100, 'qualified', null, [QUALIFIED], []],
  ['1 strict', 100, 'qualified', null, [QUALIFIED], []],
  ['2 defaults', 92, 'qualified', null, [QUALIFIED], []],
  ['2 strict', 92, 'qualified', null, [QUALIFIED], []],
  ['3 defaults', 92, 'qualified', null, [QUALIFIED], []],
  ['3 strict', 92, 'qualified', null, [QUALIFIED], []],
  ['4 defaults', 88, 'qualified', null, [QUALIFIED], []],
  [
    '4 strict',
    46,
    'not_a_fit',
    'out_of_area',
    ['Outside the service area. The ZIP code is not one the business serves.'],
    [],
  ],
  ['5 defaults', 79, null, null, ['Required detail not given: urgency.'], ['urgency']],
  ['5 strict', 79, null, null, ['Required detail not given: urgency.'], ['urgency']],
  ...['6 defaults', '6 strict'].map(
    (id) =>
      [
        id,
        50,
        'not_a_fit',
        'spam',
        ['Not a lead: spam.'],
        ['address', 'service', 'urgency'],
      ] as const,
  ),
  ...['7 defaults', '7 strict'].map(
    (id) =>
      [
        id,
        54,
        'not_a_fit',
        'out_of_area',
        ['Outside the service area. The assistant found the job is outside the service area.'],
        ['urgency'],
      ] as const,
  ),
  ['8 defaults', 100, 'qualified', null, [QUALIFIED], []],
  ['8 strict', 100, 'qualified', null, [QUALIFIED], []],
  ['9 defaults', 67, null, null, [TOO_LOW], []],
  ['9 strict', 67, null, null, [TOO_LOW], []],
  ['10 defaults', 92, 'qualified', null, [QUALIFIED], []],
  ['10 strict', 92, 'qualified', null, [QUALIFIED], []],
  ['11 defaults', 100, 'qualified', null, [QUALIFIED], []],
  [
    '11 strict',
    83,
    'not_a_fit',
    'budget_below_minimum',
    ["The budget (USD 1,500) is below the business's minimum (USD 2,000)."],
    [],
  ],
  ...['12 defaults', '12 strict'].map(
    (id) =>
      [
        id,
        46,
        'not_a_fit',
        'service_not_offered',
        ['The service asked for is one the business does not take.'],
        ['urgency'],
      ] as const,
  ),
  ['13 defaults', 67, null, null, [], ['address', 'urgency']],
  ['13 strict', 67, null, null, [], ['address', 'urgency']],
  ['14 defaults', 79, null, null, [], ['address']],
  ['14 strict', 79, null, null, [], ['address']],
  ...['15 defaults', '15 strict'].map(
    (id) =>
      [
        id,
        88,
        'qualified',
        null,
        ['The location could not be checked against the 48 km service radius.', QUALIFIED],
        [],
      ] as const,
  ),
];

describe('a business that does not use it', () => {
  it('gets the assessment of before for every lead of leads.test.ts, also when a role is known', () => {
    const calls = [...recorded].flatMap(([name, call]) => {
      const [, number, config] = / > (\d+) .* — (defaults|strict)$/.exec(name) ?? [];
      return number ? [{ id: `${number} ${config}`, ...call }] : [];
    });
    expect(
      calls.map(({ id, assessment: a }) => [
        id,
        a.score,
        a.status,
        a.disqualifyCode,
        a.reasons,
        a.missing,
      ]),
    ).toEqual(BEFORE);
    for (const { id, input, assessment } of calls) {
      const { settings } = input;
      expect(assessedFacts(settings), id).not.toContain('decisionMaker');
      for (const value of [...DECISION_ROLES, null]) {
        const facts = [...input.facts, role(value)];
        for (const notDecisionMakerAction of ['contact_later', 'disqualify'] as const) {
          const chosen = { ...settings.decisionMaker, notDecisionMakerAction };
          expect(
            assessLead({ ...input, facts, settings: { ...settings, decisionMaker: chosen } }),
            `${id} ${value}`,
          ).toEqual(assessment);
        }
      }
    }
  });
});

// ---------- the settings and the contract ----------

describe('the settings', () => {
  const issues = (value: unknown) =>
    inboxLeadSettingsSchema
      .safeParse(value)
      .error?.issues.map((issue) => `${issue.path.join('.')}: ${issue.code}`) ?? [];

  it('is off by default, on when it is required or has a weight', () => {
    const uses = (settings: InboxLeadSettingsInput) =>
      assessedFacts(parseLeadSettings(settings)).includes('decisionMaker');
    expect(uses({})).toBe(false);
    expect(uses({ decisionMaker: { notDecisionMakerAction: 'disqualify' } })).toBe(false);
    expect(uses({ requiredFacts: ['decisionMaker'] })).toBe(true);
    expect(uses({ weights: { decisionMaker: 1 } })).toBe(true);
  });

  it('takes every role once and each action', () => {
    for (const notDecisionMakerAction of ['accept', 'contact_later', 'disqualify']) {
      const decisionMaker = { acceptedRoles: [...DECISION_ROLES], notDecisionMakerAction };
      expect(issues({ decisionMaker, weights: { decisionMaker: 100 } })).toEqual([]);
    }
  });

  it.each([
    ['no accepted role', { acceptedRoles: [] }, 'acceptedRoles: too_small'],
    ['an unknown role', { acceptedRoles: ['neighbor'] }, 'acceptedRoles.0: invalid_value'],
    ['a role twice', { acceptedRoles: ['tenant', 'tenant'] }, 'acceptedRoles: custom'],
    [
      "the source's ask_for_owner",
      { notDecisionMakerAction: 'ask_for_owner' },
      'notDecisionMakerAction: invalid_value',
    ],
    [
      'lower_score, no choice of the source here',
      { notDecisionMakerAction: 'lower_score' },
      'notDecisionMakerAction: invalid_value',
    ],
  ])('refuses %s', (_name, decisionMaker, issue) => {
    expect(issues({ decisionMaker })).toEqual([`decisionMaker.${issue}`]);
  });

  it('refuses a weight outside 0 to 100, and a setting that is not ported', () => {
    expect(issues({ weights: { decisionMaker: 101 } })).toEqual(['weights.decisionMaker: too_big']);
    expect(issues({ weights: { decisionMaker: -1 } })).toEqual([
      'weights.decisionMaker: too_small',
    ]);
    expect(issues({ decisionMaker: { askAboutOthers: true } })).toEqual([
      'decisionMaker: unrecognized_keys',
    ]);
  });

  it('a fact holds one of the roles or a refusal, nothing else', () => {
    const holds = (value: unknown) =>
      LeadFact.safeParse({ key: 'decisionMaker', value, confidence: 1, quote: 'q' }).success;
    expect([...DECISION_ROLES, null].every(holds)).toBe(true);
    expect(holds('the owner')).toBe(false);
    expect(holds({ amountMinor: 1, currency: 'USD' })).toBe(false);
  });
});

// ---------- the extraction ----------

const RECORD = 'record_lead_facts';
const USED: InboxLeadSettingsInput = { requiredFacts: REQUIRED };

/** Every fact key a tool of a model call names in its schema. */
function keysOffered(
  call: MockLanguageModelV4['doGenerateCalls'][number] | undefined,
  name: string,
) {
  const tool = call?.tools?.find((entry) => entry.name === name);
  const schema = JSON.stringify(tool?.type === 'function' ? tool.inputSchema : null);
  return ['budget', 'decisionMaker'].filter((key) => schema.includes(`"${key}"`));
}

async function extract(
  messages: readonly (readonly ['customer' | 'team', string])[],
  facts: readonly { value: string | null; quote?: string; key?: string }[],
  settings: InboxLeadSettingsInput = USED,
) {
  const model = new MockLanguageModelV4({
    doGenerate: async () =>
      callTools({
        name: RECORD,
        input: { facts: facts.map((f) => ({ key: 'decisionMaker', confidence: 1, ...f })) },
      }),
  });
  modelHooks.languageModel = model;
  const result = await extractLeadFacts({
    tenantId: newId(),
    history: messages.map(([author, text], i) =>
      testItem(author, text, `2026-11-03T17:${15 + i}:00.000Z`),
    ),
    settings: parseLeadSettings(settings),
    signal: new AbortController().signal,
    route: 'default',
    channelKind: 'test',
  });
  return { facts: result.facts, call: model.doGenerateCalls[0] };
}

describe('the extraction', () => {
  it('offers the role with its values only to a business that uses it', async () => {
    const field = (settings: InboxLeadSettingsInput) =>
      leadFieldCatalogue(parseLeadSettings(settings)).find((f) => f.key === 'decisionMaker');
    expect(field({})).toBeUndefined();
    for (const settings of [USED, { weights: { decisionMaker: 10 } }]) {
      expect(field(settings)).toMatchObject({ type: 'choice', options: DECISION_ROLES });
    }
    expect(field(USED)?.describe).toContain(
      "The customer's relation to the property, which tells whether they can approve the work.",
    );

    const { call } = await extract([['customer', 'Hi']], []);
    expect(JSON.stringify(call?.prompt)).toContain('decisionMaker');
    expect(keysOffered(call, RECORD)).toEqual(['budget', 'decisionMaker']);
    const { call: off } = await extract([['customer', 'Hi']], [], {});
    expect(JSON.stringify([off?.prompt, off?.tools])).not.toContain('decisionMaker');
    expect(keysOffered(off, RECORD)).toEqual(['budget']);
  });

  it('keeps a role with a quote of the customer', async () => {
    const { facts } = await extract(
      [['customer', 'Our roof leaks. We own the house.']],
      [{ value: 'Homeowner', quote: 'We own the house' }],
    );
    expect(facts).toEqual([
      { key: 'decisionMaker', value: 'homeowner', confidence: 1, quote: 'We own the house' },
    ]);
    const settings = parseLeadSettings(USED);
    expect(assessLead({ settings, facts: [...COMPLETE, ...facts] }).qualified).toBe(true);
  });

  it('keeps a refusal, and of two statements the later', async () => {
    const no = 'none of your business who owns it';
    expect((await extract([['customer', no]], [{ value: null, quote: no }])).facts).toMatchObject([
      { value: null },
    ]);
    const { facts } = await extract(
      [
        ['customer', 'my house has a leak'],
        ['customer', 'well, I rent it'],
      ],
      [
        { value: 'tenant', quote: 'I rent it' },
        { value: 'homeowner', quote: 'my house' },
      ],
    );
    expect(facts).toMatchObject([{ value: 'tenant', quote: 'I rent it' }]);
  });

  it('drops a role without a quote, one only the business said, and one that is no role', async () => {
    const { facts } = await extract(
      [
        ['team', 'So you own the house?'],
        ['customer', 'Dana Whitfield, 12 Oak Street. Thank you so much!'],
      ],
      [
        { value: 'homeowner' },
        { value: 'homeowner', quote: 'we own the house' },
        { value: 'homeowner', quote: 'you own the house' },
        { value: 'the owner', quote: 'Dana Whitfield' },
      ],
    );
    expect(facts).toEqual([]);
  });

  it('does not read a role the model records for a business that does not use it', async () => {
    const quote = 'We own the house';
    const recorded = [
      { value: 'homeowner', quote },
      { key: 'address', value: '80215', quote: '80215' },
    ];
    const messages = [['customer', `${quote} in 80215`]] as const;
    expect((await extract(messages, recorded, {})).facts.map((f) => f.key)).toEqual(['address']);
    expect((await extract(messages, recorded)).facts.map((f) => f.key)).toEqual([
      'address',
      'decisionMaker',
    ]);
  });
});

// ---------- the reply turn's tool ----------

it('a reply turn may note the role only when the stored settings use it', async () => {
  const t = await inboxTenant('indecide');
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.ai.reply', 'inbox.ai.leads']);
  const channel = await addChannel(t, 'test');
  const system = { userId: null, staffId: null, requestId: 'decision-maker-test' };
  const leadMap = JSON.parse(
    readFileSync(join(templatesDir, 'crm', 'inbox', 'lead-map.json'), 'utf8'),
  );
  await bindLeads(t.db, system, t.schema, leadMap);
  const ai = { enabled: true, hours: { afterHoursMode: 'normal' }, business: TEST_BUSINESS };
  await inChange(t.db, async (tx) => {
    await tx.query(`update tenant.inbox_settings set ai = $2::jsonb where tenant_id = $1::uuid`, [
      tx.tenantId,
      JSON.stringify(ai),
    ]);
    await tx.query(`update tenant.inbox_channels set ai_mode = 'auto' where tenant_id = $1::uuid`, [
      tx.tenantId,
    ]);
  });
  // Past the debounce of a reply.
  replyHooks.now = () => new Date(Date.now() + 6_000);

  const offered = async (leads: InboxLeadSettingsInput) => {
    await inChange(t.db, (tx) =>
      tx.query(`update tenant.inbox_settings set leads = $2::jsonb where tenant_id = $1::uuid`, [
        tx.tenantId,
        JSON.stringify(leads),
      ]),
    );
    const { messageId } = await stageInbound(t.db, channel, testMessage({ text: 'Can you come?' }));
    await ingestStaged(jobContext(t, messageId));
    const conversationId = (await messageRow(t, messageId))?.conversation_id;
    const model = new MockLanguageModelV4({ doGenerate: async () => say('We can, on Monday.') });
    modelHooks.languageModel = model;
    const eventId = newId();
    await runReply({
      job: INBOX_REPLY_JOB,
      tenantId: t.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: t.db,
      actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
      event: {
        id: eventId,
        topic: INBOX_MESSAGE_STORED,
        payload: { conversationId, messageId, direction: 'in', author: 'customer' },
        createdAt: new Date(),
      },
      idempotencyKey: `${INBOX_REPLY_JOB}:${eventId}`,
      commit: (change) => commitChange(t.db, change),
    });
    return keysOffered(model.doGenerateCalls[0], 'update_lead_fields');
  };
  expect(await offered({})).toEqual(['budget']);
  expect(await offered(USED)).toEqual(['budget', 'decisionMaker']);
}, 60_000);
