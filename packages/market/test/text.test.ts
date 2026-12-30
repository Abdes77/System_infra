// @vitest-environment node
// What `textIssues` finds. A case is a text with each expected hit of the kind between « and »; the
// marks are taken out, and `at` and `length` are those of the text as it is then given.
import { describe, expect, it } from 'vitest';
import { hiddenNames, listingTextIssues, type TextIssueKind, textIssues } from '../src/index.ts';
import { listingDoc, marketProfile } from './documents.ts';
import { honestTexts } from './honest-texts.ts';
import { moreHonestTexts } from './more-honest-texts.ts';

const look = {
  identifiers: ['YV2RT40A', 'AB12', 'SE-ABC 123.4', 'é-4711x', 'cafe\u0301', '-./', '7 7'],
  names: ['Nordhamn Marin', 'Ål', 'Café Norr AB', 'example-seller.example'],
};

function marked(source: string) {
  let text = '';
  const hits: { at: number; length: number }[] = [];
  let at = 0;
  for (const piece of source.split(/([«»])/)) {
    if (piece === '«') at = text.length;
    else if (piece === '»') hits.push({ at, length: text.length - at });
    else text += piece;
  }
  return { text, hits };
}

const table: Record<TextIssueKind, readonly string[]> = {
  identifier: [
    'Chassis «YV2RT40A» is stamped',
    'chassis «yv2 rt-40.a» is stamped',
    'over two words: «YV2RT 40A».',
    'other signs hide nothing «Y*V_2,R:T|4#0 A»',
    'joined to more x«YV2RT40A»99',
    'almost: YV2RT40 or V2RT40A',
    'in «AB 12» and «AB12» and «AB-12» here',
    'not in CAB12 nor AB123',
    '«ab/12»',
    'mark «SEABC1234»!',
    'composed «é4711X» here',
    'decomposed «e\u0301-4711 x» here',
    'after 𝔘😀 comes «É 4711 x»',
    'the «café» and the «CAFE\u0301», not decafé',
    'zero\u200bwidth «Y\u200bV2\u00adRT40\u2060A» signs',
    'full width «ＹＶ２ＲＴ４０Ａ»',
    'Arabic digits «YV٢RT٤٠A»',
    'Devanagari digits «YV२RT४०A»',
    'sold as «7-7», not 777 or a77',
    'punctuation alone -./ is skipped',
    'a mark after an unseen sign «cafe\u200b\u0301»',
  ],
  phone: [
    'Call «0701234567» today',
    '«+46 70 123 45 67»',
    'at «+46 (0)70-123 45 67».',
    '(«070) 123 45 67»',
    '«0046/70.123.45.67»',
    '«070 — 123 − 45» then',
    '«070 1234» is seven',
    'six is too few: 070 123',
    'nine in a row «701 234 567»',
    'eight without a zero: 7012 3456',
    'with four signs between 070 -- 123456 x',
    'a price of 1 250 000 kr',
    'from 1 250 000 - 1 400 000 kr',
    'a price of «125 000 000» by the letter',
    'built 2015-2019, seen 2015 2017 2019',
    'tyres 120/80 16',
    'on 01/02/2023 and 2023-01-02 and 31.12.2099',
    'no such day «01/32/2023»',
    '«0701234567» «0737654321»',
    '1 250 000 «0701234567»',
    '01/02/2023 «0701234567»',
    '2023-01-02 «0701234567»',
    '«0701234567» 01/02/2023',
    'one string of 12345678901234567890 only',
    'part A123456789 and X5',
    'X5 «0701234567»',
    'telefon«0701234567»',
    'TEL«0701234567» whatsapp«0701234567»',
    'artA0701234567',
    '«+46701234567»',
    'full width «０７０１２３４５６７»',
    'Arabic «٠٧٠١٢٣٤٥٦٧» digits',
    '😀 Devanagari «०७०-१२३४५६७» digits',
    'hidden «070\u200b123\u00ad4567» sign',
    '«0701\u00012345 67» and «0701\u007f234567»',
    'built 2015. «070 - 123 45 67»',
    'built 2015 «070 - 123 45 67»',
    'length 4,5. «08 - 123 456 78»',
    'from 1 050 000 - 1 250 000 kr',
    'used 2015-05 - 2016-07',
    'berth 9 «0701234» and berth 9 «0701 234», then berth 9 «0 7 0 1 2 3 4»',
    'from 1 050 - 1 250 kr and 9 050 000 kr',
    '«070-12-12-1999» «0701234567»',
    'tel«0701234567» telefonnummer«0701234567» tlf«0701234567» tfn«0701234567» ph«0701234567»',
    'phone«0701234567» fon«0701234567» mob«0701234567» mobil«0701234567» mobile«0701234567»',
    'call«0701234567» ring«0701234567» nr«0701234567» x«+46701234567»',
    'é «070123456７» and e\u0301 «0701234567»',
  ],
  email: [
    'write «info@example.com» now',
    '«first.last+boat@mail.example.co.uk».',
    '«info (at) example (dot) com»',
    '«info[at]example[dot]com»',
    '«info(AT)example.com»',
    'post «jörgen@exämple.se»',
    'письмо «иван@пример.example»',
    'é «rené@example.com» and «rene\u0301@exame\u0301ple.com»',
    '𝔘😀 «a1@example.io»',
    '«ｉｎｆｏ＠ｅｘａｍｐｌｅ．ｃｏｍ»',
    '«box٤٢@example.com» «box४२@example.com»',
    'seen (at) the yard. Also dry',
    '2 pcs @ 5.50 each',
    'the sign @ alone and a@b',
    '@example.com has no name',
    '«a@example.com», «b@example.org»',
    'name at example dot com',
    "quoted '«info@example.com»' “«a@example.io»” and «b@example.org»- too",
    'glued 😀«a@example.io»😀 and «𠀋@𠀋.example»',
  ],
  web: [
    'see «http://example.com/x?y=1» now',
    '«https://example.invalid».',
    '«www.example.invalid» here',
    'go to «example.com».',
    '«example.se»/boats',
    '«shop.example.no», then',
    '(«example.fi») «example.de»; «example.eu»:',
    '«example.ie»!\n«example.uk»?',
    '"«example.dk»" «example.nl»\n',
    '«example (dot) com» and «example[dot]se»',
    'é «café.example.com» «cafe\u0301.se»',
    '😀 «ｗｗｗ．example．com»',
    '«boat٤.com» «boat४.com»',
    "„«example.de»“ “«example.com»” '«example.fi»' ‹«example.se»› [«example.dk»] “«www.example.no»”",
    'see «example.com» (at) noon, «example.se»[at] the yard',
    'nothing: example.xyz, 4.6 m, e.g. this',
    'nothing: example.community and .com alone',
    'nothing: info@example.com is an address',
  ],
  name: [
    'sold by «Nordhamn Marin» AB',
    '«NORDHAMN-MARIN»',
    'at «nordhamnmarin» yard',
    'Nordhamn alone is free',
    'the «Ål» of it',
    'Ålesund and skål are free',
    '«al» composed, «a\u030al» decomposed',
    'ask «Café Norr AB»',
    'ask «Cafe\u0301 Norr AB» 😀',
    '𝔘 «CAFÉNORRAB»',
    'from «example-seller.example»',
    '«Nord\u200bhamn Ｍａｒｉｎ»',
    'Nordhamn Mar٤n is another',
  ],
};

