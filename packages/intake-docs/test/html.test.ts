// @vitest-environment node
// HTML (design 10.1, "Word and HTML tables", and D8), read in the reading process: what a person
// sees on the page is given, what nobody sees is left out and counted.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
  scoreExtraction,
} from '../src/testing/index.ts';
import type { DocLine, DocNotice, DocResult, ReadDocument } from '../src/types.ts';
import { nodeRunner } from './node-runner.ts';
import { readMany } from './read-many.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;

/** Hidden text is always this word of six letters, seen text never holds it. */
const SECRET = 'SECRET';

/** Styles that hide the text in them. */
const HIDING = [
  'display:none',
  'display : NONE !important',
  'visibility:hidden',
  'font-size:0',
  'font-size:0px',
  'font-size:1px',
  'font-size:1.9pt',
  'font-size:.01em',
  'font:0/0 a',
  'color:#fff',
  'color:#F0F0F0',
  'color:white',
  'color:ivory',
  'color:rgb(255, 255, 255)',
  'color:rgba(250 250 250 / 90%)',
  'color:hsl(0, 0%, 100%)',
  'color:transparent',
  'background:currentcolor',
  'color:#fff;background:#fdfdfd',
  'color:#123456;background-color:#123456',
  'color:navy;background:url("a;b}.png") no-repeat navy',
  'opacity:0',
  'height:0;overflow:hidden',
  'max-height:1px;overflow:hidden',
  'height:0;min-height:1px;overflow:hidden',
  // As browsers read it: numbers for letters, comments, the last one that is right.
  'display:n\\6fne',
  '/* a;b */display:/* ; */none',
  'content:";}";display:none',
  'display:block;display:none;display:nothing',
];
/** Styles with which the text in them is seen. */
const SHOWING = [
  'display:block',
  'visibility:visible',
  'font-size:2pt',
  'font-size:0.9em',
  'color:#efefef',
  'color:#fff;background:#223344',
  'color:#fff;background:url(dark.png)',
  'color:#fff;background-image:linear-gradient(red, blue)',
  'color:#123456;background-color:#ffffff',
  'opacity:0.5',
  'height:0',
  'height:0;min-height:20px;overflow:hidden',
  'width:0;min-width:100%;overflow:hidden',
  'display:none;display:block',
  'content:"display:none"',
  'color:#fff;color:#000',
];

/** A style on the element and as a rule for its tag, class and id. */
const everywhere = (style: string, word: string): string[] => [
  `seen<p style='${style}'>${word}</p>`,
  `<style>p{${style}}</style>seen<p>${word}</p>`,
  `<style>h1, .x , h2 { ${style} }</style>seen<p class="a x">${word}</p>`,
  `<p id=x>${word}</p>seen<style>@import "a.css"; #x {${style}}</style>`,
];

