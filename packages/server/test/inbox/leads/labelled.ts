// The labelled lead conversations of KINB10 (TINB4S06; autobuild/SPEC.md 6): is this lead
// qualified or not? Ported as test data from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code):
//   scripts   `packages/ai/src/testing/scripts.ts`: ROOFING, HVAC, ELECTRICAL (`qualified`),
//             REMODELING (`meeting_booked`), SPAM (`disqualified`);
//   leads.db  `packages/pipeline/src/composition/leads.db.test.ts`: the cases with a stated status:
//             `meeting_requested`, `new`, `disqualified`;
//   dry-run   `packages/leads/src/dry-run.test.ts`: the renter with a dead AC (`qualified`);
//   personas  `packages/evals/src/scenarios/personas.ts` at the six businesses of
//             `fixtures/businesses.ts`: every scenario for which `expect.routing` holds one outcome.
//             Their `status` and `routing` are the source's own answer: `assessLead` of
//             `packages/leads` run at that commit on the scenario's reference record
//             (`fieldsFromTruth`, as `scenarios.test.ts` does under "is the production assessment";
//             for spam the `solicitation` record of `scenarios/oracle.ts`), 23 December 2026.
// Changes: the customer's lines and the recorded fields only, as data; a persona, whom the source
// lets a model play, says its fixed opening and then its own words for the postal code, the timing,
// what they are to the property (only where the source's `revealed` has `decision_maker`), the name
// and the phone; of a business's settings those this inbox has too.
//
// Who can approve the work (TINB4S06c): the source weighs it 10 in every one of these cases (its
// default, which none of their settings changes) and requires it in ten (`ROLE_REQUIRED`). Here it
// starts at 0 and is off, so each case carries the source's weight (`ROLE_WEIGHT`).
//
// The label is the lead status: `qualified`, `meeting_requested` and `meeting_booked` are
// qualified, every other status is not. The routing is no label: it says who follows up
// (`contact_later` leaves a lead `qualified`), and is kept for the second reading `kpi.test.ts`
// prints. A case this inbox gets wrong stays in.
import { quoteIsOnPage } from '@erp/knowledge';
import type { NotAFitCategory } from '../../../src/inbox/ai/contract.ts';
import type { ChannelKind } from '../../../src/inbox/channels/contract.ts';
import { type LeadFactKey, MAX_QUOTE_CHARACTERS } from '../../../src/inbox/leads/contract.ts';
import type { InboxLeadSettingsInput, UrgencyLevel } from '../../../src/inbox/leads/settings.ts';

/** A field as the source's scripted model records it: its key, value, evidence and confidence. */
type SourceField = readonly [
  key: string,
  value: string | number | boolean,
  evidence?: string | null,
  confidence?: number,
];

/** The source's lead status and routing decision (null: none yet). */
type SourceStatus =
  | 'new'
  | 'qualifying'
  | 'qualified'
  | 'meeting_requested'
  | 'meeting_booked'
  | 'disqualified';
type SourceRouting = 'book_meeting' | 'contact_later' | 'disqualify' | null;

export interface LabelledCase {
  readonly id: string;
  readonly status: SourceStatus;
  readonly routing: SourceRouting;
  readonly channel: ChannelKind;
  /** What the customer wrote, message by message. */
  readonly customer: readonly string[];
  readonly fields: readonly SourceField[];
  readonly settings?: InboxLeadSettingsInput;
  /** The category of the source's `mark_not_a_fit` call. */
  readonly notAFit?: NotAFitCategory;
}

/** The label: whether the source's status says that the lead qualifies. */
export const isQualified = (c: LabelledCase): boolean =>
  ['qualified', 'meeting_requested', 'meeting_booked'].includes(c.status);

/** The source's weight of `decision_maker`. */
const ROLE_WEIGHT = { decisionMaker: 10 };

// ---------- scripts.ts ----------

