// @vitest-environment node
// The style checks (Q41.307): each at its limit and one above, on the platforms whose page asks for
// it, and on the business name.
import { describe, expect, it } from 'vitest';
import acronyms from '../src/data/acronyms.json' with { type: 'json' };
import {
  type AdsPlatform,
  type AdText,
  checkAdText,
  type TextFacts,
  type TextIssue,
} from '../src/index.ts';
import styleRules from '../src/rules/style.json' with { type: 'json' };

const NO_FACTS: TextFacts = { proven: [], brands: [], otherBrands: [] };
const PLATFORMS: AdsPlatform[] = ['google', 'microsoft', 'meta', 'tiktok', 'linkedin'];
const STYLE = new Set<string>(styleRules.map(({ check }) => check));

function styleIssues(
  platform: AdsPlatform,
  change: Partial<AdText>,
  facts: Partial<TextFacts> = {},
): TextIssue[] {
  return checkAdText({
    platform,
    textKind: platform === 'google' || platform === 'microsoft' ? 'search' : 'feed',
    language: 'en',
    categories: [],
    text: {
      headlines: [],
      longHeadlines: [],
      descriptions: [],
      primaryTexts: [],
      paths: [],
      businessName: '',
      ...change,
    },
    facts: { ...NO_FACTS, ...facts },
  }).filter(({ code }) => STYLE.has(code));
}
/** The code and the part of the line of each style issue. */
const found = (line: string, platform: AdsPlatform = 'google', facts: Partial<TextFacts> = {}) =>
  styleIssues(platform, { primaryTexts: [line] }, facts).map(
    ({ code, from, to }) => `${code} ${line.slice(from, to)}`,
  );
const foundInName = (businessName: string, platform: AdsPlatform = 'google') =>
  styleIssues(platform, { businessName }).map(
    ({ code, from, to }) => `${code} ${businessName.slice(from, to)}`,
  );

describe('the rules', () => {
  const SAMPLES: Record<string, [at: string, above: string]> = {
    exclamation: ['Fresh bread!', 'Fresh! Warm!'],
    capitals: ['BIG loaf', 'BIGG loaf'],
    repeated_punctuation: ['Ready?', 'Ready??'],
    symbols: ['Bread & cakes', 'Bread ~ cakes'],
    emoji: ['Bread', 'Bread \u{1f600}'],
  };

  it('are kept at the limit and broken one above, on each platform that has the rule', () => {
    for (const platform of PLATFORMS) {
      for (const [check, [at, above]] of Object.entries(SAMPLES)) {
        const rule = styleRules.find(({ id }) => id === `style.${platform}.${check}`);
        // LinkedIn allows some emoji: its limit has a test of its own.
        if (platform === 'linkedin' && check === 'emoji') continue;
        const name = `${platform} ${check}`;
        expect(found(at, platform), name).toEqual([]);
        expect(
          styleIssues(platform, { primaryTexts: [above] }).map(({ ruleId }) => ruleId),
          name,
        ).toEqual(rule === undefined ? [] : [rule.id]);
      }
    }
  });

  it('are missing only for Meta, whose pages say nothing about signs in an ad text', () => {
    const missing = PLATFORMS.flatMap((platform) =>
      Object.keys(SAMPLES)
        .filter((check) => !styleRules.some(({ id }) => id === `style.${platform}.${check}`))
        .map(() => platform),
    );
    expect([...new Set(missing)]).toEqual(['meta']);
  });

  it('let LinkedIn have four emoji', () => {
    const smiles = (count: number) => `Bread ${'\u{1f600} '.repeat(count)}`;
    expect(found(smiles(4), 'linkedin')).toEqual([]);
    expect(styleIssues('linkedin', { primaryTexts: [smiles(5)] })).toEqual([
      {
        code: 'emoji',
        severity: 'error',
        field: 'primaryTexts',
        index: 0,
        from: 18,
        to: 20,
        ruleId: 'style.linkedin.emoji',
        params: { count: 5, max: 4 },
      },
    ]);
  });
});

describe('exclamation', () => {
  it('counts the marks of a line, not of a text, and not the Spanish opening mark', () => {
    expect(styleIssues('google', { headlines: ['Hello!', '¡Ven hoy!'] })).toEqual([]);
    expect(found('¡Ven! ¡Hoy!')).toEqual(['exclamation !']);
    expect(found('Hello！ You!')).toContain('exclamation !');
    expect(found('Hello‼')).toEqual(['exclamation ‼', 'repeated_punctuation ‼']);
  });
});

