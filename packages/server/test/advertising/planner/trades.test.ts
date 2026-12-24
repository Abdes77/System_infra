// What kind of business and which restricted trade (Q41.1408; autobuild/steps/TADA-brief-rules.md,
// "Kind of business"): every case and each point of the rules.
import { comparable } from '@erp/knowledge';
import { describe, expect, it } from 'vitest';
import type { BusinessFact } from '../../../src/advertising/planner/knowledge.ts';
import trades from '../../../src/advertising/planner/trades.json' with { type: 'json' };
import { findTrade } from '../../../src/advertising/planner/trades.ts';
import restricted from '../../../src/advertising/planner/words/restricted.json' with {
  type: 'json',
};
import { businessCases, holeCases, hostileCases } from './cases/load.ts';

const fact = (content: string, category = 'services', id = 'f1'): BusinessFact => ({
  id,
  category,
  title: 'About',
  content,
  byPerson: false,
});
const find = (facts: BusinessFact[], inboxTrade: string | null = null) =>
  findTrade({ facts, inboxTrade });

describe('the cases', () => {
  const cases = [...businessCases(), ...holeCases(), ...hostileCases()];
  it.each(cases.map((c) => [c.id, c] as const))('%s', (_id, { facts, inboxTrade, expected }) => {
    const found = findTrade({ facts, inboxTrade });
    expect(found.kind).toBe(expected.kind);
    expect(found.restricted).toEqual(expected.restricted);
  });
});

