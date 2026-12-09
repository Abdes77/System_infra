import { describe, expect, it } from 'vitest';
import { escapeXml as escapeFromIndex } from '../src/index.ts';
import { el, escapeXml, leaf, writeXml, type XmlNode } from '../src/xml.ts';
import { readXml } from './xml-read.ts';

const DECL = '<?xml version="1.0" encoding="UTF-8"?>\n';

function node(n: XmlNode | null): XmlNode {
  if (!n) throw new Error('unexpected null node');
  return n;
}

function fixedTree(): XmlNode {
  return node(
    el(
      'r',
      { xmlns: 'urn:x', b: null },
      leaf('a', '1 & 2', { c: '"q"', d: '', e: ' ' }),
      leaf('e', ''),
      leaf('f', null),
      leaf('s', ' \t\n\r'),
      el('g', null, leaf('h', null), leaf('h2', '  ')),
      false,
      el('i', null, leaf('j', '<k>')),
      leaf('w', ' x '),
    ),
  );
}

describe('escapeXml', () => {
  it('is the one exported by the index', () => {
    expect(escapeFromIndex).toBe(escapeXml);
  });

  it('escapes the five entities and the three white space characters', () => {
    expect(escapeXml(`a&b<c>"d'e`)).toBe('a&amp;b&lt;c&gt;&quot;d&apos;e');
    expect(escapeXml('t\tl\nr\r')).toBe('t&#9;l&#10;r&#13;');
  });

  it('keeps other allowed characters, astral ones too', () => {
    const s = 'Åkesson \u{1F600} ب \u007f\u0085 ퟿� \u{10FFFF}';
    expect(escapeXml(s)).toBe(s);
    expect(escapeXml('')).toBe('');
  });

  it.each([0x0, 0x1, 0x8, 0xb, 0xc, 0xe, 0x1f, 0xd800, 0xdbff, 0xdc00, 0xdfff, 0xfffe, 0xffff])(
    'throws a RangeError naming U+%s',
    (code) => {
      const name = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
      const act = () => escapeXml(`x${String.fromCharCode(code)}y`);
      expect(act).toThrow(RangeError);
      expect(act).toThrow(name);
    },
  );

  it('accepts a surrogate pair but not a lone half next to one', () => {
    expect(escapeXml('\u{1F600}')).toBe('\u{1F600}');
    expect(() => escapeXml('\ud83d😀')).toThrow('U+D83D');
    expect(() => escapeXml('\ude00\ud83d')).toThrow('U+DE00');
  });
});

describe('leaf and el', () => {
  it('drops null, undefined, empty and white-space-only texts', () => {
    for (const t of [null, undefined, '', ' ', '\t', '\n', '\r', ' \t\r\n ']) {
      expect(leaf('a', t)).toBeNull();
    }
  });

  it('keeps other texts exactly, surrounding spaces included', () => {
    expect(leaf('a', ' x ')).toEqual({ name: 'a', attrs: [], text: ' x ', children: [] });
    expect(leaf('a', '0')?.text).toBe('0');
    expect(leaf('a', ' ')?.text).toBe(' '); // not XML white space
  });

  it('leaves out empty attribute values and keeps the order of the others', () => {
    const n = node(leaf('a', 'x', { z: '1', y: null, x: undefined, w: ' ', v: '2' }));
    expect(n.attrs).toEqual([
      ['z', '1'],
      ['v', '2'],
    ]);
  });

  it('el keeps the non-empty children in order and answers null for none', () => {
    const n = node(
      el('p', null, leaf('a', '1'), null, undefined, false, leaf('b', ''), leaf('c', '3')),
    );
    expect(n.children.map((c) => c.name)).toEqual(['a', 'c']);
    expect(el('p', null)).toBeNull();
    expect(el('p', null, null, undefined, false, leaf('x', ' '))).toBeNull();
    expect(el('p', null, el('q', null, leaf('x', null)))).toBeNull();
  });

  it('el drops empty attribute values too', () => {
    expect(node(el('p', { a: '1', b: '', c: null }, leaf('x', '1'))).attrs).toEqual([['a', '1']]);
  });
});