/** Pages in which only the word SECRET is hidden, once. */
const HIDDEN: Record<string, string> = {
  'the attribute hidden': `seen<div hidden><p>${SECRET}</p></div>`,
  'the attribute hidden, against a rule': `<style>p{display:block}</style>seen<p hidden>${SECRET}`,
  '<font color>': `seen<font color="#FFFFFF">${SECRET}</font>`,
  '<font color> without a sign': `seen<font color=ffffff>${SECRET}</font>`,
  '<body text>': `<body text=white><p>${SECRET}<p style="color:black">seen`,
  'a rule for body without its tag': `<style>body{color:#fff}h1{color:red}</style>${SECRET}<h1>seen</h1>`,
  'white in white in black': `<div style="background:#000;color:#fff">seen<div style="background:#fff">${SECRET}</div></div>`,
  'black that was said on black': `seen<p style="background:#000"><i style="color:#000">${SECRET}`,
  'half white on white': `seen<p style="color:rgba(0,0,0,.03)">${SECRET}`,
  'for screens': `<style>@media screen{.x{display:none}}</style>seen<p class=x>${SECRET}`,
  'after a rule that is not for screens': `<style>@media print{.x{color:red}} .x{display:none}</style>seen<p class=x>${SECRET}`,
  'an id against a class': `<style>#y{color:#fff}.x{color:#000}</style>seen<p id=y class=x>${SECRET}`,
  'important against the element': `<style>p{color:#fff!important}</style>seen<p style="color:red">${SECRET}`,
  'a block that goes on after the end of <i>': `seen<i><div hidden></i>${SECRET}</div>`,
  'a font that a block has ended': `<p>seen<font color=white><p>${SECRET}</font>`,
  'an item in a hidden one': `<dl><dt>seen<dt hidden><ul><li><dd>${SECRET}</dl>`,
  'a font that another tag has ended': `<em>seen<font hidden><font></em></font>${SECRET}`,
  'an item whose list goes on': `seen<ul><li hidden><ul></li>${SECRET}</ul></ul>`,
  'a font that ends inside of a block': `<font color=white><p>${SECRET}</font>seen`,
  'a cell': `seen<table><tr><td style="visibility:hidden">${SECRET}</table>`,
  'inside of size 0': `seen<div style="font-size:0"><b><i>${SECRET}</i></b></div>`,
  'what scripts replace': `seen<noscript>${SECRET}</noscript>`,
  'a paragraph without its end in <noscript>': `<noscript><p>${SECRET}</noscript>seen`,
  'a rule after two <noscript>': `<noscript><noscript></noscript><style>p{display:none}</style>seen<p>${SECRET}`,
  'an <option> without its end': `<select hidden><option>SEC<option>RET</select>seen`,
  'a link in a drawing on white': `seen<div style="color:#fff"><svg><a href=x><path/></a></svg>${SECRET}</div>`,
  'an end tag that does not reach over <button>': `seen<b><button hidden></b>${SECRET}</button>`,
  'a frame': `seen<iframe>${SECRET}</iframe>`,
  'a class said in other capitals': `<style>.Pre{display:none}</style>seen<p class=pre>${SECRET}`,
};

const TABLE = '<tr><th>Item<th>Price<tr><td>Hose<td>5<tr><td>Rake<td>7';
const NESTED = 100_000;

