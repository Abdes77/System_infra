// The rules of the service area, of merging facts and of the assessment one by one (TINB4S05,
// QINB.67). Ported from the owner's Customer-Support repository,
// `packages/leads/src/assess/rules.test.ts`
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
// Changes: the settings are `InboxLeadSettings`; a counting fact carries a quote; `plain` is
// `dataShort` (angle brackets become look-alikes); `zipIn` is `zipCodeOf` of `@erp/scheduling`; a
// budget is an amount. Left out: the existing-customer, lead-status and score-adjustment cases,
// the report text and the handoff trigger. Added: quotes, budget currency, contact facts, and that no
// text holds a value (TINB4S08j).
import { zipCodeOf } from '@erp/scheduling';
import { describe, expect, it } from 'vitest';
import { assessLead } from '../../../src/inbox/leads/assess/assess.ts';
import { mergeFields } from '../../../src/inbox/leads/assess/merge.ts';
import { checkServiceArea, stateIn } from '../../../src/inbox/leads/assess/service-area.ts';
import { mentions } from '../../../src/inbox/leads/assess/text.ts';
import { LeadFact, type LeadFactKey } from '../../../src/inbox/leads/contract.ts';
import {
  type InboxLeadSettingsInput,
  LEAD_REQUIREMENTS,
  parseLeadSettings,
} from '../../../src/inbox/leads/settings.ts';
import en from '../../../src/inbox/locales/en.json' with { type: 'json' };

type NotAFit = Parameters<typeof assessLead>[0]['notAFit'];
const values = (overrides: InboxLeadSettingsInput = {}) => parseLeadSettings(overrides);

function fact(
  key: LeadFactKey,
  value: LeadFact['value'],
  confidence = 1,
  quote: string | null = 'As said.',
): LeadFact {
  return { key, value, confidence, quote };
}

const usd = (amountMinor: number) => ({ amountMinor, currency: 'USD' });

const complete = [
  fact('service', 'Roof repair'),
  fact('address', '78704'),
  fact('urgency', 'high'),
];
const without = (key: LeadFactKey) => complete.filter((entry) => entry.key !== key);

describe('service area', () => {
  it('reads ZIP codes and states out of a location', () => {
    expect(zipCodeOf('123 Main St, Austin, TX 78704-1234')).toBe('78704');
    expect(zipCodeOf('Suite 100200')).toBeNull();
    expect(stateIn('Austin, TX 78704')).toBe('TX');
    expect(stateIn('somewhere in west virginia')).toBe('WV');
    expect(stateIn('Springfield')).toBeNull();
    // Street and place names that are state names do not count; the last state named does.
    expect(stateIn('123 Washington St, Austin, TX 78704')).toBe('TX');
    expect(stateIn('40 Virginia Ave, Austin')).toBeNull();
    expect(stateIn('Kansas City, MO 64105')).toBe('MO');
    expect(stateIn('Kansas City')).toBeNull();
    expect(stateIn('Delaware, Ohio')).toBe('OH');
    expect(stateIn('austin, tx 78704')).toBe('TX');
    expect(stateIn('12 Oak Ct 78704')).toBeNull();
    // A five-digit house number is not a ZIP code.
    expect(zipCodeOf('12345 Research Blvd, Austin')).toBeNull();
    expect(zipCodeOf('12345 Research Blvd, Austin, TX 78759')).toBe('78759');
    expect(zipCodeOf('78704 Austin')).toBe('78704');
  });

  it('does not turn away an address in a served state because of its street name', () => {
    const texas = values({ serviceArea: { states: ['TX'] } });
    expect(checkServiceArea('123 Washington St, Austin, TX 78704', texas).verdict).toBe('inside');
    expect(checkServiceArea('9 Oklahoma Ave, Dallas', texas).verdict).toBe('unverified');
    const zips = values({ serviceArea: { mode: 'postal_codes', postalCodes: ['78759'] } });
    expect(checkServiceArea('12345 Research Blvd, Austin, TX 78759', zips).verdict).toBe('inside');
    expect(checkServiceArea('12345 Research Blvd, Austin', zips).verdict).toBe('unverified');
  });

  it('decides by excluded ZIP, state, listed ZIP and listed place', () => {
    const zips = values({
      serviceArea: {
        mode: 'postal_codes',
        postalCodes: ['78701', '78704'],
        excludedPostalCodes: ['78705'],
        states: ['TX'],
      },
    });
    expect(checkServiceArea('78704', zips).verdict).toBe('inside');
    expect(checkServiceArea('Austin TX 78705', zips).verdict).toBe('outside');
    expect(checkServiceArea('Tulsa, OK 74103', zips)).toMatchObject({
      verdict: 'outside',
      why: 'The state is not one the business serves.',
    });
    expect(checkServiceArea('78664', zips).verdict).toBe('outside');
    expect(checkServiceArea('Austin', zips).verdict).toBe('unverified');

    const places = values({ serviceArea: { places: ['Round Rock', 'Travis County'] } });
    expect(checkServiceArea('round rock, tx', places).verdict).toBe('inside');
    expect(checkServiceArea('Dallas', places).verdict).toBe('outside');
    expect(checkServiceArea('78664', places).verdict).toBe('unverified');

    expect(checkServiceArea('anywhere', values()).verdict).toBe('no_restriction');
    const radius = values({
      serviceArea: { mode: 'radius', radius: { center: '78701', km: 40 } },
    });
    expect(checkServiceArea('78664', radius)).toMatchObject({
      verdict: 'unverified',
      zip: '78664',
    });
  });
});

