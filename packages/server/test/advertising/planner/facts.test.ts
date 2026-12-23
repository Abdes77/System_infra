// What code reads out of the facts (Q41.1405; autobuild/steps/TADA-brief-rules.md, "Language",
// "Customers" and "What, brands"): every case of the three folders and each point of the rules.
import { comparable } from '@erp/knowledge';
import { describe, expect, it } from 'vitest';
import {
  brandsIn,
  customersOf,
  languageOf,
  whatOf,
} from '../../../src/advertising/planner/facts.ts';
import type { BusinessFact } from '../../../src/advertising/planner/knowledge.ts';
import customers from '../../../src/advertising/planner/words/customers.json' with { type: 'json' };
import languages from '../../../src/advertising/planner/words/languages.json' with { type: 'json' };
import { type BusinessCase, businessCases, holeCases, hostileCases } from './cases/load.ts';

const CASES = [...businessCases(), ...holeCases(), ...hostileCases()].map(
  (c) => [c.id, c] as const,
);

const namesOf = ({ entity }: BusinessCase) => (entity ? [entity.name, entity.legalName] : []);
/** The names and the city, as the caller of `whatOf` gives them. */
const covered = (one: BusinessCase) => {
  const city = one.entity?.address.city;
  return [...namesOf(one), ...(city ? [city] : [])];
};

const fact = (category: string, title: string, content: string, id = 'f1'): BusinessFact => ({
  id,
  category,
  title,
  content,
  byPerson: false,
});

describe('the cases', () => {
  it.each(CASES)('%s', (_id, one) => {
    const { facts, expected } = one;
    expect(languageOf(facts)).toBe(expected.language);
    const what = whatOf(facts, covered(one));
    if (expected.what === null) expect(what).toBeNull();
    else {
      expect(what?.value.startsWith(expected.what.starts)).toBe(true);
      for (const part of expected.what.holds) expect(what?.value).toContain(part);
    }
    const language = expected.language === 'es' ? 'es' : 'en';
    expect(customersOf(facts, language)?.value ?? null).toBe(expected.customers);
    expect(brandsIn(facts, namesOf(one)).sort()).toEqual([...expected.brands].sort());
  });
});

describe('language', () => {
  it('has three lists of 60 words, none in two', () => {
    const lists = [languages.en, languages.es, languages.other];
    for (const list of lists) expect(list).toHaveLength(60);
    expect(new Set(lists.flat().map(comparable)).size).toBe(180);
  });

  it.each([
    ['$95 per hour', 'per'],
    ['Naperville, IL', 'il'],
    ['Est. 1998', 'est'],
    ['Des Moines', 'des'],
    ['Concrete pour', 'pour'],
    ['Tool and die', 'die'],
    ['Dos horas', 'dos'],
    ['Os ayudamos', 'os'],
  ])('does not take "%s" for another language', (content, word) => {
    expect(languages.other).not.toContain(word);
    expect(languageOf([fact('pricing', 'Info', content)])).not.toBe('other');
  });

  it.each([
    'Nous réparons votre toiture avec soin.',
    'Wir reparieren Ihre Heizung und sind auch am Abend da.',
    'Siamo una ditta di idraulici e la nostra officina è anche a Milano.',
    'Limpamos a sua casa com muito cuidado, em São Paulo.',
  ])('knows another language: %s', (content) => {
    expect(languageOf([fact('services', 'Info', content)])).toBe('other');
  });

  const english = fact('faq', 'About', 'We are open for you and the family');
  const spanish = fact('faq', 'Sobre', 'Estamos en la ciudad para usted');

  it('takes the list most facts vote for', () => {
    expect(languageOf([english, english, spanish])).toBe('en');
    expect(languageOf([spanish])).toBe('es');
  });

  it('is null on a tie, without a vote and without a fact', () => {
    expect(languageOf([english, spanish])).toBeNull();
    expect(languageOf([fact('hours', 'Yoga', '07:00–21:00')])).toBeNull();
    expect(languageOf([fact('faq', 'the', 'la')])).toBeNull();
    expect(languageOf([])).toBeNull();
  });

  it('takes a fact of mostly other letters for another language', () => {
    expect(languageOf([fact('services', 'Уборка', 'Мы убираем дома and offices')])).toBe('other');
  });
});

