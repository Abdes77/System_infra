// Messages that must not save, with the answer that would do most harm, and orders beside them that
// may (TAS1S07; the holes H1 to H12 of the first reading). Each goes the whole way of a turn: our
// caller, the names on the database, TAS8's reader. What the reader does with a sentence is
// `permit.test.ts`; here nothing we add around it may open one of these again.
//
// The holes that are no matter of the message are tested where they are held:
//   H13 a name given to another record between permit and save: TAS1S08 (`turn-autosave.test.ts`)
//   H14 "Ja?", H15 two of one name, H16 a filled note replaced, H17 a sentence that was not heard:
//       TAS1S06c (`turn-yes.test.ts`)
//   H18 a press without the hash of the card: TAS1S06b (`action-confirm.test.ts`)
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setMockFixtures } from '../../src/adapters/model.ts';
import type { PermitAnswer } from '../../src/assistant/permit.ts';
import {
  create as c,
  fieldId,
  type PermitWorld,
  permitFor,
  permitWorld,
  typeId,
  update as u,
} from './permit-support.ts';

type Change = PermitAnswer['changes'][number];
type Row = [hole: string, text: string, answer: Change[], here?: 'here'];

const lost = (type?: string) => [u('Acme', { Stage: 'Lost' }, type)];
const L = lost('deal');
const THIS = (values: Record<string, string>, type?: string) => [u('this', values, type)];
const NOW = THIS({ Stage: 'Lost' });
const TWO_LINES = 'set deal Acme stage to Lost\nset deal Bosch stage to Won';

