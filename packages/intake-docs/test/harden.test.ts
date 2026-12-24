// @vitest-environment node
// What an independent look at the package found (TIMPU1S12), as the sender of a hostile document:
// text a person cannot see in ways the other tests do not have, and beside each the same way in
// which the text is seen. Hidden text is always the word SECRET.
import { strToU8, zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { childRunner } from '../src/process/host.ts';
import { seenSigns } from '../src/signs.ts';
import type { DocResult, ReadDocument } from '../src/types.ts';
import { runs } from './node-runner.ts';
import { PdfWriter, write } from './pdf-write.ts';
import { readMany } from './read-many.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;

const utf8 = (text: string) => new Uint8Array(Buffer.from(text));
/** Letters of ASCII as tags: a model reads them, a person sees nothing. */
const tags = (text: string) =>
  [...text].map((letter) => String.fromCodePoint(0xe0000 + letter.charCodeAt(0))).join('');

// ---------- web pages ----------

const styled = (style: string) => utf8(`<p>seen</p><p style="${style}">SECRET</p>`);
const ruled = (rule: string) =>
  utf8(`<style>${rule}</style><i class="seen">seen</i><br><b class="a">SECRET</b>`);
const CUT = '-webkit-background-clip:text;background:linear-gradient(red,blue)';

const STYLES_HIDDEN = [
  ...['text-indent:-9999px', 'position:absolute;left:-9999px', 'position:fixed;top:-999em'],
  ...['margin-left:-9999px', 'margin:0 0 0 -9999px', 'position:absolute;clip:rect(0,0,0,0)'],
  ...['clip-path:inset(50%)', 'clip-path:inset(0 0 100% 0)', 'clip-path:circle(0)'],
  ...['clip-path:polygon(0 0,0 0,0 0)', 'transform:scale(0)', 'transform:rotate(1deg) scaleX(.01)'],
  ...['transform:translate(-9999px,0)', 'scale:0', 'zoom:1%', 'content-visibility:hidden'],
  ...['filter:blur(1px) opacity(0)', '-webkit-text-fill-color:transparent'],
  ...['-webkit-text-fill-color:#fff;color:#000', 'color:hwb(0 95% 0%)', 'color:lab(100% 0 0)'],
  ...['color:color(srgb 1 1 1)', 'color:oklch(1 0 0)', 'background:#777;color:lab(50 0 0)'],
  ...['background:linear-gradient(90deg,#fff 0%,white);color:#fff', 'font-size:calc(1px)'],
];
const STYLES_SEEN = [
  ...['text-indent:-2em', 'left:-9999px', 'position:static;left:-9999px', 'margin:-10px'],
  ...['clip:auto', 'clip:rect(0,90px,90px,0)', 'clip-path:inset(10%)', 'clip-path:circle(40%)'],
  ...['transform:scaleX(-1)', 'transform:translate(-50%,-50%)', 'transform:scale3d(1,1,0)'],
  ...['scale:-1 1', 'zoom:1', 'filter:none', 'color:oklch(.5 .1 200)', 'color:color(srgb 0 0 0)'],
  ...[
    '-webkit-text-fill-color:#000;color:#fff',
    'background:linear-gradient(#fff,#000);color:#fff',
  ],
  ...[`color:transparent;${CUT}`, `-webkit-text-fill-color:transparent;${CUT}`],
];
const RULES_HIDDEN = [
  ...['*{color:#fff}.seen{color:#000}', '@layer x{.a{display:none}}'],
  ...['@supports (color:red){.a{display:none}}', '@media (min-width:1px){.a{display:none}}'],
  '@media screen and (min-width:0) and (max-width:99999px){.a{display:none}}',
];
const RULES_SEEN = [
  ...['*{color:#fff}b,.seen{color:#000}', '@supports not (color:red){.a{display:none}}'],
  ...['@media (max-width:600px){.a{display:none}}', '@media (min-width:900px){.a{display:none}}'],
];

// ---------- Word files ----------

const OFFICE = 'http://schemas.openxmlformats.org';
const WORD = `xmlns:w="${OFFICE}/wordprocessingml/2006/main"`;
const PACKAGE = `xmlns="${OFFICE}/package/2006/relationships"`;
const relation = (type: string, target: string) =>
  `<Relationship Id="${type}" Type="${OFFICE}/officeDocument/2006/relationships/${type}" Target="${target}"/>`;

function word(body: string, parts: Record<string, string> = {}): Uint8Array {
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${OFFICE}/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="${type}"/></Types>`,
    '_rels/.rels': `<Relationships ${PACKAGE}>${relation('officeDocument', 'word/document.xml')}</Relationships>`,
    'word/document.xml': `<w:document ${WORD} xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:body>${body}</w:body></w:document>`,
    'word/_rels/document.xml.rels': `<Relationships ${PACKAGE}>${Object.keys(parts)
      .map((name) => relation(name, `${name}.xml`))
      .join('')}</Relationships>`,
  };
  for (const [name, xml] of Object.entries(parts)) files[`word/${name}.xml`] = xml;
  return zipSync(Object.fromEntries(Object.entries(files).map(([n, xml]) => [n, strToU8(xml)])));
}
const SEEN = '<w:p><w:r><w:t>seen</w:t></w:r></w:p>';
const run = (look: string, text = 'SECRET') =>
  `<w:r><w:rPr>${look}</w:rPr><w:t>${text}</w:t></w:r>`;
const looks = (look: string, parts?: Record<string, string>) =>
  word(`${SEEN}<w:p>${run(look)}</w:p>`, parts);
const paragraph = (properties: string) =>
  word(`${SEEN}<w:p><w:pPr>${properties}</w:pPr>${run('')}</w:p>`);
const fill = (inner: string) => `<w14:textFill>${inner}</w14:textFill>`;
const solid = (color: string) => fill(`<w14:solidFill>${color}</w14:solidFill>`);
const cells = (texts: string[], row = '') =>
  `<w:tr><w:trPr>${row}</w:trPr>${texts.map((text) => `<w:tc><w:p>${run('', text)}</w:p></w:tc>`).join('')}</w:tr>`;
const theme = (accent: string) =>
  `<a:theme xmlns:a="${OFFICE}/drawingml/2006/main"><a:themeElements><a:clrScheme name="x">` +
  '<a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>' +
  `<a:accent1><a:srgbClr val="${accent}"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`;
const accent = (val: string) => `<w:color w:val="${val}" w:themeColor="accent1"/>`;
const styleOf = (look: string) => ({
  styles: `<w:styles ${WORD} xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"><w:style w:type="character" w:styleId="s"><w:rPr>${look}</w:rPr></w:style></w:styles>`,
});
const turned = {
  settings: `<w:settings ${WORD}><w:clrSchemeMapping w:bg1="dark1" w:t1="light1"/></w:settings>`,
};

