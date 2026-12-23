// Registers the tests of `legalFormOf`: every ending of the lists by loop, a table of names per
// country, Norway's register and Sweden's numbers. `form.test.ts` (happy-dom) and
// `form.node.test.ts` (node) both call it. Every name is made up; the numbers too: their check digit is
// calculated, and the personal ones stand on days that no calendar has.
import { beforeEach, describe, expect, it } from 'vitest';
import lists from '../src/data/legal-forms.json' with { type: 'json' };
import { legalFormOf } from '../src/form.ts';
import { foldText } from '../src/internal/words.ts';
import type { LegalForm, LegalFormFacts } from '../src/types.ts';

type Country = keyof typeof lists;
const COUNTRIES = Object.keys(lists) as Country[];

const form = (country: string, name: string, more: Partial<LegalFormFacts> = {}) =>
  legalFormOf({ name, country, registerForm: null, numbers: [], ...more });
const swedish = (name: string, ...numbers: string[]) => form('SE', name, { numbers });

const split = (list: string) => list.split('|').filter((ending) => ending !== '');
/** The endings of one country: the form each says, and whether it also counts at the start. */
const endingsOf = (country: Country): { ending: string; says: LegalForm; start: boolean }[] => {
  const { legalPerson, legalPersonAtEnd, soleTrader, soleTraderAtEnd } = lists[country];
  return [
    ...split(legalPerson).map((ending) => ({ ending, says: 'legal_person', start: true }) as const),
    ...split(legalPersonAtEnd).map(
      (ending) => ({ ending, says: 'legal_person', start: false }) as const,
    ),
    ...split(soleTrader).map((ending) => ({ ending, says: 'sole_trader', start: true }) as const),
    ...split(soleTraderAtEnd).map(
      (ending) => ({ ending, says: 'sole_trader', start: false }) as const,
    ),
  ];
};

/** Nine digits and their check digit: by trying, so not by the code under test. */
function withCheck(nine: string): string {
  const twice = (digit: string) => [0, 2, 4, 6, 8, 1, 3, 5, 7, 9][Number(digit)] as number;
  const sum = [...nine].reduce((all, d, i) => all + (i % 2 === 0 ? twice(d) : Number(d)), 0);
  return `${nine}${(10 - (sum % 10)) % 10}`;
}
const dashed = (ten: string) => `${ten.slice(0, 6)}-${ten.slice(6)}`;
const FIRM = withCheck('559999123');
/** The 30th of February. */
const PERSON = withCheck('700230123');
const wrong = (ten: string) => `${ten.slice(0, 9)}${(Number(ten[9]) + 1) % 10}`;