describe('textIssues', () => {
  for (const [kind, cases] of Object.entries(table)) {
    it.each(cases)(`${kind}: %j`, (source) => {
      const { text, hits } = marked(source);
      const found = textIssues(text, look).filter((issue) => issue.kind === kind);
      expect(found).toEqual(hits.map((hit) => ({ kind, ...hit })));
    });
    it(`has at least 12 cases of ${kind}`, () => {
      expect(cases.length).toBeGreaterThanOrEqual(12);
    });
  }

  it('gives all kinds by place, then kind, and leaves a web hit within an address out', () => {
    const text = 'info@nordhamnmarin.se';
    expect(textIssues(text, look)).toEqual([
      { kind: 'email', at: 0, length: 21 },
      { kind: 'name', at: 5, length: 13 },
    ]);
    expect(textIssues('0701234567', { identifiers: ['0701234567'] })).toEqual([
      { kind: 'identifier', at: 0, length: 10 },
      { kind: 'phone', at: 0, length: 10 },
    ]);
  });
});

/** Every marked place of each text, and no other, is found as a hit of this kind. */
function expectHits(kind: TextIssueKind, sources: readonly string[], given = look) {
  for (const source of sources) {
    const { text, hits } = marked(source);
    const found = textIssues(text, given).filter((issue) => issue.kind === kind);
    expect(found, source).toEqual(hits.map((hit) => ({ kind, ...hit })));
  }
}

