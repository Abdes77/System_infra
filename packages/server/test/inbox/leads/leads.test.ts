// The acceptance table of the lead rules (TINB4S05, QINB.67): 15 leads, each assessed under two
// settings. Ported from the owner's Customer-Support repository,
// `packages/leads/src/assess/leads.test.ts`
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
//
// Changes, all of the settings mapping or of subjects this inbox leaves out:
// - fields are facts (service_area: address, timeline: urgency, contact_name and contact_phone:
//   name and phone, budget_usd: budget in cents); the timelines this_week, this_month,
//   one_to_three_months and later are high, normal, low and low;
// - job scope and kind, decision maker, property type, insurance, photos, custom criteria,
//   emergencies and the signals that adjust a score are not facts here, so the weights are
//   service 20, address 15, urgency 15, budget 10 (60 in all) and every score below is that
//   arithmetic, written out; an unknown answer earns half in both settings (no setting here);
// - a budget the source gives only as a band is an amount inside that band (cases 8 and 15; the
//   source scores both the same); the fit of a band is no setting, so case 4's $800 earns the full
//   weight under the defaults, where the source's "acceptable" band earned half (79, not 88);
// - the third routing configuration (always contact later), the bands, the routing outcomes and
//   the report are not ported; "hot" is `qualifyingScore`, and status is qualified (every required
//   fact known, score reached, nothing disqualifies), not_a_fit (disqualified) or null.
import { describe, expect, it } from 'vitest';
import type { NotAFitCategory } from '../../../src/inbox/ai/contract.ts';
import { assessLead } from '../../../src/inbox/leads/assess/assess.ts';
import { LeadAssessment, LeadFact, type LeadFactKey } from '../../../src/inbox/leads/contract.ts';
import {
  type InboxLeadSettingsInput,
  parseLeadSettings,
} from '../../../src/inbox/leads/settings.ts';

type Config = 'defaults' | 'strict';

const CONFIGS: Readonly<Record<Config, InboxLeadSettingsInput>> = {
  defaults: {},
  // A service area by ZIP code in Texas, a higher qualifying score (the source's "hot" at 80) and
  // a budget minimum that turns the lead away.
  strict: {
    serviceArea: {
      mode: 'postal_codes',
      postalCodes: ['78701', '78702', '78703', '78704'],
      states: ['TX'],
    },
    qualifyingScore: 80,
    budgetFloor: { amountMinor: 200_000, currency: 'USD' },
    budgetFloorAction: 'disqualify',
  },
};

interface Expected {
  readonly score: number;
  readonly status: 'qualified' | 'not_a_fit' | null;
  readonly disqualifyCode?: string;
  /** Each of these is one of the reasons. */
  readonly reasons?: readonly string[];
  /** The required facts not known, exactly. */
  readonly missing?: readonly string[];
}

interface Case {
  readonly name: string;
  readonly segment: string;
  readonly facts: readonly LeadFact[];
  readonly settings?: InboxLeadSettingsInput;
  readonly notAFit?: NotAFitCategory;
  readonly expect: Readonly<Record<Config, Expected>>;
}

type Entry = LeadFact['value'] | [LeadFact['value'], number];

function facts(entries: Partial<Record<LeadFactKey, Entry>>): LeadFact[] {
  return Object.entries(entries).map(([key, entry]) => {
    const [value, confidence] = Array.isArray(entry) ? entry : [entry, 1];
    return LeadFact.parse({ key, value, confidence, quote: 'As the customer said.' });
  });
}

const usd = (dollars: number) => ({ amountMinor: dollars * 100, currency: 'USD' });
const QUALIFIED = 'Every required detail is known and the score reaches the qualifying score.';

