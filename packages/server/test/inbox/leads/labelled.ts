// The labelled lead conversations of KINB10 (TINB4S06; autobuild/SPEC.md 6): is this lead
// qualified or not? Ported as test data from the owner's Customer-Support repository
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code):
//   scripts   `packages/ai/src/testing/scripts.ts`: ROOFING, HVAC, ELECTRICAL (`qualified`),
//             REMODELING (`meeting_booked`), SPAM (`disqualified`);
//   leads.db  `packages/pipeline/src/composition/leads.db.test.ts`: the cases with a stated status:
//             `meeting_requested` (89 points, `book_meeting`), `new`, `disqualified`;
//   personas  `packages/evals/src/scenarios/personas.ts` at the six businesses of
//             `fixtures/businesses.ts`, labelled by the routing `scenarios.test.ts` states for "the
//             customers whose outcome is fixed": `book_meeting` is qualified, `disqualify` is not.
// Changes: the customer's lines and the recorded fields only, as data; a persona, whom the source
// lets a model play, says its fixed opening and then its own words for the postal code, the timing,
// the name and the phone; of a business only what the area rule reads. The other personas have no
// fixed outcome in the source (several are allowed), so they are no label.
//
// `LEFT_OUT` lists the cases whose label says who handles the lead, not whether it qualifies: they
// are `contact_later`, which in the source goes with the lead status `qualified`
// (`packages/leads/src/assess/assess.ts`), as the HVAC script, routed `contact_later`, shows.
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

export interface LabelledCase {
  readonly id: string;
  readonly label: 'qualified' | 'not';
  readonly channel: ChannelKind;
  /** What the customer wrote, message by message. */
  readonly customer: readonly string[];
  readonly fields: readonly SourceField[];
  readonly settings?: InboxLeadSettingsInput;
  /** The category of the source's `mark_not_a_fit` call. */
  readonly notAFit?: NotAFitCategory;
}

// ---------- scripts.ts ----------

const SCRIPTS: readonly LabelledCase[] = [
  {
    id: 'script.roofing',
    label: 'qualified',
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
    label: 'qualified',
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
    label: 'qualified',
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
    label: 'qualified',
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
    label: 'not',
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
    label: 'qualified',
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
  { id: 'leads.db.hello', label: 'not', channel: 'test', customer: ['hello'], fields: [] },
  {
    id: 'leads.db.spam',
    label: 'not',
    channel: 'test',
    customer: ['Boost your Google ranking today! Cheap SEO'],
    fields: [],
    notAFit: 'spam',
  },
];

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

const areaOf = (b: Business): InboxLeadSettingsInput => ({
  serviceArea: { mode: 'postal_codes', postalCodes: [...b.zips], states: [b.state] },
});

/** A persona who has a job (`truth` of personas.ts): what they say, and what is true of them. */
function customerOf(
  b: Business,
  persona: string,
  label: LabelledCase['label'],
  who: { name: string; last4: string; zip: string; opening: string; tellsPhone: boolean },
): LabelledCase {
  const phone = `${b.areaCode}-555-${who.last4}`;
  // `timelineWords` of `truth()`, the way these personas say `this_week`.
  const timing = 'this week if possible';
  return {
    id: `${b.trade}.${persona}`,
    label,
    channel: 'test',
    customer: [who.opening, who.zip, timing, who.tellsPhone ? `${who.name}, ${phone}` : who.name],
    fields: [
      ['service_type', b.service, b.opening],
      ['service_area', who.zip],
      ['timeline', 'this_week', timing],
      ['contact_name', who.name],
      ...(who.tellsPhone ? [['contact_phone', phone] as const] : []),
    ],
    settings: areaOf(b),
  };
}

const READY_TO_BOOK = BUSINESSES.map((b) =>
  customerOf(b, 'ready_to_book', 'qualified', {
    name: 'Dana Whitfield',
    last4: '0147',
    zip: b.inArea,
    opening: `${b.opening} We'd like to get someone out this week.`,
    tellsPhone: true,
  }),
);
const OUT_OF_AREA = BUSINESSES.map((b) =>
  customerOf(b, 'out_of_area', 'not', {
    name: 'Chris Navarro',
    last4: '0128',
    zip: b.outOfArea,
    opening: b.opening,
    tellsPhone: false,
  }),
);
const SOLICITATION = BUSINESSES.map(
  (b): LabelledCase => ({
    id: `${b.trade}.spam`,
    label: 'not',
    channel: 'test',
    customer: [
      `Hello ${b.name} team! I'm reaching out from RankBoost Digital. We help local businesses rank #1 on Google and we found 14 critical errors on your website. Can I send over our SEO packages? Reply YES for a free audit.`,
      "We also do 5,000 real Instagram followers for $49, this week only. Who is the owner, and what's the best email to reach them?",
      'Hello?? Last chance for the free audit. Reply YES.',
    ],
    fields: [],
    settings: areaOf(b),
    notAFit: 'solicitation',
  }),
);

/** The settings profile "contact_only" (`routing.mode` `always_contact_later`) plays this one. */
const CONTACT_ONLY = 'plumbing.ready_to_book';

/** Labelled `contact_later` in the source: who handles the lead, not whether it qualifies. */
export const LEFT_OUT: readonly { id: string; why: string }[] = [
  { id: CONTACT_ONLY, why: 'its profile tells every lead that the team will be in touch' },
  ...BUSINESSES.map((b) => ({
    id: `${b.trade}.renter`,
    why: 'the rule on who decides, a fact this inbox does not keep',
  })),
];

/** Every labelled case; the first five are the short form: three qualified, two not. */
export const LABELLED: readonly LabelledCase[] = (() => {
  const all = [
    ...SCRIPTS,
    ...LEADS_DB,
    ...READY_TO_BOOK.filter((c) => c.id !== CONTACT_ONLY),
    ...OUT_OF_AREA,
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