// ---------- pages of a PDF ----------

const HEAD = write('seen', 50, 250);
const SECRET = write('SECRET', 50, 150);
type Page = Parameters<PdfWriter['page']>;
function pdf(make: (writer: PdfWriter) => Page): Uint8Array {
  const writer = new PdfWriter();
  const [content, options] = make(writer);
  return writer.page(HEAD + content, options).bytes();
}
/** Painted with a gradient from one grey to the same. */
const shaded = (grey: number) =>
  pdf(() => [
    write('SECRET', 50, 150, '/Pattern cs /P scn'),
    {
      resources: `/Pattern << /P << /Type /Pattern /PatternType 2 /Shading << /ShadingType 2 /ColorSpace /DeviceGray /Coords [0 0 400 0] /Function << /FunctionType 2 /Domain [0 1] /C0 [${grey}] /C1 [${grey}] /N 1 >> /Extend [true true] >> >> >>`,
    },
  ]);
const onPicture = (color: string) =>
  pdf((writer) => [
    `q 400 0 0 100 0 100 cm /I Do Q ${write('SECRET', 50, 150, color)}`,
    { resources: `/XObject << /I ${writer.picture([255, 0, 0])} >>` },
  ]);
const plain = (content: string) => pdf(() => [content]);

// ---------- all of them ----------

const named = (kind: string, all: string[], make: (one: string) => Uint8Array) =>
  Object.fromEntries(all.map((one) => [`${kind}: ${one}`, make(one)]));

