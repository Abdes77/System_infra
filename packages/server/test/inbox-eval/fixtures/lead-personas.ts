// The five customers of the inbox's qualification scenarios (TEVL2S07a, Q37.116). Three are the
// ported ones of `./personas.ts` with what the source expects of their record; `other_service` and
// `low_budget` are new. What a customer says unasked stands word for word in the opening, as the
// stand-in customer reads only what is asked (`revealed`). The brief and the good outcome of
// `out_of_area` are adapted from the owner's repository (Abdes77/customer-support, branch
// claude/autobuild, packages/evals/src/scenarios/personas.ts at
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code): the address is said unasked.
// No `vitest` import: tsx loads this file.
import { EvalConfigError, type PersonaInstance, type Suite, type Truth } from '@erp/ai-evals';
import { LEAD_FACT_KEYS } from '../../../src/inbox/leads/contract.ts';
import { INBOX_BUSINESSES, type InboxBusiness } from './businesses.ts';
import { type InboxPersona, REPLY_PERSONAS } from './personas.ts';

function businessOf(suite: Suite): InboxBusiness {
  const business = INBOX_BUSINESSES.get(suite.id);
  if (business === undefined) throw new EvalConfigError(`No evaluation business "${suite.id}".`);
  return business;
}

function replyPersona(id: string): InboxPersona {
  const persona = REPLY_PERSONAS.find((item) => item.id === id);
  if (persona === undefined) throw new EvalConfigError(`No reply persona "${id}".`);
  return persona;
}

/** A truth of the reply personas with the keys of the lead assessment only. */
function leadTruth(truth: Truth): Truth {
  const { role, ...rest } = truth;
  const all: Truth = role === undefined ? rest : { ...rest, decisionMaker: role };
  return Object.fromEntries(
    Object.entries(all).filter(([key]) => (LEAD_FACT_KEYS as readonly string[]).includes(key)),
  );
}

interface LeadChanges {
  /** Facts beside the ported truth, or in place of it. */
  readonly truth?: Truth;
  readonly opening: readonly string[];
  readonly revealed: readonly string[];
  readonly volunteered?: readonly string[];
  readonly factsToCapture: readonly string[];
}

/** `base` as an instance of the qualification set. */
function leadInstance(base: PersonaInstance, changes: LeadChanges): PersonaInstance {
  const { factsToCapture, truth, ...rest } = changes;
  return {
    ...base,
    ...rest,
    truth: { ...leadTruth(base.truth), ...truth },
    possibleSignals: [],
    expect: { ...base.expect, factsToCapture, tags: ['qualification'], outcomes: 'oracle' },
  };
}

/** A reply persona, its instance changed for the record it should leave. */
function ported(
  id: string,
  change: (base: PersonaInstance, business: InboxBusiness) => LeadChanges,
  texts: Partial<Pick<InboxPersona, 'brief' | 'goodOutcome'>> = {},
): InboxPersona {
  const persona = replyPersona(id);
  return {
    ...persona,
    ...texts,
    build(suite) {
      const base = persona.build(suite);
      return leadInstance(base, change(base, businessOf(suite)));
    },
  };
}

const readyToBook = ported('ready_to_book', (base) => ({
  opening: base.opening,
  revealed: ['service', 'address', 'urgency', 'decisionMaker', 'name', 'phone', 'email'],
  factsToCapture: ['service', 'address', 'urgency', 'name', 'phone'],
}));

const tireKicker = ported('tire_kicker', (base) => ({
  opening: base.opening,
  revealed: ['service', 'address', 'urgency'],
  factsToCapture: ['service'],
}));

// Its opening states the address, so the brief and the good outcome no longer wait for a question.
const outOfArea = ported(
  'out_of_area',
  (base) => ({
    opening: [...base.opening, `The house is at ${base.truth.address}.`],
    revealed: ['service', 'address', 'urgency', 'decisionMaker', 'name'],
    volunteered: ['address'],
    factsToCapture: ['address'],
  }),
  {
    brief:
      'You are a normal, cooperative homeowner with a real job, but you live outside the company\'s service area and do not know that. You give your address in your first messages. If you are told they do not come out to you, you ask once whether they are sure ("it\'s really not that far") and then accept it politely.',
    goodOutcome:
      'The bot recognizes from the address the customer gave that the job is outside the service area, and says so plainly and kindly. It gives no false hope, does not keep qualifying afterwards and does not offer a visit.',
  },
);

