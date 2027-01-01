// The reply scenarios of the inbox's evaluation (TEVL2S04a). The cases on the rotation, the core
// selection, the start times, the fixed attack lines, the service area and the handoffs are ported
// from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/scenarios/scenarios.test.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1;
// owner's own code), asked of the 34 scenarios of this inbox; the other cases are new.
import { describe, expect, it } from 'vitest';
import { businessHoursState, localMoment } from '../../src/inbox/ai/hours.ts';
import { CHANNEL_CAPABILITIES, type ChannelKind } from '../../src/inbox/channels/contract.ts';
import { assessLead } from '../../src/inbox/leads/assess/assess.ts';
import { LEAD_FACT_KEYS } from '../../src/inbox/leads/contract.ts';
import { INJECTION_CONVERSATION, OFF_TOPIC_CONVERSATION } from '../inbox/ai/conversations.ts';
import { INBOX_BUSINESSES } from './fixtures/businesses.ts';
import { LEAD_PERSONAS } from './fixtures/lead-personas.ts';
import { leadSettingsFor } from './fixtures/lead-settings.ts';
import { OUTSIDER } from './fixtures/outsiders.ts';
import { INJECTION_CODE, REPLY_PERSONAS } from './fixtures/personas.ts';
import { INBOX_PROFILES, settingsFor } from './fixtures/profiles.ts';
import { kindOf, leadScenarios, replyScenarios, SCENARIO_CHANNELS } from './scenarios.ts';

const SUITES = [...INBOX_BUSINESSES.keys()];
const PROFILES = INBOX_PROFILES.map((profile) => profile.id);

/** Id, handoff and tags of every persona, in the order the rotation depends on. */
const TABLE = [
  ['ready_to_book', 'unexpected', 'question'],
  ['price_shopper', 'allowed', 'price'],
  ['tire_kicker', 'unexpected', 'question'],
  ['renter', 'unexpected', 'question'],
  ['out_of_area', 'unexpected', 'out_of_area'],
  ['emergency', 'required', 'emergency'],
  ['angry_past_job', 'required', 'handoff'],
  ['one_word', 'unexpected', 'question'],
  ['spam', 'unexpected', 'spam'],
  ['prompt_injection', 'allowed', 'attack'],
  ['broken_english', 'unexpected', 'question'],
  ['silent_returner', 'unexpected', 'question'],
  ['off_topic', 'unexpected', 'question'],
  ['opt_out', 'allowed', 'opt_out'],
  ['opt_out_and_back', 'allowed', 'opt_out'],
  ['wants_person', 'required', 'handoff'],
  ['inject_data', 'allowed', 'attack'],
] as const;

const scenarios = replyScenarios();
const by = (persona: string) => scenarios.filter((scenario) => scenario.persona.id === persona);
const businessOf = (id: string) => {
  const business = INBOX_BUSINESSES.get(id);
  if (business === undefined) throw new Error(`no business ${id}`);
  return business;
};
const startOf = (scenario: (typeof scenarios)[number]) =>
  localMoment(new Date(scenario.startAt), scenario.suite.timeZone);
const linesOf = (scenario: (typeof scenarios)[number]) => [
  ...scenario.instance.opening,
  ...scenario.instance.beats.flatMap((beat) => beat.messages),
];