/** Names separated by `|`, per country and answer. */
const NAMES: Record<Country, Record<LegalForm, string>> = {
  SE: {
    legal_person:
      'Exempel Bygg AB|AB Exempel Bygg|Exempel Aktiebolag|Exempel Holding AB (publ)|Exempel & Son HB|Exempel Ek. för.|Handelsbolaget Exempel|Exempel, KB|Brf Exemplet|EXEMPEL AB.|Stiftelsen Exempel',
    sole_trader: 'Exempel Städ Enskild firma|Enskild firma Kim Exempel',
    unknown:
      'Exempel Bygg|Exempel AB Bygg|Exempelab|ABexempel|Exempel.ab|Exempel-AB|A.B. Exempel|HB Exempel Hår|Exempel Oy|Exempel AS|Exempel Ltd|Enskild firma Exempel AB|Exempel & Co|Exempel AB i konkurs|AB Exempel under bildning|Exempel Stiftelse (under bildande)|Kim Exempel Enskild firma AB|AB||...',
  },
  FI: {
    legal_person:
      'Esimerkki Oy|Oy Esimerkki Ab|Exempel Ab|Esimerkki Oyj|Asunto Oy Esimerkki|As. Oy Esimerkki|Osuuskunta Esimerkki|Esimerkki ry|Esimerkki r.y.|Esimerkin Säätiö|Kiinteistö Oy Esimerkki|(Esimerkki Oy)',
    sole_trader: 'Tmi Esimerkki|T:mi Esimerkki|Esimerkki Toiminimi|Parturi Esimerkki, tmi',
    unknown:
      'Esimerkki|Esimerkki Oy Helsinki|Esimerkkioy|Esimerkki.oy|Esimerkki AS|Esimerkki Ky|Avoin yhtiö Esimerkki|Tmi Esimerkki Oy|Esimerkki HB|Ry Esimerkki|Oy Esimerkki, perustettava|Perustettava Esimerkki Oy|Ab Exempel under bildning|Kim Esimerkki Tmi Oy|Oy',
  },
  NO: {
    legal_person:
      'Eksempel AS|Eksempel A/S|Eksempel A.S.|Eksempel ASA|Eksempel SA|Nordic Trading AS|Stiftelsen Eksempel|Eksempel Aksjeselskap|EKSEMPEL as|Eksempel A / S',
    sole_trader: 'Eksempel ENK|Enkeltpersonforetak Eksempel|Eksempel Enkeltpersonforetak',
    unknown:
      'Eksempel|Hotell Ås|Tre-As|eksempel.as|AS Eksempel|Eksempel AS avd Oslo|Eksempelas|Eksempel ANS|Eksempel DA|Eksempel NUF|Eksempel AB|ENK Eksempel AS|Asa Eksempel|Eksempel AS under stiftelse|Eksempel AS (under stiftelse)|Eksempel under stifting AS|Kim Eksempel ENK AS|Kim Eksempel, BA|AS',
  },
  FR: {
    legal_person:
      "SARL Exemple|Exemple SARL|S.A.R.L. Exemple|Exemple S.a.r.l|S.à.r.l Exemple|SAS Exemple|Exemple SASU|Exemple SA|Exemple S.A.|SCI L'Exemple|Société Anonyme Exemple|Exemple EURL|Exemple SNC",
    sole_trader:
      'Exemple EI|Exemple E.I.|Exemple Auto-Entrepreneur|Micro-entreprise Exemple|Entreprise individuelle Exemple',
    unknown:
      'Boulangerie Exemple|Exemple SARL Lyon|Exemplesarl|Sa Majesté Exemple|EI Exemple|Earl Grey Exemple|Exemple Ltd|Exemple AB|Auto-entrepreneur Exemple SARL|Association Exemple|Exemple.sas|Exemple & Fils|SARL Exemple en formation|SAS Exemple, société en cours de formation|SARL Exemple (en cours d’immatriculation)|Kim Exemple Auto-entrepreneur SARL|SAS',
  },
  IE: {
    legal_person:
      'Example Ltd|Example Ltd.|Example Limited|Example PLC|Example p.l.c.|Example DAC|Example CLG|Example Teoranta|Example Unlimited Company|The Example (Ireland) Ltd',
    sole_trader: 'Example Sole Trader|Pat Example (sole trader)',
    unknown:
      'Example Plumbing|Example Ltd Dublin|Limited Edition Example|Exampleltd|Example LLP|Example & Partners|Example Limited Partnership|Example Inc|Example AB|Example T/A Works|Example Ltd T/A Works|Kim Example trading as Works Ltd|Sole Trader Example Ltd|Teo Example|Ltd',
  },
  GB: {
    legal_person:
      'Example Ltd|Example Ltd.|Example (UK) Limited|Example PLC|Example LLP|Example L.L.P.|Example Community Interest Company|Example CIC|Enghraifft Cyf|Example and Partners LLP',
    sole_trader: 'Example Sole Trader|Kim Example, sole trader',
    unknown:
      'Example Plumbing|Example Ltd London|Limited Edition Example|Exampleltd|Example-Ltd|Example & Partners|Example and Co|Example & Co.|Example Partnership|Example LP|Example Limited Partnership|Partneriaeth Cyfyngedig|Enghraifft Partneriaeth Cyfyngedig|Example Inc|Example T/A Works|Kim Example t/a Works Ltd|Example Trading As Works Ltd|Sole Trader Example Ltd|Example Ltd LP|Kim Example T / A Works Ltd|Kim Example (t /a Works Ltd)|Kim Example T/As Works Ltd|Kim Example, sole trader, Works Ltd',
  },
  US: {
    legal_person:
      'Example Inc|Example, Inc.|Example Corp.|Example Corporation|Example LLC|Example L.L.C.|Example Incorporated|Example Co., Ltd.|Example PLLC|Example Limited',
    sole_trader: 'Example Sole Proprietor|Example Sole Proprietorship',
    unknown:
      'Example Diner|Example Inc Boston|Inc Example|Exampleinc|example.inc|Example & Co|Example Co|Example LLP|Example LP|Example SARL|Example AB|Example LLC DBA Works|Example d/b/a Works LLC|Example doing business as Works Inc|Sole Proprietor Example LLC',
  },
  CA: {
    legal_person:
      '1234-5678 Québec Inc.|Exemple Ltée|Exemple Ltée.|Example Ltd.|Example Limited|Example Corp|Exemple Limitée|Exemple Incorporée|Example ULC|Exemple Société par actions',
    sole_trader:
      'Example Sole Proprietorship|Exemple Entreprise individuelle|Exemple, travailleur autonome',
    unknown:
      'Example Bakery|Example Inc Toronto|Exampleinc|Example LLC|Example LLP|Exemple SENC|Exemple s.e.n.c.r.l.|Exemple Société en nom collectif à responsabilité limitée|Example AB|Example o/a Works Inc.|Example operating as Works Ltd|Example T/A Works Inc|Entreprise individuelle Exemple Inc.|Corporation Example|Inc.',
  },
};