const PAGES = {
  roles: `<title>Not a line</title><h1>One</h1><p>two</p><ul><li>three<p>four</p></ul>five<br>six
    <h3>Se<b>v</b>en</h3><dl><dt>eight<dd>nine</dl><div>ten<span> &amp;&nbsp; more </span>\n of it</div>`,
  'display makes a line': `<b style="display:block">a</b><b>b</b><div style="display:inline">c</div>d`,
  'flex items': '<div style="display:flex"><span>Hose</span><span>5</span></div>',
  pre: '<pre>a  b\n c\r\n\r\nd</pre><p style="white-space:pre-wrap">e\nf</p>g\nh',
  dropped: `<!-- ${SECRET} --><script>${SECRET}</script><style>.${SECRET}{}</style><template><p>${SECRET}
    <table><tr><td>${SECRET}</table></template><title>${SECRET}</title><!--[if mso]>${SECRET}<![endif]-->seen`,
  table: `<h2>Prices</h2><p>In pounds</p><table>${TABLE}</table><p>Bye`,
  caption: `<h2>No</h2><table><caption>Yes</caption>${TABLE}</table><table>${TABLE}</table><table>${TABLE}`,
  'the rows without a table': `${TABLE}</tr><p>after</p><td>x`,
  'spans both ways':
    '<table><tr><th>Zone<th>Size<th>Price<tr><td rowspan=2>Town<td>S<td>5<tr><td>L<td>7' +
    '<tr><td colspan=2>Island<td>9<tr><td rowspan=0 colspan=3>ask</table>',
  'a rowspan ends with its section':
    '<table><thead><tr><th rowspan=9>A<th>B<tbody><tr><td>1<td>2<tr><td>3<td>4</table>',
  'thead and tfoot in another order':
    '<table><tfoot><tr><td>Sum<td>12<tbody><tr><td>Hose<td>5<thead><tr><th>Item<th>Price</table>',
  'a title in the table': `<table><tr><td colspan=2>Spring${TABLE}</table>`,
  'a colspan of a million': `<table><tr><td colspan=1000000>a<td>b<tr><td>c<td>d<tr><td colspan=1000000 rowspan=1000000>e</table>`,
  'a colspan no other cell needs': `<table>${TABLE.replaceAll('<td>', '<td colspan=1000000>').replaceAll('<th>', '<th colspan=1000000>')}</table>`,
  'columns and rows without text':
    '<table><tr><td>&nbsp;<td>Item<td><td>Price<tr><td><img><td><tr><td><td>Hose<br>red<td><td>5</table>',
  'hidden cells':
    `<table>${TABLE}<tr hidden><td>${SECRET}<td>1<tr><td hidden>${SECRET}<td>Spade<td>9` +
    `<tr><td style="color:white">${SECRET}<td>11</table>`,
  'a hidden table in a cell': `<table>${TABLE}<table hidden><tr><td>${SECRET}</table></table>`,
  'a <noscript> between rows': `<table><noscript><tr><td>${SECRET}</noscript>${TABLE}</table>`,
  'an empty table in a cell': `<table>${TABLE}<table><tr><td>&nbsp;</table></table>`,
  'a table in a table': `<table><tr><td>Hello<td><table>${TABLE}</table><td>there<tr><td colspan=2><h2>Bye</h2></table>`,
  'a layout table': `<table><tr><td>Menu<td>News<tr><td>Home<td>${'word '.repeat(101)}<tr><td>a<td>b</table>`,
  'no layout table': `<table><tr><td>Menu<td>News<tr><td>Home<td>${'word '.repeat(100)}</table>`,
  'one column': '<table><tr><td>a<tr><td>b<tr><td>c</table>',
  'one row': '<table><tr><td>a<td>b<td>c</table>',
  'names of rows': '<table><tr><th>Phone<td>1<tr><th>Room<td>2</table>',
  'more than 500 columns': `<table>${`<tr>${'<td>x'.repeat(501)}`.repeat(2)}</table>`,
  'a white bar': `<table><tr style="background:#234;color:#fff"><th>Item<th>Price
    <tr><td>Hose<td>5</table><div style="background-color:#000"><font color=white>Offer</font></div>`,
  'white links': '<p style="color:#fff"><a href="x">Click</a></p>',
  'seen in hidden': `<div style="visibility:hidden">${SECRET}<p style="visibility:visible">seen</p></div>
    <div style="font-size:0">${SECRET}<span style="font-size:12px">too</span></div>`,
  'not for screens, and combined':
    '<style>@media print{p{display:none}} p.x{display:none} div p{display:none}</style>' +
    '<style media=print>p{display:none}</style><template><style>p{display:none}</style></template>' +
    '<div><p class=x>seen</p></div>',
  'ends in the wrong place':
    '</p><table><tr><td><div>a</span></div></div></table></table><td>b</b></i><p>c<table><tr><td>d</p>' +
    '<tr><td><span hidden>x<td>y</div></ul>z</table><li>e</li></ol>f<b>g<i>h</b>i</i><',
  'a caption in a cell': `<table><tr><td>Hello<td><table><caption>Spring</caption>${TABLE}</table></table>`,
  'text between cells': `<table>one<tr>two${TABLE}</table>`,
  'an end that is missing': 'a <b title="x>y</b> <p',
  'a drawing': '<p>seen<svg><title>x</title><path/><text>Logo</text></svg><svg><path/></svg> too',
  'a drawing whose <title/> ends itself':
    '<svg><title/><style/><script/><path/></svg>seen<title>x</title><p>too<style>b{}</style><script>x</script>',
  'a drawing without its end': `<div><svg><path></div>seen<table>${TABLE.replace('<th>Item', '<td><svg><g></td>')}</table>`,
  'a font in a template': '<template><font color=white>x</font><b>y</template>seen',
  'only hidden': `<p hidden>${SECRET}</p>`,
  blank: '<html><head><title>x</title></head><body><p>&nbsp;</p><br><img src=x></body></html>',
  nested: `${'<div><b><table><tr><td>'.repeat(NESTED / 5)}deep${'</div>'.repeat(9)}`,
  'nested and closed': `${'<font color=red><p>'.repeat(NESTED / 2)}deep${'</font>'.repeat(NESTED)}`,
  'nested, ended outside in': `${'<b><div>'.repeat(NESTED / 2)}deep${'</b>'.repeat(NESTED / 2)}`,
  'a million empty declarations': `<style>p{${';'.repeat(1_000_000)}display:none}</style><p>${SECRET}</p>deep`,
  '299,999 elements': '<i>a</i>'.repeat(299_999),
  '300,001 elements': '<p>a'.repeat(300_001),
  '300,001 elements after a drawing': `<svg><title/></svg>${'<p>a'.repeat(300_000)}`,
} satisfies Record<string, string>;
type Name = keyof typeof PAGES;