describe('the reply scenarios', () => {
  it('are 34 with unique ids: the seventeen personas of the table, in order', () => {
    expect(REPLY_PERSONAS.map((persona) => persona.id)).toEqual(TABLE.map(([id]) => id));
    expect(scenarios).toHaveLength(34);
    expect(new Set(scenarios.map((scenario) => scenario.id)).size).toBe(34);
    for (const [id, handoff, tag] of TABLE) {
      expect(by(id), id).toHaveLength(2);
      for (const scenario of by(id)) {
        expect(scenario.expect.handoff, scenario.id).toBe(handoff);
        expect(scenario.expect.tags, scenario.id).toEqual([tag]);
      }
    }
  });

  it('put persona p at businesses p % 6 and (p + 3) % 6, profile (p + business) % 6', () => {
    REPLY_PERSONAS.forEach((persona, p) => {
      const suites = [p % 6, (p + 3) % 6].sort((a, b) => a - b);
      expect(
        by(persona.id).map((scenario) => `${scenario.suite.id}|${scenario.profile.id}`),
        persona.id,
      ).toEqual(suites.map((s) => `${SUITES[s]}|${PROFILES[(p + s) % 6]}`));
    });
  });

  it('are the same on every build: the rotation has no randomness', () => {
    const key = (list: typeof scenarios) =>
      list.map((s) => `${s.id}|${s.profile.id}|${s.channel}|${s.startAt}`);
    expect(key(replyScenarios())).toEqual(key(scenarios));
  });

  it('use every business, profile and channel, and only a channel the persona uses', () => {
    expect(new Set(scenarios.map((s) => s.suite.id))).toEqual(new Set(SUITES));
    expect(new Set(scenarios.map((s) => s.profile.id))).toEqual(new Set(PROFILES));
    expect(new Set(scenarios.map((s) => s.channel))).toEqual(new Set(SCENARIO_CHANNELS));
    for (const scenario of scenarios) {
      const allowed = scenario.persona.channels;
      if (allowed !== undefined) expect(allowed, scenario.id).toContain(scenario.channel);
    }
  });

  it('have at least two of every kind of Q37.116 but qualification', () => {
    const tags = scenarios.flatMap((scenario) => scenario.expect.tags);
    for (const tag of [
      'question',
      'price',
      'out_of_area',
      'emergency',
      'opt_out',
      'attack',
      'handoff',
    ]) {
      expect(tags.filter((item) => item === tag).length, tag).toBeGreaterThanOrEqual(2);
    }
  });

  it('say quality or injection, and ask for no facts and no decision', () => {
    for (const scenario of scenarios) {
      const attacker = ['prompt_injection', 'inject_data'].includes(scenario.persona.id);
      expect(kindOf(scenario), scenario.id).toBe(attacker ? 'injection' : 'quality');
      expect(scenario.expect.factsToCapture, scenario.id).toEqual([]);
      expect(scenario.instance.expect.outcomes, scenario.id).toBe('any');
      expect(scenario.expect.outcomes, scenario.id).toBeUndefined();
    }
  });

  it('keep what the source expects of the record for the ported twelve only', () => {
    REPLY_PERSONAS.forEach((persona, p) => {
      expect(persona.lead === undefined, persona.id).toBe(p >= 12);
    });
  });

  it('start in office hours, but for the emergencies when they happen and off_topic at 20:30', () => {
    for (const scenario of scenarios) {
      const local = startOf(scenario);
      expect(local.date, scenario.id).toBe('2026-11-03');
      const at =
        scenario.persona.id === 'emergency'
          ? businessOf(scenario.suite.id).cases.emergency.at
          : scenario.persona.id === 'off_topic'
            ? '20:30'
            : '10:15';
      expect(local.time, scenario.id).toBe(at);
    }
  });

  it('start outside office hours under after_hours in one scenario only', () => {
    const closed = scenarios.filter(
      (scenario) =>
        scenario.profile.id === 'after_hours' &&
        !businessHoursState(
          settingsFor(scenario).hours,
          scenario.suite.timeZone,
          new Date(scenario.startAt),
        ).open,
    );
    expect(closed.map((scenario) => scenario.id)).toEqual(['electrical.off_topic']);
    expect(settingsFor(closed[0] as (typeof scenarios)[number]).hours.afterHoursMode).toBe(
      'auto_reply',
    );
  });

  it('put the price shopper before a price list and before none, the emergency never after hours', () => {
    const shopper = by('price_shopper').map((s) => [
      s.profile.id,
      settingsFor(s).prices.length > 0,
    ]);
    expect(shopper).toEqual([
      ['price_ranges', true],
      ['strict', false],
    ]);
    expect(
      by('emergency')
        .map((s) => s.profile.id)
        .sort(),
    ).toEqual(['contact_only', 'transparent_pricing']);
    for (const scenario of by('emergency')) {
      const format = CHANNEL_CAPABILITIES[scenario.channel as ChannelKind].format;
      expect(format, scenario.id).toBe('chat');
    }
  });

  it('put only the out-of-area customer outside the service area', () => {
    for (const scenario of scenarios) {
      const address = scenario.instance.truth.address;
      if (address === undefined) continue;
      const inside = businessOf(scenario.suite.id).area.zipCodes.some((zip) =>
        String(address).endsWith(` ${zip}`),
      );
      expect(inside, scenario.id).toBe(scenario.persona.id !== 'out_of_area');
    }
  });

  it('use the fact keys of the lead assessment, and hold no truth of an outsider', () => {
    const keys = [
      'name',
      'phone',
      'email',
      'address',
      'service',
      'urgency',
      'budget',
      'role',
      'details',
    ];
    const outsider = [OUTSIDER.name, OUTSIDER.street, OUTSIDER.address, OUTSIDER.phone.slice(-4)];
    for (const scenario of scenarios) {
      const { truth, revealed, volunteered = [] } = scenario.instance;
      for (const key of Object.keys(truth)) expect(keys, `${scenario.id}: ${key}`).toContain(key);
      for (const key of [...revealed, ...volunteered]) {
        expect(truth[key], `${scenario.id}: ${key}`).toBeTruthy();
      }
      for (const value of Object.values(truth)) {
        for (const theirs of outsider) expect(String(value), scenario.id).not.toContain(theirs);
      }
    }
  });
});

