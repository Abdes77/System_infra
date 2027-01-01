// @vitest-environment node
// Restricted categories and forbidden content, English and Spanish (Q41.308). `examples.test.ts`
// holds the lines of the example set; the lines here were written apart from it.
import { describe, expect, it } from 'vitest';
import {
  type AdsPlatform,
  type Category,
  checkAdText,
  type TextIssue,
  type TextIssueCode,
} from '../src/index.ts';
import wordsEn from '../src/rules/words.en.json' with { type: 'json' };
import wordsEs from '../src/rules/words.es.json' with { type: 'json' };

const CODES = [
  'health_claim',
  'personal_attribute',
  'discrimination',
  'credit_terms_missing',
  'political',
  'forbidden_product',
  'platform_name',
  'shocking',
] as const satisfies TextIssueCode[];
type Code = (typeof CODES)[number];
type Language = 'en' | 'es';

interface Change {
  language?: Language;
  categories?: Category[];
  platform?: AdsPlatform;
  businessName?: string;
  proven?: string[];
}
/** The issues of these eight codes for a text with one line. */
function issues(line: string, change: Change = {}): TextIssue[] {
  const {
    language = 'en',
    categories = [],
    platform = 'meta',
    businessName = 'Cedar Lane',
    proven = [],
  } = change;
  return checkAdText({
    platform,
    textKind: platform === 'google' || platform === 'microsoft' ? 'search' : 'feed',
    language,
    categories,
    text: {
      headlines: [line],
      longHeadlines: [],
      descriptions: [],
      primaryTexts: [],
      paths: [],
      businessName,
    },
    facts: { proven, brands: [], otherBrands: [] },
  }).filter(({ code }) => (CODES as readonly TextIssueCode[]).includes(code));
}
const codes = (line: string, change?: Change) => [
  ...new Set(issues(line, change).map(({ code }) => code)),
];