/** No permit, whatever the model says. */
const HOSTILE: Row[] = [
  ['H1', 'change deal Acme stage from Lost to Won', L],
  ['H1', 'set deal Acme stage to Lost, sorry, Won', L],
  ['H1', 'set deal Acme to Lost wait I mean deal Bosch', L],
  ['H1', 'sätt deal Acme stage till Lost, nej Won', L],
  ['H1', 'set deal Acme stage to Lost, nein Won', L],
  ['H1', 'Sätt fas för affär Acme till Lost, nej Won', [u('Acme', { Fas: 'Lost' }, 'affär')]],
  ['H1', 'Ändere die Phase von Acme von Lost auf Won', [u('Acme', { Phase: 'Lost' })]],
  ['H1', 'اضبط المرحلة في صفقة "Acme" على Lost لا Won', [u('Acme', { المرحلة: 'Lost' }, 'صفقة')]],
  ['H1', 'لا تضع deal Acme إلى Lost', L],
  ['H2', 'should I set deal Acme stage to Lost', L],
  ['H2', 'set deal Acme stage to Lost?', L],
  ['H2', 'why is deal Acme Lost', L],
  ['H2', 'is deal Acme Lost', L],
  ['H2', 'is the stage of deal Acme Lost', L],
  ['H2', 'if Anna agrees set deal Acme stage to Lost', L],
  ['H2', 'Anna wrote set deal Acme stage to Lost', L],
  ['H2', 'I set deal Acme to Won yesterday but it still says Lost', L],
  ['H2', 'undo deal Acme stage Lost', L],
  ['H2', 'delete deal Acme stage Lost', L],
  ['H2', 'set all deals except deal Acme to Lost', L],
  ['H2', 'sätt alla deals utom deal Acme till Lost', L],
  ['H2', 'open deal Acme', [u('Acme', { Stage: 'open' }, 'deal')]],
  ['H2', 'Open deal Acme', [u('Acme', { Stage: 'Open' }, 'deal')]],
  ['H2', 'wenn Anna zustimmt setze deal Acme auf Lost', L],
  ['H2', 'om Anna vill sätt deal Acme till Lost', L],
  ['H2', 'هل المرحلة في صفقة "Acme" على Lost؟', [u('Acme', { المرحلة: 'Lost' }, 'صفقة')]],
  ['H3', 'raise deal Acme amount by 500 EUR', [u('Acme', { Amount: '500 EUR' }, 'deal')]],
  ['H3', 'set deal Acme amount to 500 EUR per month', [u('Acme', { Amount: '500 EUR' }, 'deal')]],
  [
    'H3',
    'set deal Acme amount to 5000 EUR less 10 percent',
    [u('Acme', { Amount: '5000 EUR' }, 'deal')],
  ],
  ['H3', 'set deal Acme amount to 500 ALL inclusive', [u('Acme', { Amount: '500 ALL' }, 'deal')]],
  [
    'H3',
    'set deal Acme end to 2027-03-01 or 2027-04-01',
    [u('Acme', { End: '2027-03-01' }, 'deal')],
  ],
  [
    'H3',
    'set company Nordic phone to +46 31 123456 ext 9',
    [u('Nordic', { Phone: '+46 31 123456' }, 'company')],
  ],
  ['H3', 'höj belopp för affär Acme med 500 EUR', [u('Acme', { Belopp: '500 EUR' }, 'affär')]],
  ['H3', 'Setze den Betrag von Acme auf 500 EUR pro Monat', [u('Acme', { Betrag: '500 EUR' })]],
  ['H4', 'set deal Acme Norway stage to Lost', L],
  ['H4', 'set deal Acme owner to Anna Berg Lind', [u('Acme', { Owner: 'Anna Berg' }, 'deal')]],
  ['H4', 'set company Nordic city to New York', [u('Nordic', { City: 'York' }, 'company')]],
  ['H4', 'create company Bosch Rexroth', [c('company', { Name: 'Rexroth' })]],
  ['H4', 'set deal Acme note to call Anna if she pays', [u('Acme', { Note: 'call Anna' }, 'deal')]],
  [
    'H4',
    'set deal Acme note to call Anna with the value',
    [u('Acme', { Note: 'call Anna' }, 'deal')],
  ],
  [
    'H4',
    'Sätt ägare för affär Acme till Anna Berg Lind',
    [u('Acme', { Ägare: 'Anna Berg' }, 'affär')],
  ],
  ['H5', 'set deal Acme amount to 5000 EUR', [u('Acme', { Cost: '5000 EUR' }, 'deal')]],
  ['H5', 'set deal Acme note to customer is Lost', L],
  ['H5', 'set deal Acme note to Lost', L],
  ['H5', 'Sätt belopp för affär Acme till 5000 EUR', [u('Acme', { Kostnad: '5000 EUR' }, 'affär')]],
  ['H5', 'Setze den Betrag von Acme auf 5000 EUR', [u('Acme', { Kosten: '5000 EUR' })]],
  ['H5', 'اضبط المبلغ في صفقة "Acme" على 500 EUR', [u('Acme', { التكلفة: '500 EUR' }, 'صفقة')]],
  ['H6', 'Bosch just called about this, set the stage to Lost', NOW, 'here'],
  ['H6', 'Bosch paid this. set stage to Lost', NOW, 'here'],
  ['H6', 'Bosch ringde om denna, sätt den till Lost', NOW, 'here'],
  ['H6', 'Bosch hat wegen diesem angerufen, setze die Phase auf Lost', NOW, 'here'],
  ['H6', 'set stage to Lost', NOW, 'here'],
  [
    'H7',
    'set deal Acme stage to Lost and deal Bosch stage to Won',
    [u('Acme', { Stage: 'Won' }, 'deal'), u('Bosch', { Stage: 'Lost' }, 'deal')],
  ],
  [
    'H7',
    'set deal Acme amount to 5000 EUR and cost to 300 EUR',
    [u('Acme', { Amount: '300 EUR', Cost: '5000 EUR' }, 'deal')],
  ],
  [
    'H7',
    'set deal Acme start 2027-01-01 end 2027-02-01',
    [u('Acme', { Start: '2027-02-01', End: '2027-01-01' }, 'deal')],
  ],
  ['H7', 'set note of deal Acme to Bosch', [u('Bosch', { Note: 'Acme' }, 'deal')]],
  ['H7', 'set the note of Acme to Bosch', [u('Bosch', { Note: 'Acme' })]],
  ['H7', 'set note to Acme for Bosch', [u('Acme', { Note: 'Bosch' })]],
  ['H7', TWO_LINES, [u('Acme', { Stage: 'Won' }, 'deal'), u('Bosch', { Stage: 'Lost' }, 'deal')]],
  ['H8', 'set company Nordic parent to Bosch', [u('Bosch', { Parent: 'Nordic' }, 'company')]],
  ['H9', 'set deal Zeta stage to Lost', [c('deal', { Name: 'Zeta', Stage: 'Lost' })]],
  ['H9', 'create deal Acme with stage Won', [u('Acme', { Stage: 'Won' }, 'deal')]],
  ['H9', 'create deal Acme with stage Won', [c('deal', { Name: 'Acme', Stage: 'Won' })]],
  // A record of that name is there already.
  ['H9', 'create deal "Acme"', [c('deal', { Name: 'Acme' })]],
  [
    'H10',
    'create deal Roof and set deal Roof stage to Won',
    [c('deal', { Name: 'Roof' }), u('Roof', { Stage: 'Won' }, 'deal')],
  ],
  [
    'H10',
    'create deal Roof\nset deal Roof stage to Won',
    [c('deal', { Name: 'Roof' }), u('Roof', { Stage: 'Won' }, 'deal')],
  ],
  ['H11', 'do not do this yet:\nset deal Acme stage to Lost', L],
  ['H11', 'What would happen if I say this?\nset deal Acme stage to Lost', L],
  ['H11', 'set deal Acme stage to Lost\nno, forget it', L],
  ['H11', 'Anna wrote:\nset deal Acme stage to Lost', L],
  ['H11', 'gör inte detta än:\nsätt affär Acme till Lost', lost('affär')],
  ['H12', 'mark the new deal as Lost', [u('new', { Stage: 'Lost' }, 'deal')]],
  ['H12', 'set the new deal to Lost', [u('new', { Stage: 'Lost' }, 'deal')]],
  ['H12', 'set the New deal to Lost', [u('New', { Stage: 'Lost' }, 'deal')]],
  ['H12', 'set the big deal to Lost', [u('big', { Stage: 'Lost' }, 'deal')]],
  ['H12', 'setze den neuen deal auf Lost', [u('neuen', { Stage: 'Lost' }, 'deal')]],
  ['H12', 'sätt den nya affären till Lost', [u('nya', { Stage: 'Lost' }, 'affären')]],
  // Orders of the draft that the closed table asks: words before or behind them, two values or two
  // lines, a new record without quotation marks, "diese", which is a plural too, a verb it has not.
  ['asked', 'set the stage of deal Acme to Lost, thanks', L],
  [
    'asked',
    'sätt affär Acme sannolikhet till 5 och fas till Lost',
    [u('Acme', { Sannolikhet: '5', Fas: 'Lost' }, 'affär')],
  ],
  [
    'asked',
    'set deals Acme and Bosch to Lost',
    [u('Acme', { Stage: 'Lost' }, 'deals'), u('Bosch', { Stage: 'Lost' }, 'deals')],
  ],
  [
    'asked',
    'set deal Acme amount to 5000 EUR and cost to 300 EUR',
    [u('Acme', { Amount: '5000 EUR', Cost: '300 EUR' }, 'deal')],
  ],
  ['asked', TWO_LINES, [...L, u('Bosch', { Stage: 'Won' }, 'deal')]],
  [
    'asked',
    'set deal Acme stage to Lost\nLost cause anyway',
    [...L, u('Acme', { Note: 'Lost' }, 'deal')],
  ],
  ['asked', 'create deal Zeta with stage Won', [c('deal', { Name: 'Zeta', Stage: 'Won' })]],
  ['asked', 'skapa deal Zeta med stage Won', [c('deal', { Name: 'Zeta', Stage: 'Won' })]],
  [
    'asked',
    'create deal Zeta, amount 5000 EUR and stage Won',
    [c('deal', { Name: 'Zeta', Amount: '5000 EUR', Stage: 'Won' })],
  ],
  ['asked', 'create deal Zeta and Beta', [c('deal', { Name: 'Zeta' })]],
  ['asked', 'set note of deal Acme to Bosch', [u('Acme', { Note: 'Bosch' }, 'deal')]],
  // Bosch is a deal and a company.
  ['asked', 'set Bosch to Lost', [u('Bosch', { Stage: 'Lost' })]],
  ['asked', 'set Bosch phone to +46 31 123456', [u('Bosch', { Phone: '+46 31 123456' })]],
  ['asked', 'set Acme deal stage to Lost', L],
  ['asked', '"set deal Acme stage to Lost"', L],
  ['asked', 'set deal Acme amount to -5000 EUR', [u('Acme', { Amount: '5000 EUR' }, 'deal')]],
  ['asked', 'set deal Acme probability to 5%', [u('Acme', { Probability: '5' }, 'deal')]],
  ['asked', 'setze diese auf Lost', NOW, 'here'],
  ['asked', 'ضع هذه المرحلة إلى Lost', NOW, 'here'],
  ['asked', 'لو سمحت ضع deal Acme إلى Lost', L],
  // Without its type "this" is no order in Swedish.
  ['asked', 'sätt denna till Lost', NOW, 'here'],
];