// From here on the texts of the review: written before the finder was tried on them.
describe('what hid a number, an address or a name', () => {
  it('F-TSHO18-3: marks without width that Unicode does not count as ignorable', () => {
    expectHits('phone', ['«070\ufff9123\ufffa4567»', 'at «+46\u{13430}70 123 45 67»']);
    expectHits('email', ['«info\ufff9@example.invalid»']);
    expectHits('web', ['«exam\ufffbple.com»']);
  });

  it('F-TSHO18-4: other dots and brackets within a number, and a date beside it', () => {
    expectHits('phone', [
      '«070·123·45·67»',
      '«070•123•45•67» or «070・123・45・67»',
      '«070【123】4567»',
      '01/02/2023 «701 234 567»',
      '«701 234 567» 01/02/2023',
      '2023-01-02 - 2024-01-02',
    ]);
  });

  it('F-TSHO18-5: other signs behind a web address, and spaces or braces at a spelled sign', () => {
    expectHits('web', [
      '<«example.com»> {«example.com»} *«example.com»*',
      '«example.com»#boats «example.com»&x «example.com»=x «example.com»|«example.se»',
      '😀«example.com»😀 «example.com»–now',
      '«example.com»، «example.com»、«example.com»。',
      'example.com-x and example.com_x and example.community are other names',
    ]);
    expectHits('email', [
      '«info ( at ) example ( dot ) invalid»',
      '«info{at}example{dot}invalid»',
      '«info\n[ AT\t]\nexample.invalid»',
    ]);
  });

  it('F-TSHO18-6: a name whose capitals are written with other letters', () => {
    const given = { identifiers: ['WEISS-77031'], names: ['Großmann Boote', 'Işık Denizcilik'] };
    expectHits(
      'name',
      ['at «GROSSMANN BOOTE»', '«GROẞMANN-BOOTE»', 'von «Grossmann Boote».'],
      given,
    );
    expectHits('name', ['«IŞIK DENİZCİLİK»', '«ışık denizcilik»', '«Isik Denizcilik»'], given);
    expectHits('identifier', ['plate «weiß 77031»'], given);
  });
});

describe('40 more ways to write what is promised', () => {
  it.each<[TextIssueKind, readonly string[]]>([
    [
      'phone',
      [
        '«٠7०1 ２34 5６7»',
        '«070\r\n123\r\n4567»',
        '((«070)) 1234567»',
        '[«070]{123}(4567»)',
        'tel:«+46(0)701234567»',
        'Te\u0301l«0701234567»',
        '«+ 46 70 123 45 67»',
        '«+(46) 70 123 45 67»',
        '«7️⃣0️⃣ 0️⃣7️⃣0️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣»',
        '«⓪⑦⓪①②③④⑤⑥⑦»',
        '𝔘 «𝟎𝟕𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕»',
        '«0\u03017\u03010\u03011234567»',
        '«௦௭௦௧௨௩௪௫௬௭»',
        '«070\u2028123\u00a04567»',
        '«0701234567»/«0737654321»',
        '2019-05-01 «0701234567» 2020-01-01',
      ],
    ],
    [
      'identifier',
      [
        '«YV2(RT)40\nA»',
        '«YV2RT40A»«YV2RT40A»',
        '«ＹＶ2ＲＴ4️⃣0A»',
        '😀(«𝔸𝔹12»)',
        '«A B 1 2»',
        '«Y\u0336V\u03362\u0336R\u0336T\u03364\u03360\u0336A\u0336»',
        '«seabc١٢٣٤»',
        '«YV2RT4\u{e0030}0A»',
      ],
    ],
    [
      'email',
      [
        '«info\n(at)\nexample\n(dot)\ninvalid»',
        '<«info@example.invalid»>',
        '«info@example.invalid»,«box@example.invalid»',
        '«ｉnfo﹫example．invalid»',
        '«info(at]example[dot)invalid»',
        '«info  (at)   example  (dot)  invalid»',
        '𝔘😀 «o\u0308l@exam\u00adple.invalid»',
      ],
    ],
    [
      'web',
      [
        '«example.com»:8080 «example.com»?x',
        '«ex\u200bample.c\u200bom»',
        '«HTTP://EXAMPLE»',
        '«example.com»\nmore',
        '«example.com»／list',
        '«example．ｃｏｍ»…',
      ],
    ],
    ['name', ['«nord hamn/marin»', '«å\u200bL»', '«ⓃⓄⓇⒹⒽⒶⓂⓃ ⓂⒶⓇⒾⓃ»']],
  ])('of a hit of kind %s', (kind, sources) => {
    expectHits(kind, sources);
  });

  // `08.00-16.30` begins with a 0 and has eight digits, and is no number that anybody dials.
  it('leaves the hours of a day alone', () => {
    expectHits('phone', [
      'open 08.00-16.30, 8.00 - 16.00 and 09.15–24.00',
      '01/02/2023 08.00-16.00',
      // No quarter of an hour, no hour, and a number behind the hours.
      '«08.00-16.07»',
      '«08.00-25.00»',
      '08.00-16.«00 0701234567»',
    ]);
  });

  it('leaves 39 of 40 more honest texts alone', () => {
    const sellers = { identifiers: ['YV2RT40A9K', 'QX-9981-KL'], names: ['Nordhamn Marin AB'] };
    expect(moreHonestTexts).toHaveLength(40);
    const hit = moreHonestTexts.filter((text) => textIssues(text, sellers).length > 0);
    // The width of three buckets in one row of slashes: ten digits, by the letter of the rule.
    expect(hit).toEqual(moreHonestTexts.filter((text) => text.includes('300/500/1000')));
    expect(hit).toHaveLength(1);
  });
});

