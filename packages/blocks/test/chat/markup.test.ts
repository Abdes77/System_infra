// The text of an assistant answer (step T13DS07; design part 13, 2.25 and 5.2 case 6): a little
// structure, and everything else as inert text. No node holds an address, whatever the text is,
// and hostile runs of markers parse in linear time.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Counted, WorkCounter } from '../../../../tools/test/work.ts';
import {
  type AnswerBlock,
  type AnswerInline,
  parseAnswerText,
} from '../../src/blocks/chat/markup.ts';
import { parseMarkdown } from '../../src/blocks/text/markdown.ts';

const text = (value: string): AnswerInline => ({ kind: 'text', text: value });
const bold = (...children: AnswerInline[]): AnswerInline => ({ kind: 'bold', children });
const italic = (...children: AnswerInline[]): AnswerInline => ({ kind: 'italic', children });
const paragraph = (...children: AnswerInline[]): AnswerBlock => ({ kind: 'paragraph', children });

/** The spans of a text that is one paragraph. */
function line(source: string): AnswerInline[] {
  const blocks = parseAnswerText(source);
  expect(blocks.map((b) => b.kind)).toEqual(['paragraph']);
  return (blocks[0] as Extract<AnswerBlock, { kind: 'paragraph' }>).children;
}

type AnyNode = AnswerBlock | AnswerInline;
const spansOf = (node: AnyNode): AnswerInline[] => {
  if (node.kind === 'list') return node.items.flat();
  return node.kind === 'text' ? [] : node.children;
};
/** Every node of the tree. */
const walk = (nodes: AnyNode[]): AnyNode[] => nodes.flatMap((n) => [n, ...walk(spansOf(n))]);
const visible = (nodes: AnyNode[]): string =>
  walk(nodes)
    .map((n) => (n.kind === 'text' ? n.text : ''))
    .join('');

const KINDS = ['heading', 'paragraph', 'list', 'text', 'bold', 'italic'];
const FIELDS = ['kind', 'level', 'ordered', 'items', 'children', 'text'];

/** No kind and no field of the tree can carry something a browser fetches or follows. */
function expectInert(blocks: AnswerBlock[]): void {
  for (const node of walk(blocks)) {
    expect(KINDS).toContain(node.kind);
    for (const field of Object.keys(node)) expect(FIELDS).toContain(field);
  }
}

describe('answer text: what is kept', () => {
  it('reads headings of three levels, not of four', () => {
    expect(parseAnswerText('# One\n## Two\n### Three\n#### Four')).toEqual([
      { kind: 'heading', level: 1, children: [text('One')] },
      { kind: 'heading', level: 2, children: [text('Two')] },
      { kind: 'heading', level: 3, children: [text('Three')] },
      paragraph(text('#### Four')),
    ]);
  });

  it('reads bulleted and numbered lists', () => {
    expect(parseAnswerText('- a\n- **b**\n\n1. _x_\n2. y')).toEqual([
      { kind: 'list', ordered: false, items: [[text('a')], [bold(text('b'))]] },
      { kind: 'list', ordered: true, items: [[italic(text('x'))], [text('y')]] },
    ]);
  });

  it('joins the lines of a paragraph and splits paragraphs at blank lines', () => {
    expect(parseAnswerText('first\nsecond\n\nthird')).toEqual([
      paragraph(text('first second')),
      paragraph(text('third')),
    ]);
  });

  it('reads bold and emphasis, nested both ways', () => {
    expect(line('a **b** _c_.')).toEqual([
      text('a '),
      bold(text('b')),
      text(' '),
      italic(text('c')),
      text('.'),
    ]);
    expect(line('**all _of_ it**')).toEqual([bold(text('all '), italic(text('of')), text(' it'))]);
    expect(line('_all **of** it_')).toEqual([italic(text('all '), bold(text('of')), text(' it'))]);
    expect(line('über _sehr_ gut, (_ja_)')).toEqual([
      text('über '),
      italic(text('sehr')),
      text(' gut, ('),
      italic(text('ja')),
      text(')'),
    ]);
  });

  it('takes CRLF, a lone CR and U+2028 as line breaks', () => {
    expect(parseAnswerText('# T\r\n\r\n- a\r\n- b\rc\u2028d')).toEqual([
      { kind: 'heading', level: 1, children: [text('T')] },
      { kind: 'list', ordered: false, items: [[text('a')], [text('b')]] },
      paragraph(text('c d')),
    ]);
  });

  it('gives nothing for an empty answer', () => {
    expect(parseAnswerText('')).toEqual([]);
    expect(parseAnswerText(' \r\n\n ')).toEqual([]);
  });

  it('keeps underscores inside words and single asterisks as written', () => {
    for (const source of [
      'field_one_two and SKU_1_',
      '2 * 3 * 4',
      '*not emphasis*',
      '_ a _',
      '2 ** 3 ** 4',
    ]) {
      expect(line(source)).toEqual([text(source)]);
    }
  });
});