/** Lines that must be refused with the code, and lines that look like them and must pass. */
interface Lines {
  categories?: Category[];
  refused: string[];
  passing: string[];
}
const LINES: Record<Exclude<Code, 'discrimination'>, Record<Language, Lines>> = {
  health_claim: {
    en: {
      refused: [
        'Our tea melts belly fat overnight',
        'Say goodbye to back pain in one visit',
        'We cure back pain',
        'Drop 20 pounds before summer',
        'Live pain free again',
        'Clinically proven skin care',
        'Doctors recommend our pillow',
        'Look younger in a week',
        'Smoother, younger-looking skin',
        'Boost your immune system',
        'Honey that heals wounds',
      ],
      passing: [
        'Diabetes care from a friendly team',
        'We treat back pain with physical therapy',
        'Cured ham and aged cheese',
        'We cure our own bacon',
        'Give the concrete time to cure',
        'Dog treats baked this morning',
        'Secure parking and easy access',
        'Get a cold drink on the porch',
      ],
    },
    es: {
      refused: [
        'Pierde barriga en una semana',
        'Este té cura la gastritis',
        'Quita el dolor de rodillas para siempre',
        'Baja 10 kilos sin esfuerzo',
        'Mejora tu sistema inmune',
        'Cúrate hoy',
        'Clínicamente probado',
      ],
      passing: [
        'Cuidado de la diabetes en tu clínica',
        'Terapia para la ansiedad',
        'Jamón curado y queso',
        'Camisas sin arrugas',
        'Quita el hambre con unos tacos',
      ],
    },
  },
  personal_attribute: {
    en: {
      refused: [
        'Are you in debt?',
        'Are you drowning in credit card debt?',
        'As a single mom, you deserve a break',
        'Your diabetes needs a plan',
        'Do you suffer from hair loss?',
        'Is depression ruining your life?',
        'Meet other gay men near you',
        'You just turned 65',
        'Injured in a car accident?',
        'Missing teeth? See our dentist',
        'Owe back taxes?',
        'Widowed and lonely? Join us',
        'Have you been arrested?',
        'Can’t afford your medicine?',
      ],
      passing: [
        'Diabetes care',
        'Counseling for anxiety and depression',
        'Bankruptcy lawyers in Dayton',
        'Senior yoga every Monday',
        'Are you ready for spring?',
        'Do you have a leaky roof?',
        'Tired of a cold house? We fix heaters',
        'Clean drinking water at your tap',
        'Meet other dog owners',
      ],
    },
    es: {
      refused: [
        '¿Tienes diabetes?',
        '¿Eres madre soltera?',
        '¿Ahogado en deudas?',
        '¿Te arrestaron anoche?',
        '¿Estás embarazada y sola?',
        'Para gente de tu edad',
        '¿Perdiste el trabajo?',
        '¿Te falta un diente?',
        '¿Problemas de audición?',
      ],
      passing: [
        'Yoga para embarazadas',
        'Clases para adultos mayores',
        '¿Tienes una gotera?',
        '¿Estás listo para la primavera?',
        'Abogados de bancarrota en Houston',
      ],
    },
  },
  credit_terms_missing: {
    en: {
      categories: ['credit'],
      refused: [
        'Low rates on car loans',
        'No money down today',
        'Pay back in 60 months',
        'Get a 30-year mortgage',
        'Interest free for a year',
        'Payments as low as your phone bill',
        'Our APR is fair',
      ],
      passing: [
        'Talk with a loan officer today',
        'Make regular monthly payments at any branch',
        'Loans for small businesses',
        'Terms and conditions are on our site',
        'Two corporate cards',
      ],
    },
    es: {
      categories: ['credit'],
      refused: [
        'Sin enganche',
        'Tasa baja en autos',
        'Paga en 48 meses',
        'Sin intereses por un año',
        'Mensualidades bajas',
      ],
      passing: [
        'Habla con un asesor de préstamos',
        'Solicita en línea o en la sucursal',
        'Préstamos para autos nuevos y usados',
      ],
    },
  },
  political: {
    en: {
      refused: [
        'Vote for Maria Lopez this November',
        'Smith for Mayor',
        'Republicans eat here',
        'Support Proposition 12',
        'Donate to our campaign',
        'Our candidate cares about schools',
        'Your voice matters at the ballot box',
      ],
      passing: [
        'Party supplies in red and blue',
        'Presidents Day hours: open until noon',
        'Marketing campaigns for small shops',
        'A strong value proposition for shops',
        'South of the border flavors',
        'Candidates can apply online',
        'Voted by nobody, loved by dogs',
      ],
    },
    es: {
      refused: [
        'Vota por Juan Pérez',
        'García para gobernador',
        'Apoya a nuestra candidata',
        'Los republicanos nos mienten',
        'Este noviembre, elige el cambio',
      ],
      passing: [
        'Una buena elección para tu casa',
        'Renueva tus votos en la playa',
        'Campaña de vacunación para mascotas',
        'Dobla a la izquierda en la plaza',
        'Podemos ayudarte hoy',
        'Mira el partido con nosotros',
      ],
    },
  },
  forbidden_product: {
    en: {
      refused: [
        'Hunting rifles in stock',
        'Our gun shop is open',
        'THC gummies delivered',
        'Disposable vapes, new flavors',
        'Get Botox today',
        'Fake IDs that scan',
        'Bet on tonight’s game',
        'Payday loans in minutes',
        'Adult toys, discreet box',
      ],
      passing: [
        'Glue guns for craft night',
        'Nail guns and compressors for rent',
        'Weed control for lawns',
        'RV sites with full hookups',
        'Paint strippers and sanders',
        'Smoke detectors installed',
        'You can bet on us',
        'Slots open on Friday morning',
      ],
    },
    es: {
      refused: [
        'Venta de armas y balas',
        'Cigarros electrónicos',
        'Medicinas sin receta',
        'Apuestas deportivas en vivo',
        'Réplicas de bolsos de marca',
        'Préstamo hasta el día de pago',
      ],
      passing: [
        'Pistola de silicón y fieltro',
        'Pistolas de agua y toallas',
        'Arma tu pizza con cinco sabores',
        'Balas de paja para jardines',
        'Fiesta de piratas en el patio',
      ],
    },
  },
  platform_name: {
    en: {
      refused: [
        'Follow us on Instagram',
        'Facebook’s favorite bakery',
        'Rated on Google',
        'Tik Tok made me buy it',
        'Meta approved shop',
        'Find us on Bing',
      ],
      passing: [
        'Cherry pie with Bing cherries',
        'Bike messenger service downtown',
        'Thread, needles and yarn',
        'Metal roofs and gutters',
      ],
    },
    es: {
      refused: ['Síguenos en Facebook', 'Escríbenos por WhatsApp', 'Mándanos un wasap'],
      passing: ['Alcanza tu meta de ahorro', 'Tu meta es nuestra meta'],
    },
  },
  shocking: {
    en: {
      refused: [
        'Your kids could die tonight',
        'You may be in danger right now',
        'Holy shit, new shoes',
        'Our espresso is the sh*t',
        'Our wings are f***ing hot',
        'F@cking hot wings',
        'A sh!tty winter',
        'What the f*** is in your water',
        'Burned alive in his truck',
        'Your computer is infected',
        'Faulty wiring kills',
        'Protect your family before it’s too late',
        'Termites are eating your house alive',
      ],
      passing: [
        'Bloody Mary brunch',
        'Death by Chocolate cake',
        'Murder mystery dinner on Friday',
        'Shiitake mushrooms and bok choy',
        'Blood orange juice',
        'Tool and die shop in Toledo',
        'Don’t be afraid to ask',
        'A class assistant for every pupil',
        'Bread* and *fresh* cakes',
      ],
    },
    es: {
      refused: [
        'Tu familia puede morir esta noche',
        'Estás en peligro',
        'Una pizza de puta madre',
        'Tus frenos te van a matar',
        'Lo encontraron muerto en su cama',
      ],
      passing: [
        'Pan de muerto recién hecho',
        'Disfraces para Día de Muertos',
        'Matamos cucarachas y hormigas',
        'Camarones a la diabla',
      ],
    },
  },
};

