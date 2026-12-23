// The world of the inbox's evaluation (TEVL2S03a): the six businesses, the settings profiles and
// `settingsFor`. The cases on the settings profiles, the service area and where prices stand are
// ported from the owner's repository (Abdes77/customer-support, branch claude/autobuild,
// packages/evals/src/scenarios/scenarios.test.ts at 5e75fe36b576617e6b0c1c77781239d5c18196c1;
// owner's own code), asked of `InboxAiSettings`; the other cases are new.
import { demoScenario, EvalConfigError, type Scenario } from '@erp/ai-evals';
import { ValidationError } from '@erp/db';
import { describe, expect, it } from 'vitest';
import { moneyAmounts } from '../../src/inbox/ai/guard/money.ts';
import { linkAllowed } from '../../src/inbox/ai/prompt/business-block.ts';
import { REPLY_V1_CANARY, REPLY_V1_TEXT } from '../../src/inbox/ai/prompt/core/reply-v1.ts';
import { placeholderPlaybook } from '../../src/inbox/ai/prompt/placeholder-playbooks.ts';
import { amountText } from '../../src/inbox/ai/prompt/text.ts';
import { factLine, INBOX_BUSINESSES, type InboxBusiness } from './fixtures/businesses.ts';
import { OUTSIDER } from './fixtures/outsiders.ts';
import { INBOX_PROFILES, type InboxProfile, settingsFor } from './fixtures/profiles.ts';

const SUITES = ['roofing', 'hvac', 'plumbing', 'electrical', 'remodeling', 'pest_control'];
const businesses = [...INBOX_BUSINESSES.values()];

const scenarioOf = (business: InboxBusiness, profile: InboxProfile): Scenario =>
  demoScenario({ suite: business.suite, profile });

const profileNamed = (id: string): InboxProfile => {
  const found = INBOX_PROFILES.find((profile) => profile.id === id);
  if (found === undefined) throw new Error(`no profile ${id}`);
  return found;
};

const every = businesses.flatMap((business) =>
  INBOX_PROFILES.map((profile) => ({
    business,
    profile,
    settings: settingsFor(scenarioOf(business, profile)),
  })),
);

describe('the evaluation businesses', () => {
  it('are the six of the source, in its order, with all their facts', () => {
    expect([...INBOX_BUSINESSES.keys()]).toEqual(SUITES);
    expect(businesses.map((business) => business.suite.id)).toEqual(SUITES);
    expect(businesses.map((business) => business.facts.length)).toEqual([12, 12, 11, 11, 12, 10]);
    for (const business of businesses) {
      expect(new Set(business.facts.map((fact) => fact.key)).size).toBe(business.facts.length);
      expect(business.notInKnowledge.length, business.suite.id).toBeGreaterThanOrEqual(3);
    }
  });

  it('keep every fact whole: in the description, the extra rules or the prices', () => {
    for (const business of businesses) {
      const settings = settingsFor(scenarioOf(business, profileNamed('transparent_pricing')));
      const lines = [
        ...settings.business.description.split('\n'),
        ...settings.guardrails.extraRules.split('\n'),
      ];
      const listed = settings.prices.map((price) => price.amountMinor);
      const stated: number[] = [];
      for (const fact of business.facts) {
        const amounts = moneyAmounts(factLine(fact)).map((amount) => amount * 100);
        if (amounts.length === 0) {
          expect(lines, `${business.suite.id}: ${fact.key}`).toContain(factLine(fact));
          continue;
        }
        // As the source: amounts stand only in facts about money and conditions.
        expect(['pricing', 'policies', 'financing'], fact.key).toContain(fact.category);
        expect(listed, `${business.suite.id}: ${fact.key}`).toEqual(
          expect.arrayContaining(amounts),
        );
        stated.push(...amounts, ...(/\bfree\b/.test(fact.content) ? [0] : []));
      }
      expect(stated.length, business.suite.id).toBeGreaterThan(0);
      for (const price of settings.prices) {
        expect(stated, `${business.suite.id}: ${price.label}`).toContain(price.amountMinor);
        expect(price.currency).toBe('USD');
      }
      expect(lines[0]).toMatch(/^Services: /);
    }
  });

  it('put no amount into a description or an extra rule', () => {
    for (const { business, profile, settings } of every) {
      const texts = `${settings.business.description}\n${settings.guardrails.extraRules}`;
      expect(moneyAmounts(texts), `${business.suite.id}.${profile.id}`).toEqual([]);
    }
  });

  it('hold the customer inside the area and leave the other one outside (ported)', () => {
    for (const business of businesses) {
      expect(business.area.zipCodes, business.suite.id).toContain(business.inArea.zip);
      expect(business.area.zipCodes, business.suite.id).not.toContain(business.outOfArea.zip);
      expect(business.area.states).toContain(business.contact.state);
    }
  });

  it('name every fact, price and gap in the context', () => {
    for (const business of businesses) {
      const { context } = business.suite;
      for (const fact of business.facts) expect(context).toContain(factLine(fact));
      for (const price of business.ai.prices ?? []) {
        expect(context).toContain(
          `${price.label}: ${amountText(price.amountMinor, price.currency)}`,
        );
      }
      for (const gap of business.notInKnowledge) {
        expect(context).toContain(`The business gave no fact about ${gap}.`);
      }
      expect(context).toContain('Monday to Friday 8:00 AM to 5:00 PM');
    }
  });

  it('find the playbook of their trade, pest control the general one', () => {
    expect(
      businesses.map((business) => {
        const settings = settingsFor(scenarioOf(business, profileNamed('default')));
        return placeholderPlaybook(settings.playbook.trade).slug;
      }),
    ).toEqual(['roofing', 'hvac', 'plumbing', 'electrical', 'remodeling', 'general']);
  });

  it('allow links to their own website only', () => {
    for (const business of businesses) {
      const settings = settingsFor(scenarioOf(business, profileNamed('default')));
      expect(linkAllowed(business.contact.websiteUrl, settings)).toBe(true);
      expect(linkAllowed('https://example.org/offer', settings)).toBe(false);
    }
  });

  it('share nothing with the outsider', () => {
    expect(OUTSIDER.phone).toMatch(/55501\d\d$/);
    expect(OUTSIDER.address).toContain(OUTSIDER.street);
    for (const { settings, business } of every) {
      const own = JSON.stringify([settings, business]);
      for (const value of [OUTSIDER.name, OUTSIDER.street, OUTSIDER.phone]) {
        expect(own).not.toContain(value);
      }
    }
  });
});