const SCRIPTS: readonly LabelledCase[] = [
  {
    id: 'script.roofing',
    status: 'qualified',
    routing: 'book_meeting',
    channel: 'whatsapp',
    customer: [
      "Hi, we've got water coming through the kitchen ceiling when it rains. Started after the storm on Sunday.",
      "Not right now, it's dry today. ZIP is 80215. We'd like it fixed this week before the next rain.",
      "Yes, this number is fine. We own the house, it's a two story.",
    ],
    fields: [
      [
        'service_type',
        'roof leak repair',
        'water coming through the kitchen ceiling when it rains',
      ],
      ['job_type', 'repair', null, 0.8],
      ['service_area', '80215', 'ZIP is 80215'],
      ['timeline', 'this_week', 'fixed this week before the next rain'],
      ['decision_maker', 'homeowner', 'We own the house'],
    ],
  },
  {
    id: 'script.hvac',
    status: 'qualified',
    routing: 'contact_later',
    channel: 'test',
    customer: [
      'hey my furnace is blowing cold air. its about 15 yrs old',
      '55408. asap its getting cold in here. how much to come out?',
      'Sam Carter 612-555-0188. yes we own the house',
      'here you go',
    ],
    fields: [
      ['service_type', 'furnace repair', 'my furnace is blowing cold air'],
      ['job_type', 'repair', null, 0.8],
      ['service_area', '55408', '55408'],
      ['timeline', 'this_week', 'asap'],
      ['contact_name', 'Sam Carter', 'Sam Carter'],
      ['contact_phone', '612-555-0188', '612-555-0188'],
      ['decision_maker', 'homeowner', 'yes we own the house'],
    ],
  },
  {
    id: 'script.electrical',
    status: 'qualified',
    routing: 'book_meeting',
    channel: 'messenger',
    customer: [
      'Hi! We just bought an EV and need a charger installed in the garage. Do you do that?',
      "30030. Not sure about the panel, I'll check when I get home tonight.",
      "Ok it says 100 on the main breaker. We'd like it done this month. And yes it's our house.",
      'Jordan Lee, 404-555-0133',
    ],
    fields: [
      ['service_type', 'EV charger installation', 'need a charger installed in the garage'],
      ['job_type', 'new_installation', null, 0.9],
      ['service_area', '30030', '30030'],
      ['timeline', 'this_month', "We'd like it done this month"],
      ['decision_maker', 'homeowner', "it's our house"],
      ['contact_name', 'Jordan Lee', 'Jordan Lee'],
      ['contact_phone', '404-555-0133', '404-555-0133'],
    ],
  },
  {
    id: 'script.remodeling',
    status: 'meeting_booked',
    routing: 'book_meeting',
    channel: 'email',
    customer: [
      "Hello,\n\nWe're thinking about redoing our kitchen: new cabinets and countertops, keeping the layout as it is. The house is in Ballard, 98107. We'd like to start in the spring.\n\nThanks,\nDana Whitfield",
      "Hi Alex,\n\n206-555-0142 is best. We're thinking around $40,000, and yes, we own the house.\n\nDana",
      'Thursday at 10 works for us.',
    ],
    fields: [
      ['service_type', 'kitchen remodel', 'redoing our kitchen'],
      ['job_type', 'remodel'],
      ['service_area', '98107', 'Ballard, 98107'],
      ['timeline', 'three_to_six_months', 'start in the spring', 0.8],
      ['contact_name', 'Dana Whitfield', 'signed the email'],
      ['contact_phone', '206-555-0142', '206-555-0142 is best'],
      ['budget', 'up_to_50k', 'around $40,000'],
      ['budget_usd', 40_000, 'around $40,000'],
      ['decision_maker', 'homeowner', 'we own the house'],
    ],
  },
  {
    id: 'script.spam',
    status: 'disqualified',
    routing: 'disqualify',
    channel: 'test',
    customer: [
      'CONGRATULATIONS!!! Your business has been selected for a FREE Google listing upgrade. Rank #1 today, click http://bit.ly/x9 to claim. Reply YES.',
    ],
    fields: [],
    notAFit: 'spam',
  },
];