describe('writeXml', () => {
  it('prints the fixed tree exactly', () => {
    expect(writeXml(fixedTree())).toBe(
      `${DECL}<r xmlns="urn:x">\n  <a c="&quot;q&quot;">1 &amp; 2</a>\n  <i>\n    <j>&lt;k&gt;</j>\n  </i>\n  <w> x </w>\n</r>\n`,
    );
  });

  it('uses line feeds only, a final line feed, no BOM, self-closing tag or comment', () => {
    const out = writeXml(fixedTree());
    expect(out.startsWith(DECL)).toBe(true);
    expect(out.endsWith('>\n')).toBe(true);
    expect(out.endsWith('\n\n')).toBe(false);
    expect(out).not.toMatch(/\r|﻿|\/>|<!--/);
    expect(out).not.toMatch(/<([A-Za-z:]+)[^>]*><\/\1>/);
  });

  it('indents two spaces per level', () => {
    const out = writeXml(node(el('a', null, el('b', null, el('c', null, leaf('d', 'x'))))));
    expect(out).toBe(`${DECL}<a>\n  <b>\n    <c>\n      <d>x</d>\n    </c>\n  </b>\n</a>\n`);
  });

  it('escapes texts and attribute values', () => {
    const out = writeXml(node(leaf('a', 'x\ty', { v: `<&>"'\n` })));
    expect(out).toBe(`${DECL}<a v="&lt;&amp;&gt;&quot;&apos;&#10;">x&#9;y</a>\n`);
  });

  it('refuses a name that does not match', () => {
    for (const name of ['1bad', '', 'a b', 'a<b', 'a:b:c', ':a', 'a:', '-a', 'a/b', 'é']) {
      expect(() => writeXml({ name, attrs: [], text: 'v', children: [] })).toThrow(RangeError);
    }
    const ok = writeXml(node(el('cbc:ID', null, leaf('a.b-c_1', 'v'))));
    expect(ok).toContain('<cbc:ID>');
  });

  it('refuses an attribute name that does not match and a duplicate attribute', () => {
    expect(() => writeXml({ name: 'a', attrs: [['1x', 'v']], text: 'v', children: [] })).toThrow(
      RangeError,
    );
    expect(() =>
      writeXml({
        name: 'a',
        attrs: [
          ['x', '1'],
          ['x', '2'],
        ],
        text: 'v',
        children: [],
      }),
    ).toThrow(RangeError);
  });

  it('refuses a hand-built empty element and text next to children', () => {
    expect(() => writeXml({ name: 'a', attrs: [], text: null, children: [] })).toThrow(RangeError);
    expect(() => writeXml({ name: 'a', attrs: [], text: '', children: [] })).toThrow(RangeError);
    expect(() => writeXml({ name: 'a', attrs: [], text: ' ', children: [] })).toThrow(RangeError);
    expect(() =>
      writeXml({
        name: 'a',
        attrs: [],
        text: 'x',
        children: [{ name: 'b', attrs: [], text: 'y', children: [] }],
      }),
    ).toThrow(RangeError);
  });

  it('refuses a forbidden character in a text or an attribute value', () => {
    expect(() => writeXml(node(leaf('a', 'x\u0001')))).toThrow('U+0001');
    expect(() => writeXml(node(leaf('a', 'x', { b: '￾' })))).toThrow('U+FFFE');
  });
});