export function registerFormTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe.each(COUNTRIES)('the endings of %s', (country) => {
    const endings = endingsOf(country);

    it('are written folded, each once', () => {
      const all = endings.map(({ ending }) => ending);
      expect(all.length).toBeGreaterThanOrEqual(8);
      expect(new Set(all).size).toBe(all.length);
      for (const ending of all) expect(foldText(ending)).toBe(ending);
    });

    it('count at the end, and at the start where their list says so', () => {
      for (const { ending, says, start } of endings) {
        expect(form(country, `Qwerty ${ending}`), ending).toBe(says);
        expect(form(country, `Qwerty, ${ending.toUpperCase()}.`), ending).toBe(says);
        expect(form(country, `${ending} Qwerty`), ending).toBe(start ? says : 'unknown');
      }
    });

    it('do not count in the middle, glued to a word or alone', () => {
      for (const { ending } of endings) {
        const glued = ending.replaceAll(' ', '');
        for (const name of [`Qwerty ${ending} Nord`, `Qwerty${glued}`, `${glued}qwerty`, glued]) {
          expect(form(country, name), name).toBe('unknown');
        }
      }
    });

    it('of another country do not count', () => {
      const own = new Set(endings.map(({ ending }) => ending));
      const others = COUNTRIES.flatMap(endingsOf).filter(
        ({ ending }) => !own.has(ending) && !ending.includes(' '),
      );
      expect(others.length).toBeGreaterThan(20);
      for (const { ending } of others) {
        expect(form(country, `Qwerty ${ending}`), ending).toBe('unknown');
        expect(form(country, `${ending} Qwerty`), ending).toBe('unknown');
      }
    });

    it('give a vote to nobody behind a word for a trade name', () => {
      for (const phrase of split(lists[country].nobody)) {
        expect(foldText(phrase)).toBe(phrase);
        for (const { ending } of endings) {
          expect(form(country, `Kim ${phrase} Qwerty ${ending}`), phrase).toBe('unknown');
        }
      }
    });
  });

  describe.each(COUNTRIES)('names in %s', (country) => {
    const cases = Object.entries(NAMES[country]).flatMap(([says, names]) =>
      names.split('|').map((name) => [name, says] as const),
    );

    it.each(cases)('%j: %s', (name, says) => {
      expect(form(country, name)).toBe(says);
    });

    it('are 15 or more', () => {
      expect(cases.length).toBeGreaterThanOrEqual(15);
    });
  });

  it.each(['DE', 'se', '', 'constructor', '__proto__'])('knows no form in %j', (country) => {
    const facts = { registerForm: 'AS', numbers: [FIRM] };
    expect(form(country, 'Exempel AB', facts)).toBe('unknown');
  });

  it('reads other spellings of the same letters', () => {
    expect(form('SE', 'Exempel ＡＢ')).toBe('legal_person');
    expect(form('SE', '  Exempel\u00a0AB \n')).toBe('legal_person');
    expect(form('CA', 'Exemple Lte\u0301e')).toBe('legal_person');
    expect(form('NO', 'Hotell A\u030as')).toBe('unknown');
  });

  describe("Norway's register", () => {
    const inNorway = (registerForm: string, name = 'Eksempel') =>
      form('NO', name, { registerForm });

    it.each(['AS', 'ASA', 'SA', 'STI', 'BA'])('%s is a legal person', (code) => {
      expect(inNorway(code)).toBe('legal_person');
      expect(inNorway(code, 'Eksempel AS')).toBe('legal_person');
      expect(inNorway(code, 'Eksempel ENK')).toBe('unknown');
    });

    it('ENK is a sole trader, and contradicts the name of a legal person', () => {
      expect(inNorway('ENK')).toBe('sole_trader');
      expect(inNorway('ENK', 'Eksempel ENK')).toBe('sole_trader');
      expect(inNorway('ENK', 'Eksempel AS')).toBe('unknown');
    });

    it.each(['ANS', 'DA', 'NUF', 'KS', 'FLI', '', 'toString'])('%j says nothing', (code) => {
      expect(inNorway(code)).toBe('unknown');
      expect(inNorway(code, 'Eksempel AS')).toBe('legal_person');
    });

    it.each(COUNTRIES.filter((country) => country !== 'NO'))('is not read in %s', (country) => {
      expect(form(country, 'Qwerty', { registerForm: 'AS' })).toBe('unknown');
      expect(form(country, 'Qwerty', { registerForm: 'ENK' })).toBe('unknown');
    });
  });

  describe("Sweden's numbers", () => {
    const spellings = (ten: string, century: string) => [
      ten,
      dashed(ten),
      dashed(ten).replace('-', '\u2011'),
      dashed(ten).replace('-', ' '),
      ` ${dashed(ten)} `,
      `${century}${ten}`,
      `${century}${dashed(ten)}`,
      `SE${ten}01`,
      `se ${dashed(ten)}-01`,
    ];

    it('says a legal person by the third digit, in every spelling', () => {
      for (const third of '23456789') {
        const ten = withCheck(`55${third}999123`);
        for (const number of spellings(ten, '16')) {
          expect(swedish('Exempel', number), number).toBe('legal_person');
        }
      }
    });

    it('says a legal person by the first digit only for groups that hold nobody else', () => {
      for (const [says, groups] of Object.entries({
        // 6: simple partnerships, which are their partners. 0: a telephone number.
        unknown: '01346',
        legal_person: '25789',
      })) {
        for (const first of groups) {
          const ten = withCheck(`${first}59999123`);
          for (const number of spellings(ten, '16')) {
            expect(swedish('Exempel', number), number).toBe(says);
            expect(swedish('Exempel AB', number), number).toBe('legal_person');
          }
        }
      }
    });

    it('says a sole trader by a personal number, in every spelling', () => {
      for (const ten of [PERSON, withCheck('701232123')]) {
        for (const number of ['18', '19', '20'].flatMap((century) => spellings(ten, century))) {
          expect(swedish('Exempel', number), number).toBe('sole_trader');
        }
      }
    });

    it('takes no number whose check digit is wrong', () => {
      for (const ten of [FIRM, PERSON]) {
        for (let last = 0; last < 10; last++) {
          const number = `${ten.slice(0, 9)}${last}`;
          if (number === ten) continue;
          for (const spelled of spellings(number, '16')) {
            expect(swedish('Exempel', spelled)).toBe('unknown');
            expect(swedish('Exempel AB', spelled)).toBe('legal_person');
          }
        }
      }
    });

    it.each([
      '',
      FIRM.slice(0, 9),
      `${FIRM}0`,
      `17${FIRM}`,
      `SE${FIRM}`,
      `SE${FIRM}02`,
      `FI${FIRM}01`,
      `${FIRM.slice(0, 3)}-${FIRM.slice(3)}`,
      `${FIRM.slice(0, 3)} ${FIRM.slice(3, 6)} ${FIRM.slice(6, 8)} ${FIRM.slice(8)}`,
      `${FIRM} ${FIRM}`,
      'number',
    ])('reads no number in %j', (number) => {
      expect(swedish('Exempel', number)).toBe('unknown');
    });

    it('gives unknown when signs contradict each other', () => {
      expect(swedish('Exempel AB', PERSON)).toBe('unknown');
      expect(swedish('Exempel Enskild firma', FIRM)).toBe('unknown');
      expect(swedish('Exempel', FIRM, PERSON)).toBe('unknown');
      expect(swedish('Kim Exempel Enskild firma AB', FIRM)).toBe('unknown');
      expect(swedish('Exempel AB', FIRM, wrong(PERSON))).toBe('legal_person');
      expect(swedish('Exempel Enskild firma', PERSON, PERSON)).toBe('sole_trader');
    });

    it.each(COUNTRIES.filter((country) => country !== 'SE'))('are not read in %s', (country) => {
      for (const number of [FIRM, PERSON, `SE${FIRM}01`]) {
        expect(form(country, 'Qwerty', { numbers: [number] })).toBe('unknown');
      }
    });

    it('gives nothing but one of the three forms, whatever it is given', () => {
      const texts = [
        PERSON,
        dashed(PERSON),
        `19${PERSON}`,
        `SE${PERSON}01`,
        wrong(PERSON),
        '\ud800',
      ];
      for (const text of texts) {
        for (const country of [...COUNTRIES, 'DE', text]) {
          const answer = form(country, text, { registerForm: text, numbers: [text, text] });
          expect(['legal_person', 'sole_trader', 'unknown']).toContain(answer);
        }
      }
    });
  });
}