describe('what', () => {
  const services = (title: string, content: string) => [fact('services', title, content)];

  it('is the titles, then the contents, of the facts services alone', () => {
    const facts = [
      fact('services', 'Drains', 'We clear drains.', 'a'),
      fact('faq', 'Question', 'Not this.', 'b'),
      fact('services', 'Heaters', 'We fix heaters.', 'c'),
    ];
    expect(whatOf(facts, [])).toEqual({
      value: 'Drains, Heaters. We clear drains. We fix heaters.',
      factIds: ['a', 'c'],
    });
  });

  it('is cut where a word ends, at 2,000 characters', () => {
    const facts = [
      fact('services', 'Drains', 'clog '.repeat(500), 'a'),
      fact('services', 'Heaters', 'heat '.repeat(100), 'b'),
    ];
    const found = whatOf(facts, []);
    expect(found?.value.length).toBeLessThanOrEqual(2000);
    expect(found?.value.length).toBeGreaterThan(1994);
    expect(found?.value.endsWith(' clog')).toBe(true);
    // The title of the second stands in it, at the beginning.
    expect(found?.factIds).toEqual(['a', 'b']);
    expect(whatOf(services('A', 'x'.repeat(3000)), [])?.value).toBe('A.');
  });

  it.each([
    ['a name', 'Ask Oswaldo Prieto'],
    ['an e-mail address', 'Write to jobs@acme.example'],
    ['a telephone number', 'Call 813-555-0142'],
  ])('leaves %s out of a title and of a content, and the rest stays', (_what, personal) => {
    const facts = [
      fact('services', personal, `${personal}. We fix sinks.`, 'a'),
      fact('services', 'Drain cleaning', `We clear drains. ${personal}.`, 'b'),
    ];
    expect(whatOf(facts, [])).toEqual({
      value: 'Drain cleaning. We fix sinks. We clear drains.',
      factIds: ['b', 'a'],
    });
  });

  it('keeps the own name and the city given, and the brands', () => {
    const facts = [
      ...services('Garcia Plumbing', 'Garcia Plumbing fixes sinks in Round Rock.'),
      fact('brands', 'Heaters', 'We install Owl Ridge heaters.', 'b'),
      fact('services', 'Heaters', 'Ask us about Owl Ridge heaters.', 'c'),
    ];
    expect(whatOf(facts, ['Garcia Plumbing', 'Round Rock'])?.value).toBe(
      'Garcia Plumbing, Heaters. Garcia Plumbing fixes sinks in Round Rock. Ask us about Owl Ridge heaters.',
    );
    expect(whatOf(facts, [])?.value).not.toContain('fixes');
  });

  it('is null without a fact services, or with nothing left of them', () => {
    expect(whatOf([fact('faq', 'Sinks', 'We fix sinks.')], [])).toBeNull();
    expect(whatOf(services('Ask Maria', 'Oswaldo Prieto leads every job.'), [])).toBeNull();
  });
});

describe('customers', () => {
  const said = (content: string, category = 'differentiators') => [fact(category, 'Us', content)];

  it('has the table of the rules', () => {
    expect(customers).toHaveLength(14);
    const entries = customers.flatMap((group) => group.shownBy.map(comparable));
    expect(new Set(entries).size).toBe(entries.length);
  });

  it('gives our words in the language asked for', () => {
    const facts = said('Trusted by families and small businesses since 1998.');
    expect(customersOf(facts, 'en')?.value).toBe('families, small businesses');
    expect(customersOf(facts, 'es')?.value).toBe('familias, pequeños negocios');
  });

  it('gives at most three, in the order they first appear, title first', () => {
    const facts = [
      fact('reviews', 'Brides', 'Dog owners and families.', 'a'),
      fact('differentiators', 'Who', 'Tenants, offices and brides.', 'b'),
    ];
    expect(customersOf(facts, 'en')).toEqual({
      value: 'couples, pet owners, families',
      factIds: ['a', 'b'],
    });
  });

  it('reads differentiators and reviews only, plural words only, and no name', () => {
    expect(customersOf(said('Homes for families.', 'services'), 'en')).toBeNull();
    expect(customersOf(said('Family owned, near our office.'), 'en')).toBeNull();
    expect(customersOf(said('Oswaldo Prieto and other homeowners.', 'reviews'), 'en')?.value).toBe(
      'homeowners',
    );
  });
});

describe('brands', () => {
  const listed = (content: string) => brandsIn([fact('brands', 'Brands', content)], []);

  it('takes the last run of capitals of each piece', () => {
    expect(listed('We install Norvane, Aquastead and Bellmore water heaters.')).toEqual([
      'Norvane',
      'Aquastead',
      'Bellmore',
    ]);
    expect(listed('Pumps by Hydrelle; heaters by Suncrest Thermal.')).toEqual([
      'Hydrelle',
      'Suncrest Thermal',
    ]);
    expect(listed('Voltara y Kilnmar & 3M.')).toEqual(['Voltara', 'Kilnmar', '3M']);
  });

  it('does not take the word that only opens a sentence, but takes a whole piece', () => {
    expect(listed('We sell paint.')).toEqual([]);
    expect(listed('Norcrest.')).toEqual(['Norcrest']);
    expect(listed('We have 20 years.')).toEqual([]);
    expect(listed('- We sell paint.\n• Norcrest')).toEqual(['Norcrest']);
  });

  it('takes no telephone number and no e-mail address, so none stays in what', () => {
    expect(listed('Norvane 813-555-0142, Sales@norvane.example, John Deere.')).toEqual([
      'John Deere',
    ]);
    const facts = [
      fact('brands', 'Brands', 'Dealer: 813-555-0142 Norvane.'),
      fact('services', 'Heaters', 'We fix heaters. Ring 813-555-0142 Norvane.', 'b'),
    ];
    expect(whatOf(facts, [])?.value).toBe('Heaters. We fix heaters.');
  });

  it('puts the names given first, equal ones once', () => {
    const facts = [fact('brands', 'Brands', 'We sell NORVANE.')];
    expect(brandsIn(facts, ['Acme', 'Norvane'])).toEqual(['Acme', 'Norvane']);
    expect(brandsIn([fact('faq', 'x', 'We sell Norvane.')], [])).toEqual([]);
  });

  it('has at most 60, each of at most 40 characters', () => {
    expect(listed(`${'B'.repeat(41)}, ${'C'.repeat(40)}.`)).toEqual(['C'.repeat(40)]);
    expect(listed(Array.from({ length: 70 }, (_, at) => `Brand${at}`).join(', '))).toHaveLength(60);
  });
});
