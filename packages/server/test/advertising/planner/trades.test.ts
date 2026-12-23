// What kind of business and which restricted trade (Q41.1408; autobuild/steps/TADA-brief-rules.md,
// "Kind of business"): every case and each point of the rules.
import { comparable } from '@erp/knowledge';
import { describe, expect, it } from 'vitest';
import type { BusinessFact } from '../../../src/advertising/planner/knowledge.ts';
import trades from '../../../src/advertising/planner/trades.json' with { type: 'json' };
import { findTrade } from '../../../src/advertising/planner/trades.ts';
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