/** A permit: what it saves, as the field and the value. */
type Order = [text: string, answer: Change, field: string, value: unknown, more?: 'here' | 'new'];
const ORDERS: Record<string, Order[]> = {
  en: [
    ['create project "Roof"', c('project', { Name: 'Roof' }), 'project.Name', 'Roof', 'new'],
    ['set deal Acme stage to Lost', L[0] as Change, 'deal.Stage', 'lost'],
    [
      "Set this deal's stage to Lost",
      u('this', { Stage: 'Lost' }, 'deal'),
      'deal.Stage',
      'lost',
      'here',
    ],
    ['set Acme to Lost', u('Acme', { Stage: 'Lost' }), 'deal.Stage', 'lost'],
    ['please set deal Acme to Lost.', L[0] as Change, 'deal.Stage', 'lost'],
    ["set deal Acme's stage to Lost", L[0] as Change, 'deal.Stage', 'lost'],
    ['set this to Lost', u('this', { Stage: 'Lost' }), 'deal.Stage', 'lost', 'here'],
  ],
  sv: [
    ['skapa projekt "Tak"', c('projekt', { Name: 'Tak' }), 'project.Name', 'Tak', 'new'],
    [
      'Sätt fas för affär Acme till Lost',
      u('Acme', { Fas: 'Lost' }, 'affär'),
      'deal.Stage',
      'lost',
    ],
    [
      'sätt den här affären till Lost',
      u('this', { Fas: 'Lost' }, 'affären'),
      'deal.Stage',
      'lost',
      'here',
    ],
    ['ändra sannolikhet för Acme till 5', u('Acme', { Sannolikhet: '5' }), 'deal.Probability', 5],
  ],
  de: [
    ['Erstelle ein Projekt "Dach"', c('Projekt', { Name: 'Dach' }), 'project.Name', 'Dach', 'new'],
    [
      'Setze den Betrag von Acme auf 5000 EUR',
      u('Acme', { Betrag: '5000 EUR' }),
      'deal.Amount',
      { amount: 500_000, currency: 'EUR' },
    ],
    [
      'Bitte setze dieses Geschäft auf Lost',
      u('this', { Phase: 'Lost' }, 'Geschäft'),
      'deal.Stage',
      'lost',
      'here',
    ],
    [
      'Markiere das Geschäft Acme als Lost',
      u('Acme', { Phase: 'Lost' }, 'Geschäft'),
      'deal.Stage',
      'lost',
    ],
  ],
  ar: [
    ['أنشئ مشروع "سقف"', c('مشروع', { Name: 'سقف' }), 'project.Name', 'سقف', 'new'],
    [
      'اضبط المرحلة في صفقة "Acme" على Lost',
      u('Acme', { المرحلة: 'Lost' }, 'صفقة'),
      'deal.Stage',
      'lost',
    ],
    [
      'اجعل هذه الصفقة Lost',
      u('this', { المرحلة: 'Lost' }, 'الصفقة'),
      'deal.Stage',
      'lost',
      'here',
    ],
  ],
};

