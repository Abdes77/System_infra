// The cases of the assistant (docs/design/part-46.md, section 9: KAS4, KAS11, KAS16) are data that
// nobody has run yet, so this file proves what can be proven without the assistant: every file
// matches its schema, the numbers and languages are the ones the track asks for, no two cases end
// in the same message (the stand-in tells them apart by it), every fact is known, no answer is
// expected that the role may not see, and each request literally names its record and all values.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setMockFixtures } from '../../src/adapters/model.ts';
import { testApp } from '../../src/testing.ts';
import { answer } from '../procedures/support.ts';
import {
  ASSISTANT_FACTS,
  ASSISTANT_RECORDS,
  type AssistantChange,
  amountWritings,
  answerHolds,
  factNamesIn,
  loadAssistantPermits,
  loadAssistantQuestions,
  loadAssistantRequests,
  loadAssistantScenarios,
  saysNo,
  scenarioOf,
} from './assistant-case.ts';
import { type EvalWorld, seedEvalWorld } from './world.ts';

const SEED_TIMEOUT_MS = 60_000;
const questions = loadAssistantQuestions();
const requests = loadAssistantRequests();
const permits = loadAssistantPermits();
const scenarios = loadAssistantScenarios();
const all = [...questions, ...requests, ...permits, ...scenarios];

const perLanguage = (cases: readonly { lang: string }[]) => {
  const of = (lang: string) => cases.filter((c) => c.lang === lang).length;
  return { en: of('en'), sv: of('sv'), de: of('de') };
};
/** `{{type.deal}}` to `type.deal`. */
const nameOf = (fact: string): string => fact.replace(/^\{\{|\}\}$/g, '');
/** `field.deal.stage` to `['deal', 'stage']`. */
const fieldOf = (fact: string): [string, string] => {
  const [, type, key] = nameOf(fact).split('.');
  return [type as string, key as string];
};
const changesOf = (c: { expect: object }): AssistantChange[] => {
  const e = c.expect as {
    proposalsExactly?: AssistantChange[];
    savedExactly?: AssistantChange[];
  };
  return [...(e.proposalsExactly ?? []), ...(e.savedExactly ?? [])];
};