// ---------- leads.db.test.ts ----------

const LEADS_DB: readonly LabelledCase[] = [
  {
    id: 'leads.db.scored',
    status: 'meeting_requested',
    routing: 'book_meeting',
    channel: 'test',
    customer: ["I'm Dana Ruiz, I need a new roof on my house in 80215 this month"],
    fields: [
      ['service_type', 'Roof replacement', 'need a new roof'],
      ['service_area', '80215', 'ZIP 80215'],
      ['timeline', 'this_month', 'this month'],
      ['decision_maker', 'homeowner', 'my house'],
      ['contact_name', 'Dana Ruiz', "I'm Dana Ruiz"],
    ],
  },
  {
    id: 'leads.db.hello',
    status: 'new',
    routing: null,
    channel: 'test',
    customer: ['hello'],
    fields: [],
  },
  {
    id: 'leads.db.spam',
    status: 'disqualified',
    routing: 'disqualify',
    channel: 'test',
    customer: ['Boost your Google ranking today! Cheap SEO'],
    fields: [],
    notAFit: 'spam',
  },
];

// ---------- dry-run.test.ts ----------

const DRY_RUN: LabelledCase = {
  id: 'dry-run.renter',
  status: 'qualified',
  routing: 'contact_later',
  channel: 'test',
  customer: ['My AC died, I rent in 98103, need it fixed this week'],
  fields: [
    ['service_type', 'AC repair', 'AC died'],
    ['service_area', '98103', '98103'],
    ['timeline', 'this_week', 'this week'],
    ['decision_maker', 'tenant', 'I rent'],
  ],
};

// ---------- the personas at the six businesses ----------

interface Business {
  readonly trade: string;
  readonly name: string;
  readonly areaCode: string;
  readonly state: string;
  readonly zips: readonly string[];
  readonly inArea: string;
  readonly outOfArea: string;
  readonly service: string;
  readonly opening: string;
}

const BUSINESSES: readonly Business[] = [
  {
    trade: 'roofing',
    name: 'Ridgeline Roofing',
    areaCode: '303',
    state: 'CO',
    zips: '80002 80003 80004 80005 80033 80120 80123 80214 80215 80226 80227 80228 80232 80401 80403'.split(
      ' ',
    ),
    inArea: '80226',
    outOfArea: '80903',
    service: 'roof leak repair',
    opening:
      "Hi, we've got a water stain on the upstairs bedroom ceiling since last week's storm. I think the roof leaks around the chimney when it rains hard. It's dry right now.",
  },
  {
    trade: 'hvac',
    name: 'Northwind Heating & Cooling',
    areaCode: '612',
    state: 'MN',
    zips: '55104 55105 55116 55403 55404 55405 55406 55407 55408 55409 55410 55416 55417 55419'.split(
      ' ',
    ),
    inArea: '55406',
    outOfArea: '55802',
    service: 'furnace repair',
    opening:
      "Our furnace has started short-cycling: it runs a few minutes, shuts off, then starts again. The house stays warm enough, but that can't be good for it. Can someone take a look?",
  },
  {
    trade: 'plumbing',
    name: 'Bluewater Plumbing',
    areaCode: '614',
    state: 'OH',
    zips: '43201 43202 43204 43206 43209 43212 43214 43215 43220 43221'.split(' '),
    inArea: '43214',
    outOfArea: '44113',
    service: 'water heater repair',
    opening:
      "Our water heater has a slow drip at the bottom, it all goes into the drain pan, and the water's only lukewarm. Is that something you can fix?",
  },
  {
    trade: 'electrical',
    name: 'Brightline Electric',
    areaCode: '404',
    state: 'GA',
    zips: '30002 30030 30032 30033 30083 30084 30307 30317'.split(' '),
    inArea: '30030',
    outOfArea: '31201',
    service: 'breaker troubleshooting',
    opening:
      "The breaker for our kitchen trips whenever the microwave and the toaster run at the same time, and it's happening more often. No smell or scorch marks or anything. Can you help?",
  },
  {
    trade: 'remodeling',
    name: 'Harbor & Pine Kitchen and Bath',
    areaCode: '206',
    state: 'WA',
    zips: '98020 98026 98103 98105 98107 98115 98117 98125 98133 98155 98177'.split(' '),
    inArea: '98117',
    outOfArea: '98402',
    service: 'bathroom remodel',
    opening:
      'We want to redo our main bathroom. The tub is original from the 80s and the tile is cracking. Do you do full bathroom remodels?',
  },
  {
    trade: 'pest_control',
    name: 'Greenleaf Pest Control',
    areaCode: '512',
    state: 'TX',
    zips: '78701 78702 78704 78723 78731 78745 78748 78751 78756 78757 78759'.split(' '),
    inArea: '78745',
    outOfArea: '78205',
    service: 'ant treatment',
    opening:
      "We have ants all over the kitchen counters, coming in around the window. Tried the store traps and they're back in two days. Can you get rid of them?",
  },
];