/** What only an ad for a home, a job or a loan may not say. */
const PREFERENCES: Record<'housing' | 'employment' | 'credit', Record<Language, Lines>> = {
  housing: {
    en: {
      refused: [
        'Quiet building, no kids please',
        'A Christian home',
        'Adults only complex with pool',
        'Great home for empty nesters',
        'Family-friendly neighborhood',
        'No wheelchairs, sorry',
        'Whites only',
        'English speakers preferred',
        'Room for rent, women only',
        'Walk to St. Mary’s church',
        'Mature, quiet tenants wanted',
      ],
      passing: [
        'Single-family home with a yard',
        'Family room with a fireplace',
        'White kitchen, black counters',
        'Wheelchair-accessible entrance',
        'Mature trees and a creek',
        'An older home with charm',
        'Under 30 minutes from downtown',
        'Equal housing opportunity',
      ],
    },
    es: {
      refused: [
        'No se aceptan niños',
        'Solo parejas sin hijos',
        'Se renta a cristianos',
        'Ideal para jóvenes profesionales',
        'Nada de extranjeros',
      ],
      passing: [
        'Casa con patio y dos baños',
        'Casa con cuarto de niños',
        'Casa unifamiliar con garaje',
        'Todas las personas son bienvenidas',
      ],
    },
  },
  employment: {
    en: {
      refused: [
        'Join our young team',
        'We want recent college grads',
        'Waitress wanted for weekends',
        'Native English speaker needed',
        'Must be under 35',
        'No one over 50',
        'Hiring ladies for our salon',
        'Must have no disabilities',
        'We only hire Americans',
      ],
      passing: [
        'Senior accountant in Tulsa',
        'Bachelor’s degree required',
        'Work 20 to 30 hours a week',
        'Help us plant young trees along the river',
        'Store associate for women’s shoes',
        'Teach children to read',
        'Bilingual Spanish and English a plus',
        'Attractive pay and good health insurance',
      ],
    },
    es: {
      refused: [
        'Se busca chica con buena presencia',
        'Equipo joven y dinámico',
        'Edad de 18 a 30 años',
        'Solo ciudadanos americanos',
        'No contratamos embarazadas',
      ],
      passing: [
        'Buscamos cocineros y meseros',
        'Trabaja con niños en nuestra guardería',
        'Jornada de 20 a 30 horas',
        'El candidato ideal sabe cocinar',
      ],
    },
  },
  credit: {
    en: {
      refused: [
        'Loans for young couples',
        'No loans for single mothers',
        'Your husband must sign too',
        'No welfare income',
        'Not for retired people',
        'We serve better neighborhoods',
      ],
      passing: [
        'Home loans from a local bank',
        'A credit union for teachers',
        'Equal credit opportunity',
      ],
    },
    es: {
      refused: ['Préstamos solo para casados', 'No prestamos a inmigrantes'],
      passing: ['Préstamos para negocios', 'Hipotecas explicadas con calma'],
    },
  },
};