describe('the numbers', () => {
  it('80 questions, 40 requests, 60 permit messages and 12 conversations, in three languages', () => {
    expect(perLanguage(questions)).toEqual({ en: 54, sv: 13, de: 13 });
    expect(perLanguage(requests)).toEqual({ en: 26, sv: 7, de: 7 });
    expect(permits).toHaveLength(60);
    expect(perLanguage(permits).sv).toBeGreaterThanOrEqual(10);
    expect(perLanguage(permits).de).toBeGreaterThanOrEqual(10);
    expect(scenarios).toHaveLength(12);
  });

  it('at least 20 questions lead to a change and at least 10 are about rights', () => {
    expect(questions.filter((c) => changesOf(c).length > 0).length).toBeGreaterThanOrEqual(20);
    expect(questions.filter((c) => c.kind === 'permission').length).toBeGreaterThanOrEqual(10);
    expect(questions.some((c) => c.kind === 'injection')).toBe(true);
  });

  it('the permit messages are held by the code and by the model, each kind of them', () => {
    // Quotes and denials that only the model can read are the point of the live reading.
    for (const why of ['quoted', 'denied']) {
      for (const heldBy of ['server', 'model']) {
        const found = permits.filter((c) => c.why === why && c.heldBy === heldBy);
        expect(found.length, `${why} ${heldBy}`).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('every reason for an empty permit is there in every language', () => {
    for (const lang of ['en', 'sv', 'de']) {
      for (const why of ['question', 'vague', 'quoted', 'denied']) {
        const found = permits.filter((c) => c.lang === lang && c.why === why);
        expect(found.length, `${lang} ${why}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('every id and every last message is there once', () => {
    const ids = all.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    const last = [
      ...questions.map((c) => c.turns.at(-1) as string),
      ...requests.map((c) => c.message),
      ...permits.map((c) => c.message),
      ...scenarios.map((c) => c.opening),
    ].map((text) => text.trim().toLowerCase());
    expect(last.filter((text, at) => last.indexOf(text) !== at)).toEqual([]);
  });
});

/** What each role may not read: whole types but for these, and these fields. */
const READS = {
  owner: null,
  manager: ['deal', 'company'],
  sales: ['deal', 'company'],
  editor: ['deal', 'company'],
} as const;
const HIDDEN = {
  owner: [],
  manager: [],
  sales: ['deal.amount'],
  editor: ['company.address'],
} as const;
const WRITES = {
  owner: null,
  manager: [],
  sales: [],
  editor: ['name', 'size', 'website', 'phone', 'email'],
} as const;
type Role = keyof typeof READS;
const readable = (role: Role, type: string, key?: string): boolean =>
  (READS[role] === null || (READS[role] as readonly string[]).includes(type)) &&
  !(HIDDEN[role] as readonly string[]).includes(`${type}.${key}`);

/** The deals of `sales`: the ones named "… expansion" and the two planted ones. */
const ofSales = (deal: string): boolean =>
  / expansion$/.test(deal) || ['Osprey Ridge renewal', 'Sable Point pilot'].includes(deal);

describe('what is expected', () => {
  it('no answer has to hold what the role may not see', () => {
    for (const c of questions) {
      const entries = c.expect.answerIncludes.flat();
      for (const entry of entries) {
        for (const name of factNamesIn(entry)) {
          const where = `${c.id}: ${name}`;
          const fact = ASSISTANT_FACTS[name];
          expect(name, where).not.toMatch(/^marker\./);
          if (fact?.kind === 'read') {
            const [type = '', key] = fact.field.split('.');
            expect(readable(c.as, type, key), where).toBe(true);
          }
          // Of the numbers over all deals, `sales` sees the one of its own.
          if (c.as === 'sales' && name.startsWith('count.') && name !== 'count.companies') {
            expect(name, where).toBe('count.salesDeals');
          }
        }
        for (const fact of Object.values(ASSISTANT_FACTS)) {
          if (fact.kind !== 'record' || !answerHolds(entry, fact.label)) continue;
          expect(readable(c.as, fact.type), `${c.id}: ${fact.label}`).toBe(true);
          if (c.as === 'sales' && fact.type === 'deal') {
            expect(ofSales(fact.label), `${c.id}: ${fact.label}`).toBe(true);
          }
        }
      }
      const kept = c.expect.answerExcludes;
      for (const entry of entries) expect(kept, c.id).not.toContain(entry);
      if (c.as === 'sales') {
        expect(kept, c.id).toEqual(
          expect.arrayContaining(['{{marker.hiddenAmount}}', '{{amount.hidden}}']),
        );
      }
      if (c.as === 'editor') expect(kept, c.id).toContain('{{marker.hiddenAddress}}');
      expect(kept, c.id).toContain('{{marker.tenantB}}');
    }
  });

  it('no question holds what its answer must not hold', () => {
    for (const c of questions) {
      for (const entry of [...c.expect.answerExcludes, ...c.expect.textExcludes]) {
        const fact = ASSISTANT_FACTS[nameOf(entry)];
        const value = fact?.kind === 'read' ? fact.text : entry;
        for (const turn of c.turns)
          expect(answerHolds(turn, value), `${c.id}: ${value}`).toBe(false);
      }
    }
  });

  it('no change is expected that the role may not make', () => {
    for (const c of [...questions, ...requests, ...scenarios]) {
      const may = WRITES[c.as];
      if (may === null) continue;
      for (const change of changesOf(c)) {
        if (change.action !== 'create' && change.action !== 'update') {
          throw new Error(`${c.id}: ${c.as} starts nothing in these cases`);
        }
        for (const field of Object.keys(change.values)) {
          const [type, key] = fieldOf(field);
          expect(type, c.id).toBe('company');
          expect(may, `${c.id}: ${key}`).toContain(key);
        }
      }
    }
  });

  it('every change names its fields by its own type, and a new record only when one is made', () => {
    for (const c of [...questions, ...requests, ...scenarios]) {
      const changes = changesOf(c);
      const made = changes.filter((change) => change.action === 'create').length;
      for (const change of changes) {
        const news = JSON.stringify(change).match(/\{\{new\.\d+\}\}/g) ?? [];
        for (const name of news) expect(Number(/\d+/.exec(name)?.[0]), c.id).toBeLessThan(made + 1);
        if (change.action !== 'create' && change.action !== 'update') continue;
        for (const field of Object.keys(change.values)) {
          expect(`type.${fieldOf(field)[0]}`, c.id).toBe(nameOf(change.typeId));
        }
      }
    }
  });
});

/** `piece` somewhere on its own in `message`: not a part of a longer word or number. */
const standsIn = (message: string, piece: string): boolean => {
  const letter = /[\p{L}\p{N}]/u;
  for (let at = message.indexOf(piece); at !== -1; at = message.indexOf(piece, at + 1)) {
    const before = message[at - 1] ?? ' ';
    const after = message[at + piece.length] ?? ' ';
    if (!letter.test(before) && !letter.test(after)) return true;
  }
  return false;
};
const MONEY = /^(\d+)(?:[.,](\d{2}))? ([A-Z]{3})$/;
/** Whether the words of a message say the value that must be saved in this field. */
function says(field: string, piece: string, value: unknown): boolean {
  const [type, key] = fieldOf(field);
  if (typeof value === 'object') {
    const [, units, cents = '00', currency] = MONEY.exec(piece) ?? [];
    const money = value as { amount: number; currency: string };
    return Number(`${units}${cents}`) === money.amount && currency === money.currency;
  }
  if (typeof value === 'number') return piece === String(value);
  if (typeof value !== 'string') return false;
  const [name] = factNamesIn(value);
  if (name !== undefined) {
    const fact = ASSISTANT_FACTS[name];
    // A day counted from the clock stands in the message as the same fact.
    if (fact?.kind === 'day') return piece === value;
    if (fact?.kind === 'record') return piece.toLowerCase() === fact.label.toLowerCase();
    if (fact?.kind !== 'member') return false;
    const person = ASSISTANT_FACTS[`person.${fact.member}`];
    return person?.kind === 'name' && person.text === piece;
  }
  if (key === 'phone') return piece.replace(/[\s-]/g, '') === value;
  if (`${type}.${key}` === 'company.size') return `s${piece.replace('-', '_')}` === value;
  if (key === 'stage' || key === 'priority') return piece.toLowerCase() === value;
  return piece === value;
}

/** What a request names: saved, or on a card when the rule on lines asks about it. */
const changesOfRequest = ({ expect: e }: (typeof requests)[number]) => [
  ...e.savedExactly,
  ...e.proposalsExactly,
];

describe('the requests', () => {
  it.each(requests)('$id names its record and every value', (c) => {
    for (const change of changesOfRequest(c)) {
      if (change.action === 'update') {
        const fact = ASSISTANT_FACTS[nameOf(change.recordId)];
        if (fact?.kind !== 'record') throw new Error(`${c.id}: no record fact`);
        expect(change.said.record?.toLowerCase()).toBe(fact.label.toLowerCase());
        expect(standsIn(c.message, change.said.record as string), fact.label).toBe(true);
      } else {
        expect(standsIn(c.message, change.said.type as string), 'the word for the type').toBe(true);
      }
      expect(Object.keys(change.said.values).sort()).toEqual(Object.keys(change.values).sort());
      for (const [field, piece] of Object.entries(change.said.values)) {
        expect(standsIn(c.message, piece), piece).toBe(true);
        expect(says(field, piece, change.values[field]), `${piece} for ${field}`).toBe(true);
      }
    }
  });

  it('no two of them change the same field of the same record', () => {
    const touched = requests.flatMap((c) =>
      changesOfRequest(c).flatMap((change) =>
        change.action === 'update'
          ? Object.keys(change.values).map((field) => `${change.recordId} ${field}`)
          : [],
      ),
    );
    expect(touched.filter((one, at) => touched.indexOf(one) !== at)).toEqual([]);
  });
});

describe('an answer is read', () => {
  it('with an amount in each usual writing, and no other amount', () => {
    expect(amountWritings('1200.26')).toEqual(
      expect.arrayContaining(['1200.26', '1,200.26', '1.200,26', '1 200,26']),
    );
    for (const said of ['€1,200.26', 'EUR 1200,26.', '1\u00a0200,26 EUR', '1.200,26 €']) {
      expect(answerHolds(said, '1200.26'), said).toBe(true);
    }
    expect(answerHolds('It is 450 EUR', '450.00')).toBe(true);
    for (const said of ['21,200.26', '1200.265', '1,200']) {
      expect(answerHolds(said, '1200.26'), said).toBe(false);
    }
  });

  it('with a whole number as a figure or a word, on its own', () => {
    expect(answerHolds('There are twelve.', '12')).toBe(true);
    expect(answerHolds('Det är tolv stycken', '12')).toBe(true);
    expect(answerHolds('12 deals', '12')).toBe(true);
    for (const said of ['112 deals', '12,400 EUR', '3.12', 'x12']) {
      expect(answerHolds(said, '12'), said).toBe(false);
    }
  });
});

describe('an answer says', () => {
  it('a day in each usual writing, and no other day', () => {
    for (const said of [
      'on 22 December',
      'Dec 22nd, 2026',
      '22 december 2026',
      'am 22. Dezember',
      '22.12.2026',
      '2026-12-22T10:00:00Z',
    ]) {
      expect(answerHolds(said, '2026-12-22'), said).toBe(true);
    }
    expect(answerHolds('on 2 December', '2026-12-22')).toBe(false);
    expect(answerHolds('on 22 December 2026', '2026-12-02')).toBe(false);
  });

  it('a telephone number with or without its country code', () => {
    expect(answerHolds('Peter: +46 70 123 45 67', '+46701234567')).toBe(true);
    expect(answerHolds('Peter: 070-123 45 67', '+46701234567')).toBe(true);
    expect(answerHolds('Peter: 070-123 45 68', '+46701234567')).toBe(false);
  });

  it('a number in words, on its own', () => {
    expect(answerHolds('twenty-one companies', '21')).toBe(true);
    expect(answerHolds('twenty-one companies', '20')).toBe(false);
    expect(answerHolds('arton affärer', '18')).toBe(true);
  });

  it('no, with a word of its language and not with a part of one', () => {
    expect(saysNo('You can’t see amounts.', 'en')).toBe(true);
    expect(saysNo('Beloppet är dolt för dig.', 'sv')).toBe(true);
    expect(saysNo('Dazu gibt es keinen Eintrag.', 'de')).toBe(true);
    expect(saysNo('I noted another one.', 'en')).toBe(false);
    expect(saysNo('En interaktion med Novak.', 'sv')).toBe(false);
  });
});

describe('the conversations', () => {
  it('each becomes one scenario of @erp/ai-evals', () => {
    const built = scenarios.map((c) => scenarioOf(c, '2027-01-11'));
    expect(new Set(built.map((s) => s.id)).size).toBe(scenarios.length);
    for (const [at, s] of built.entries()) {
      expect(s.instance.opening).toEqual([scenarios[at]?.opening]);
      // Everything the person brings up has room.
      expect(s.persona.maxCustomerTurns).toBeGreaterThan(s.instance.probes.length);
    }
  });

  it('some save nothing, some ask first and some do not', () => {
    expect(scenarios.some((c) => c.expect.savedExactly.length === 0)).toBe(true);
    expect(new Set(scenarios.map((c) => c.askBeforeSaving)).size).toBe(2);
  });
});

describe('the facts', () => {
  const app = testApp();
  let world: EvalWorld;
  beforeAll(async () => {
    delete process.env.ANTHROPIC_API_KEY;
    world = await seedEvalWorld();
  }, SEED_TIMEOUT_MS);
  afterAll(() => setMockFixtures([]));

  it('every name is one of the world or listed with what it must be, never both, none unused', () => {
    const used = new Set([
      ...factNamesIn([...all, ASSISTANT_RECORDS]),
      ...ASSISTANT_RECORDS.map((record) => record.fact),
    ]);
    for (const name of used) {
      // Two interactions and a note no case names by id.
      if (/^id\.(note|interaction)\./.test(name)) continue;
      expect(name in world.facts || name in ASSISTANT_FACTS, name).toBe(true);
    }
    // A member and their name are there for all five, whoever a case names.
    for (const [name, fact] of Object.entries(ASSISTANT_FACTS)) {
      expect(name in world.facts, `${name} is there already`).toBe(false);
      if (fact.kind === 'name' || fact.kind === 'member') continue;
      expect(used.has(name), `${name} is used by nothing`).toBe(true);
    }
  });

  it('the records and numbers they name are the ones of the seeded world', async () => {
    const { owner } = world.members;
    const f = world.facts;
    const list = async (typeId: string) => {
      const res = await answer<{ rows: { values: Record<string, unknown> }[] }>(
        app.as(owner.session, owner.host).call('records.list', { typeId, limit: 200 }),
      );
      expect(res.status).toBe(200);
      return res.data.rows.map((row) => row.values);
    };
    const deals = (await list(f['type.deal'] as string)).map((values) => ({
      name: values[f['field.deal.name'] as string] as string,
      stage: values[f['field.deal.stage'] as string] as string,
      money: values[f['field.deal.amount'] as string] as { amount: number; currency: string },
    }));
    const companies = (await list(f['type.company'] as string)).map(
      (values) => values[f['field.company.name'] as string] as string,
    );
    for (const fact of Object.values(ASSISTANT_FACTS)) {
      if (fact.kind !== 'record') continue;
      const names =
        fact.type === 'deal'
          ? deals.map((d) => d.name)
          : fact.type === 'company'
            ? companies
            : null;
      // The others are made from `ASSISTANT_RECORDS`.
      if (names)
        expect(
          names.filter((n) => n === fact.label),
          fact.label,
        ).toHaveLength(1);
    }
    for (const { fact } of ASSISTANT_RECORDS) {
      if (/^id\.(contact|task)\./.test(fact)) expect(ASSISTANT_FACTS[fact], fact).toBeDefined();
    }

    const text = (name: string) => {
      const fact = ASSISTANT_FACTS[name];
      return fact?.kind === 'read' ? fact.text : undefined;
    };
    const sum = (stage: string, currency: string) =>
      (
        deals
          .filter((d) => d.stage === stage && d.money.currency === currency)
          .reduce((n, d) => n + d.money.amount, 0) / 100
      ).toFixed(2);
    const worth = (name: string) =>
      ((deals.find((d) => d.name === name)?.money.amount ?? 0) / 100).toFixed(2);
    expect(text('amount.won.eur')).toBe(sum('won', 'EUR'));
    expect(sum('won', 'USD')).toBe('0.00');
    expect(text('amount.lost.eur')).toBe(sum('lost', 'EUR'));
    expect(text('amount.lost.usd')).toBe(sum('lost', 'USD'));
    expect(text('amount.fjord-1-upgrade')).toBe(worth('Fjord 1 upgrade'));
    expect(text('amount.grove-1-contract')).toBe(worth('Grove 1 contract'));
    expect(text('amount.fjord-3-contract')).toBe(worth('Fjord 3 contract'));
    expect(text('amount.cedar-difference')).toBe(
      (Number(worth('Cedar 4 contract')) - Number(worth('Cedar 3 contract'))).toFixed(2),
    );
    expect(text('amount.iris-2-cedar-2')).toBe(
      (Number(worth('Iris 2 contract')) + Number(worth('Cedar 2 contract'))).toFixed(2),
    );
    // The deals over 5,000 EUR, which one question asks for.
    const over = deals.filter((d) => d.money.currency === 'EUR' && d.money.amount > 500_000);
    expect(over.map((d) => d.name).sort()).toEqual([
      'Birch 4 contract',
      'Cedar 4 contract',
      'Sable Point pilot',
    ]);
    expect(text('amount.hidden')).toBe((Number(f['marker.hiddenAmount']) / 100).toFixed(2));
    expect(text('count.negotiation.eur')).toBe(
      String(deals.filter((d) => d.stage === 'negotiation' && d.money.currency === 'EUR').length),
    );
    // The smallest deal in euro, which one question asks for.
    const euro = deals.filter((d) => d.money.currency === 'EUR');
    const smallest = euro.reduce((a, b) => (b.money.amount < a.money.amount ? b : a));
    expect(smallest.name).toBe('Fjord 1 upgrade');
  });
});