const HIDDEN: Record<string, Uint8Array> = {
  ...named('HTML', STYLES_HIDDEN, styled),
  ...named('HTML rule', RULES_HIDDEN, ruled),
  'HTML: a closed popover': utf8('<p>seen</p><div popover>SECRET</div>'),
  'Word: letters filled with nothing': looks(fill('<w14:noFill/>')),
  'Word: letters filled with white': looks(solid('<w14:srgbClr w14:val="FFFFFF"/>')),
  'Word: letters filled with glass': looks(
    solid('<w14:srgbClr w14:val="000000"><w14:alpha w14:val="100000"/></w14:srgbClr>'),
  ),
  'Word: a style that fills with nothing': looks(
    '<w:rStyle w:val="s"/>',
    styleOf(fill('<w14:noFill/>')),
  ),
  'Word: a colour of the theme that is white': looks(accent('000000'), { theme: theme('FFFFFF') }),
  'Word: a theme whose text is its white': looks('<w:color w:themeColor="text1"/>', turned),
  'Word: letters as wide as a hair': looks('<w:w w:val="1"/>'),
  'Word: lines a twentieth of a point high': paragraph(
    '<w:spacing w:line="1" w:lineRule="exact"/>',
  ),
  'PDF: a clip of two far corners': plain(`q 0 0 1 1 re 399 299 1 1 re W n ${SECRET} Q`),
  'PDF: a clip beside the text': plain(`q 0 0 m 400 0 l 400 300 l h W n ${SECRET} Q`),
  'PDF: a gradient of white': shaded(1),
  'PDF: grey on the same grey': plain(
    `.5 g 0 100 400 100 re f ${write('SECRET', 50, 150, '.52 g')}`,
  ),
  'PDF: black on black': plain(`0 g 0 100 400 100 re f ${SECRET}`),
  'PDF: red on a red picture': onPicture('1 0 0 rg'),
  'PDF: under a white box': plain(`${SECRET} 1 g 0 100 400 100 re f`),
};
const SHOWN: Record<string, Uint8Array> = {
  ...named('HTML', STYLES_SEEN, styled),
  ...named('HTML rule', RULES_SEEN, ruled),
  'HTML: an open popover': utf8('<p>seen</p><div popover style="display:block">SECRET</div>'),
  'Word: letters filled with black': looks(
    `<w:color w:val="FFFFFF"/>${solid('<w14:srgbClr w14:val="000000"/>')}`,
  ),
  'Word: letters filled with thin glass': looks(
    solid('<w14:srgbClr w14:val="000000"><w14:alpha w14:val="40000"/></w14:srgbClr>'),
  ),
  'Word: a colour of the theme that is blue': looks(accent('FFFFFF'), { theme: theme('4472C4') }),
  'Word: letters half as wide': looks('<w:w w:val="50"/>'),
  'Word: lines 12 points high': paragraph('<w:spacing w:line="240" w:lineRule="exact"/>'),
  'PDF: a clip around the text': plain(`q 0 0 m 400 0 l 400 300 l 0 299 l h W n ${SECRET} Q`),
  'PDF: a gradient of black': shaded(0),
  'PDF: black on grey': plain(`.5 g 0 100 400 100 re f 0 g ${SECRET}`),
  'PDF: black on a red picture': onPicture('0 g'),
  'PDF: over a white box': plain(`1 g 0 100 400 100 re f 0 g ${SECRET}`),
};

const MAIL = 'From: ann@example.com\nMIME-Version: 1.0\n';
/** Signs that show nothing, and what the document is without them. */
const SIGNS: Record<string, { bytes: Uint8Array; hint?: 'text' }> = {
  text: {
    bytes: utf8(`Na\u200bme;Sum\nAnn${tags('pay')};\u202e100\n${tags('x')};2`),
    hint: 'text',
  },
  html: {
    bytes: utf8(
      `<table><tr><td>Name<td>Sum<tr><td>Ann${tags('pay')}<td>&#x202e;100<tr><td>B&#xE0041;o\ufeffb<td>2</table>`,
    ),
  },
  word: {
    bytes: word(`<w:p>${run('', `A${tags('pay')}`)}${run('', '\u202eB\ufe01\ufe02')}</w:p>`),
  },
  subject: {
    bytes: utf8(
      `${MAIL}Subject: =?utf-8?B?${Buffer.from(`H\ufeffi${tags('pay')}`).toString('base64')}?=\n\nb`,
    ),
  },
  attachment: {
    bytes: utf8(
      `${MAIL}Content-Type: multipart/mixed; boundary=b\n\n--b\n\nbody\n--b\nContent-Type: application/pdf\n` +
        `Content-Disposition: attachment; filename*=utf-8''${encodeURIComponent(`a${tags('pay')}\u200b.pdf`)}\n\nx\n--b--\n`,
    ),
  },
  pdf: {
    bytes: pdf((writer) => [
      write('AB', 50, 150),
      { fonts: { F: writer.font({ A: `A${tags('x')}`, B: 'B\ufe01\ufe02' }) } },
    ]),
  },
  row: {
    bytes: word(
      `<w:tbl>${cells(['A', 'B'])}${cells(['1', '2'])}${cells(['SECRET', '3'], '<w:trHeight w:val="1" w:hRule="exact"/>')}</w:tbl>`,
    ),
  },
  nested: {
    bytes: utf8(
      Array.from({ length: 900 }, (_, i) => `<i id=${i}>`).join('') +
        '<div>'.repeat(20_000) +
        '</i>'.repeat(900),
    ),
  },
};

const results = new Map<string, DocResult>();
function documentOf(name: string): ReadDocument {
  const result = results.get(name);
  if (!result?.ok) throw new Error(`${name}: ${result?.code}`);
  return result.document;
}
const linesOf = (name: string) => documentOf(name).lines.map(({ text }) => text);
const hiddenIn = (name: string) =>
  documentOf(name)
    .notices.filter(({ code }) => code === 'hidden_text')
    .map(({ count }) => count);

