// One letter a language that every check of a letter lets pass: a number, a price and a claim that
// a used fact holds, one link on the sender's domain, nobody greeted by name.
import type { FinderLanguage, LetterContext, LetterDraft } from '../src/types.ts';

const ctx = (
  language: FinderLanguage,
  [domain, senderName, prospectName]: [string, string, string],
  facts: Record<string, string>,
  quote: string,
): LetterContext => ({
  language,
  number: 1,
  domains: [domain],
  facts,
  quote,
  prospectName,
  senderName,
});
const draft = (subject: string, ...paragraphs: string[]): LetterDraft => ({
  subject,
  paragraphs,
  usedFacts: ['team', 'price', 'promise'],
  usedQuote: null,
});

export const GOOD_LETTERS: Record<FinderLanguage, { draft: LetterDraft; ctx: LetterContext }> = {
  sv: {
    draft: draft(
      'Fönsterputs för ert kafé',
      'Hej,',
      'Vi såg att Kafé Linden har stora fönster mot torget. Vi putsar fönster åt 1 200 butiker och kaféer i Mälardalen.',
      'Ett besök kostar 450 kr och tar ungefär tjugo minuter. Ni får alltid samma person, och vi kommer innan ni öppnar.',
      'Vill ni veta mer finns allt här: https://www.klarputs.example.com/kafe',
      'Svara gärna på det här brevet om ni vill ha ett förslag.',
    ),
    ctx: ctx(
      'sv',
      ['klarputs.example.com', 'Klarputs AB', 'Kafé Linden'],
      {
        team: 'Vi putsar fönster åt 1 200 kunder i Mälardalen.',
        price: 'Ett besök kostar 450 kr och tar 20 minuter.',
        promise: 'Kunden får alltid samma person vid varje besök.',
        spare: 'Vi är certifierade och bäst i test 2024. Första besöket är gratis.',
      },
      'Vi har bakat bröd vid torget i 35 år och kostar 95 kr',
    ),
  },
  fi: {
    draft: draft(
      'Ikkunanpesu kahvilallenne',
      'Hei,',
      'Huomasimme, että teillä on suuret ikkunat torille päin. Me pesemme ikkunat 1 200 liikkeelle ja kahvilalle Uudellamaalla.',
      'Yksi käynti maksaa 45 euroa ja kestää noin kaksikymmentä minuuttia. Teillä käy aina sama henkilö, ja tulemme ennen kuin avaatte.',
      'Lisää tietoa on täällä: https://www.kirkaspesu.example.com/kahvila',
      'Vastatkaa tähän kirjeeseen, jos haluatte ehdotuksen.',
    ),
    ctx: ctx(
      'fi',
      ['kirkaspesu.example.com', 'Kirkaspesu Oy', 'Kahvila Lehmus'],
      {
        team: 'Pesemme ikkunat 1 200 asiakkaalle Uudellamaalla.',
        price: 'Käynti maksaa 45 € ja kestää 20 minuuttia.',
        promise: 'Asiakkaalla käy aina sama henkilö.',
        spare: 'Olemme sertifioitu ja paras testissä 2024. Ensimmäinen käynti on ilmainen.',
      },
      'Olemme leiponeet leipää torin laidalla 35 vuotta ja leipä maksaa 9 €',
    ),
  },
  nb: {
    draft: draft(
      'Vindusvask for kafeen deres',
      'Hei,',
      'Vi så at dere har store vinduer mot torget. Vi vasker vinduer for 1 200 butikker og kafeer på Østlandet.',
      'Et besøk koster 450 kr og tar omtrent tjue minutter. Dere får alltid den samme personen, og vi kommer før dere åpner.',
      'Her står det mer om hva vi gjør: https://www.blankrute.example.com/kafe',
      'Svar gjerne på dette brevet hvis dere vil ha et forslag.',
    ),
    ctx: ctx(
      'nb',
      ['blankrute.example.com', 'Blankrute AS', 'Kafé Linden'],
      {
        team: 'Vi vasker vinduer for 1 200 kunder på Østlandet.',
        price: 'Et besøk koster 450 kr og tar 20 minutter.',
        promise: 'Kunden får alltid den samme personen hver gang.',
        spare: 'Vi er sertifisert og best i test 2024. Det første besøket er gratis.',
      },
      'Vi har bakt brød ved torget i 35 år og det koster 95 kr',
    ),
  },
  fr: {
    draft: draft(
      'Le lavage des vitres de votre café',
      'Bonjour,',
      'Nous avons vu que votre café a de grandes vitres sur la place. Nous lavons les vitres de 1 200 boutiques et cafés de la région.',
      "Une visite coûte 45 € et dure environ vingt minutes. C'est toujours la même personne qui vient, avant votre ouverture.",
      'Vous trouverez plus de détails ici : https://www.vitreclaire.example.com/cafe',
      'Répondez simplement à cette lettre si vous souhaitez une proposition.',
    ),
    ctx: ctx(
      'fr',
      ['vitreclaire.example.com', 'Vitre Claire SARL', 'Café du Tilleul'],
      {
        team: 'Nous lavons les vitres de 1 200 clients dans la région.',
        price: 'Une visite coûte 45 euros et dure 20 minutes.',
        promise: 'Le client a toujours la même personne.',
        spare:
          'Nous sommes certifiés et le meilleur du test 2024. La première visite est gratuite.',
      },
      'Nous faisons du pain sur la place depuis 35 ans et il coûte 9 €',
    ),
  },
  en: {
    draft: draft(
      'Window cleaning for your café',
      'Hello,',
      'We saw that your café has large windows facing the square. We clean windows for 1,200 shops and cafés in the county.',
      'A visit costs £45 and takes about twenty minutes. You always get the same person, and we come before you open.',
      'There is more about how we work here: https://www.clearpane.example.com/cafe',
      'Just answer this letter if you would like a proposal.',
    ),
    ctx: ctx(
      'en',
      ['clearpane.example.com', 'Clearpane Ltd', 'The Linden Café'],
      {
        team: 'We clean windows for 1200 customers in the county.',
        price: 'A visit costs 45 pounds and takes 20 minutes.',
        promise: 'The customer always gets the same person.',
        spare: 'We are certified and were best in the 2024 test. The first visit is free.',
      },
      'We have baked bread on the square for 35 years and it costs £9',
    ),
  },
};