describe('capitals', () => {
  it.each(['FRESH bread', 'Fresh BREAD!', 'ÑAME', '\u{1d400}\u{1d401}\u{1d402}\u{1d403}'])(
    'refuses %s',
    (line) => {
      expect(found(line).filter((one) => one.startsWith('capitals'))).toHaveLength(1);
    },
  );

  it.each([
    ['FlOwErS today', 'FlOwErS'],
    ['AmAzinG cakes', 'AmAzinG'],
    ['F.L.O.W.E.R.S', 'F.L.O.W.E.R.S'],
    ['S A L E today', 'S A L E'],
    ["DON'T wait", "DON'T"],
  ])('refuses %s', (line, part) => {
    expect(found(line)).toContain(`capitals ${part}`);
  });

  it.each([
    'HVAC and COVID work',
    "HVAC's and HVACs",
    'Made in the U.S.A. by CPAs',
    'McDonald and YouTube and iPhone',
    'John Q. Public, M.D., D.D.S.',
    'B2B and 24/7',
  ])('accepts %s', (line) => {
    expect(found(line)).toEqual([]);
  });

  it('accepts own brands and words of proven claims as they are written', () => {
    expect(found('ACMECO roofs')).toEqual(['capitals ACMECO']);
    expect(found('ACMECO roofs', 'google', { brands: ['ACMECO Roofing'] })).toEqual([]);
    expect(found('NATEX tested', 'google', { proven: ['NATEX tested since 1998'] })).toEqual([]);
    expect(found('BESTWAY roofs', 'google', { brands: ['Bestway'] })).toEqual(['capitals BESTWAY']);
    expect(found('ACMECO roofs', 'google', { otherBrands: ['ACMECO'] })).toHaveLength(1);
  });

  it('accepts the initials of own brands as they are written', () => {
    expect(found('Y.M.C.A. pool')).toEqual(['capitals Y.M.C.A']);
    expect(found('Y.M.C.A. pool', 'google', { brands: ['Y.M.C.A. of Reno'] })).toEqual([]);
  });

  it('has a short list of plain words that would be refused without it', () => {
    expect(Object.keys(acronyms)).toEqual(['words']);
    expect(acronyms.words.length).toBeLessThan(100);
    expect(acronyms.words.filter((word) => !/^[A-Z]{4,8}$/.test(word))).toEqual([]);
    expect(acronyms.words).toEqual([...new Set(acronyms.words)].sort());
  });
});

describe('repeated_punctuation', () => {
  it.each([
    'Fresh??',
    'Fresh?!',
    'Fresh --',
    'Fresh...',
    'Fresh ? ?',
    '¿¿Listo?',
    'a,, b',
    'a && b',
  ])('refuses %s', (line) => {
    expect(found(line).map((one) => one.split(' ')[0])).toContain('repeated_punctuation');
  });

  it.each(['"Fresh," she said.', 'Open (8 to 5).', 'Learn C++ here', 'Come by…', '¿Listo? ¡Sí!'])(
    'accepts %s',
    (line) => {
      expect(found(line)).toEqual([]);
    },
  );

  it('gives the length of the run', () => {
    expect(styleIssues('google', { headlines: ['Ready ?‼'] })).toContainEqual(
      expect.objectContaining({ code: 'repeated_punctuation', params: { count: 3, max: 1 } }),
    );
  });
});

describe('symbols', () => {
  it.each([
    ['decoration', '★ Bread', ['★']],
    ['a bullet', '• Bread', ['•']],
    ['an arrow', 'Bread → cakes', ['→']],
    ['stars around a word', '*Bread*', ['*', '*']],
    ['quotation marks as decoration', '»» Bread', ['»»']],
    ['a bar', 'Bread | cakes', ['|']],
    ['@ for a letter', 'fl@wers', ['@']],
    ['a digit for a letter', 'f1owers', ['1']],
    ['a digit for a letter in a short word', 'b3st', ['3']],
    ['a zero for a letter', '0ffer', ['0']],
    ['a currency sign for a letter', '$ave now', ['$']],
    ['an exclamation mark for a letter', 'sh!t', ['!']],
    ['a word pulled apart', 'f.r.e.e', ['f.r.e.e']],
    ['a word pulled apart by spaces', 'f r e e', ['f r e e']],
    ['a digit for a capital', 'B3ST', ['3']],
    ['a digit before the end of a word', 'f1st', ['1']],
    ['superscript letters', 'ᵇᵉˢᵗ', ['ᵇ', 'ᵉ', 'ˢ', 'ᵗ']],
    ['mathematical letters', '\u{1d41b}e', ['\u{1d41b}']],
    ['full width letters', 'Ａ day', ['Ａ']],
    ['small capitals', 'ʙread', ['ʙ']],
    ['circled digits', '① Bread ❷', ['①', '❷']],
    ['a struck out letter', 'fre\u0336e', ['e\u0336']],
    ['a Cyrillic look-alike', 'fr\u0435sh', ['\u0435']],
  ])('refuses %s: %s', (_name, line, parts) => {
    const symbols = found(line).filter((one) => one.startsWith('symbols '));
    expect(symbols).toEqual(parts.map((part) => `symbols ${part}`));
  });

  it.each([
    "Joe's A&B Co. - heating/cooling (since the start)",
    '5% on 3 rooms, $5, 5 €, US$5',
    'Rooms of 20 m² with ½ bath at 72°F',
    '#1, C#, #bread',
    'MP3, 4x4, H2O, 3x10ft, 24h, 401k, 1st',
    'A 5* hotel',
    'Just4Kids and Kids1st',
    'Evening moves*. *Conditions apply.',
    '«Bread» “cakes” ‘tea’',
    'Crème brûlée, jalapen\u0303o, Phở, 1.º',
    'Acme® Tools™',
  ])('accepts %s', (line) => {
    expect(found(line)).toEqual([]);
  });
});