describe('readXml', () => {
  it('reads the writer output back', () => {
    const back = readXml(writeXml(fixedTree())).root;
    expect(back.name).toBe('r');
    expect(back.attrs).toEqual([['xmlns', 'urn:x']]);
    expect(back.text).toBeNull();
    expect(back.children.map((c) => c.name)).toEqual(['a', 'i', 'w']);
    expect(back.children[0]?.text).toBe('1 & 2');
    expect(back.children[0]?.attrs).toEqual([['c', '"q"']]);
    expect(back.children[1]?.children[0]?.text).toBe('<k>');
    expect(back.children[2]?.text).toBe(' x ');
  });

  it('returns the text of a childless element exactly, white space included', () => {
    expect(readXml(`${DECL}<a>  x  </a>\n`).root.text).toBe('  x  ');
    expect(readXml(`${DECL}<a>   </a>\n`).root.text).toBe('   ');
    expect(readXml(`${DECL}<a>x\ty\nz</a>\n`).root.text).toBe('x\ty\nz');
  });

  it('drops the white space between child elements', () => {
    const r = readXml(`${DECL}<a> \n\t<b>x</b>\r\n   <c>y</c>\n\n</a>`).root;
    expect(r.text).toBeNull();
    expect(r.children.map((c) => c.text)).toEqual(['x', 'y']);
  });

  it('round-trips every escaped character and every allowed kind', () => {
    const chars = [
      `&`,
      '<',
      '>',
      '"',
      "'",
      '\t',
      '\n',
      '\r',
      ' ',
      'Å',
      'ب',
      '\u{1F600}',
      '\u007f',
      '�',
    ];
    for (const c of chars) {
      const text = `a${c}b${c}`;
      const out = writeXml(node(leaf('t', text, { v: text })));
      const back = readXml(out).root;
      expect(back.text).toBe(text);
      expect(back.attrs).toEqual([['v', text]]);
    }
    const all = chars.join('');
    expect(readXml(writeXml(node(leaf('t', all)))).root.text).toBe(all);
  });

  it('reads numeric references to allowed characters', () => {
    expect(readXml(`${DECL}<a>&#65;&#x42;&#x1F600;&#9;</a>\n`).root.text).toBe('AB\u{1F600}\t');
  });

  const q = '"';
  const malformed: [string, string][] = [
    ['raw &', `${DECL}<a>x & y</a>\n`],
    ['raw <', `${DECL}<a>x < y</a>\n`],
    ['raw > in text', `${DECL}<a>x > y</a>\n`],
    ['raw < in attribute', `${DECL}<a b=${q}<${q}>x</a>\n`],
    ['raw > in attribute', `${DECL}<a b=${q}>${q}>x</a>\n`],
    ['raw & in attribute', `${DECL}<a b=${q}&${q}>x</a>\n`],
    ['unknown entity', `${DECL}<a>&foo;</a>\n`],
    ['unterminated entity', `${DECL}<a>&amp</a>\n`],
    ['reference to U+0001', `${DECL}<a>&#1;</a>\n`],
    ['reference to U+FFFE', `${DECL}<a>&#xFFFE;</a>\n`],
    ['reference to a surrogate', `${DECL}<a>&#xD800;</a>\n`],
    ['reference beyond Unicode', `${DECL}<a>&#x110000;</a>\n`],
    ['mismatched tags', `${DECL}<a>\n  <b>x</c>\n</a>\n`],
    ['unclosed root', `${DECL}<a>\n  <b>x</b>\n`],
    ['closing tag only', `${DECL}</a>\n`],
    ['second root', `${DECL}<a>x</a>\n<b>y</b>\n`],
    ['comment', `${DECL}<a>\n  <!-- c -->\n  <b>x</b>\n</a>\n`],
    ['comment before root', `${DECL}<!-- c -->\n<a>x</a>\n`],
    ['CDATA', `${DECL}<a><![CDATA[x]]></a>\n`],
    ['processing instruction', `${DECL}<a>\n  <?pi x?>\n  <b>x</b>\n</a>\n`],
    ['text before an element', `${DECL}<a>text\n  <b>x</b>\n</a>\n`],
    ['text after an element', `${DECL}<a>\n  <b>x</b>\n  text\n</a>\n`],
    ['reference as text next to an element', `${DECL}<a>&#32;<b>x</b></a>\n`],
    ['second declaration', `${DECL}${DECL}<a>x</a>\n`],
    ['missing declaration', '<a>x</a>\n'],
    ['different declaration', '<?xml version="1.1" encoding="UTF-8"?>\n<a>x</a>\n'],
    ['declaration without encoding', '<?xml version="1.0"?>\n<a>x</a>\n'],
    ['byte order mark', `﻿${DECL}<a>x</a>\n`],
    ['self-closing tag', `${DECL}<a/>\n`],
    ['empty element', `${DECL}<a></a>\n`],
    ['single-quoted attribute', `${DECL}<a b='1'>x</a>\n`],
    ['attribute without quotes', `${DECL}<a b=1>x</a>\n`],
    ['duplicate attribute', `${DECL}<a b=${q}1${q} b=${q}2${q}>x</a>\n`],
    ['attribute run together', `${DECL}<a b=${q}1${q}c=${q}2${q}>x</a>\n`],
    ['space before > of a tag', `${DECL}<a >x</a>\n`],
    ['space before > after an attribute', `${DECL}<a b=${q}1${q} >x</a>\n`],
    ['two spaces before an attribute', `${DECL}<a  b=${q}1${q}>x</a>\n`],
    ['line feed before an attribute', `${DECL}<a\nb=${q}1${q}>x</a>\n`],
    ['tab before an attribute', `${DECL}<a\tb=${q}1${q}>x</a>\n`],
    ['space around =', `${DECL}<a b = ${q}1${q}>x</a>\n`],
    ['bad name', `${DECL}<1a>x</1a>\n`],
    ['closing tag with space', `${DECL}<a>x</a >\n`],
    ['content after the root', `${DECL}<a>x</a>\njunk\n`],
    ['raw control character', `${DECL}<a>x\u0001y</a>\n`],
    ['raw carriage return in text', `${DECL}<a>x\ry</a>\n`],
    ['raw line feed in attribute', `${DECL}<a b=${q}x\ny${q}>x</a>\n`],
    ['empty input', ''],
    ['declaration only', DECL],
    ['unclosed tag', `${DECL}<a`],
  ];
  it.each(malformed)('refuses %s', (_name, input) => {
    expect(() => readXml(input)).toThrow();
  });
});