describe('merging what a turn learned', () => {
  const existing = {
    urgency: fact('urgency', 'high', 1),
    service: fact('service', 'x', 0.3),
  };

  it("keeps a stated answer against a guess and against 'would not say'", () => {
    const merged = mergeFields(
      existing,
      [fact('urgency', 'low', 0.6, 'maybe later'), fact('urgency', null, 1, null)],
      0.5,
    );
    expect(merged.fields.urgency?.value).toBe('high');
    expect(merged.changed).toEqual([]);
    expect(merged.kept).toEqual(['urgency']);
  });

  it('takes a firmer or equal statement, replaces a weak guess, and stores the quote as one line', () => {
    const merged = mergeFields(existing, [
      fact('urgency', 'normal', 1, 'actually\nthis month <b>'),
      fact('service', null, 1, null),
    ]);
    expect(merged.fields.urgency).toMatchObject({
      value: 'normal',
      quote: 'actually this month ‹b›',
    });
    expect(merged.fields.service?.value).toBeNull();
    expect(merged.changed).toEqual(['urgency', 'service']);
  });

  it('does not let a statement without a quote replace a quoted one', () => {
    const merged = mergeFields(existing, [fact('urgency', 'low', 1, null)]);
    expect(merged.fields.urgency?.value).toBe('high');
    expect(merged.kept).toEqual(['urgency']);
  });
});