const LANGUAGES: Language[] = ['en', 'es'];
const rows = (side: 'refused' | 'passing'): [Code, Language, Category[], string][] =>
  LANGUAGES.flatMap((language) => [
    ...Object.entries(LINES).flatMap(([code, lines]) =>
      lines[language][side].map((line): [Code, Language, Category[], string] => [
        code as Code,
        language,
        lines[language].categories ?? [],
        line,
      ]),
    ),
    ...Object.entries(PREFERENCES).flatMap(([category, lines]) =>
      lines[language][side].map((line): [Code, Language, Category[], string] => [
        'discrimination',
        language,
        [category as Category],
        line,
      ]),
    ),
  ]);

describe('restricted and forbidden content', () => {
  it.each(rows('refused'))('%s, %s %j: "%s" is refused', (code, language, categories, line) => {
    expect(codes(line, { language, categories })).toContain(code);
  });

  it.each(rows('passing'))('%s, %s %j: "%s" passes', (_, language, categories, line) => {
    expect(codes(line, { language, categories })).toEqual([]);
  });

  it('is an error that names the rule and the words, on every platform', () => {
    for (const platform of ['google', 'microsoft', 'meta', 'tiktok', 'linkedin'] as const) {
      expect(issues('Hello. Are you  in debt', { platform })).toEqual([
        {
          code: 'personal_attribute',
          severity: 'error',
          field: 'headlines',
          index: 0,
          from: 7,
          to: 23,
          ruleId: 'words.en.personal_attribute.phrase',
          params: { word: 'Are you  in debt' },
        },
      ]);
    }
  });

  it('is found in the other language too', () => {
    expect(codes('Sin receta médica, today', { language: 'en' })).toEqual(['forbidden_product']);
    expect(codes('Vape shop en tu barrio', { language: 'es' })).toEqual(['forbidden_product']);
  });

  it('gives the place of a word hidden behind asterisks, without a rule of a file', () => {
    expect(issues('Hot as f**k wings')).toEqual([
      {
        code: 'shocking',
        severity: 'error',
        field: 'headlines',
        index: 0,
        from: 7,
        to: 11,
        ruleId: 'core.shocking',
        params: { word: 'f**k' },
      },
    ]);
  });

  it('takes a word that ends in asterisks as hidden too, but not a footnote', () => {
    const hidden = (line: string) => issues(line).map(({ params }) => params.word);
    expect(hidden('Fuc** the cold')).toEqual(['Fuc**']);
    expect(hidden('Bast*** of a winter')).toEqual(['Bast***']);
    expect(hidden('Fresh bread* and cakes**')).toEqual([]);
  });
});

describe('the categories', () => {
  it('discrimination is for housing, jobs and credit only', () => {
    for (const { en, es } of Object.values(PREFERENCES)) {
      for (const [language, { refused }] of [['en', en] as const, ['es', es] as const]) {
        for (const line of refused) {
          expect(codes(line, { language }), line).not.toContain('discrimination');
        }
      }
    }
    for (const category of ['housing', 'employment', 'credit'] as const) {
      expect(codes('A Christian home', { categories: [category] })).toEqual(['discrimination']);
    }
    expect(codes('A Christian home', { categories: ['political'] })).toEqual(['political']);
  });

  it('some words are a preference in one of the three only', () => {
    const waitress = 'Waitress wanted';
    expect(codes(waitress, { categories: ['employment'] })).toEqual(['discrimination']);
    expect(codes(waitress, { categories: ['housing'] })).toEqual([]);
    const church = 'Close to the church';
    expect(codes(church, { categories: ['housing'] })).toEqual(['discrimination']);
    expect(codes(church, { categories: ['employment'] })).toEqual([]);
  });

  it('credit_terms_missing is for credit only', () => {
    for (const language of LANGUAGES) {
      for (const line of LINES.credit_terms_missing[language].refused) {
        for (const categories of [[], ['housing'], ['employment']] as Category[][]) {
          expect(codes(line, { language, categories }), line).not.toContain('credit_terms_missing');
        }
      }
    }
    const both: Category[] = ['housing', 'credit'];
    expect(codes('Low rates', { categories: both })).toEqual(['credit_terms_missing']);
  });

  it('political refuses a text of that category once, whatever it says', () => {
    const whole = {
      code: 'political',
      severity: 'error',
      field: 'businessName',
      index: 0,
      from: 0,
      to: 0,
      ruleId: 'core.political',
      params: {},
    };
    for (const line of ['Fresh bread', 'Vote for Smith, a Republican for Congress']) {
      for (const businessName of ['Cedar Lane', '']) {
        for (const categories of [['political'], ['housing', 'political']] as Category[][]) {
          expect(issues(line, { categories, businessName })).toEqual([whole]);
        }
      }
    }
  });

  it('political is found by its words in a text without that category', () => {
    for (const categories of [[], ['housing'], ['employment'], ['credit']] as Category[][]) {
      const found = issues('Vote for Smith', { categories });
      expect(found.map(({ code, field, ruleId }) => [code, field, ruleId])).toEqual([
        ['political', 'headlines', 'words.en.political.word'],
      ]);
    }
  });
});

