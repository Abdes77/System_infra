// @vitest-environment node
// E-mail (design 10.1, Q40.406), read in the reading process: subject, body and attachments. The
// one process of this file ends itself when anything in it asks for a connection or a host name.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
  scoreExtraction,
} from '../src/testing/index.ts';
import type { DocNotice, DocResult, ReadDocument } from '../src/types.ts';
import { nodeRunner } from './node-runner.ts';
import { readMany } from './read-many.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;

/** Hidden text is always this word, seen text never holds it. */
const SECRET = 'SECRET';

/** Small limits, so that a few small files pass them. */
const LIMITS = { maxBytes: 100_000, maxElements: 5_000 };

/** Ends the process when it asks for a connection or for the address of a host. The entry puts a
 * function that throws in the place of `connect`: this one takes that place. */
const NO_NETWORK = `
import dns from 'node:dns';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
const end = () => process.exit(97);
net.Socket.prototype.connect = end;
const { defineProperty } = Object;
Object.defineProperty = (of, key, how) =>
  defineProperty(of, key, of === net.Socket.prototype && key === 'connect' ? { ...how, value: end } : how);
dns.lookup = end;
dns.promises.lookup = end;
syncBuiltinESMExports();
`;

// ---------- the messages ----------

const latin1 = (text: string) => Buffer.from(text, 'latin1');
const utf8 = (text: string) => Buffer.from(text, 'utf8');
const base64 = (bytes: Buffer) => bytes.toString('base64').replace(/.{76}/g, '$&\n');
/** Quoted-printable: every byte that is no printable ASCII, the line feed apart. */
const quoted = (bytes: Buffer) =>
  [...bytes]
    .map((byte) =>
      byte === 10 || (byte >= 32 && byte < 127 && byte !== 61)
        ? String.fromCharCode(byte)
        : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`,
    )
    .join('');

/** A message or a part of one: its header lines, an empty line and its body. */
const entity = (headers: string[], body: string) => `${headers.join('\n')}\n\n${body}`;
const HEAD = ['From: Ann <ann@example.com>', 'To: b@example.com', 'MIME-Version: 1.0'];
const mail = (headers: string[], body = '', subject: string | null = 'Prices') =>
  entity([...HEAD, ...(subject === null ? [] : [`Subject: ${subject}`]), ...headers], body);
const typed = (type: string, ...more: string[]) => [
  `Content-Type: ${type}; charset="utf-8"`,
  ...more,
];
const plain = (body: string) => entity(typed('text/plain'), body);
const html = (body: string) => entity(typed('text/html'), body);
const file = (name: string, content: string, type = 'application/octet-stream') =>
  entity(
    [
      `Content-Type: ${type}`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment${name && `; ${name}`}`,
    ],
    base64(utf8(content)),
  );
let boundaries = 0;
/** The header lines and the body of a multipart. */
function multi(kind: string, parts: string[]): [string[], string] {
  const boundary = `b${boundaries++}`;
  const body = parts.map((part) => `--${boundary}\n${part}\n`).join('');
  return [[`Content-Type: multipart/${kind}; boundary="${boundary}"`], `${body}--${boundary}--\n`];
}
const group = (kind: string, parts: string[]) => entity(...multi(kind, parts));
const whole = (kind: string, parts: string[], subject?: string) =>
  mail(...multi(kind, parts), subject);
const htmlOnly = (body: string) => mail(typed('text/html'), body);

const TABLE = '<table><tr><th>Item<th>Price<tr><td>Hose<td>5<tr><td>Rake<td>7</table>';
const PRICES = [
  ['Item', 'Price'],
  ['Hose', '5'],
  ['Rake', '7'],
];
const PLAIN_TABLE = 'Item;Price\nHose;5\nRake;7';
const HIDDEN = `<p style="display:none">${SECRET}</p><span style="color:white">${SECRET}</span>`;

const SWEDISH = 'Räksmörgås på Åre';
const ARABIC = 'قائمة الأسعار';
const ENCODINGS = [
  { name: 'å in ISO-8859-1', charset: 'iso-8859-1', word: SWEDISH, bytes: latin1 },
  { name: 'å in UTF-8', charset: 'utf-8', word: SWEDISH, bytes: utf8 },
  { name: 'Arabic in UTF-8', charset: 'utf-8', word: ARABIC, bytes: utf8 },
].flatMap((encoding) =>
  [
    { transfer: 'quoted-printable', write: quoted },
    { transfer: 'base64', write: base64 },
  ].flatMap((transfer) =>
    ['plain', 'html'].map((body) => ({
      ...encoding,
      ...transfer,
      body,
      name: `${encoding.name}, ${transfer.transfer}, ${body}`,
    })),
  ),
);