describe('answer text: hostile input stays text', () => {
  it.each([
    ['an image tag with a handler', '<img src=x onerror=alert(1)>'],
    ['a script element', '<script>alert(1)</script>'],
    ['a markdown image', '![x](https://evil.example/a.png)'],
    ['a markdown link to a script', '[click](javascript:alert(1))'],
    ['a markdown link to another host', '[a](https://evil.example)'],
    ['a link whose label and target hold markers', '[**a** _b_](https://evil.example/_c_/**d**)'],
    ['a bare web address', 'https://evil.example/x.png'],
    ['an address holding markers', 'https://evil.example/_next_/a**b**c?q=_d_'],
    ['an address without a scheme', '//evil.example/_a_ and www.evil.example/_b_'],
    ['a data address', 'data:image/png;base64,iVBORw0KGgo_AAAA_'],
    ['an anchor element', '<a href="https://evil.example/_a_">go</a>'],
    ['entities', '&lt;img src=x&gt; &#60;script&#62;'],
    ['a code span', '`**not bold** <b> _x_`'],
    ['a code span between double backticks', '``a _b_ **c** ``'],
    ['unclosed markers', '**bold and _emphasis and `code and [a]( and ![b'],
  ])('%s', (_name, source) => {
    const blocks = parseAnswerText(source);
    expect(blocks).toEqual([paragraph(text(source))]);
    expectInert(blocks);
  });

  it('still reads bold and emphasis around an address or a link', () => {
    expect(line('**https://evil.example/a**.')).toEqual([
      bold(text('https://evil.example/a')),
      text('.'),
    ]);
    expect(line('_see www.evil.example_')).toEqual([italic(text('see www.evil.example'))]);
    expect(line('**[a](https://evil.example)**')).toEqual([
      bold(text('[a](https://evil.example)')),
    ]);
  });

  it('keeps the markers of a link target whole when a span stands around or after it', () => {
    const link = '[a](https://evil.example/_c_(_d_)/**e**)';
    expect(line(`_see ${link} now_`)).toEqual([italic(text(`see ${link} now`))]);
    expect(line(`**see ${link} now**`)).toEqual([bold(text(`see ${link} now`))]);
    expect(line(`${link} and **b**`)).toEqual([text(`${link} and `), bold(text('b'))]);
    expect(line(`${link}${link} _b_`)).toEqual([text(`${link}${link} `), italic(text('b'))]);
  });

  it('does not open a span with the markers an address ends in', () => {
    expect(line('https://evil.example/a** and **b**')).toEqual([
      text('https://evil.example/a** and '),
      bold(text('b')),
    ]);
  });

  it('T13D case 6: answer text with an image address, HTML, a markdown image and a link yields no node that can fetch', () => {
    const addresses = [
      'https://evil.example/pixel.png',
      'https://evil.example/tag.gif',
      'https://evil.example/md.png',
      'https://evil.example/page',
      'data:image/png;base64,iVBORw0KGgo=',
      'javascript:alert(1)',
    ];
    const [address, inTag, image, link, data, script] = addresses;
    const blocks = parseAnswerText(
      [
        `# See ${address}`,
        `<img src="${inTag}" onerror=alert(1)>`,
        '',
        `- **![x](${image})**`,
        `- _[page](${link})_`,
        '',
        `1. <a href="${script}">go</a> ${data}`,
      ].join('\n'),
    );
    expectInert(blocks);
    expect(walk(blocks).map((n) => n.kind)).toEqual(
      expect.arrayContaining(['heading', 'list', 'bold', 'italic']),
    );
    const shown = visible(blocks);
    for (const value of addresses) expect(shown).toContain(value);
  });
});

const fill = (unit: string, length: number) =>
  unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

// The proof is the work, counted (`work.ts`), not the time: a reading of the clock, or of the
// processor's time, says as much of the machine and of what else runs on it as of the parser, and
// this test was red on GitHub's machines twice with a parser that is linear. The counts are the same
// at every run (the memory to about 2 in 100). Each kind has a bound of its own, so that none hides
// in the sum of the others. The memory counts V8's own object sizes: a new Node may need new figures.
type Work = Omit<Counted<unknown>, 'result'>;
const KINDS_OF_WORK = ['code', 'matching', 'builtIn', 'memory'] as const;
/** At most this much per character of the text; the most today is 482, 27, 7.7 and 338. */
const MOST_PER_CHAR: Work = { code: 600, matching: 40, builtIn: 10, memory: 450 };
/** How much more work a character may be in a longer text; today it is never more. */
const GROWTH: Work = { code: 1.05, matching: 1.05, builtIn: 1.05, memory: 1.2 };
/** What the counter does not see (`===` of long strings): the best of these readings, in ms. */
const TRIPWIRE = { best: 150, readings: 30 };