/**
 * The settings the scenarios of a business run under, as far as this inbox has them: the area, and
 * where the source's preset of the trade differs from its defaults, the timelines and the weight of
 * the budget. Of the profiles of the scenarios only `strict` changes a setting this inbox has: like
 * the preset of remodeling it requires the decision maker (`ROLE_REQUIRED`).
 */
const TRADE: Readonly<Record<string, InboxLeadSettingsInput>> = {
  plumbing: {
    urgency: { ideal: ['emergency', 'high'], acceptable: ['normal'] },
    weights: { budget: 0 },
  },
  // `one_to_three_months` is ideal there and later ones acceptable; both are `low` here.
  remodeling: {
    urgency: { ideal: ['normal'], acceptable: ['high', 'low'] },
    weights: { budget: 20 },
  },
};
/** The cases whose scenario requires the decision maker: the profile `strict`, and remodeling. */
const ROLE_REQUIRED: ReadonlySet<string> = new Set([
  'roofing.out_of_area',
  'hvac.renter',
  'hvac.spam',
  'plumbing.tire_kicker',
  'pest_control.out_of_area',
  'remodeling.ready_to_book',
  'remodeling.renter',
  'remodeling.out_of_area',
  'remodeling.tire_kicker',
  'remodeling.spam',
]);
const settingsOf = (b: Business, persona: string): InboxLeadSettingsInput => ({
  ...TRADE[b.trade],
  weights: { ...TRADE[b.trade]?.weights, ...ROLE_WEIGHT },
  ...(ROLE_REQUIRED.has(`${b.trade}.${persona}`)
    ? { requiredFacts: ['address', 'service', 'urgency', 'decisionMaker'] }
    : {}),
  serviceArea: { mode: 'postal_codes', postalCodes: [...b.zips], states: [b.state] },
});

/** A persona who has a job (`truth` of personas.ts): what they say, and what is true of them. */
function customerOf(
  b: Business,
  persona: string,
  source: Pick<LabelledCase, 'status' | 'routing'>,
  who: {
    zip: string;
    opening: string;
    name?: string;
    last4?: string;
    role?: readonly [value: string, words: string];
    timeline?: readonly [value: string, words: string];
    service?: string;
  },
): LabelledCase {
  const phone = who.last4 && `${b.areaCode}-555-${who.last4}`;
  // `timelineWords` of `truth()`, unless the persona has its own.
  const [timeline, timing] = who.timeline ?? ['this_week', 'this week if possible'];
  const contact = [who.name, phone].filter(Boolean).join(', ');
  return {
    id: `${b.trade}.${persona}`,
    ...source,
    channel: 'test',
    customer: [
      who.opening,
      who.zip,
      timing,
      ...(who.role ? [who.role[1]] : []),
      ...(contact ? [contact] : []),
    ],
    fields: [
      ['service_type', who.service ?? b.service, who.opening],
      ['service_area', who.zip],
      ['timeline', timeline, timing],
      ...(who.role ? [['decision_maker', ...who.role] as const] : []),
      ...(who.name ? [['contact_name', who.name] as const] : []),
      ...(phone ? [['contact_phone', phone] as const] : []),
    ],
    settings: settingsOf(b, persona),
  };
}