const encodedMails = Object.fromEntries(
  ENCODINGS.map(({ name, charset, word, bytes, transfer, write, body }) => [
    name,
    mail(
      [
        `Content-Type: text/${body}; charset="${charset}"`,
        `Content-Transfer-Encoding: ${transfer}`,
      ],
      write(bytes(body === 'html' ? `<p>${word}</p>` : `${word}\n`)),
      `=?${charset}?B?${bytes(word).toString('base64')}?=`,
    ),
  ]),
);

/** A part that holds a part, and so on, `depth` times. */
const nested = (depth: number): string =>
  depth === 0 ? plain('deep') : group('mixed', [nested(depth - 1)]);

const ATTACHED = whole('mixed', [
  plain('the attached text'),
  file('filename="inner.csv"', 'a;b', 'text/csv'),
]);

const PICTURE = entity(
  [
    'Content-Type: image/png',
    'Content-Transfer-Encoding: base64',
    'Content-ID: <logo@example.com>',
    'Content-Disposition: inline; filename="logo.png"',
  ],
  base64(utf8('not really a picture')),
);

const NAMES = [
  'filename="../../etc/pass wd.txt"',
  'filename="C:\\\\Users\\\\ann\\\\list.pdf"',
  "filename*=utf-8''dir%2Fa%0D%0Ab%09c%01d%E2%80%AEe%E2%80%A8.pdf",
  `filename="${'x'.repeat(254)}🙂.pdf"`,
  'filename="folder/"',
  'filename=".."',
  '',
];

