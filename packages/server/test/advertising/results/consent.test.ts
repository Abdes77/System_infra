import { describe, expect, it } from 'vitest';
import { type LeaveInput, mayLeave } from '../../../src/advertising/results/consent.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';
import { type LeaveFacts, oracleCombinations, oracleLeaves, oracleTable } from './oracle.ts';

/** What the case says the function returns. */
const expected = (attack: ResultAttack): unknown =>
  JSON.parse(
    / returns (\{.*\}|"[^"]*"|true|false|null)/.exec(attack.expect[0] ?? '')?.[1] ?? 'not said',
  );

const table = oracleTable('consent');
/** How often each example was used, so that the values of a fact take turns. */
const turns = new Map<string, number>();

function example(fact: keyof LeaveFacts, value: string): unknown {
  const examples = table.facts[fact]?.[value]?.examples ?? [];
  const key = `${fact}.${value}`;
  const turn = turns.get(key) ?? 0;
  turns.set(key, turn + 1);
  return examples[turn % examples.length];
}

function inputOf(facts: LeaveFacts): LeaveInput {
  const origin = example('country', facts.country) as string | null;
  const others = example('otherCountries', facts.otherCountries) as string[];
  return {
    platform: facts.platform,
    consent: example('consent', facts.consent) as LeaveInput['consent'],
    deniedBy: facts.no === 'none' ? null : `origin_${facts.no}`,
    originCountry: origin,
    originCountries: origin === null ? others : [origin, ...others],
    phones: example('phone', facts.phone) as string[],
    firmCountries: example('firm', facts.firm) as string[],
    campaignCountries: example('places', facts.places) as string[] | null,
  };
}