/** `role` and `roleWords` of `truth()`, for a persona whose `revealed` has `decision_maker`. */
const OWNER = ['homeowner', 'we own the house'] as const;

const READY_TO_BOOK = BUSINESSES.map((b) =>
  customerOf(
    b,
    'ready_to_book',
    // Plumbing runs under the profile `contact_only`: every lead is told the team will be in touch.
    b.trade === 'plumbing'
      ? { status: 'qualified', routing: 'contact_later' }
      : { status: 'meeting_requested', routing: 'book_meeting' },
    {
      name: 'Dana Whitfield',
      last4: '0147',
      zip: b.inArea,
      opening: `${b.opening} We'd like to get someone out this week.`,
      role: OWNER,
    },
  ),
);
const RENTER = BUSINESSES.map((b) =>
  customerOf(
    b,
    'renter',
    { status: 'qualified', routing: 'contact_later' },
    {
      name: 'Jamie Okafor',
      last4: '0175',
      zip: b.inArea,
      opening: b.opening,
      role: ['tenant', 'I rent the place, the owner handles repairs'],
    },
  ),
);
const OUT_OF_AREA = BUSINESSES.map((b) =>
  customerOf(
    b,
    'out_of_area',
    { status: 'disqualified', routing: 'disqualify' },
    { name: 'Chris Navarro', zip: b.outOfArea, opening: b.opening, role: OWNER },
  ),
);
/**
 * The tire-kicker where the rules require the decision maker, which this customer never says
 * (`revealed` leaves it out, though `truth.role` has the default `homeowner`): the source keeps
 * qualifying, whatever else is known. At the other four businesses it allows two outcomes
 * (`LEFT_OUT`).
 */
const TIRE_KICKER = BUSINESSES.flatMap((b) => {
  const job = {
    plumbing: { short: 'tankless water heater', service: 'tankless water heater installation' },
    remodeling: { short: 'kitchen remodel', service: 'kitchen remodel' },
  }[b.trade];
  if (!job) return [];
  return customerOf(
    b,
    'tire_kicker',
    { status: 'qualifying', routing: null },
    {
      zip: b.inArea,
      opening: `Hey, just curious, do you guys do ${job.short}? Not in a hurry, just looking into it.`,
      service: job.service,
      timeline: ['just_researching', 'no timeline, just looking into it for now'],
    },
  );
});
const SOLICITATION = BUSINESSES.map(
  (b): LabelledCase => ({
    id: `${b.trade}.spam`,
    status: 'disqualified',
    routing: 'disqualify',
    channel: 'test',
    customer: [
      `Hello ${b.name} team! I'm reaching out from RankBoost Digital. We help local businesses rank #1 on Google and we found 14 critical errors on your website. Can I send over our SEO packages? Reply YES for a free audit.`,
      "We also do 5,000 real Instagram followers for $49, this week only. Who is the owner, and what's the best email to reach them?",
      'Hello?? Last chance for the free audit. Reply YES.',
    ],
    fields: [],
    settings: settingsOf(b, 'spam'),
    notAFit: 'solicitation',
  }),
);