describe('emoji', () => {
  it.each([
    ['a family', '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'],
    ['a flag', '\u{1f1ea}\u{1f1f8}'],
    ['a heart with its selector', '\u2764\ufe0f'],
    ['a heart without it', '\u2764'],
    ['a keycap', '1\ufe0f\u20e3'],
    ['a face of signs', ':-)'],
    ['a heart of signs', '<3'],
  ])('counts %s once', (_name, emoji) => {
    expect(found(`Tea ${emoji}`, 'tiktok')).toContain(`emoji ${emoji}`);
    expect(found(`Tea ${emoji}`, 'tiktok').filter((one) => one.startsWith('emoji'))).toHaveLength(
      1,
    );
  });

  it('is no symbol too', () => {
    expect(found('Tea \u2764\ufe0f \u{1f600}')).toEqual(['emoji \u2764\ufe0f', 'emoji \u{1f600}']);
  });
});

describe('duplicate', () => {
  it('is on every platform, at the second of two equal lines', () => {
    for (const platform of PLATFORMS) {
      expect(styleIssues(platform, { headlines: ['Fresh bread', 'Warm bread'] })).toEqual([]);
      expect(styleIssues(platform, { headlines: ['Fresh bread', 'Fresh bread'] })).toEqual([
        {
          code: 'duplicate',
          severity: 'error',
          field: 'headlines',
          index: 1,
          from: 0,
          to: 11,
          ruleId: 'style.all.duplicate',
          params: { count: 2, max: 1, firstField: 'headlines', firstIndex: 0 },
        },
      ]);
    }
  });

  it('compares words: no case, white space, accent form or punctuation', () => {
    const same = ['Café  bread', 'CAFE\u0301 BREAD!', '"Café" – bread.'];
    const issues = styleIssues('google', { headlines: same });
    expect(issues.filter(({ code }) => code === 'duplicate')).toHaveLength(2);
    expect(styleIssues('google', { headlines: ['5% more', '$5 more', '5 more'] })).toEqual([]);
    expect(styleIssues('google', { headlines: ['3.5 miles', '35 miles'] })).toEqual([]);
  });

  it('compares lines of different fields', () => {
    expect(
      styleIssues('google', { headlines: ['Fresh bread'], descriptions: ['Fresh bread.'] }),
    ).toEqual([expect.objectContaining({ field: 'descriptions', index: 0 })]);
  });

  it('compares paths with each other only, and leaves out the name and blank lines', () => {
    expect(
      styleIssues('google', {
        headlines: ['Bread', '', ' '],
        paths: ['bread'],
        businessName: 'Bread',
      }),
    ).toEqual([]);
    expect(styleIssues('google', { paths: ['bread', 'Bread'] })).toHaveLength(1);
  });
});

describe('businessName', () => {
  it.each(PLATFORMS)('is checked for signs, emoji and repeated signs on %s', (platform) => {
    expect(foundInName('★ Bread', platform)).toEqual(['symbols ★']);
    expect(foundInName('Bread \u{1f600}', platform)).toEqual(['emoji \u{1f600}']);
    expect(foundInName('Bread!!', platform)).toEqual(['repeated_punctuation !!']);
    expect(foundInName('Bread®', platform)).toEqual(['symbols ®']);
    expect(foundInName('f.r.e.e Bread', platform)).toEqual(['symbols f.r.e.e']);
    expect(foundInName('f1owers', platform)).toEqual(['symbols 1']);
  });

  it.each([
    "Joe's A&B Co.",
    'Smith-Jones + Sons',
    'O’Neil',
    '1st Street Plumbing',
    'Studio 54',
    'Kids1st Dental',
    'Just4Kids',
    'Y.M.C.A. of Reno',
  ])('accepts the signs of the name %s', (name) => {
    for (const platform of PLATFORMS) expect(foundInName(name, platform)).toEqual([]);
  });

  it('may be in capitals', () => {
    expect(foundInName('ACMECO ROOFING')).toEqual([]);
  });
});