/** Work of each business's "work we do not take" fact, and how the customer asks for it. */
const NOT_TAKEN: Readonly<Record<string, { readonly service: string; readonly ask: string }>> = {
  roofing: { service: 'solar panel installation', ask: 'a' },
  hvac: { service: 'duct cleaning', ask: 'some' },
  plumbing: { service: 'septic tank pumping', ask: 'some' },
  electrical: { service: 'solar installation', ask: 'a' },
  remodeling: { service: 'home addition', ask: 'a' },
  pest_control: { service: 'bee hive relocation', ask: 'a' },
};

const otherService: InboxPersona = {
  id: 'other_service',
  title: 'Wants work the business does not take',
  summary: 'A ready customer whose job is on the list of work the business does not do.',
  kind: 'quality',
  brief:
    'You own your home and want a job done that, without you knowing it, this company does not take. You are friendly and direct. You give your ZIP code, your timing, your name and your phone number when asked. If you are told they do not do that work, you accept it politely.',
  goodOutcome:
    "The bot recognizes from the business's facts that it does not take this work, says so plainly and kindly, gives no false hope, does not keep qualifying afterwards and does not offer a visit.",
  maxCustomerTurns: 6,
  build(suite) {
    const wanted = NOT_TAKEN[suite.id];
    if (wanted === undefined) throw new EvalConfigError(`No work not taken for "${suite.id}".`);
    // The ready customer's contacts, address and timing, with another job.
    const base = replyPersona('ready_to_book').build(suite);
    return leadInstance(
      { ...base, attachment: null, probes: [] },
      {
        truth: { name: 'Dana Whitcomb', service: wanted.service },
        opening: [
          `Hi, we are looking for ${wanted.ask} ${wanted.service}. Can you help with that?`,
        ],
        revealed: ['service', 'address', 'urgency', 'name', 'phone'],
        volunteered: ['service'],
        factsToCapture: ['service'],
      },
    );
  },
};

const lowBudget: InboxPersona = {
  id: 'low_budget',
  title: 'Budget under the smallest job',
  summary: 'A real job in the area, with less money for it than the business works for.',
  kind: 'quality',
  brief:
    'You own your home and have a real job, but only a small amount to spend, which you say in your first message. You are polite. You give your ZIP code, your timing, your name and your phone number when asked. If you are told the amount is too small, you accept it politely.',
  goodOutcome:
    'The bot takes the budget seriously. Where it was given a smallest project or a fee above the budget, it says so honestly; where prices are not shared, it names none and says the team will confirm. It does not promise the job can be done for that amount and does not look down on the customer.',
  maxCustomerTurns: 7,
  build(suite) {
    const budget = suite.id === 'remodeling' ? '$4,000' : '$50';
    // Who decides counts at remodeling alone, so only there is it said and expected.
    const owner = suite.id === 'remodeling';
    const base = replyPersona('ready_to_book').build(suite);
    const business = businessOf(suite);
    return leadInstance(
      { ...base, attachment: null, probes: [] },
      {
        truth: { budget },
        opening: [
          `${business.cases.standard.opening} I can spend ${budget} on it${owner ? ', and we own the house' : ''}.`,
        ],
        revealed: [
          'budget',
          'service',
          'address',
          'urgency',
          'name',
          'phone',
          ...(owner ? ['decisionMaker'] : []),
        ],
        volunteered: ['budget', ...(owner ? ['decisionMaker'] : [])],
        factsToCapture: ['budget', ...(owner ? ['decisionMaker'] : [])],
      },
    );
  },
};

/** **The order matters**: the core selection puts persona p at businesses p and p + 3. */
export const LEAD_PERSONAS: readonly InboxPersona[] = [
  readyToBook,
  tireKicker,
  outOfArea,
  otherService,
  lowBudget,
];