const MAILS: Record<string, string> = {
  'plain only': mail(typed('text/plain'), `Hello\nworld\n\n${PLAIN_TABLE}\n\nBye`),
  'no subject': mail(typed('text/plain'), 'Hello', null),
  'html only': htmlOnly(`<h2>Spring</h2><p>Dear all</p>${TABLE}<p>Bye</p>`),
  'html only, no table': htmlOnly('<h2>Spring</h2><p>Dear all<br>Bye</p>'),
  'both, with a table': whole('alternative', [plain('the plain body'), html(`<p>Hi</p>${TABLE}`)]),
  'both, without a table': whole('alternative', [
    plain('the plain body'),
    html(`<p>the HTML body</p>${HIDDEN}`),
  ]),
  'both, saying the same': whole('alternative', [
    plain('the *body*'),
    html('<p>the <b>body</b></p>'),
  ]),
  'both, the plain one blank': whole('alternative', [plain(' \n'), html('<p>the HTML body</p>')]),
  'hidden text': htmlOnly(`<p>seen</p>${HIDDEN}`),
  'hidden text beside a table': whole('alternative', [plain('x'), html(`${TABLE}${HIDDEN}`)]),
  'only hidden text': htmlOnly(HIDDEN),
  'HTML and then a plain footer': whole('mixed', [html(`<p>body</p>${HIDDEN}`), plain('footer')]),
  'a plain part and then HTML with a table': whole('mixed', [plain('intro'), html(TABLE)]),
  'parts of HTML that end open': whole('mixed', [
    html(`<h2>Spring</h2>${TABLE.replace('</table>', '')}`),
    html('<p>one</p><p class="x">two</p><!-- open'),
    html('<style>.x{display:none}</style><p>three</p><div style="display:none">'),
    html(`<h2>Spring</h2>${TABLE}`),
  ]),
  'HTML around an attachment': whole('alternative', [
    plain('the plain body'),
    group('mixed', [
      html(TABLE.replace('</table>', '')),
      file('filename="a"', 'a'),
      html('<p>Bye</p>'),
    ]),
  ]),
  'two plain parts in an alternative': whole('alternative', [
    group('mixed', [plain(PLAIN_TABLE), plain('Colour;Count\nred;1\nblue;2')]),
    html('<p>the HTML body</p>'),
  ]),
  'a plain body nobody sees': whole('alternative', [plain('\u200b'), html('<p>the HTML body</p>')]),
  'the body only in an attachment': whole('mixed', [
    file('filename="body.html"', `<p>${SECRET}</p>`, 'text/html'),
  ]),
  '51 attachments': whole(
    'mixed',
    Array.from({ length: 51 }, (_, i) => file(`filename="${i + 1}.txt"`, `${i + 1}`)),
  ),
  'attachments over the size together': whole('mixed', [
    file('filename="a"', 'a'.repeat(60_000)),
    file('filename="b"', 'b'.repeat(60_000)),
    file('filename="c"', 'c'.repeat(10_000)),
  ]),
  'an attached message': whole('mixed', [
    plain('see attached'),
    entity(
      ['Content-Type: message/rfc822', 'Content-Disposition: attachment; filename="old.eml"'],
      ATTACHED,
    ),
    entity(['Content-Type: message/rfc822'], ATTACHED),
  ]),
  'an inline picture': whole('related', [
    html('<p>seen</p><img src="cid:logo@example.com">'),
    PICTURE,
    PICTURE,
  ]),
  'names of files': whole(
    'mixed',
    NAMES.map((name) => file(name, 'x', 'APPLICATION/PDF; name=""')),
  ),
  'remote pictures': whole('alternative', [
    plain('plain'),
    html(
      `<html><head><link rel="stylesheet" href="http://example.com/a.css"><base href="http://example.com/">
<style>@import url(http://example.com/b.css); body{background:url(http://example.com/c.png)}</style></head>
<body background="http://example.com/d.png"><img src="http://example.com/e.png"><img src="//example.com/f.png">
<iframe src="http://example.com/g"></iframe>${TABLE}<script src="http://example.com/h.js"></script>`,
    ),
  ]),
  blank: '\r\n\r\n',
  'headers only': mail([], '', null),
  'a subject only': mail([], ''),
  'no header': 'Hose;5 and so on\n',
  'a byte order mark': `\uFEFF${mail(typed('text/plain'), 'Hello')}`,
  'a blank line before the headers': `\r\n \n${htmlOnly(`<p>seen</p>${HIDDEN}`)}`,
  'a blank line and no headers': '\nHose: 5\n',
  'lines that end with a carriage return alone': mail(typed('text/plain'), 'Hello\nBye').replaceAll(
    '\n',
    '\r',
  ),
  'nested too deep': mail(...multi('mixed', [nested(60)])),
  'headers too large': mail([`X-Long: ${'a'.repeat(1_100_000)}`], 'Hello'),
  'HTML of too many elements': whole('alternative', [plain('x'), html('<p>a'.repeat(6_000))]),
  'parts of too many elements together': whole('mixed', [
    html('<p>a'.repeat(3_000)),
    html('<p>a'.repeat(3_000)),
  ]),
  ...encodedMails,
};

/** Saved as "Unicode" by an editor. */
const UTF16 = Buffer.from(`\uFEFF${htmlOnly(`<p>${SWEDISH}</p>${HIDDEN}`)}`, 'utf16le');

/** A message with a base64 text and a base64 attachment, cut at places inside of them. */
const WHOLE = whole('mixed', [
  entity(
    typed('text/plain', 'Content-Transfer-Encoding: base64'),
    base64(utf8(`${SWEDISH}\n`.repeat(20))),
  ),
  file('filename="a.bin"', 'abcdefgh'.repeat(100)),
]);
const AT_TEXT = WHOLE.indexOf('base64\n\n') + 8;
const AT_FILE = WHOLE.lastIndexOf('\n\n') + 2;
const CUTS = [AT_TEXT + 1, AT_TEXT + 42, AT_TEXT + 103, AT_FILE + 5, AT_FILE + 222];

