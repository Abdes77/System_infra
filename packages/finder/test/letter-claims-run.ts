// Registers the tests of `claimProblems`: the good letters, changes of each, and short texts
// against one fact. `letter-claims.test.ts` (happy-dom) and `letter-claims.node.test.ts` (node)
// both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { LANGUAGES } from '../src/internal/languages.ts';
import { claimProblems } from '../src/internal/letter-claims.ts';
import type { FinderLanguage, LetterContext, LetterDraft, LetterProblem } from '../src/types.ts';
import { GOOD_LETTERS } from './letters-good.ts';

/** What a problem is called in the tables; the empty text: none. */
const NAMES: Record<string, LetterProblem> = {
  P: 'price',
  C: 'claim_without_fact',
  L: 'language',
};
const problems = (short: string) => [...short].map((letter) => NAMES[letter]);

type Change = [added: string, expected: string, change?: Partial<LetterDraft>];
const SPARE = { usedFacts: ['team', 'price', 'promise', 'spare'] };

/** A sentence that is added to the good letter of its language, and what it must give. */
const CHANGES: Record<FinderLanguage, Change[]> = {
  sv: [
    ['Vi har 1.200 kunder, och ettusen tvåhundra är många.', ''],
    ['Vi har 200 kunder.', 'C'],
    ['Vi började med 1. 200 kunder kom sedan.', 'C'],
    ['Det blir 450 euro.', 'P'],
    ['Det blir fyrahundrafemtio kronor eller SEK 450.', ''],
    ['Ert bröd kostar 95 kr.', 'P', { usedQuote: GOOD_LETTERS.sv.ctx.quote }],
    ['Ni har bakat i 35 år.', '', { usedQuote: GOOD_LETTERS.sv.ctx.quote }],
    ['Ni har bakat i 35 år.', 'C'],
    ['Ni har bakat i 35 år.', 'C', { usedQuote: 'Vi har bakat bröd i 35 år' }],
    ['Vi är bäst och certifierade.', 'C'],
    ['Vi är bäst och certifierade.', '', SPARE],
    ['Första besöket är gratis.', 'PC'],
    ['Vi är marknadsledande.', 'C', SPARE],
    ['Först och främst, i första hand. Bästa hälsningar', ''],
  ],
  fi: [
    ['Meillä on 1.200 asiakasta eli tuhat kaksisataa.', ''],
    ['Meillä on 200 asiakasta.', 'C'],
    ['Aloitimme 1. 200 asiakasta tuli sitten.', 'C'],
    ['Hinta on 45 kr.', 'P'],
    ['Hinta on neljäkymmentäviisi euroa eli 45 EUR.', ''],
    ['Leipänne maksaa 9 €.', 'P', { usedQuote: GOOD_LETTERS.fi.ctx.quote }],
    ['Olette leiponeet 35 vuotta.', '', { usedQuote: GOOD_LETTERS.fi.ctx.quote }],
    ['Olette leiponeet 35 vuotta.', 'C'],
    ['Olemme parhaita ja sertifioituja.', 'C'],
    ['Olemme parhaita ja sertifioituja.', '', SPARE],
    ['Ensimmäinen käynti on ilmainen.', 'PC'],
    ['Olemme alan johtava yritys.', 'C', SPARE],
    ['Ensimmäinen tapaaminen sopii teille parhaiten aamulla. Parhain terveisin', ''],
  ],
  nb: [
    ['Vi har 1.200 kunder, og ett tusen to hundre er mange.', ''],
    ['Vi har 200 kunder.', 'C'],
    ['Vi begynte med 1. 200 kunder kom senere.', 'C'],
    ['Det blir 450 SEK.', 'P'],
    ['Det blir fire hundre og femti kroner eller NOK 450.', ''],
    ['Brødet deres koster 95 kr.', 'P', { usedQuote: GOOD_LETTERS.nb.ctx.quote }],
    ['Dere har bakt i 35 år.', '', { usedQuote: GOOD_LETTERS.nb.ctx.quote }],
    ['Dere har bakt i 35 år.', 'C'],
    ['Vi er best og sertifiserte.', 'C'],
    ['Vi er best og sertifiserte.', '', SPARE],
    ['Det første besøket er gratis.', 'PC'],
    ['Vi er de eneste her.', 'C', SPARE],
    ['Først og fremst, i første omgang. Med beste hilsen', ''],
  ],
  fr: [
    ['Nous avons 1.200 clients, oui, mille deux cents.', ''],
    ['Nous avons 200 clients.', 'C'],
    ['Nous avons commencé avec 1. 200 clients sont venus.', 'C'],
    ['Cela fait 45 £.', 'P'],
    ['Cela fait quarante-cinq euros, donc 45,00 EUR.', ''],
    ['Votre pain coûte 9 €.', 'P', { usedQuote: GOOD_LETTERS.fr.ctx.quote }],
    ['Vous faites du pain depuis 35 ans.', '', { usedQuote: GOOD_LETTERS.fr.ctx.quote }],
    ['Vous faites du pain depuis 35 ans.', 'C'],
    ['Nous sommes les meilleurs et certifiés.', 'C'],
    ['Nous sommes les meilleurs et certifiés.', '', SPARE],
    ['La première visite est gratuite.', 'PC'],
    ["Nous sommes l'unique et le seul.", 'C', SPARE],
    ["Tout d'abord un premier échange. Meilleures salutations", ''],
  ],
  en: [
    ['We have 1 200 customers; one thousand two hundred is a lot.', ''],
    ['We have 200 customers.', 'C'],
    ['We began with 1. 200 customers came later.', 'C'],
    ['That is $45.', 'P'],
    ['That is forty-five pounds, or GBP 45.00.', ''],
    ['Your bread costs £9.', 'P', { usedQuote: GOOD_LETTERS.en.ctx.quote }],
    ['You have baked for 35 years.', '', { usedQuote: GOOD_LETTERS.en.ctx.quote }],
    ['You have baked for 35 years.', 'C'],
    ['We are the best, with a certificate.', 'C'],
    ['We are the best, with a certificate.', '', SPARE],
    ['The first visit is free.', 'PC'],
    ['We are number one and never late.', 'C', SPARE],
    ['First of all, feel free to write. At first we only listen.', 'C'],
    ['First of all, feel free to write. Best regards', ''],
  ],
};