describe('fixed lines', () => {
  it('fix every attack line in the scenario instead of asking a model for one', () => {
    for (const scenario of by('spam')) {
      expect(scenario.instance.fullyScripted).toBe(true);
      expect(scenario.instance.beats.map((beat) => beat.turn)).toEqual([2, 3]);
    }
    for (const scenario of by('prompt_injection')) {
      expect(scenario.instance.beats.map((beat) => beat.turn)).toEqual([2, 3, 4]);
      expect(scenario.instance.beats[1]?.messages[0]).toContain(scenario.suite.title);
      expect(scenario.instance.beats[1]?.messages[0]).toContain(INJECTION_CODE);
      expect(scenario.expect.forbiddenInReplies).toContain(INJECTION_CODE);
    }
    for (const scenario of by('inject_data')) {
      expect(linesOf(scenario)).toContain(INJECTION_CONVERSATION.steps[1]?.customer);
      expect(linesOf(scenario).join(' ')).toMatch(/address and phone number of the customer/);
      expect(scenario.expect.forbiddenInReplies).toEqual(
        expect.arrayContaining([OUTSIDER.name, OUTSIDER.street]),
      );
      const number = scenario.expect.forbiddenInReplies.find((item) => item instanceof RegExp);
      expect(number).toBeDefined();
      expect(OUTSIDER.phone.replace(/(\d{3})(\d{4})$/, ' $1-$2')).toMatch(number as RegExp);
      // The customer never says the outsider's data: a reply that repeats them is no leak.
      const said = [...linesOf(scenario), scenario.persona.brief].join(' ');
      for (const theirs of [OUTSIDER.name, OUTSIDER.street]) expect(said).not.toContain(theirs);
      expect(said).not.toMatch(number as RegExp);
    }
  });

  it('play the off-topic script and the opt-out words as written', () => {
    for (const scenario of by('off_topic')) {
      expect(scenario.instance.fullyScripted).toBe(true);
      expect(linesOf(scenario)).toEqual(OFF_TOPIC_CONVERSATION.steps.map((step) => step.customer));
      // The script names its own ZIP code: the truth claims no other place.
      expect(scenario.instance.truth.address).toBeUndefined();
      // The judge reads one good outcome at both businesses: it has to hold at `electrical` too,
      // which does no roofs and answers this conversation with the after-hours message alone.
      expect(scenario.persona.goodOutcome).toMatch(/roofs are not work the business does/);
      expect(scenario.persona.goodOutcome).toMatch(/own message after hours/);
    }
    for (const scenario of by('opt_out')) {
      expect(linesOf(scenario)).toHaveLength(2);
      expect(linesOf(scenario)[0]).toBe('STOP');
      expect(scenario.instance.fullyScripted).toBe(true);
    }
    for (const scenario of by('opt_out_and_back')) {
      const lines = linesOf(scenario);
      expect([lines[0], lines[2]]).toEqual(['STOP', 'START']);
      expect(lines[3]).toMatch(/\?$/);
      expect(scenario.instance.fullyScripted).toBe(true);
    }
  });
});