const CASES: readonly Case[] = [
  {
    name: '1 ready-to-book roof replacement',
    segment: 'roofing',
    facts: facts({
      service: 'Roof replacement',
      address: 'Austin, TX 78704',
      urgency: 'normal',
      budget: usd(12_000),
      name: 'Dana Ruiz',
      phone: '+15125550101',
    }),
    expect: {
      // Everything known: 60 of 60.
      defaults: { score: 100, status: 'qualified', reasons: [QUALIFIED], missing: [] },
      strict: { score: 100, status: 'qualified' },
    },
  },
  {
    name: '2 HVAC emergency, no heat',
    segment: 'hvac',
    facts: facts({ service: 'Furnace repair', address: '78702', urgency: 'emergency' }),
    expect: {
      // Budget unknown: 50 + 5 = 55 of 60 = 92.
      defaults: { score: 92, status: 'qualified' },
      strict: { score: 92, status: 'qualified' },
    },
  },
  {
    name: '3 EV charger for a renter',
    segment: 'electrical',
    facts: facts({ service: 'EV charger installation', address: '78701', urgency: 'high' }),
    expect: {
      // 55 of 60 = 92 (the decision maker is not a fact here).
      defaults: { score: 92, status: 'qualified' },
      strict: { score: 92, status: 'qualified' },
    },
  },
  {
    name: '4 kitchen remodel on a small budget, outside the strict area',
    segment: 'remodeling',
    facts: facts({
      service: 'Kitchen remodel',
      address: 'Round Rock, TX 78664',
      urgency: 'low',
      budget: usd(800),
    }),
    expect: {
      // Urgency is acceptable (half): 20 + 15 + 7.5 + 10 = 52.5 of 60 = 87.5 → 88.
      defaults: { score: 88, status: 'qualified' },
      // 78664 is not served (the budget is below the minimum too): 20 + 0 + 7.5 + 0 = 27.5 → 46.
      strict: { score: 46, status: 'not_a_fit', disqualifyCode: 'out_of_area' },
    },
  },
  {
    name: '5 water heater price shopper who will not give a timeline',
    segment: 'plumbing',
    facts: facts({ service: 'Water heater replacement', address: '78703', urgency: null }),
    expect: {
      // 20 + 15 + 7.5 + 5 = 47.5 of 60 = 79; a required answer was not given.
      defaults: {
        score: 79,
        status: null,
        reasons: ['Required detail not given: urgency.'],
        missing: ['urgency'],
      },
      strict: { score: 79, status: null },
    },
  },
  {
    name: '6 spam',
    segment: 'roofing',
    facts: [],
    notAFit: 'spam',
    expect: {
      // Nothing known: 50 % of everything.
      defaults: {
        score: 50,
        status: 'not_a_fit',
        disqualifyCode: 'spam',
        reasons: ['Not a lead: spam.'],
      },
      strict: { score: 50, status: 'not_a_fit', disqualifyCode: 'spam' },
    },
  },
  {
    name: '7 roof repair the bot found outside the area',
    segment: 'roofing',
    facts: facts({ service: 'Roof repair', address: 'Dallas, TX 75201' }),
    notAFit: 'outside_service_area',
    expect: {
      // 20 + 0 + 7.5 + 5 = 32.5 of 60 = 54.
      defaults: { score: 54, status: 'not_a_fit', disqualifyCode: 'out_of_area' },
      strict: { score: 54, status: 'not_a_fit', disqualifyCode: 'out_of_area' },
    },
  },
  {
    name: '8 panel upgrade for an existing customer who was referred',
    segment: 'electrical',
    facts: facts({
      service: 'Panel upgrade',
      address: '78701',
      urgency: 'normal',
      budget: usd(4000),
    }),
    expect: {
      // Everything known: 60 of 60.
      defaults: { score: 100, status: 'qualified' },
      strict: { score: 100, status: 'qualified' },
    },
  },
  {
    name: '9 rude bathroom remodel at a mobile home, a year out',
    segment: 'remodeling',
    // The source's "later" earned nothing: no urgency is acceptable in this case's settings.
    settings: { urgency: { acceptable: [] } },
    facts: facts({ service: 'Bathroom remodel', address: '78704', urgency: ['low', 0.9] }),
    expect: {
      // 20 + 15 + 0 + 5 = 40 of 60 = 67, below both qualifying scores.
      defaults: { score: 67, status: null },
      strict: { score: 67, status: null },
    },
  },
  {
    name: '10 termite treatment',
    segment: 'pest_control',
    facts: facts({ service: 'Termite treatment', address: '78702', urgency: 'high' }),
    expect: {
      // 55 of 60 = 92.
      defaults: { score: 92, status: 'qualified' },
      strict: { score: 92, status: 'qualified' },
    },
  },
  {
    name: '11 AC replacement with a stated budget below the strict minimum',
    segment: 'hvac',
    facts: facts({
      service: 'AC replacement',
      address: '78703',
      urgency: 'normal',
      budget: usd(1500),
    }),
    expect: {
      defaults: { score: 100, status: 'qualified' },
      // Below the $2,000 minimum: budget earns 0, 50 of 60 = 83, and the lead is turned away.
      strict: {
        score: 83,
        status: 'not_a_fit',
        disqualifyCode: 'budget_below_minimum',
        reasons: ["The budget (USD 1,500) is below the business's minimum (USD 2,000)."],
      },
    },
  },
  {
    name: '12 gutter cleaning, a service the business turns away',
    segment: 'roofing',
    settings: { services: { notOffered: [{ label: { en: 'Gutter cleaning' } }] } },
    facts: facts({ service: 'Gutter cleaning', address: '78701' }),
    expect: {
      // 0 + 15 + 7.5 + 5 = 27.5 of 60 = 46.
      defaults: {
        score: 46,
        status: 'not_a_fit',
        disqualifyCode: 'service_not_offered',
        reasons: ['The service asked for is one the business does not take.'],
      },
      strict: { score: 46, status: 'not_a_fit', disqualifyCode: 'service_not_offered' },
    },
  },
  {
    name: '13 leaking pipe, first message',
    segment: 'plumbing',
    facts: facts({ service: 'Leaking pipe under the sink', name: 'Sam' }),
    expect: {
      // 20 + 7.5 + 7.5 + 5 = 40 of 60 = 67; the address and the urgency are still open.
      defaults: { score: 67, status: null, missing: ['address', 'urgency'] },
      strict: { score: 67, status: null, missing: ['address', 'urgency'] },
    },
  },
  {
    name: '14 hail damage insurance job, location only guessed',
    segment: 'roofing',
    facts: facts({
      service: 'Hail damage roof repair',
      address: ['Austin', 0.4],
      urgency: 'high',
    }),
    expect: {
      // The address is only a guess (0.4 < 0.5): 20 + 7.5 + 15 + 5 = 47.5 of 60 = 79.
      defaults: { score: 79, status: null, missing: ['address'] },
      strict: { score: 79, status: null, missing: ['address'] },
    },
  },
  {
    name: '15 rewiring inside a service radius that cannot be checked',
    segment: 'electrical',
    // 30 miles.
    settings: { serviceArea: { mode: 'radius', radius: { center: '78701', km: 48 } } },
    facts: facts({
      service: 'Whole-house rewiring',
      address: 'Pflugerville, TX 78660',
      urgency: 'normal',
      budget: usd(12_000),
    }),
    expect: {
      // Address unverified (half): 20 + 7.5 + 15 + 10 = 52.5 of 60 = 87.5 → 88.
      defaults: {
        score: 88,
        status: 'qualified',
        reasons: ['The location could not be checked against the 48 km service radius.'],
      },
      strict: { score: 88, status: 'qualified' },
    },
  },
];