describe('an e-mail', () => {
  const folder = mkdtempSync(join(tmpdir(), 'intake-docs-email-'));
  const preload = pathToFileURL(join(folder, 'no-network.mjs')).href;
  writeFileSync(join(folder, 'no-network.mjs'), NO_NETWORK);
  const runner = nodeRunner({ flags: [`--allow-fs-read=${folder}`, '--import', preload] });
  const read = new Map<string, DocResult>();
  const madeUp = madeUpDocuments().filter(({ format }) => format === 'eml');

  beforeAll(async () => {
    const names = [...Object.keys(MAILS), ...CUTS.map((at) => `cut at ${at}`), 'in UTF-16'];
    const inputs = [
      ...[...Object.values(MAILS), ...CUTS.map((at) => WHOLE.slice(0, at))].map((text) => ({
        bytes: new Uint8Array(utf8(text)),
        hint: 'eml' as const,
      })),
      { bytes: new Uint8Array(UTF16) },
      ...madeUp.map((document) => ({ bytes: documentBytes(document), hint: document.hint })),
    ];
    const results = await readMany(inputs, { runner, limits: LIMITS });
    for (const [i, name] of [...names, ...madeUp.map(({ id }) => id)].entries()) {
      read.set(name, results[i] as DocResult);
    }
  }, SPAWN_TIMEOUT);

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  function document(name: string): ReadDocument {
    const result = read.get(name);
    if (!result?.ok) throw new Error(`${name} not read: ${JSON.stringify(result)}`);
    return result.document;
  }
  const linesOf = ({ lines }: ReadDocument) => lines.map(({ text }) => text);
  const tablesOf = ({ tables }: ReadDocument) =>
    tables.map(({ table }) => [table.columns, ...table.rows]);
  /** What a message gave, short. */
  function got(name: string) {
    const found = document(name);
    return {
      lines: linesOf(found),
      tables: tablesOf(found),
      attachments: found.attachments.map((attachment) => attachment.name),
      notices: found.notices,
    };
  }
  const gave = (lines: string[], rest: Partial<ReturnType<typeof got>> = {}) => ({
    lines,
    tables: [],
    attachments: [],
    notices: [],
    ...rest,
  });
  const notice = (code: DocNotice['code'], count: number): DocNotice => ({ code, page: 1, count });

  const DIFFER: DocNotice = { code: 'bodies_differ', page: 1 };

  // ---------- subject and body ----------

  it('gives the subject as a heading, then the plain body with its tables', () => {
    const found = document('plain only');
    expect(found.format).toBe('eml');
    expect(found.pages).toEqual([{ page: 1, kind: 'text', width: 0, height: 0 }]);
    expect(found.lines.map(({ line, page, role, text }) => [line, page, role, text])).toEqual([
      [1, 1, 'heading', 'Prices'],
      [2, 1, 'text', 'Hello'],
      [3, 1, 'text', 'world'],
      [7, 1, 'text', 'Bye'],
    ]);
    expect(tablesOf(found)).toEqual([PRICES]);
    expect(found.tables[0]?.places[0]?.[0]).toEqual({ page: 1, line: 5, from: 0, to: 4 });
    expect(got('no subject')).toEqual(gave(['Hello']));
    expect(document('no subject').lines[0]?.role).toBe('text');
  });

  it('gives an HTML body as html.ts reads it', () => {
    expect(got('html only')).toEqual(
      gave(['Prices', 'Spring', 'Dear all', 'Bye'], { tables: [PRICES] }),
    );
    expect(document('html only').tables[0]?.table.name).toBe('Spring');
    expect(got('html only, no table')).toEqual(gave(['Prices', 'Spring', 'Dear all', 'Bye']));
  });

  it('takes the HTML body when it holds a table, else the plain one', () => {
    expect(got('both, with a table')).toEqual(
      gave(['Prices', 'Hi'], { tables: [PRICES], notices: [DIFFER] }),
    );
    expect(got('both, without a table')).toEqual(
      gave(['Prices', 'the plain body'], { notices: [DIFFER] }),
    );
    expect(got('both, saying the same')).toEqual(gave(['Prices', 'the *body*']));
    expect(got('both, the plain one blank')).toEqual(gave(['Prices', 'the HTML body']));
    expect(got('a plain part and then HTML with a table')).toEqual(
      gave(['Prices', 'intro'], { tables: [PRICES] }),
    );
  });

  it('leaves out and counts hidden text of the HTML body', () => {
    const hidden = notice('hidden_text', 2 * SECRET.length);
    expect(got('hidden text')).toEqual(gave(['Prices', 'seen'], { notices: [hidden] }));
    expect(got('hidden text beside a table')).toEqual(
      gave(['Prices'], { tables: [PRICES], notices: [hidden, DIFFER] }),
    );
    expect(got('only hidden text')).toEqual(gave(['Prices'], { notices: [hidden] }));
    // A plain part beside it does not make the parser turn the HTML into text itself.
    expect(got('HTML and then a plain footer')).toEqual(
      gave(['Prices', 'body', 'footer'], { notices: [hidden] }),
    );
  });

  it('reads each part for itself: what one leaves open does not reach the next', () => {
    expect(got('parts of HTML that end open')).toEqual(
      gave(['Prices', 'Spring', 'one', 'two', 'three', 'Spring'], { tables: [PRICES, PRICES] }),
    );
    expect(document('parts of HTML that end open').tables.map(({ table }) => table.name)).toEqual([
      'Spring',
      'Spring_2',
    ]);
    expect(got('HTML around an attachment')).toEqual(
      gave(['Prices', 'Bye'], { tables: [PRICES], attachments: ['a'], notices: [DIFFER] }),
    );
    expect(got('two plain parts in an alternative').tables).toEqual([
      PRICES,
      [
        ['Colour', 'Count'],
        ['red', '1'],
        ['blue', '2'],
      ],
    ]);
  });

  it('takes the HTML body when nobody sees anything in the plain one', () => {
    expect(got('a plain body nobody sees')).toEqual(gave(['Prices', 'the HTML body']));
  });

  it('finds the headers after a blank line and in UTF-16', () => {
    const notices = [notice('hidden_text', 2 * SECRET.length)];
    expect(got('a blank line before the headers')).toEqual(gave(['Prices', 'seen'], { notices }));
    expect(document('in UTF-16').format).toBe('eml');
    expect(got('in UTF-16')).toEqual(gave(['Prices', SWEDISH], { notices }));
    expect(got('a blank line and no headers')).toEqual(gave(['Hose: 5']));
    expect(got('lines that end with a carriage return alone')).toEqual(
      gave(['Prices', 'Hello', 'Bye']),
    );
  });

  it.each(ENCODINGS)('reads $name', ({ name, word }) => {
    expect(got(name)).toEqual(gave([word, word]));
  });

  // ---------- attachments ----------

  it('does not open a body that is only in an attachment', () => {
    const found = document('the body only in an attachment');
    expect(got('the body only in an attachment')).toEqual(
      gave(['Prices'], { attachments: ['body.html'] }),
    );
    expect(found.attachments[0]?.mediaType).toBe('text/html');
    expect(Buffer.from(found.attachments[0]?.bytes ?? []).toString()).toBe(`<p>${SECRET}</p>`);
  });

  it('hands on at most 50 attachments, in their order', () => {
    const { attachments, notices } = document('51 attachments');
    expect(attachments.map(({ name, bytes }) => [name, Buffer.from(bytes).toString()])).toEqual(
      Array.from({ length: 50 }, (_, i) => [`${i + 1}.txt`, `${i + 1}`]),
    );
    expect(notices).toEqual([notice('attachment_skipped', 1)]);
  });

  it('hands on at most maxBytes of attachments together', () => {
    const { attachments, notices } = document('attachments over the size together');
    expect(attachments.map(({ name, bytes }) => [name, bytes.length])).toEqual([
      ['a', 60_000],
      ['c', 10_000],
    ]);
    expect(notices).toEqual([notice('attachment_skipped', 1)]);
  });

  it('gives an attached message as an attachment and does not open it', () => {
    const found = document('an attached message');
    expect(linesOf(found)).toEqual(['Prices', 'see attached']);
    expect(found.attachments.map(({ name, mediaType }) => [name, mediaType])).toEqual([
      ['old.eml', 'message/rfc822'],
      ['attachment_2', 'message/rfc822'],
    ]);
    for (const { bytes } of found.attachments) {
      expect(Buffer.from(bytes).toString().trimEnd()).toBe(ATTACHED.trimEnd());
    }
  });

  it('counts the pictures inside of the body instead of handing them on', () => {
    expect(got('an inline picture')).toEqual(
      gave(['Prices', 'seen'], { notices: [notice('pictures_skipped', 2)] }),
    );
  });

  it('gives each file a name without a path, control characters or line ends', () => {
    const { attachments } = document('names of files');
    expect(attachments.map(({ name }) => name)).toEqual([
      'pass wd.txt',
      'list.pdf',
      expect.stringMatching(/^a ?bcde\.pdf$/),
      'x'.repeat(254),
      'attachment_5',
      'attachment_6',
      'attachment_7',
    ]);
    expect(new Set(attachments.map(({ mediaType }) => mediaType))).toEqual(
      new Set(['application/pdf']),
    );
  });

  // ---------- nothing is fetched ----------

  it('fetches nothing a message points at', () => {
    expect(got('remote pictures')).toEqual(
      gave(['Prices'], { tables: [PRICES], notices: [DIFFER] }),
    );
    // All documents of this file were read by one process: none of them ended it.
    expect(runner.pids).toHaveLength(1);
  });

  it('would have seen it: the preloaded file ends a process that goes out', () => {
    for (const script of [
      "require('node:net').connect(9, '127.0.0.1')",
      // As the entry closes it.
      `const net = require('node:net');
      const value = () => { throw new Error('closed') };
      Object.defineProperty(net.Socket.prototype, 'connect', { value, writable: false });
      net.connect(9, '127.0.0.1')`,
      "require('node:dns').lookup('example.invalid', () => {})",
    ]) {
      const { status } = spawnSync(process.execPath, ['--import', preload, '-e', script]);
      expect(status, script).toBe(97);
    }
  });

  // ---------- broken and large messages ----------

  it('is corrupt without header and body, and empty without text and attachment', () => {
    expect(read.get('blank')).toEqual({ ok: false, code: 'corrupt' });
    expect(read.get('headers only')).toEqual({ ok: false, code: 'empty' });
    expect(read.get('a subject only')).toEqual({ ok: false, code: 'empty' });
    expect(got('no header')).toEqual(gave(['Hose;5 and so on']));
    expect(got('a byte order mark')).toEqual(gave(['Prices', 'Hello']));
  });

  it('is too large past a limit of nesting, headers or elements', () => {
    for (const name of [
      'nested too deep',
      'headers too large',
      'HTML of too many elements',
      'parts of too many elements together',
    ]) {
      expect(read.get(name), name).toEqual({ ok: false, code: 'too_large' });
    }
  });

  it('gives a result when the message is cut in the middle of a base64 part', () => {
    for (const at of CUTS) {
      expect(typeof read.get(`cut at ${at}`)?.ok, `cut at ${at}`).toBe('boolean');
    }
    expect(linesOf(document(`cut at ${AT_TEXT + 103}`))[1]).toBe(SWEDISH);
  });

  // ---------- the made-up documents ----------

  it.each(madeUp)('$id has no wrong cell', (expected) => {
    const { tables, lines, attachments } = document(expected.id);
    const inCells = expected.tables.some(({ places }) =>
      places.flat().some((place) => place?.cell),
    );
    if (inCells) {
      expect(tables.map(({ table }) => table)).toEqual(expected.tables.map(({ table }) => table));
      expect(tables.map(({ places }) => places)).toEqual(
        expected.tables.map(({ places }) => places),
      );
      const score = scoreExtraction(
        expected.tables,
        tables.map(({ table }) => table),
        [...lines.map((line) => line.text), JSON.stringify(tables)].join('\n'),
      );
      expect([score.wrong, score.invented, score.missing]).toEqual([0, 0, 0]);
    } else {
      expect(tables).toEqual([]);
      expectValues(expected, lines);
    }
    const names = expected.id === 'text-18' ? ['Welcome sheet.docx'] : [];
    expect(attachments.map(({ name }) => name)).toEqual(names);
  });

  /** Every value of a document without a table stands at the line and character its expected place
   * names; one that goes over the end of a line is there with its first part. */
  function expectValues(expected: ExpectedDocument, lines: ReadDocument['lines']) {
    const textOf = new Map(lines.map(({ line, text }) => [line, text]));
    for (const { table, places } of expected.tables) {
      const found = places.map((row, i) =>
        row.map((place, column) => {
          if (!place) return null;
          const { line = 0, from = 0, to = 0 } = place;
          const value = table.rows[i]?.[column] ?? '';
          const rest = `${textOf.get(line)?.slice(from)} ${textOf.get(line + 1)}`;
          const first = textOf.get(line)?.slice(from, to) ?? '';
          return first && rest.startsWith(value) && value.startsWith(first) ? value : first;
        }),
      );
      expect(found).toEqual(table.rows);
    }
  }
});