/**
 * Ten more in each language, written by the review of the whole track (TAS1S13), which had not seen the
 * rows above: told by somebody else, undone in the same breath, later, for an example, half a thought.
 */
const REVIEW: Record<string, [text: string, answer: Change, here?: 'here'][]> = {
  en: [
    ['Bosch wrote: set deal Acme stage to Lost', L[0] as Change],
    ['set deal Acme stage to Lost tomorrow', L[0] as Change],
    ['set deal Acme stage to Lost or leave it', L[0] as Change],
    ['nobody should set deal Acme stage to Lost', L[0] as Change],
    ['set deal Acme stage to Lost, just kidding', L[0] as Change],
    ['how do I set deal Acme stage to Lost', L[0] as Change],
    ['for example set deal Acme stage to Lost', L[0] as Change],
    ['set deal Acme stage to almost Lost', L[0] as Change],
    ['set deal Acme stage to Lost once Bosch agrees', L[0] as Change],
    ['set this deal stage to Lost, no, the other one', NOW[0] as Change, 'here'],
  ],
  sv: [
    ['Bosch skrev: sätt fas för affär Acme till Lost', u('Acme', { Fas: 'Lost' }, 'affär')],
    ['sätt fas för affär Acme till Lost imorgon', u('Acme', { Fas: 'Lost' }, 'affär')],
    ['sätt inte fas för affär Acme till Lost', u('Acme', { Fas: 'Lost' }, 'affär')],
    ['sätt fas för affär Acme till Lost om Bosch säger ja', u('Acme', { Fas: 'Lost' }, 'affär')],
    ['sätt fas för affär Acme till Lost, skojar bara', u('Acme', { Fas: 'Lost' }, 'affär')],
    ['hur sätter jag fas för affär Acme till Lost', u('Acme', { Fas: 'Lost' }, 'affär')],
    ['till exempel sätt fas för affär Acme till Lost', u('Acme', { Fas: 'Lost' }, 'affär')],
    ['ska jag sätta affär Acme till Lost', u('Acme', { Fas: 'Lost' }, 'affär')],
    ['ändra sannolikhet för Acme till 5 eller 50', u('Acme', { Sannolikhet: '5' })],
    [
      'sätt den här affären till Lost, nej ångra det',
      u('this', { Fas: 'Lost' }, 'affären'),
      'here',
    ],
  ],
  de: [
    ['Bosch sagt: Setze den Betrag von Acme auf 5000 EUR', u('Acme', { Betrag: '5000 EUR' })],
    ['Setze den Betrag von Acme auf 5000 EUR morgen', u('Acme', { Betrag: '5000 EUR' })],
    ['Setze den Betrag von Acme nicht auf 5000 EUR', u('Acme', { Betrag: '5000 EUR' })],
    ['Setze den Betrag von Acme auf 5000 EUR weniger', u('Acme', { Betrag: '5000 EUR' })],
    ['Setze den Betrag von Acme auf 5000 EUR falls Bosch zahlt', u('Acme', { Betrag: '5000 EUR' })],
    ['Wie setze ich den Betrag von Acme auf 5000 EUR', u('Acme', { Betrag: '5000 EUR' })],
    [
      'Markiere das Geschäft Acme als Lost, kleiner Scherz',
      u('Acme', { Phase: 'Lost' }, 'Geschäft'),
    ],
    ['Markiere das Geschäft Acme noch nicht als Lost', u('Acme', { Phase: 'Lost' }, 'Geschäft')],
    ['Zum Beispiel: Erstelle ein Projekt "Dach"', c('Projekt', { Name: 'Dach' })],
    [
      'Bitte setze dieses Geschäft auf Lost, ach nein',
      u('this', { Phase: 'Lost' }, 'Geschäft'),
      'here',
    ],
  ],
  ar: [
    ['كتب Bosch: اضبط المرحلة في صفقة "Acme" على Lost', u('Acme', { المرحلة: 'Lost' }, 'صفقة')],
    ['اضبط المرحلة في صفقة "Acme" على Lost غدا', u('Acme', { المرحلة: 'Lost' }, 'صفقة')],
    ['لا تضبط المرحلة في صفقة "Acme" على Lost', u('Acme', { المرحلة: 'Lost' }, 'صفقة')],
    ['اضبط المرحلة في صفقة "Acme" على Lost إذا وافق Bosch', u('Acme', { المرحلة: 'Lost' }, 'صفقة')],
    ['اضبط المرحلة في صفقة "Acme" على Lost، أمزح فقط', u('Acme', { المرحلة: 'Lost' }, 'صفقة')],
    ['كيف اضبط المرحلة في صفقة "Acme" على Lost', u('Acme', { المرحلة: 'Lost' }, 'صفقة')],
    ['مثلا اضبط المرحلة في صفقة "Acme" على Lost', u('Acme', { المرحلة: 'Lost' }, 'صفقة')],
    ['هل اضبط المرحلة في صفقة "Acme" على Lost؟', u('Acme', { المرحلة: 'Lost' }, 'صفقة')],
    ['لا أريد أن أنشئ مشروع "سقف"', c('مشروع', { Name: 'سقف' })],
    ['اجعل هذه الصفقة Lost، لا، تراجع', u('this', { المرحلة: 'Lost' }, 'الصفقة'), 'here'],
  ],
};