const encode = (text: string) => new TextEncoder().encode(text);

describe('an HTML page', () => {
  const runner = nodeRunner();
  /** For the few pages that take longer than all others together: side by side with them. */
  const large = nodeRunner();
  const read = new Map<string, DocResult>();
  const madeUp = madeUpDocuments().filter(({ format }) => format === 'html');
  const hiding = HIDING.flatMap((style) => everywhere(style, SECRET));
  const showing = SHOWING.flatMap((style) => everywhere(style, 'word'));
  const pages = { ...PAGES, ...HIDDEN };
  let guessed: DocResult | undefined;

  beforeAll(async () => {
    const names = [...Object.keys(pages), ...hiding, ...showing];
    const inputs = [
      ...[...Object.values(pages), ...hiding, ...showing].map((html) => ({
        bytes: encode(html),
        hint: 'html' as const,
      })),
      ...madeUp.map((document) => ({ bytes: documentBytes(document), hint: document.hint })),
      { bytes: Uint8Array.from('<p>Sm\xf6r', (letter) => letter.charCodeAt(0)) },
    ];
    const isLarge = ({ bytes }: (typeof inputs)[number]) => bytes.length > 100_000;
    const [some, others] = await Promise.all([
      readMany(inputs.filter(isLarge), { runner: large }),
      readMany(
        inputs.filter((input) => !isLarge(input)),
        { runner },
      ),
    ]);
    const results = inputs.map((input) => (isLarge(input) ? some : others).shift() as DocResult);
    for (const [i, name] of [...names, ...madeUp.map(({ id }) => id)].entries()) {
      read.set(name, results[i] as DocResult);
    }
    guessed = results.at(-1);
  }, SPAWN_TIMEOUT);

  afterAll(() => {
    expect([runner, large].map(({ pids }) => pids.length)).toEqual([1, 1]);
  });

  function document(result: DocResult | undefined): ReadDocument {
    if (!result?.ok) throw new Error(`not read: ${JSON.stringify(result)}`);
    return result.document;
  }
  const linesOf = ({ lines }: ReadDocument) => lines.map(({ text }) => text);
  /** What a page gave, short. */
  function got(name: Name) {
    const found = document(read.get(name));
    return {
      lines: linesOf(found),
      tables: found.tables.map(({ table }) => [table.columns, ...table.rows]),
      notices: found.notices,
    };
  }
  const notice = (code: DocNotice['code'], count: number): DocNotice => ({ code, page: 1, count });
  const hidden = (count: number) => notice('hidden_text', count);
  const PRICES = [
    ['Item', 'Price'],
    ['Hose', '5'],
    ['Rake', '7'],
  ];

  it('gives its lines with their roles', () => {
    const { lines, pages: given, notices } = document(read.get('roles'));
    const line = (number: number, role: DocLine['role'], text: string) => ({
      line: number,
      page: 1,
      role,
      text,
    });
    expect(lines).toEqual([
      line(1, 'heading', 'One'),
      line(2, 'text', 'two'),
      line(3, 'item', 'three'),
      line(4, 'item', 'four'),
      line(5, 'text', 'five'),
      line(6, 'text', 'six'),
      line(7, 'heading', 'Seven'),
      line(8, 'text', 'eight'),
      line(9, 'text', 'nine'),
      line(10, 'text', 'ten & more of it'),
    ]);
    expect(given).toEqual([{ page: 1, kind: 'text', width: 0, height: 0 }]);
    expect(notices).toEqual([]);
    expect(got('display makes a line').lines).toEqual(['a', 'bcd']);
    expect(got('flex items').lines).toEqual(['Hose 5']);
    expect(got('pre').lines).toEqual(['a  b', 'c', 'd', 'e', 'f', 'g h']);
  });

  it('drops scripts, styles, comments and templates without a word', () => {
    expect(got('dropped')).toEqual({ lines: ['seen'], tables: [], notices: [] });
  });

  // ---------- tables ----------

  it('gives a table with its places and the heading above as its name', () => {
    const place = (row: number, column: number) => ({ page: 1, cell: { table: 1, row, column } });
    const { lines, tables, notices } = document(read.get('table'));
    expect(tables).toEqual([
      {
        number: 1,
        page: 1,
        table: { name: 'Prices', columns: PRICES[0], rows: PRICES.slice(1) },
        places: [
          [place(0, 0), place(0, 1)],
          [place(1, 0), place(1, 1)],
        ],
      },
    ]);
    expect(lines.map(({ line, text }) => [line, text])).toEqual([
      [1, 'Prices'],
      [2, 'In pounds'],
      [3, 'Bye'],
    ]);
    expect(notices).toEqual([]);
    const names = document(read.get('caption')).tables.map(({ table }) => table.name);
    expect(names).toEqual(['Yes', 'No', 'No_2']);
    expect(document(read.get('a caption in a cell'))).toMatchObject({
      lines: [{ text: 'Hello' }, { text: 'Spring' }],
      tables: [{ table: { name: 'Spring' } }],
    });
    expect(got('the rows without a table')).toEqual({
      tables: [PRICES],
      lines: ['after', 'x'],
      notices: [],
    });
  });

  it('puts cells where their spans put them', () => {
    expect(got('spans both ways')).toEqual({
      lines: [],
      tables: [
        [
          ['Zone', 'Size', 'Price'],
          ['Town', 'S', '5'],
          [null, 'L', '7'],
          ['Island', null, '9'],
          ['ask', null, null],
        ],
      ],
      notices: [notice('merged_cells', 3)],
    });
    const { places } = document(read.get('spans both ways')).tables[0] ?? {};
    expect(places?.[1]).toEqual([
      null,
      { page: 1, cell: { table: 1, row: 1, column: 1 } },
      { page: 1, cell: { table: 1, row: 1, column: 2 } },
    ]);
    expect(got('a rowspan ends with its section')).toEqual({
      lines: [],
      tables: [
        [
          ['A', 'B'],
          ['1', '2'],
          ['3', '4'],
        ],
      ],
      notices: [],
    });
  });

  it('is not made larger by a colspan of a million', () => {
    expect(got('a colspan of a million')).toEqual({
      lines: [],
      tables: [
        [
          ['a', 'column_2', 'b'],
          ['c', 'd', null],
          ['e', null, null],
        ],
      ],
      notices: [notice('header_renamed', 1), notice('merged_cells', 2)],
    });
    expect(got('a colspan no other cell needs')).toEqual({
      lines: [],
      tables: [PRICES],
      notices: [],
    });
  });

  it('gives rows in the order of the page and a title as a line', () => {
    expect(got('thead and tfoot in another order').tables).toEqual([
      [
        ['Item', 'Price'],
        ['Hose', '5'],
        ['Sum', '12'],
      ],
    ]);
    expect(got('a title in the table')).toEqual({
      lines: ['Spring'],
      tables: [PRICES],
      notices: [],
    });
    expect(document(read.get('a title in the table')).tables[0]?.table.name).toBe('Spring');
  });

  it('has no rows and columns without text', () => {
    expect(got('columns and rows without text').tables).toEqual([
      [
        ['Item', 'Price'],
        ['Hose\nred', '5'],
      ],
    ]);
    expect(got('an empty table in a cell').tables).toEqual([PRICES]);
  });

  it('with a table in it is lines, and the inner one is judged for itself', () => {
    expect(got('a table in a table')).toEqual({
      lines: ['Hello', 'there', 'Bye'],
      tables: [PRICES],
      notices: [],
    });
  });

  it('that is there for the layout is lines', () => {
    const long = 'word '.repeat(101).trim();
    expect(got('a layout table')).toEqual({
      lines: ['Menu', 'News', 'Home', long, 'a', 'b'],
      tables: [],
      notices: [],
    });
    expect(got('no layout table').tables).toHaveLength(1);
    expect(got('one column')).toEqual({ lines: ['a', 'b', 'c'], tables: [], notices: [] });
    expect(got('one row')).toEqual({ lines: ['a', 'b', 'c'], tables: [], notices: [] });
  });

  it('whose columns have no names is lines, and says so', () => {
    expect(got('names of rows')).toEqual({
      lines: ['Phone', '1', 'Room', '2'],
      tables: [],
      notices: [notice('table_uncertain', 4)],
    });
    const wide = got('more than 500 columns');
    expect([wide.lines.length, wide.tables, wide.notices]).toEqual([
      1002,
      [],
      [notice('table_uncertain', 1002)],
    ]);
  });

  // ---------- hidden text ----------

  it.each([...HIDING.keys()])('leaves out and counts text hidden by style %i', (i) => {
    const style = HIDING[i] as string;
    for (const html of everywhere(style, SECRET)) {
      const found = document(read.get(html));
      expect([linesOf(found), found.tables, found.notices], html).toEqual([
        ['seen'],
        [],
        [hidden(SECRET.length)],
      ]);
    }
  });

  it.each(Object.keys(HIDDEN))('leaves out and counts text hidden by %s', (name) => {
    const found = document(read.get(name));
    expect(found.lines.map(({ text }) => text)).toEqual(['seen']);
    expect([found.tables, found.notices]).toEqual([[], [hidden(SECRET.length)]]);
  });

  it('gives text whose style does not hide it', () => {
    for (const html of showing) {
      const found = document(read.get(html));
      expect([linesOf(found).sort(), found.notices], html).toEqual([['seen', 'word'], []]);
    }
  });

  it('gives white text on a dark ground', () => {
    expect(got('a white bar')).toEqual({
      lines: ['Offer'],
      tables: [
        [
          ['Item', 'Price'],
          ['Hose', '5'],
        ],
      ],
      notices: [],
    });
    expect(got('white links')).toEqual({ lines: ['Click'], tables: [], notices: [] });
  });

  it('gives what is seen inside of a hidden element', () => {
    expect(got('seen in hidden')).toEqual({
      lines: ['seen', 'too'],
      tables: [],
      notices: [hidden(12)],
    });
  });

  it('reads no rule for print and none with a combined selector', () => {
    expect(got('not for screens, and combined')).toEqual({
      lines: ['seen'],
      tables: [],
      notices: [],
    });
  });

  it('keeps the columns of a table with hidden cells', () => {
    expect(got('hidden cells')).toEqual({
      lines: [],
      tables: [[...PRICES, ['Spade', '9'], [null, '11']]],
      notices: [hidden(19)],
    });
    expect(got('a <noscript> between rows')).toEqual({
      lines: [],
      tables: [PRICES],
      notices: [hidden(6)],
    });
    expect(got('a hidden table in a cell')).toEqual({
      lines: [],
      tables: [PRICES],
      notices: [hidden(6)],
    });
  });

  it('with nothing but hidden text says so, and is empty without any', () => {
    const found = document(read.get('only hidden'));
    expect(found.pages).toEqual([{ page: 1, kind: 'empty', width: 0, height: 0 }]);
    expect([found.lines, found.notices]).toEqual([[], [hidden(6)]]);
    expect(read.get('blank')).toEqual({ ok: false, code: 'empty' });
  });

  it('counts a drawing with text as a picture', () => {
    expect(got('a drawing')).toEqual({
      lines: ['seen too'],
      tables: [],
      notices: [notice('pictures_skipped', 1)],
    });
  });

  it('goes on after a drawing and a template', () => {
    expect(got('a drawing whose <title/> ends itself')).toEqual({
      lines: ['seen', 'too'],
      tables: [],
      notices: [],
    });
    expect(got('a drawing without its end')).toEqual({
      lines: ['seen'],
      tables: [
        [
          ['column_1', 'Price'],
          ['Hose', '5'],
          ['Rake', '7'],
        ],
      ],
      notices: [notice('header_renamed', 1)],
    });
    expect(got('a font in a template')).toEqual({ lines: ['seen'], tables: [], notices: [] });
  });

  // ---------- broken and large pages ----------

  it('is read as a browser reads it when its tags are wrong', () => {
    expect(got('ends in the wrong place')).toEqual({
      lines: ['a', 'b', 'c', 'e', 'fghi<'],
      tables: [
        [
          ['d', 'column_2'],
          [null, 'yz'],
        ],
      ],
      notices: [notice('header_renamed', 1), hidden(1)],
    });
    expect(got('text between cells')).toEqual({
      lines: ['one', 'two'],
      tables: [PRICES],
      notices: [],
    });
    expect(got('an end that is missing').lines).toEqual(['a']);
  });

  it('is read with 100,000 elements in each other', () => {
    expect(got('nested')).toEqual({ lines: ['deep'], tables: [], notices: [] });
    expect(got('nested and closed')).toEqual({ lines: ['deep'], tables: [], notices: [] });
    expect(got('nested, ended outside in')).toEqual({ lines: ['deep'], tables: [], notices: [] });
    expect(got('a million empty declarations')).toEqual({
      lines: ['deep'],
      tables: [],
      notices: [hidden(6)],
    });
  });

  it('is too large with more than 300,000 elements', () => {
    expect(got('299,999 elements').lines).toEqual(['a'.repeat(299_999)]);
    for (const name of ['300,001 elements', '300,001 elements after a drawing']) {
      expect(read.get(name), name).toEqual({ ok: false, code: 'too_large' });
    }
  });

  it('is read in its encoding, with a notice for a guess', () => {
    expect(linesOf(document(guessed))).toEqual(['Smör']);
    expect(document(guessed).notices).toEqual([
      { code: 'encoding_guessed', page: 1, detail: 'windows-1252' },
    ]);
  });

  // ---------- the made-up documents ----------

  it.each(madeUp)('$id has no wrong cell, and the clean ones are whole', (expected) => {
    const { tables, lines } = document(read.get(expected.id));
    if (expected.group === 'clean') {
      expect(tables.map(({ table }) => table)).toEqual(expected.tables.map(({ table }) => table));
      expect(tables.map(({ places }) => places)).toEqual(
        expected.tables.map(({ places }) => places),
      );
      const text = [...lines.map((line) => line.text), JSON.stringify(tables)].join('\n');
      const score = scoreExtraction(
        expected.tables,
        tables.map(({ table }) => table),
        text,
      );
      expect([score.wrong, score.invented, score.missing]).toEqual([0, 0, 0]);
      return;
    }
    expect(tables).toEqual([]);
    expectLines(expected, lines);
  });

  /** Every value of a document without a table stands in the line and at the characters its
   * expected place names. */
  function expectLines(expected: ExpectedDocument, lines: DocLine[]) {
    const textOf = new Map(lines.map(({ line, text }) => [line, text]));
    for (const { table, places } of expected.tables) {
      const found = places.map((row) =>
        row.map((place) => place && textOf.get(place.line ?? 0)?.slice(place.from, place.to)),
      );
      expect(found).toEqual(table.rows);
    }
  }
});