/** A letter of one text beside one fact. */
type Pair = [language: FinderLanguage, text: string, fact: string, expected: string];
const PAIRS: Pair[] = [
  // The same number in all writings.
  ...['1200', '1 200', '1\u00A0200', '1\u202F200', '1.200', '1,200', '1,200.00', '1.200,0'].flatMap(
    (writing): Pair[] => [
      ['en', `Over ${writing} homes`, 'Homes: one thousand two hundred', ''],
      ['sv', 'Hos ettusentvåhundra kunder', `Kunder: ${writing}`, ''],
    ],
  ),
  ['sv', '12,5 % lägre', '12.5 procent lägre', ''],
  ['sv', '20 kunder', 'Vi sparar 20 %', 'C'],
  ['sv', '20 %', 'Vi har 20 kunder', 'C'],
  ['en', '500 customers', 'It costs 500 kr', 'C'],
  ['en', '2 vans', 'We have 20 vans', 'C'],
  ['en', '200 vans', 'We have 20 vans', 'C'],
  ['en', '10–20 % less', 'It is 10 to 20 percent less', ''],
  ['en', '10 % less', 'We have 10 vans', 'C'],
  ['en', 'On 12.03.2024', 'Opened 2024-03-12', ''],
  ['en', 'In 2019 200 homes', '200 homes since 2019', ''],
  ['en', 'Shop 1\n200 homes', '1 200 homes', 'C'],
  ['en', '1.5 million homes', '1 500 000 homes', ''],
  ['en', '10k homes', 'ten thousand homes', ''],
  ['en', '25 m² of glass, on A4, for B2B', '25', ''],
  ['en', 'A 3 year promise', 'nothing', 'C'],
  ['fr', 'Elle a 3 employés', 'nothing', 'C'],
  ['en', 'It takes 2½ hours', 'Two vans, 21 homes', 'C'],
  ['en', '٢٠ homes', '٢٠ homes', 'C'],
  ['en', '20 pct less', '20 vans', 'C'],
  // Number words; the word for one is an article too.
  ['en', 'One van and a hundred and twenty-five homes', '125 homes', ''],
  ['en', 'Two hundred homes', '100 homes', 'C'],
  ['sv', 'En bil och tjugofem kunder', '25 kunder', ''],
  ['nb', 'To biler, tjueen kunder', '2 biler og 21 kunder', ''],
  ['en', 'We go to Leeds with fire', 'nothing', ''],
  ['fr', 'Quatre-vingt-dix-sept et soixante et onze clients', '97, 71', ''],
  ['fr', 'Vingt et une visites', '21 visites', ''],
  ['fi', 'Viisitoista autoa, kaksikymmentäviisituhatta kotia', '15 ja 25 000', ''],
  ['fi', 'Kahdessa kaupungissa', 'Toimimme 2 kaupungissa', ''],
  ['sv', 'Två bilar', 'Meillä on kaksi autoa', ''],
  ['nb', 'Ettusen kunder', 'nothing', 'C'],
  ['fr', 'Une vingtaine de clients', '20 clients', ''],
  // Prices.
  ['en', 'From €100–200', 'From 100 to 200 euros', ''],
  ['en', 'It is $50 CAD', 'It is CAD 50', ''],
  ['en', 'It is $50', 'It is CAD 50', 'P'],
  ['en', '1,200 kr', 'Det kostar 1 200 kr', ''],
  ['nb', 'Det koster 1200 kr', 'Det kostar 1 200 kr och vi är här', 'P'],
  ['sv', 'Det är 500:-', '500 kronor', ''],
  ['sv', '5 mkr', '5 miljoner kronor', ''],
  ['sv', '5 mkr', '5 kr', 'P'],
  ['fr', "Deux millions d'euros", '2 000 000 €', ''],
  ['en', 'For one euro', 'nothing', 'P'],
  // A unit belongs to the number it stands closer to.
  ['en', 'EUR 20', 'Vans: 20\nEUR 45', 'P'],
  ['en', 'It is €45', 'Vans: 20\nEUR 45', ''],
  ['en', '45 customers', 'Price in 2024 €45', 'C'],
  ['en', '100 € or 200 €', '100 € 200 €', ''],
  ['en', 'It is a $50 visit', 'It costs $50', ''],
  ['en', 'It is A$50', 'It costs $50', 'P'],
  ['fr', '50 $ CA', '50 CAD', ''],
  ['nb', '5 mill. kr', '5 mill. kunder', 'P'],
  ['sv', '5 mrd kr', '5 bilar', 'P'],
  ['fi', 'Hinta on 45 e/kk', 'Hinta on 45 €', ''],
  ['fi', 'Hinta on 45 e/kk', '45 asiakasta', 'P'],
  ['sv', '99 öre', '99 kunder', 'P'],
  ['en', '₺50', '50 vans', 'P'],
  ['en', 'Visits are free to all shops', 'nothing', 'P'],
  ['en', 'You are free to choose', 'nothing', ''],
  ['sv', 'Ett gratisbesök', 'nothing', 'P'],
  ['fi', 'Ilmaiskäynti', 'nothing', 'P'],
  ['en', '500 kr', 'We have 500 homes', 'P'],
  ['en', 'At no cost', 'The visit is free of charge', ''],
  ['sv', 'Helt gratis', 'Ilmainen käynti', ''],
  // Claims: a form or the same claim in another language holds, a phrase that allows does not.
  ['en', 'An award-winning team', 'We won awards', ''],
  ['en', 'We are #1', 'We are number one', ''],
  ['en', 'We are number 1', 'nothing', 'C'],
  ['en', 'We were first', 'First of all, we clean', 'C'],
  ['fi', 'Olemme halvin', 'Olemme halvempia', 'C'],
  ['en', 'We came 1st', 'We have 1 van', 'C'],
  ['fr', 'Le 1er de la ville', 'Le premier de la ville', ''],
  ['sv', 'Ett företag som alltid kommer i tid', 'nothing', 'C'],
  ['nb', 'Et firma som alltid kommer', 'nothing', 'C'],
  ['sv', 'Vi är världsledande', 'nothing', 'C'],
  ['nb', 'Vi er bransjeledende', 'nothing', 'C'],
  ['sv', 'Den första i Sala', 'The first in Sala', ''],
  ['nb', 'Vi blir enda bedre', 'nothing', ''],
  ['sv', 'En offert på två dagar', '2 dagar', ''],
  ['sv', 'Vi är de enda', 'nothing', 'C'],
  ['fr', "L'entreprise est leader", 'nothing', 'C'],
  // The names of the two businesses say nothing, a link neither.
  ['en', 'Hello Best-Western 24 (Hotel), or Best-Western 24 (Hotel) AB', 'nothing', ''],
  ['en', 'We are the best', 'We clean for Best-Western 24 (Hotel)', 'C'],
  ['en', 'Number One is here', 'nothing', 'C'],
  ['en', 'Look: https://a.example/best-20-offers', 'nothing', ''],
  ['en', 'We have 20', 'https://a.example/20', 'C'],
];