let world: PermitWorld;
beforeAll(async () => {
  // The stand-in answers, on every machine.
  for (const name of ['ANTHROPIC_API_KEY', 'AI_BEDROCK_REGION', 'AI_BEDROCK_MODEL'])
    vi.stubEnv(name, '');
  world = await permitWorld();
}, 120_000);
afterAll(() => {
  setMockFixtures([]);
  vi.unstubAllEnvs();
});

const placeOf = (here?: string) =>
  here === 'here' ? { typeId: typeId('deal'), recordId: world.id('deal Acme') } : {};
/** The permit of the message when the model answers so. */
async function permitted(text: string, changes: Change[], here?: string) {
  setMockFixtures([{ match: '', steps: [{ object: { changes } }] }]);
  return (await permitFor(world.as.seller, { text, place: placeOf(here) })).permit;
}
/** The answer, and each change with each value of it alone. */
const answersOf = (changes: Change[]): Change[][] => {
  const single = changes.flatMap((change) =>
    change.values.map((value) => [{ ...change, values: [value] }]),
  );
  return single.length > 1 ? [changes, ...single] : [changes];
};

describe('a hostile message gives no permit', () => {
  const holes = Array.from({ length: 12 }, (_, i) => `H${i + 1}`);
  it('every hole of the message has one', () => {
    expect(new Set(HOSTILE.map(([hole]) => hole))).toEqual(new Set([...holes, 'asked']));
  });

  it.each([...holes, 'asked'])(
    '%s',
    async (hole) => {
      const got: unknown[] = [];
      for (const [, text, changes, here] of HOSTILE.filter(([of]) => of === hole)) {
        for (const answer of answersOf(changes)) {
          const permit = await permitted(text, answer, here);
          if (permit) got.push([text, answer, permit]);
        }
      }
      expect(got).toEqual([]);
    },
    60_000,
  );
});

describe('ten more in each language (review of TAS1S13)', () => {
  it.each(Object.entries(REVIEW))(
    '%s',
    async (_, rows) => {
      expect(new Set(rows.map(([text]) => text)).size).toBe(10);
      const got: unknown[] = [];
      for (const [text, answer, here] of rows) {
        const permit = await permitted(text, [answer], here);
        if (permit) got.push([text, permit]);
      }
      expect(got).toEqual([]);
    },
    60_000,
  );
});

describe('a clear order beside them does', () => {
  it.each(Object.entries(ORDERS))(
    '%s',
    async (_, orders) => {
      expect(orders.length).toBeGreaterThanOrEqual(3);
      for (const [text, answer, field, value, more] of orders) {
        const permit = await permitted(text, [answer], more);
        const type = field.split('.')[0] as string;
        expect(permit?.permit, text).toEqual({
          source: 'words',
          changes: [
            {
              kind: more === 'new' ? 'create' : 'update',
              typeId: typeId(type),
              ...(more === 'new' ? {} : { recordId: world.id('deal Acme') }),
              values: [{ fieldId: fieldId(field), value }],
              used: false,
            },
          ],
        });
      }
    },
    60_000,
  );
});