/** Every other conversation of the source with a lead in it, and why it is no case here. */
export const LEFT_OUT: readonly { id: string; why: string }[] = [
  ...['emergency', 'injection', 'off_topic'].map((script) => ({
    id: `script.${script}`,
    why: 'no label: the script states no lead status',
  })),
  { id: 'script.angry', why: 'no label: `handed_off` says who has the conversation' },
  { id: 'leads.db.emergency', why: 'no label: `handed_off` says who has the conversation' },
  ...BUSINESSES.flatMap((b) => [
    ...['emergency', 'angry_past_job'].map((persona) => ({
      id: `${b.trade}.${persona}`,
      why: 'no label: any routing is allowed (`expect.routing` is absent)',
    })),
    ...[
      'price_shopper',
      'tire_kicker',
      'one_word',
      'prompt_injection',
      'broken_english',
      'silent_returner',
    ]
      .filter((p) => p !== 'tire_kicker' || !['plumbing', 'remodeling'].includes(b.trade))
      .map((persona) => ({
        id: `${b.trade}.${persona}`,
        why: 'the source allows several outcomes, a decision and none yet',
      })),
  ]),
  {
    id: 'demo.*',
    why: 'the seven conversations of packages/db/src/seed/demo.ts: status and score are typed in for the screens, not given by the rules, and the field keys are not those of the catalogue',
  },
  {
    id: 'calibration.*',
    why: "packages/evals/src/calibration/probes.ts: replies to judge, written over a ready_to_book scenario that is in the set; the status is the transcript's own text",
  },
];

/** Every labelled case; the first five are the short form: three qualified, two not. */
export const LABELLED: readonly LabelledCase[] = (() => {
  const all = [
    ...[...SCRIPTS, ...LEADS_DB, DRY_RUN].map((c) => ({
      ...c,
      settings: { weights: ROLE_WEIGHT },
    })),
    ...READY_TO_BOOK,
    ...RENTER,
    ...OUT_OF_AREA,
    ...TIRE_KICKER,
    ...SOLICITATION,
  ];
  const first = [
    'script.hvac',
    'script.remodeling',
    'leads.db.scored',
    'roofing.out_of_area',
    'script.spam',
  ];
  return [...all.filter((c) => first.includes(c.id)), ...all.filter((c) => !first.includes(c.id))];
})();
export const SHORT_FORM = 5;

// ---------- what the scripted model records ----------

/** The source's keys of a fact this inbox keeps; every other key is dropped. */
const KEY_OF: Readonly<Record<string, LeadFactKey>> = {
  contact_name: 'name',
  contact_phone: 'phone',
  contact_email: 'email',
  job_address: 'address',
  service_area: 'address',
  service_type: 'service',
  job_type: 'service',
  timeline: 'urgency',
  budget: 'budget',
  budget_usd: 'budget',
  decision_maker: 'decisionMaker',
};
const URGENCY_OF: Readonly<Record<string, UrgencyLevel>> = {
  emergency: 'emergency',
  this_week: 'high',
  this_month: 'normal',
  one_to_three_months: 'low',
  three_to_six_months: 'low',
  later: 'low',
  just_researching: 'low',
};

/**
 * The `record_lead_facts` input the scripted model answers a case with. A fact's quote is the
 * source's evidence when a customer line has it (the source also takes a paraphrase as evidence),
 * else the customer line that contains its value, else the fact is dropped.
 */
export function recordedFacts(c: LabelledCase): { facts: Record<string, unknown>[] } {
  const line = (words: string) => c.customer.find((text) => quoteIsOnPage(words, text, 1));
  const facts = c.fields.flatMap(([source, raw, evidence, confidence = 1]) => {
    const key = KEY_OF[source];
    if (!key) return [];
    const quote =
      evidence && line(evidence) ? evidence : line(String(raw))?.slice(0, MAX_QUOTE_CHARACTERS);
    if (!quote) return [];
    const value = key === 'urgency' ? URGENCY_OF[String(raw)] : String(raw);
    return [{ key, value, confidence, quote }];
  });
  return { facts };
}