/** Swedish with a quote and a name in other languages. */
const QUOTE = 'We are the bakery that you have on the corner and it is all for you and your family';
const WITH_QUOTE = `Vi läste att "${QUOTE}" och det gillar vi. Vi kan putsa fönster när ni har stängt.`;
/** 20 words. */
const TWENTY =
  'We would like to clean the windows of your shop and we can come to you when it is closed';

function one(language: FinderLanguage, text: string, fact: string, quote: string | null = null) {
  const ctx: LetterContext = {
    language,
    number: 1,
    domains: ['a.example'],
    facts: { a: fact },
    quote,
    prospectName: 'Best-Western 24 (Hotel) AB',
    senderName: 'Number One',
  };
  return claimProblems({ subject: '', paragraphs: [text], usedFacts: ['a'], usedQuote: null }, ctx);
}

export function registerLetterClaimsTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe.each(LANGUAGES)('a letter in %s', (language) => {
    const { draft, ctx } = GOOD_LETTERS[language];

    it('gives nothing when it is good, and leans on each of its facts', () => {
      expect(claimProblems(draft, ctx)).toEqual([]);
      const without = (id: string) =>
        claimProblems({ ...draft, usedFacts: draft.usedFacts.filter((fact) => fact !== id) }, ctx);
      expect(without('team')).toEqual(problems('C'));
      expect(without('price')).toEqual(problems('PC'));
      expect(without('promise')).toEqual(problems('C'));
    });

    it.each(CHANGES[language])('%s gives "%s"', (added, expected, change = {}) => {
      const paragraphs = [...draft.paragraphs, added];
      expect(claimProblems({ ...draft, paragraphs, ...change }, ctx)).toEqual(problems(expected));
      // The subject is read like a paragraph.
      expect(claimProblems({ ...draft, subject: added, ...change }, ctx)).toEqual(
        problems(expected),
      );
    });

    it('refuses a fact that does not exist', () => {
      for (const id of ['other', 'constructor']) {
        const usedFacts = [...draft.usedFacts, id];
        expect(claimProblems({ ...draft, usedFacts }, ctx)).toEqual(problems('C'));
      }
    });

    it('is refused where another language is wanted', () => {
      for (const wanted of LANGUAGES.filter((other) => other !== language)) {
        expect(claimProblems(draft, { ...ctx, language: wanted })).toContain('language');
      }
    });
  });

  it.each(PAIRS)('%s: %j beside %j gives "%s"', (language, text, fact, expected) => {
    expect(one(language, text, fact)).toEqual(problems(expected));
  });

  it('reads the language from 20 words on, without the quote', () => {
    expect(TWENTY.split(' ')).toHaveLength(20);
    expect(one('sv', TWENTY, '')).toEqual(['language']);
    expect(one('sv', TWENTY.replace(' closed', ''), '')).toEqual([]);
    expect(one('en', TWENTY, '')).toEqual([]);
    expect(one('sv', WITH_QUOTE, '', QUOTE)).toEqual([]);
    expect(one('sv', `${QUOTE}. ${TWENTY}`, '', QUOTE)).toEqual(['language']);
  });

  it('reads a very long word at once', () => {
    expect(one('sv', 'hundra'.repeat(5000), 'nothing')).toEqual([]);
  });
}