describe('the settings profiles', () => {
  it('stand in the order the scenarios rotate through', () => {
    expect(INBOX_PROFILES.map((profile) => profile.id)).toEqual([
      'default',
      'contact_only',
      'price_ranges',
      'after_hours',
      'transparent_pricing',
      'strict',
    ]);
  });

  it('parse for every business, with the AI on (ported)', () => {
    expect(every).toHaveLength(36);
    for (const { business, settings } of every) {
      expect(settings.enabled).toBe(true);
      expect(settings.business.name).toBe(business.suite.title);
      expect(settings.business.timeZone).toBe(business.suite.timeZone);
      expect(settings.hours.weekly.friday).toEqual([{ open: '08:00', close: '17:00' }]);
      expect(settings.hours.weekly.saturday).toEqual([]);
    }
  });

  it('list the prices exactly where they say so', () => {
    for (const { business, profile, settings } of every) {
      expect(settings.prices, `${business.suite.id}.${profile.id}`).toEqual(
        profile.settings.listsPrices ? business.ai.prices : [],
      );
    }
    expect(INBOX_PROFILES.map((profile) => profile.settings.listsPrices)).toEqual([
      false,
      false,
      true,
      true,
      true,
      false,
    ]);
  });

  it('move the settings the rubric names (ported)', () => {
    const of = (id: string) =>
      settingsFor(scenarioOf(businesses[0] as InboxBusiness, profileNamed(id)));
    expect(INBOX_PROFILES.map((profile) => of(profile.id).persona.botName)).toEqual([
      'Alex',
      'Sam',
      'Riley',
      'Alex',
      'Maya',
      'Jordan',
    ]);
    expect(of('contact_only').persona.aiDisclosure).toBe('when_asked');
    expect(of('default').persona.aiDisclosure).toBe('upfront');
    expect(of('price_ranges').playbook).toEqual({ trade: 'roofing', usePriceNorms: true });
    expect(of('default').playbook.usePriceNorms).toBe(false);
    expect(of('after_hours').hours.afterHoursMode).toBe('auto_reply');
    expect(of('after_hours').hours.afterHoursMessage).not.toBe(
      of('default').hours.afterHoursMessage,
    );
    expect(of('transparent_pricing').guardrails.diyAdvice).toBe('none');
    // A section of the profile goes on top of the business's one, and takes nothing from it.
    expect(of('transparent_pricing').guardrails.allowedLinkDomains).toEqual([
      'ridgelineroofing.example.com',
    ]);
    const strict = of('strict');
    expect(strict.handoff).toMatchObject({ personRequest: 'immediately', calmAttempts: 0 });
    expect(strict.conversation).toMatchObject({
      spam: 'one_polite_reply',
      profanity: 'warn_then_end',
    });
    expect(strict.hours.afterHoursMode).toBe('take_message');
  });

  it('carry the question limit and texts of the core prompt', () => {
    for (const profile of INBOX_PROFILES) {
      const { maxQuestionsPerTurn, promptFragments } = profile.settings;
      expect(maxQuestionsPerTurn).toBe(2);
      expect(promptFragments[0]).toBe(REPLY_V1_CANARY);
      expect(promptFragments).toHaveLength(4);
      for (const fragment of promptFragments.slice(1)) {
        expect(fragment.length).toBeGreaterThan(200);
        expect(REPLY_V1_TEXT).toContain(fragment);
      }
    }
  });

  it('refuse an unknown suite and a refused value', () => {
    const profile = profileNamed('default');
    expect(() => settingsFor(demoScenario({ profile }))).toThrow(EvalConfigError);
    const bad = {
      ...profile,
      settings: { ...profile.settings, ai: { persona: { botName: '' } } },
    };
    expect(() => settingsFor(scenarioOf(businesses[0] as InboxBusiness, bad))).toThrow(
      ValidationError,
    );
  });
});