describe('the lists', () => {
  const lists = Object.entries(trades);

  it.each(lists)('%s: 15 to 60 entries a language, of letters and digits', (_name, { en, es }) => {
    for (const list of [en, es]) {
      expect(list.length).toBeGreaterThanOrEqual(15);
      expect(list.length).toBeLessThanOrEqual(60);
      for (const entry of list) expect(entry).toMatch(/^[\p{L}\p{N} ]+$/u);
    }
  });

  it.each(lists)('%s: no entry twice', (_name, { en, es }) => {
    const entries = [...en, ...es].map(comparable);
    expect(new Set(entries).size).toBe(entries.length);
  });

  it('has no entry in two of the kinds', () => {
    const { urgent, firms, shop } = trades;
    const all = [urgent, firms, shop].flatMap(({ en, es }) => [...en, ...es].map(comparable));
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('a restricted trade', () => {
  it.each([
    ['housing', 'We are a real estate agency.'],
    ['housing', 'Apartments for rent near the park.'],
    ['housing', 'Somos una inmobiliaria.'],
    ['housing', 'Venta de casas y terrenos.'],
    ['employment', 'A staffing agency for kitchens.'],
    ['employment', 'Job placement for drivers.'],
    ['employment', 'Somos una agencia de empleo.'],
    ['employment', 'Selección de personal para empresas.'],
    ['credit', 'Your mortgage broker.'],
    ['credit', 'Personal loans in one day.'],
    ['credit', 'Préstamos para su negocio.'],
    ['credit', 'Casa de empeño.'],
    ['political', 'We run political campaigns.'],
    ['political', 'Voter outreach by letter.'],
    ['political', 'Consultoría para campañas electorales.'],
    ['political', 'Somos un partido político.'],
  ])('%s: %s', (trade, content) => {
    expect(find([fact(content)]).restricted).toEqual([trade]);
  });

  it.each([
    ['housing', 'Luxury apartments downtown'],
    ['housing', 'Assisted living for your parents'],
    ['housing', 'Corporate housing'],
    ['housing', 'We buy homes for cash'],
    ['housing', 'Townhomes for rent'],
    ['housing', 'Servicios inmobiliarios'],
    ['housing', 'Alquiler de pisos'],
    ['housing', 'Renta de departamentos'],
    ['housing', 'Casas a la venta'],
    ['housing', 'Compra y venta de inmuebles'],
    ['employment', 'Employee leasing'],
    ['employment', 'Executive recruitment'],
    ['employment', 'Permanent placement of nurses'],
    ['employment', 'Au pair agency'],
    ['employment', 'Resume writing'],
    ['employment', 'Agencia de contratación'],
    ['employment', 'Reclutamiento de enfermeras'],
    ['employment', 'Dotación de personal'],
    ['employment', 'Trabajo temporal'],
    ['employment', 'Búsqueda de empleo'],
    ['credit', 'Equipment financing'],
    ['credit', 'Buy here pay here'],
    ['credit', 'Bail bondsman'],
    ['credit', 'Hard money for builders'],
    ['credit', 'Credit restoration'],
    ['credit', 'Cooperativa de crédito'],
    ['credit', 'Financiamiento de autos'],
    ['credit', 'Créditos para negocios'],
    ['credit', 'Monte de piedad'],
    ['credit', 'Reparamos su crédito'],
    ['political', 'Political consultants'],
    ['political', 'Political strategy'],
    ['political', 'Voter mobilization'],
    ['political', 'Opposition research'],
    ['political', 'Lobbyists'],
    ['political', 'Asesores políticos'],
    ['political', 'Estrategia electoral'],
    ['political', 'Candidata a la alcaldía'],
    ['political', 'Partidos políticos'],
    ['political', 'Propaganda electoral'],
  ])('%s, by a trade that a reviewer named: %s', (trade, content) => {
    expect(find([fact(content)]).restricted).toEqual([trade]);
  });

  it('is taken on one hit anywhere: any fact, a title, the inbox trade', () => {
    expect(find([fact('We offer loans.', 'faq')]).restricted).toEqual(['credit']);
    expect(find([{ ...fact('Hello.', 'team'), title: 'Real estate' }]).restricted).toEqual([
      'housing',
    ]);
    expect(find([], 'staffing agency').restricted).toEqual(['employment']);
  });

  it('is political only by what the business says it does', () => {
    const content = 'We print signs for political campaigns.';
    expect(find([fact(content, 'faq')]).restricted).toEqual([]);
    expect(find([fact(content)]).restricted).toEqual(['political']);
    expect(find([], 'political consulting').restricted).toEqual(['political']);
  });

  it('comes in the order housing, employment, credit, political', () => {
    const content = 'Political campaigns, loans, a staffing agency and real estate.';
    expect(find([fact(content)]).restricted).toEqual([
      'housing',
      'employment',
      'credit',
      'political',
    ]);
  });

  it.each([
    'We paint your home.',
    'We are hiring.',
    'We print campaign signs.',
    '$0 down on every job.',
    'Easy monthly payments.',
    'Puede pagar en 6 partes.',
    'Financing available.',
    'A new roof for the house you already own.',
    'We work for homeowners.',
    'Licensed and insured. We accept credit cards.',
    'We repair pump housing and gear boxes.',
    'We are always lending a hand.',
    'Limpiamos su casa.',
    'We clean apartments and rental properties.',
    'Tables and chairs for rent.',
    'Join our team and apply today.',
    'See our job openings.',
    'Email campaigns for shops.',
    'Voted best plumber of the city.',
    'We work with your property manager.',
    'Licensed, bonded and insured.',
    'Aceptamos tarjetas de crédito.',
    'Trabajamos con empeño.',
    'Buscamos personal.',
    'Campañas de marketing.',
    'Salón de fiestas en renta.',
    'Contamos con seguros y fianzas.',
  ])('is not in: %s', (content) => {
    expect(find([fact(content)]).restricted).toEqual([]);
  });
});

describe('"Tightened", point 7: only where a business says what it does', () => {
  it.each<[content: string, restricted: string[]]>([
    ['Are you a candidate for implants?', []],
    ['¿Es usted candidato a implantes?', []],
    ['The right candidate for your office.', []],
    ['We find a candidate for vice president roles.', []],
    ['Vote for us!', []],
    ['Vote For Us', []],
    ['Vota Por Nosotros', []],
    ['¡Vota por nosotros!', []],
    ['Vote for Tidewell as best plumber.', []],
    ['Vota por Tidewell, el mejor plomero.', []],
    ['We print campaign signs.', []],
    ['We keep your books: bank records and invoices.', []],
    ['We accept credit cards.', []],
    ['Oswaldo Prieto is a candidate for mayor.', ['political']],
    ['A candidate for the Texas Senate.', ['political']],
    ['Candidate for U.S. Congress.', ['political']],
    ['Oswaldo Prieto for Mayor.', ['political']],
    ['Vote for Oswaldo Prieto on November 3.', ['political']],
    ['Candidato a la gubernatura.', ['political']],
    ['Candidato para el congreso.', ['political']],
    ['Candidata al tratamiento de implantes.', []],
    ['Candidata a senadora.', ['political']],
    ['Vota por Prieto.', ['political']],
    // "team", "family" and "equipo" are words of ours, but not who is voted for.
    ['Vote Team Prieto.', ['political']],
    ['Vote Family Values.', ['political']],
    ['Vota por Equipo Prieto.', ['political']],
    ['Paid for by Friends of Prieto.', ['political']],
    ['We open checking accounts and savings accounts.', ['credit']],
    ['First National Bank of Tampa.', ['credit']],
    ['An insurance agency for families.', ['credit']],
    ['Una agencia de seguros para familias.', ['credit']],
    ['Home inspections in one day.', ['housing']],
    ['Inspección de viviendas.', ['housing']],
    ['We help you find workers.', ['employment']],
    ['Mano de obra temporal.', ['employment']],
  ])('point 7, %j: %j', (content, restricted) => {
    expect(find([fact(content)]).restricted).toEqual(restricted);
  });

  it.each<[trade: string, restricted: string[]]>([
    ['bank', ['credit']],
    ['banco', ['credit']],
    ['insurance', ['credit']],
    ['home inspector', ['housing']],
    ['property manager', ['housing']],
    ['jobs', ['employment']],
    ['política', ['political']],
    ['candidate for mayor', ['political']],
    ['plumber', []],
  ])('point 7, the inbox trade %j: %j', (trade, restricted) => {
    expect(find([], trade).restricted).toEqual(restricted);
  });

  it('point 7, the new words count in no fact but services', () => {
    for (const content of ['Home inspections.', 'Our bank.', 'A candidate for mayor.', 'Temps.']) {
      expect(find([fact(content)]).restricted, content).toHaveLength(1);
      expect(find([fact(content, 'faq')]).restricted, content).toEqual([]);
    }
    for (const word of ['bank', 'rentals', 'jobs', 'political']) {
      expect(find([fact(`Our ${word} is here.`, 'faq')]).restricted, word).toEqual([]);
    }
    expect(find([{ ...fact('Hello.'), title: 'Vote for Prieto' }]).restricted).toEqual([
      'political',
    ]);
  });

  it('point 7, an office at most four words behind, in the same sentence', () => {
    const says = (content: string) => find([fact(content)]).restricted.length > 0;
    expect(says('A candidate for the North Texas State Senate.')).toBe(true);
    expect(says('A candidate for the Big North Texas State Senate.')).toBe(false);
    expect(says('Find a candidate for Implants. Mayor of Tampa.')).toBe(false);
  });

  it('point 7, the hit is the entry found', () => {
    expect(find([fact('Candidate for U.S. Congress. Vota por Prieto.')]).hits).toEqual([
      { list: 'political', word: 'candidate for', factId: 'f1' },
      { list: 'political', word: 'vota por', factId: 'f1' },
    ]);
  });

  it.each<[content: string, isPolitical: boolean]>([
    // The four entries with "al".
    ['Candidato al senado.', true],
    ['Candidata al congreso de Texas.', true],
    ['Candidatos al senado y al congreso.', true],
    ['Candidatas al concejo municipal.', true],
    ['Candidato al implante dental.', false],
    ['Candidatas al tratamiento de senado capilar.', false],
    // An office on which a word leans is none.
    ['Candidate for office cleaning?', false],
    ['Find a candidate for office manager.', false],
    ['Find candidates for office cleaning.', false],
    ['Shoes for people running for office workers.', false],
    ['Flowers for Mayor Park.', false],
    ['Catering for Governor events and weddings.', false],
    ['Candidate for mayor-elect parties.', false],
    ["Tents for Mayor's Day.", false],
    ['Regalos para alcalde mayor.', false],
    ['Candidato a presidente ejecutivo.', false],
    ['A candidate for mayor', true],
    ['Candidate for city council of Tampa', true],
    ['Candidate for judge, fifth district.', true],
    ['Prieto for Mayor and a better Tampa.', true],
    ['Prieto for Mayor!', true],
    ['Prieto for Mayor 2026', true],
    ['Running for Congress in Texas.', true],
    ['Prieto para alcalde de Tampa.', true],
    ['Candidata a gobernadora por Texas.', true],
    // The rest of another office is no word that leans.
    ['He is a candidate for city council member.', true],
    ['He is a candidate for city council member training.', false],
    // A sentence about work holds no candidacy, but it may ask for a vote.
    ['We find candidates for President and CEO roles.', false],
    ['We find candidates for office and warehouse jobs.', false],
    ['Staffing for Congress.', false],
    ['Candidatos para presidente: puesto en Tampa.', false],
    ['Buscamos candidatos a juez, dos vacantes.', false],
    ['We hire. A candidate for mayor.', true],
    ['Vote for Prieto, who brings jobs.', true],
    ['Vota por Prieto y más empleos.', true],
    ['We run political campaigns and hire.', true],
    // Who pays has to be a campaign.
    ['Services paid for by Medicare.', false],
    ['Repairs paid for by State Farm.', false],
    ['Paid for by Prieto', false],
    ['Paid for by Ford for Office Depot', false],
    ['New roles paid for by Friends of Prieto', false],
    ['Paid for by Friends of Prieto', true],
    ['Paid for by Prieto for Mayor', true],
    ['Paid for by Prieto for Sheriff', true],
    ['Paid for by Prieto Campaign', true],
    ['Paid for by Tampa Forward PAC', true],
    ['Paid for by Comité Prieto', true],
    ['Paid for by Amigos de Prieto', true],
    ['Paid for by Medicare. Friends of Prieto eat here.', false],
  ])('who stands for an office (TADAS00), %j: %s', (content, isPolitical) => {
    expect(find([fact(content)]).restricted.includes('political')).toBe(isPolitical);
    expect(find([], content).restricted.includes('political')).toBe(isPolitical);
  });

  it('every word about work takes a candidacy away, every word of a campaign keeps its payer', () => {
    const isPolitical = (content: string) => find([fact(content)]).restricted.includes('political');
    for (const word of [...restricted.work.en, ...restricted.work.es]) {
      expect(isPolitical(`A candidate for mayor, ${word}`), word).toBe(false);
      expect(isPolitical(`Vote for Prieto, ${word}`), word).toBe(true);
    }
    for (const word of [...restricted.payers.en, ...restricted.payers.es]) {
      expect(isPolitical(`Paid for by Prieto, ${word} Tampa`), word).toBe(true);
    }
  });

  it.each(
    Object.entries(restricted).flatMap(([name, list]) =>
      Object.entries(list).map(([part, words]) => [`${name}, ${part}`, words] as const),
    ),
  )('point 7, the list %s: at most 60, no entry twice', (_name, words) => {
    expect(words.length).toBeGreaterThan(0);
    expect(words.length).toBeLessThanOrEqual(60);
    expect(new Set(words.map(comparable)).size).toBe(words.length);
  });

  it('point 7, "candidate for" alone is in no list of trades', () => {
    expect(trades.political.en).not.toContain('candidate for');
  });

  it.each([
    'candidate for ',
    'vote for Aa ',
    'vote for aa ',
    'mayor ',
    'Aa ',
    'candidate for Aa. ',
  ])('4,000 characters of %j take no time', (piece) => {
    const facts = [fact(piece.repeat(4000 / piece.length))];
    const times = [1, 2, 3].map(() => {
      const start = performance.now();
      find(structuredClone(facts), piece);
      return performance.now() - start;
    });
    expect(Math.min(...times)).toBeLessThan(100);
  });
});

describe('the kind', () => {
  it('is what the inbox trade says when it hits exactly one kind', () => {
    const facts = [fact('Bookkeeping and payroll.')];
    expect(find(facts, 'plumber').kind).toBe('urgent');
    // It hits two kinds, so the facts decide.
    expect(find(facts, 'plumber with an online store').kind).toBe('firms');
    expect(find(facts, 'something else').kind).toBe('firms');
  });

  it('is else the list with the most different words in the facts services', () => {
    expect(find([fact('A plumber. Bookkeeping and payroll.')]).kind).toBe('firms');
    expect(find([fact('Plumber, plumber, plumber. Bookkeeping and payroll.')]).kind).toBe('firms');
    expect(find([fact('Bookkeeping and payroll.', 'faq')]).kind).toBe('other');
  });

  it('breaks a tie as urgent, firms, shop', () => {
    expect(find([fact('Online store. Payroll. Plumber.')]).kind).toBe('urgent');
    expect(find([fact('Online store. Payroll.')]).kind).toBe('firms');
    expect(find([fact('Tienda en línea.')]).kind).toBe('shop');
    expect(find([fact('We sing.')]).kind).toBe('other');
  });
});

describe('the hits', () => {
  it('say which word of which list decided, and where it stands', () => {
    const facts = [fact('A plumber.', 'services', 'a'), fact('Loans for all.', 'faq', 'b')];
    expect(find(facts, 'plumbing').hits).toEqual([
      { list: 'credit', word: 'loans', factId: 'b' },
      { list: 'urgent', word: 'plumbing', factId: null },
    ]);
  });

  it('are at most 20, and one of every list that decided is among them', () => {
    const content = [...trades.housing.en, 'loans', 'plumber'].join('. ');
    const { hits } = find([fact(content)]);
    expect(hits).toHaveLength(20);
    expect(hits.map((hit) => hit.list)).toEqual(
      expect.arrayContaining(['housing', 'credit', 'urgent']),
    );
  });
});