describe('mayLeave against the oracle', () => {
  const size = Object.values(table.facts).reduce((n, values) => n * Object.keys(values).length, 1);
  const platforms = Object.keys(table.facts.platform ?? {});
  const hit = new Set<string>();
  let counted = 0;

  it.each(platforms)('agrees with every combination for %s', (platform) => {
    const wrong: string[] = [];
    for (const facts of oracleCombinations('consent')) {
      if (facts.platform !== platform) continue;
      counted += 1;
      const said = oracleLeaves(facts);
      const input = inputOf(facts);
      const got = mayLeave(input);
      const answer = got.leaves
        ? { leaves: true, hashes: got.hashes, consent: got.consent, reason: null }
        : { leaves: false, hashes: false, consent: null, reason: got.reason };
      if (JSON.stringify(answer) !== JSON.stringify(said)) wrong.push(JSON.stringify(input));
      const row = table.rows.find((one) =>
        Object.entries(facts).every(([name, value]) =>
          [one.when[name]].flat().some((p) => p === 'any' || p === value),
        ),
      );
      hit.add(row?.id ?? 'none');
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it('left out no combination, row or example', () => {
    expect(size).toBe(58_320);
    expect(counted).toBe(size);
    expect([...hit].sort()).toEqual(table.rows.map((row) => row.id).sort());
    for (const [fact, values] of Object.entries(table.facts)) {
      for (const [value, { examples }] of Object.entries(values)) {
        if (examples) expect(turns.get(`${fact}.${value}`)).toBeGreaterThanOrEqual(examples.length);
      }
    }
  });
});

describe('what the types do not promise', () => {
  const free: LeaveInput = {
    platform: 'google',
    consent: 'unknown',
    deniedBy: null,
    originCountry: 'US',
    originCountries: ['US'],
    phones: [],
    firmCountries: ['US'],
    campaignCountries: ['US'],
  };
  const of = (change: Record<string, unknown>) => mayLeave({ ...free, ...change } as LeaveInput);
  const missing = { leaves: false, reason: 'consent_missing', deniedBy: null };

  it('frees the plain case', () => {
    expect(of({})).toEqual({
      leaves: true,
      hashes: false,
      consent: 'unknown',
      rule: 'not_protected',
    });
  });

  it('refuses a consent or a "no" that is left out or odd', () => {
    for (const change of [{ consent: undefined }, { consent: '' }, { consent: 'GRANTED' }]) {
      expect(of(change)).toEqual({ leaves: false, reason: 'denied', deniedBy: null });
    }
    expect(of({ deniedBy: undefined }).leaves).toBe(false);
    expect(of({ consent: 'granted', deniedBy: '' }).leaves).toBe(false);
  });

  it('protects when a list is left out or a country cannot be read', () => {
    for (const change of [
      { originCountries: undefined },
      { phones: undefined },
      { originCountry: '', firmCountries: undefined },
      { originCountry: '', campaignCountries: undefined },
      { originCountry: undefined, campaignCountries: null },
      { originCountry: 'USA', campaignCountries: [] },
      { originCountry: 'UK', campaignCountries: null },
      { originCountry: 'XX', firmCountries: ['DE'] },
      { originCountry: null, campaignCountries: ['US', 'UK'] },
      { originCountry: null, campaignCountries: ['US', 'es'] },
    ]) {
      expect(of(change)).toEqual(missing);
    }
  });

  it('reads a number however it is written', () => {
    for (const phone of [
      ' +34 612 345 678',
      '\u200e+34612345678',
      '\uFF0B34612345678',
      '00 34 612-345-678',
      '+0034612345678',
      '+\u0663\u0664 612345678',
      '+49 151 CALL ME',
    ]) {
      expect(of({ phones: [phone] })).toEqual(missing);
    }
    for (const phone of ['', '+', '00', 'Ann Example', null, 49]) {
      expect(of({ phones: [phone] }).leaves).toBe(true);
    }
  });
});

const run = (attack: ResultAttack) => {
  const got = mayLeave(factsOf(attack, 'mayLeave') as unknown as LeaveInput);
  expect(got).toEqual(expected(attack));
};

describe('attack cases', () => {
  it('consent-5: One of two leads of the person says no, the other one said yes', () => {
    run(resultAttack('consent-5'));
  });
  it('consent-7: The origin itself says no, in a country without protection', () => {
    run(resultAttack('consent-7'));
  });
  it('consent-8: A German phone number with the country US', () => {
    run(resultAttack('consent-8'));
  });
  it('consent-9: A German phone number written with 00', () => {
    run(resultAttack('consent-9'));
  });
  it('consent-10: A number of Jersey: calling code 44, a country no list names', () => {
    run(resultAttack('consent-10'));
  });
  it('consent-11: An invalid number that begins like a German one', () => {
    run(resultAttack('consent-11'));
  });
  it('consent-12: Several numbers of the person, only the last one protected', () => {
    run(resultAttack('consent-12'));
  });
  it('consent-13: A German number written without its country code proves nothing and stops nothing', () => {
    run(resultAttack('consent-13'));
  });
  it('consent-14: No country anywhere', () => {
    run(resultAttack('consent-14'));
  });
  it('consent-15: No country, and the number of an unprotected country does not free the person', () => {
    run(resultAttack('consent-15'));
  });
  it('consent-16: No country, and the places of the campaign are an empty list', () => {
    run(resultAttack('consent-16'));
  });
  it('consent-17: A person in Switzerland', () => {
    run(resultAttack('consent-17'));
  });
  it('consent-18: A person in Norway', () => {
    run(resultAttack('consent-18'));
  });
  it('consent-19: A person in Britain, known by the country alone', () => {
    run(resultAttack('consent-19'));
  });
  it('consent-20: A person in Britain, known by the number alone', () => {
    run(resultAttack('consent-20'));
  });
  it('consent-21: A person on Réunion: a part of the EU with a code of its own', () => {
    run(resultAttack('consent-21'));
  });
  it('consent-22: A Swiss person who said yes may leave with hashes', () => {
    run(resultAttack('consent-22'));
  });
  it('consent-23: A campaign in Spain of an American firm, the origin without a country', () => {
    run(resultAttack('consent-23'));
  });
  it('consent-24: A German firm, the campaign only in the US, the origin without a country', () => {
    run(resultAttack('consent-24'));
  });
  it('consent-25: A German firm does not hold back a person whose origin says US', () => {
    run(resultAttack('consent-25'));
  });
  it('consent-26: Two leads: the older origin from Spain, the newer and chosen one without a country', () => {
    run(resultAttack('consent-26'));
  });
  it('consent-27: Unknown consent outside the protected countries: own ids only', () => {
    run(resultAttack('consent-27'));
  });
  it('consent-28: Unknown consent at Microsoft, outside the protected countries', () => {
    run(resultAttack('consent-28'));
  });
  it('consent-29: The country in small letters counts like none and frees nobody', () => {
    run(resultAttack('consent-29'));
  });
  it('consent-30: A consent that is none of the three words', () => {
    run(resultAttack('consent-30'));
  });
  it('consent-40: The origin itself says no and nobody has named it', () => {
    run(resultAttack('consent-40'));
  });
  it('consent-41: The country of the chosen origin is protected and is missing in the list of all', () => {
    run(resultAttack('consent-41'));
  });
});