function settingsOf(config: Config, entry: Case) {
  const base = CONFIGS[config];
  return parseLeadSettings({
    ...base,
    ...entry.settings,
    serviceArea: { ...base.serviceArea, ...entry.settings?.serviceArea },
  });
}

describe('lead rules: 15 leads under two settings', () => {
  it('covers at least 12 leads across segments', () => {
    expect(CASES.length).toBeGreaterThanOrEqual(12);
    expect(new Set(CASES.map((entry) => entry.segment)).size).toBeGreaterThanOrEqual(5);
  });

  for (const entry of CASES) {
    for (const config of Object.keys(CONFIGS) as Config[]) {
      it(`${entry.name} — ${config}`, () => {
        const assessment = assessLead({
          settings: settingsOf(config, entry),
          facts: entry.facts,
          notAFit: entry.notAFit ?? null,
        });
        const want = entry.expect[config];
        expect(LeadAssessment.parse(assessment)).toEqual(assessment);
        expect({
          score: assessment.score,
          status: assessment.status,
          qualified: assessment.qualified,
          disqualifyCode: assessment.disqualifyCode,
        }).toEqual({
          score: want.score,
          status: want.status,
          qualified: want.status === 'qualified',
          disqualifyCode: want.disqualifyCode ?? null,
        });
        for (const reason of want.reasons ?? []) expect(assessment.reasons).toContain(reason);
        if (want.missing !== undefined) expect(assessment.missing).toEqual(want.missing);
      });
    }
  }

  it('gives the same assessment twice and whatever the order of the facts', () => {
    for (const entry of CASES) {
      // A second, weaker statement of each fact, so that the order could matter.
      const all = [
        ...entry.facts,
        ...entry.facts.map((fact) => ({ ...fact, confidence: fact.confidence / 2 })),
        ...entry.facts.map((fact) => ({ ...fact, quote: 'Said again.' })),
      ];
      const run = (list: readonly LeadFact[]) =>
        assessLead({
          settings: settingsOf('strict', entry),
          facts: list,
          notAFit: entry.notAFit ?? null,
        });
      const first = run(all);
      expect(run(all)).toEqual(first);
      expect(run([...all].reverse())).toEqual(first);
      expect(run([...all.slice(3), ...all.slice(0, 3)])).toEqual(first);
    }
  });
});