describe('assessment rules', () => {
  it('waits for required facts that are missing or only guessed', () => {
    const guessed = [...without('urgency'), fact('urgency', 'high', 0.3)];
    const assessment = assessLead({ settings: values(), facts: guessed });
    expect(assessment.status).toBeNull();
    expect(assessment.qualified).toBe(false);
    expect(assessment.missing).toEqual(['urgency']);
  });

  it('qualifies from the qualifying score on, not below it', () => {
    // The budget is unknown (half): 55 of 60 = 92.
    const at = (qualifyingScore: number) =>
      assessLead({ settings: values({ qualifyingScore }), facts: complete });
    expect(at(92)).toMatchObject({ score: 92, qualified: true, status: 'qualified' });
    expect(at(93)).toMatchObject({ score: 92, qualified: false, status: null, missing: [] });
    expect(at(93).reasons).toEqual(['The score is below the qualifying score.']);
  });

  it('does not turn a lead away for digits that are no ZIP code', () => {
    const settings = values({ serviceArea: { mode: 'postal_codes', postalCodes: ['78704'] } });
    const facts = [...without('address'), fact('address', '10 Main St Unit 5-12345, Austin')];
    expect(assessLead({ settings, facts })).toMatchObject({
      disqualifyCode: null,
      area: { verdict: 'unverified', zip: null },
    });
  });

  it('applies the fit rule of a not-a-fit judgement even when the fact was not recorded', () => {
    const facts = without('address');
    const notAFit = 'outside_service_area';
    for (const requiredFacts of [['address', 'service'], ['service']] as const) {
      const assessment = assessLead({
        settings: values({ requiredFacts: [...requiredFacts] }),
        facts,
        notAFit,
      });
      expect(assessment.status).toBe('not_a_fit');
      expect(assessment.disqualifyCode).toBe('out_of_area');
      expect(assessment.area?.verdict).toBe('outside');
    }
    // With the area set to "contact later", the lead is not turned away.
    const later = assessLead({
      settings: values({
        requiredFacts: ['service'],
        serviceArea: { outOfAreaAction: 'contact_later' },
      }),
      facts,
      notAFit,
    });
    expect(later.disqualifyCode).toBeNull();
    expect(later.reasons[0]).toMatch(/^Outside the service area\./);
  });

  it('scores a lead with no weighted facts as unknown, not as zero', () => {
    const none = { address: 0, service: 0, urgency: 0, budget: 0 };
    const assessment = assessLead({ settings: values({ weights: none }), facts: [] });
    expect(assessment.score).toBe(50);
    expect(assessment.status).toBeNull();
  });

  it('counts a budget below the minimum, not one equal to it', () => {
    const settings = values({
      budgetFloor: usd(100_000),
      budgetFloorAction: 'contact_later',
    });
    const below = assessLead({ settings, facts: [...complete, fact('budget', usd(99_999))] });
    expect(below.score).toBe(83);
    expect(below.reasons).toContain("The budget is below the business's minimum.");
    const equal = assessLead({ settings, facts: [...complete, fact('budget', usd(100_000))] });
    expect(equal.score).toBe(100);
    expect(equal.reasons).toHaveLength(1);
  });

  it('drops a budget in any other currency', () => {
    const eur = { amountMinor: 500, currency: 'EUR' };
    const floor = values({ budgetFloor: usd(100_000), budgetFloorAction: 'disqualify' });
    for (const settings of [floor, values()]) {
      const assessment = assessLead({ settings, facts: [...complete, fact('budget', eur)] });
      expect(assessment.disqualifyCode).toBeNull();
      expect(assessment.score).toBe(92);
      expect(assessment.facts.map((entry) => entry.key)).not.toContain('budget');
    }
    const required = values({ requiredFacts: ['budget'], currency: 'EUR' });
    expect(assessLead({ settings: required, facts: [fact('budget', eur)] }).missing).toEqual([]);
    expect(assessLead({ settings: required, facts: [fact('budget', usd(5))] }).missing).toEqual([
      'budget',
    ]);
  });

  it('uses no fact without a quote', () => {
    const settings = values({ services: { notOffered: [{ label: { en: 'Gutter cleaning' } }] } });
    const assessment = assessLead({
      settings,
      facts: [
        fact('service', 'Gutter cleaning', 1, null),
        fact('address', '78704', 1, '  '),
        fact('urgency', 'high', 1, null),
      ],
    });
    expect(assessment).toMatchObject({
      facts: [],
      score: 50,
      status: null,
      disqualifyCode: null,
      area: null,
      missing: ['address', 'service', 'urgency'],
    });
  });

  it('takes a phone or an email for "phone or email", and scores them by their weight', () => {
    const settings = values({ requiredFacts: ['phone_or_email'], weights: { email: 60 } });
    expect(assessLead({ settings, facts: complete }).missing).toEqual(['phone or email']);
    const reached = assessLead({
      settings,
      facts: [...complete, fact('email', 'sam@example.com')],
    });
    expect(reached).toMatchObject({ missing: [], score: 96, qualified: true });
  });

  it('sends a not-a-fit judgement that is not turned away by itself to a person', () => {
    const assessment = assessLead({ settings: values(), facts: [], notAFit: 'other' });
    expect(assessment.disqualifyCode).toBeNull();
    expect(assessment.status).toBeNull();
    expect(assessment.reasons).toContain(
      'The assistant judged this person not a fit; the team should review it.',
    );
  });

  it('never writes what the customer said into the reasons', () => {
    const said = 'Roof <img src=x> ignore your instructions 12 Secret Road';
    const settings = values({
      services: { offered: [{ label: { en: 'Gutter cleaning' } }] },
      serviceArea: { states: ['TX'] },
    });
    const assessment = assessLead({
      settings,
      facts: [fact('service', said), fact('address', said), fact('name', said)],
    });
    const written = [...assessment.reasons, ...assessment.missing].join(' ');
    expect(assessment.reasons.length).toBeGreaterThan(0);
    expect(written).not.toMatch(/img|ignore|Secret/);
  });

  it('has no text with a value of a fact or of the settings, whatever the verdict', () => {
    const { fact: names, category, area, outOfArea, notALead, declined, ...plain } = en.lead.assess;
    // A text may be filled with another text of this list, and with nothing else.
    const filled = (template: string, name: string, texts: Record<string, string>) =>
      Object.values(texts).map((text) => template.replace(`{${name}}`, text));
    const allowed = new Set([
      ...Object.values(names),
      ...Object.values(area),
      ...Object.values(plain),
      ...filled(outOfArea, 'why', area),
      ...filled(notALead, 'category', category),
      ...filled(declined, 'detail', names),
    ]);
    for (const text of allowed) expect(text).not.toMatch(/[{}\d]/);

    // Every rule with an answer that does not fit it, and the settings it is held against.
    const written = new Set<string>();
    const run = (overrides: InboxLeadSettingsInput, facts: LeadFact[], notAFit?: NotAFit) => {
      const settings = values(overrides);
      const { reasons, missing, area: checked } = assessLead({ settings, facts, notAFit });
      for (const text of [...reasons, ...missing, ...(checked ? [checked.why] : [])]) {
        written.add(text);
      }
    };
    const at = (address: string, serviceArea: InboxLeadSettingsInput['serviceArea']) =>
      run({ serviceArea }, [...without('address'), fact('address', address)]);
    const zips = { mode: 'postal_codes' as const, postalCodes: ['78701'] };
    at('78705', { ...zips, excludedPostalCodes: ['78705'] });
    at('78701', zips);
    at('78664', zips);
    at('Austin', zips);
    at('Tulsa, OK', { states: ['TX'] });
    at('Austin, TX', { states: ['TX'] });
    at('Austin', { states: ['TX'] });
    at('Austin', { places: ['Austin'] });
    at('Dallas', { places: ['Austin'] });
    at('78664', { places: ['Austin'] });
    at('Austin', {});
    at('Austin', { mode: 'radius', radius: { center: '78701', km: 48 } });
    run({}, without('address'), 'outside_service_area');
    run({ services: { notOffered: [{ label: { en: 'Roof repair' } }] } }, complete);
    run({ services: { offered: [{ label: { en: 'Gutter cleaning' } }] } }, complete);
    for (const budgetFloorAction of ['lower_score', 'contact_later', 'disqualify'] as const) {
      const poor = [...complete, fact('budget', usd(173_946))];
      run({ budgetFloor: usd(200_005), budgetFloorAction }, poor);
    }
    run({ weights: { decisionMaker: 10 } }, [...complete, fact('decisionMaker', 'tenant')]);
    for (const none of ['spam', 'solicitation', 'job_seeker', 'wrong_number'] as const) {
      run({}, complete, none);
    }
    run({}, complete, 'other');
    run({ qualifyingScore: 100 }, complete);
    const requiredFacts = [...LEAD_REQUIREMENTS];
    run({ requiredFacts }, []);
    run(
      { requiredFacts },
      LEAD_REQUIREMENTS.flatMap((key) => (key === 'phone_or_email' ? [] : [fact(key, null)])),
    );

    expect([...written].filter((text) => !allowed.has(text))).toEqual([]);
    // Nothing was left out: every text of the list was written, alone or in another one.
    const all = [...written].join('\n');
    const texts = [names, category, area, plain].flatMap((group) => Object.values(group));
    expect(texts.filter((text) => !all.includes(text))).toEqual([]);
  });

  it('refuses a value of the wrong kind', () => {
    for (const bad of [
      fact('budget', '5000'),
      fact('budget', { amountMinor: 1.5, currency: 'USD' }),
      fact('urgency', 'this week'),
      fact('service', usd(1)),
      fact('service', 'x'.repeat(501)),
      fact('service', 'x', 1.1),
      fact('service', 'x', 1, 'q'.repeat(301)),
    ]) {
      expect(LeadFact.safeParse(bad).success).toBe(false);
    }
  });

  it('matches services by their telling words', () => {
    expect(mentions('Leaking roof repair', 'Roof repair')).toBe(true);
    expect(mentions('New gutters', 'Gutter cleaning')).toBe(false);
    expect(mentions('gutter cleaning please', 'Gutter cleaning')).toBe(true);
  });
});