describe('answer text: linear time', () => {
  const counter = new WorkCounter();
  let counted: typeof parseAnswerText;
  beforeAll(async () => {
    counter.start();
    vi.resetModules();
    ({ parseAnswerText: counted } = await import('../../src/blocks/chat/markup.ts'));
  });
  afterAll(() => counter.stop());

  it.each([
    ['asterisks', (n: number) => fill('*', n)],
    ['double asterisks before a letter', (n: number) => fill('**a ', n)],
    ['underscores', (n: number) => fill('_', n)],
    ['openings of emphasis', (n: number) => fill(' _a', n)],
    ['opening brackets', (n: number) => fill('[', n)],
    ['links without an end', (n: number) => fill('[a](', n)],
    ['whole links in one run', (n: number) => fill('[a](b)', n)],
    ['link targets of opening brackets', (n: number) => `[a]${fill('(', n)}`],
    ['hashes', (n: number) => fill('#', n)],
    ['heading lines', (n: number) => fill('# a\n', n)],
    ['list items', (n: number) => fill('- a\n', n)],
    ['list items without text', (n: number) => fill('- \n', n)],
    ['lines of one paragraph', (n: number) => fill('a\n', n)],
    ['paragraphs', (n: number) => fill('a\n\n', n)],
    ['backticks', (n: number) => fill('`', n)],
    ['an address before a run of markers', (n: number) => `//${fill('_*', n)}a`],
    ['bold spans without a space', (n: number) => fill('**a**', n)],
    [
      'a line separator after a long gap',
      (n: number) => `# a${' '.repeat(n / 2)}${fill('a', n / 2)}\u2028b`,
    ],
    [
      'a line separator after a heading of spaces',
      (n: number) => `#${' '.repeat(n / 2)}${fill('a', n / 2)}\u2028b`,
    ],
  ])(
    '%s',
    (_name, build) => {
      let shortest: Work | undefined;
      for (const length of [4_000, 8_000, 32_000]) {
        const source = build(length);
        const { result, ...work } = counter.count(() => counted(source), 1_000 * length);
        // The counted run is the parse a user gets.
        expect(result).toEqual(parseAnswerText(source));
        const perChar = {
          code: work.code / source.length,
          matching: work.matching / source.length,
          builtIn: work.builtIn / source.length,
          memory: work.memory / source.length,
        };
        shortest ??= perChar;
        // Checked length by length: a parser that is not linear is not asked for the longest text.
        for (const kind of KINDS_OF_WORK) {
          expect(perChar[kind], `${kind}, ${length}`).toBeLessThanOrEqual(MOST_PER_CHAR[kind]);
          expect(perChar[kind], `${kind}, ${length}`).toBeLessThanOrEqual(
            GROWTH[kind] * shortest[kind],
          );
        }
      }
      // One quick reading is enough, so a busy machine turns nothing red: only a parser that is never
      // quick does (today 5 to 35 ms, most of it the optimizing compilers being off).
      const source = build(64_000);
      let best = Infinity;
      for (let i = 0; i < TRIPWIRE.readings && best > TRIPWIRE.best; i += 1) {
        const start = performance.now();
        parseAnswerText(source);
        best = Math.min(best, performance.now() - start);
      }
      expect(best).toBeLessThanOrEqual(TRIPWIRE.best);
      // Counting takes 0.5 to 2 s; the default limit of 5 s would be a clock again on a busy machine.
    },
    120_000,
  );
});

describe('the text block keeps its own mode', () => {
  it('still builds links and code spans, and reads *emphasis*', () => {
    expect(parseMarkdown('[a](https://x.example) `c` *i* [b](ftp:x)')).toEqual([
      {
        kind: 'paragraph',
        children: [
          { kind: 'link', href: 'https://x.example', children: [{ kind: 'text', text: 'a' }] },
          { kind: 'text', text: ' ' },
          { kind: 'code', text: 'c' },
          { kind: 'text', text: ' ' },
          { kind: 'italic', children: [{ kind: 'text', text: 'i' }] },
          { kind: 'text', text: ' ' },
          { kind: 'text', text: 'b' },
        ],
      },
    ]);
  });
});