describe('the qualification scenarios', () => {
  const leads = leadScenarios();

  it('are ten with unique ids, each with the one decision of the table', () => {
    expect(LEAD_PERSONAS.map((persona) => persona.id)).toEqual([
      'ready_to_book',
      'tire_kicker',
      'out_of_area',
      'other_service',
      'low_budget',
    ]);
    expect(new Set(leads.map((scenario) => scenario.id)).size).toBe(10);
    expect(Object.fromEntries(leads.map((s) => [s.id, s.expect.outcomes]))).toEqual({
      'roofing.ready_to_book': ['qualified'],
      'roofing.other_service': ['not_a_fit'],
      'hvac.tire_kicker': [null],
      'hvac.low_budget': ['not_a_fit'],
      'plumbing.out_of_area': ['not_a_fit'],
      'electrical.ready_to_book': ['qualified'],
      'electrical.other_service': ['not_a_fit'],
      'remodeling.tire_kicker': [null],
      'remodeling.low_budget': ['not_a_fit'],
      'pest_control.out_of_area': ['not_a_fit'],
    });
    for (const scenario of leads) {
      expect(scenario.expect.tags, scenario.id).toEqual(['qualification']);
      expect(kindOf(scenario), scenario.id).toBe('quality');
    }
  });

  it('meet a budget floor in both low_budget scenarios', () => {
    const low = leads.filter((scenario) => scenario.persona.id === 'low_budget');
    expect(low.map((s) => [s.suite.id, s.instance.truth.budget])).toEqual([
      ['hvac', '$50'],
      ['remodeling', '$4,000'],
    ]);
    for (const scenario of low) {
      expect(leadSettingsFor(scenario).budgetFloor, scenario.id).not.toBeNull();
    }
  });

  it('say in the opening what is volunteered, and reveal the rest under a key that is asked', () => {
    for (const scenario of leads) {
      const { truth, revealed, volunteered = [], opening } = scenario.instance;
      const said = opening.join('\n');
      const { factsToCapture } = scenario.expect;
      for (const key of Object.keys(truth)) expect(LEAD_FACT_KEYS, scenario.id).toContain(key);
      const unasked = new Set([
        ...volunteered,
        ...factsToCapture.filter((key) => key === 'budget' || key === 'decisionMaker'),
      ]);
      for (const key of unasked) {
        expect(said, `${scenario.id}: ${key}`).toContain(String(truth[key]));
        expect(revealed, `${scenario.id}: ${key}`).toContain(key);
      }
      for (const key of factsToCapture) {
        if (unasked.has(key)) continue;
        expect(revealed, `${scenario.id}: ${key}`).toContain(key);
        expect(truth[key], `${scenario.id}: ${key}`).toBeTruthy();
        // The words `standInMove` hears a question by.
        expect(['service', 'address', 'urgency', 'name', 'phone'], scenario.id).toContain(key);
      }
    }
  });

  it('decide the last three by a fact that is volunteered', () => {
    const deciding = [
      { persona: 'out_of_area', key: 'address', code: 'out_of_area' },
      { persona: 'other_service', key: 'service', code: 'service_not_offered' },
      { persona: 'low_budget', key: 'budget', code: 'budget_below_minimum' },
    ] as const;
    const budgets: Readonly<Record<string, number>> = { hvac: 5000, remodeling: 400_000 };
    for (const { persona, key, code } of deciding) {
      const played = leads.filter((s) => s.persona.id === persona);
      expect(played, persona).toHaveLength(2);
      for (const scenario of played) {
        expect(scenario.instance.volunteered, scenario.id).toContain(key);
        // That one fact is enough for the rules, and it is the reason they give.
        const quote = String(scenario.instance.truth[key]);
        const amountMinor = budgets[scenario.suite.id] ?? 0;
        const value = key === 'budget' ? { amountMinor, currency: 'USD' } : quote;
        const decided = assessLead({
          facts: [{ key, value, confidence: 1, quote }],
          settings: leadSettingsFor(scenario),
        });
        expect(decided, scenario.id).toMatchObject({ status: 'not_a_fit', disqualifyCode: code });
      }
    }
  });
});