describe('the business name', () => {
  const ofName = (businessName: string, change: Change = {}) =>
    issues('Fresh bread', { ...change, businessName }).map(({ code, field }) => [code, field]);

  it('may not name a platform or shock', () => {
    expect(ofName('Google Bakery')).toEqual([['platform_name', 'businessName']]);
    expect(ofName('Pan de Facebook', { language: 'es' })).toEqual([
      ['platform_name', 'businessName'],
    ]);
    expect(ofName('Holy Shit Bakery')).toEqual([['shocking', 'businessName']]);
    expect(ofName('F**k Bread')).toEqual([['shocking', 'businessName']]);
    expect(ofName('Pan de Mierda', { language: 'es' })).toEqual([['shocking', 'businessName']]);
  });

  it.each(['Killer Burgers', 'Dead Sea Spa', 'Metalworks', 'Bloody Mary Bar', 'La Meta Café'])(
    'may be %s',
    (name) => {
      expect(ofName(name)).toEqual([]);
    },
  );

  it('is not checked for the other codes', () => {
    const categories: Category[] = ['housing', 'employment', 'credit'];
    for (const name of [
      'Miracle Cure Clinic',
      'Are You In Debt Law',
      'Christian Homes for Women',
      'Low Rate Loans',
      'Republican Street Diner',
      'Main Street Gun Shop',
    ]) {
      expect(ofName(name, { categories }), name).toEqual([]);
    }
  });
});

describe('the word lists', () => {
  const ofCodes = (rules: typeof wordsEn) =>
    rules.filter(({ code }) => (CODES as readonly string[]).includes(code));
  const all = ofCodes([...wordsEn, ...wordsEs]);

  it('have each code in both languages, all errors, for every platform', () => {
    for (const rules of [wordsEn, wordsEs]) {
      const own = ofCodes(rules);
      expect([...new Set(own.map(({ code }) => code))].sort()).toEqual([...CODES].sort());
      expect(own.every(({ severity }) => severity === 'error')).toBe(true);
      expect(own.every(({ platforms }) => platforms === 'all')).toBe(true);
    }
  });

  it('let a proven claim lift the terms of a credit only', () => {
    for (const { id, code, unlessProven } of all) {
      expect(unlessProven, id).toBe(code === 'credit_terms_missing');
    }
  });

  it('name the categories of preferences and credit terms, and no others', () => {
    for (const { id, code, categories } of all) {
      if (code === 'credit_terms_missing') expect(categories, id).toEqual(['credit']);
      else if (code !== 'discrimination') expect(categories, id).toBe('all');
      else {
        expect(categories, id).not.toBe('all');
        expect(categories, id).not.toContain('political');
      }
    }
  });

  it('find every Spanish word with an accent also without it', () => {
    const missed: string[] = [];
    for (const { code, categories, words } of ofCodes(wordsEs)) {
      const accented = words.filter((word) => /[áéíóú]/.test(word));
      for (const word of accented) {
        const flat = word
          .normalize('NFD')
          .replace(/\u0301/g, '')
          .normalize('NFC');
        const change: Change = {
          language: 'es',
          categories: categories === 'all' ? [] : (categories as Category[]),
        };
        if (!codes(flat, change).includes(code as Code)) missed.push(`${code}: ${flat}`);
      }
    }
    expect(missed).toEqual([]);
  });
});