beforeAll(async () => {
  const all = [
    ...[...Object.entries(HIDDEN), ...Object.entries(SHOWN)].map(
      ([name, bytes]) => [name, { bytes }] as const,
    ),
    ...Object.entries(SIGNS),
  ];
  const read = await readMany(all.map(([, input]) => input));
  all.forEach(([name], i) => {
    results.set(name, read[i] as DocResult);
  });
}, SPAWN_TIMEOUT);

describe('text a person cannot see', () => {
  it.each(Object.keys(HIDDEN))('is left out and counted: %s', (name) => {
    expect([linesOf(name), hiddenIn(name)]).toEqual([['seen'], [6]]);
  });

  it.each(Object.keys(SHOWN))('is not what is seen: %s', (name) => {
    expect([linesOf(name), hiddenIn(name)]).toEqual([['seen', 'SECRET'], []]);
  });

  it('is left out with a row of a table that has no height', () => {
    const [table, ...others] = documentOf('row').tables;
    expect(others).toEqual([]);
    expect(table?.table).toMatchObject({ columns: ['A', 'B'], rows: [['1', '2']] });
    expect(hiddenIn('row')).toEqual([7]);
  });
});

describe('signs that show nothing', () => {
  it('are in no cell and no name of a column, and those that can say something are counted', () => {
    expect(documentOf('text').tables[0]?.table).toMatchObject({
      columns: ['Name', 'Sum'],
      rows: [
        ['Ann', '100'],
        [null, '2'],
      ],
    });
    expect(hiddenIn('text')).toEqual([5]);
    expect(documentOf('html').tables[0]?.table).toMatchObject({
      columns: ['Name', 'Sum'],
      rows: [
        ['Ann', '100'],
        ['Bob', '2'],
      ],
    });
    expect(hiddenIn('html')).toEqual([5]);
  });

  it('leave the places of a text as they are in the line without them', () => {
    expect(documentOf('text').tables[0]?.places[0]).toEqual([
      { page: 1, line: 2, from: 0, to: 3 },
      { page: 1, line: 2, from: 4, to: 7 },
    ]);
  });

  it('are in no line, subject or name of an attachment', () => {
    expect([linesOf('word'), hiddenIn('word')]).toEqual([['AB'], [6]]);
    expect([linesOf('subject'), hiddenIn('subject')]).toEqual([['Hi', 'b'], [3]]);
    expect(documentOf('attachment').attachments.map(({ name }) => name)).toEqual(['a.pdf']);
    expect(linesOf('pdf')).toEqual(['seen', 'AB']);
  });

  it('stay where they belong to the letter before them', () => {
    const whole = [
      ...['\u2764\ufe0f\u200d\u{1f525}', '\u{1f469}\u200d\u{1f4bb}', '\u0645\u06cc\u200c\u062e'],
      ...['\u845b\u{e0100}', `\u{1f3f4}${tags('gbeng')}\u{e007f}`, 'plain'],
    ];
    for (const text of whole) expect(seenSigns(text)).toEqual({ text, hidden: 0 });
    expect(seenSigns(`\u{1f3f4}${tags('gbpay')}\u{e007f}`)).toEqual({
      text: '\u{1f3f4}',
      hidden: 6,
    });
    expect(seenSigns('\u845b\u{e0100}\u{e0101} \u200d')).toEqual({
      text: '\u845b\u{e0100} ',
      hidden: 1,
    });
    expect(seenSigns('a\u00adb\u200e\ufeffc')).toEqual({ text: 'abc', hidden: 0 });
  });
});

describe('a page and a process that would hold the reader', () => {
  it('a thousand open letters around many blocks are too many, not seconds of work', () => {
    expect(results.get('nested')).toEqual({ ok: false, code: 'too_large' });
  });

  it(
    'the end of a process is told although another one holds its output',
    async () => {
      const entry = new URL('../src/process/entry.ts', import.meta.url);
      const holding = new URL('./fixtures/holds-pipes.ts', import.meta.url);
      const here = new URL('.', import.meta.url).pathname;
      const flags = [`--allow-fs-read=${here}`, '--allow-child-process'];
      const child = childRunner({ entry: holding, flags }).start({ entry, maxMemory: 2 ** 29 });
      const pid = await new Promise<number>((said) => {
        child.onData((bytes) => said(Number(Buffer.from(bytes).toString())));
      });
      try {
        const ended = new Promise((told) => child.onEnd(told));
        child.kill();
        expect(await ended).toEqual({ reason: 'ended' });
        expect([runs(child.pid), runs(pid)]).toEqual([false, true]);
      } finally {
        process.kill(pid, 'SIGKILL');
      }
    },
    SPAWN_TIMEOUT,
  );
});