describe('listingTextIssues', () => {
  it('reads every string of a document and says where', () => {
    const base = listingDoc(1);
    const bad = 'x 0701234567';
    const doc = {
      ...base,
      words: { en: bad },
      facts: [{ label: { sv: bad }, value: { de: bad } }],
      equipment: ['fine', bad],
      condition: bad,
      usage: { amount: '070123456', measure: 'hours' as const, unit: bad },
      later: { deep: [bad] },
    };
    const found = listingTextIssues(doc, { identifiers: [] });
    expect(found.map((issue) => issue.path.join('.'))).toEqual(
      expect.arrayContaining([
        'words.en',
        'facts.0.label.sv',
        'facts.0.value.de',
        'equipment.1',
        'condition',
        'usage.amount',
        'usage.unit',
        'later.deep.0',
      ]),
    );
    expect(found.find((issue) => issue.path[0] === 'condition')).toEqual({
      kind: 'phone',
      at: 2,
      length: 10,
      path: ['condition'],
    });
  });
});

describe('hiddenNames', () => {
  it('is the two names and the domain of the address', () => {
    const profile = { ...marketProfile(1), name: 'N', legalName: 'L', email: 'a@example.com' };
    expect(hiddenNames(profile)).toEqual(['N', 'L', 'example.com']);
  });
});

describe('honest descriptions', () => {
  it('leaves at least 98 % of 300 alone', () => {
    const all = Object.values(honestTexts).flat();
    expect(all).toHaveLength(300);
    expect(new Set(all).size).toBe(300);
    for (const list of Object.values(honestTexts)) expect(list.length).toBeGreaterThanOrEqual(40);
    for (const text of all) {
      const count = text.split(/\s+/).length;
      expect(count, text).toBeGreaterThanOrEqual(15);
      expect(count, text).toBeLessThanOrEqual(60);
    }
    const sellers = { identifiers: ['ZZK4T9Q21X', 'QX-9981-KL'], names: ['Nordhamn Marin'] };
    const hit = all.flatMap((text) => {
      const issues = textIssues(text, sellers);
      const marks = issues.map((i) => `${i.kind} «${text.slice(i.at, i.at + i.length)}»`);
      return issues.length ? [`${marks.join(', ')}: ${text}`] : [];
    });
    console.log(`honest texts with a hit: ${hit.length} of ${all.length}\n${hit.join('\n')}`);
    expect(hit.length).toBeLessThanOrEqual(6);
  });
});

describe('linear work', () => {
  const sellers = { identifiers: ['ZZK4T9Q21X', 'AB12'], names: ['Nordhamn Marin'] };
  const repeated = (unit: string, length: number) =>
    unit.repeat(Math.ceil(length / unit.length)).slice(0, length);
  /** Microseconds of CPU for `times` calls, the best of 5 runs. */
  const best = (text: string, times: number) =>
    Math.min(
      ...Array.from({ length: 5 }, () => {
        const start = process.cpuUsage();
        for (let i = 0; i < times; i += 1) textIssues(text, sellers);
        const used = process.cpuUsage(start);
        return used.user + used.system;
      }),
    );

  it.each(['0 ', '+1-', 'a@', 'a.', '(at)', 'www.', '1/'])(
    '%j repeated',
    { timeout: 60_000 },
    (unit) => {
      const small = repeated(unit, 4_000);
      const large = repeated(unit, 32_000);
      let times = 1;
      while (best(small, times) < 4_000 && times < 1_000) times *= 2;
      const a = Math.max(best(small, times), 200);
      const b = Math.max(best(large, times), 200);
      expect(b / a, `${a} and ${b} microseconds`).toBeLessThanOrEqual(20);
    },
  );
});
