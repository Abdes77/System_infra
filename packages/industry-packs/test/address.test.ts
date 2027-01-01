import { describe, expect, it } from 'vitest';
import { looksLikeAddress } from '../src/index.ts';

const ADDRESSES = [
  'example.com',
  'Visit example.com, now',
  '(example.com)',
  'example.com.',
  'EXAMPLE.COM',
  'x.com',
  'm.example.com',
  'a.b.se',
  't.co',
  'See g.co.',
  'example。com',
  'example｡com',
  'ｅｘａｍｐｌｅ．ｃｏｍ',
  'exam\uFE0Fple.com',
  'ex\u00ADample.com',
  'exa\u200Bmple.com',
  '\u202Eexample.com',
  'java\tscript:alert(1)',
  'java\r\nscript:alert(1)',
  '(javascript:alert(1))',
  '\u0001javascript:alert(1)',
  'JavaScript:alert(1)',
  'vbscript:x',
  'Adress:example.com',
  'https:example.com',
  'ftp:x',
  'ws:x',
  'wss:x',
  'blob:x',
  'example.com:80',
  'example.com/',
  'm.ex/path',
  'm.ex?q',
  'm.ex#a',
  'm.ex\\a',
  'www.x.se',
  '"www.x',
  '//example.com',
  '\\\\example.com',
  '/\\x',
  'user@example.com',
  'x@y.z',
  '<x@y.z>',
  'mailto:x',
  'data:text/html,x',
  'tel:070',
  'sms:070',
  'file:x',
  'da\nta:x',
  '127.0.0.1',
  'http 10.0.0.1:80',
  'v127.0.0.1x',
  'localhost:80',
  'at(localhost)',
  'пример.рф',
  'उदाहरण.भारत',
  'example.xn--p1ai',
  'https://example.com',
  'xhttps://x',
  '_example.com_',
  'example.com-',
  'example.com..',
  'first t.ex. then example.com',
  'example.com—now',
  'example.com,example',
  'See example.com(new)',
  'example.com:x',
  'example.com|x',
  'example.com…more',
  'reg.nr/x',
  'org.nr:80',
  'www.reg.nr',
  'my.reg.nr',
  'pack.example.com',
  '[x](javascript:alert(1))',
  '[Ring](tel:+46701234567)',
  '[x](data:text/html,hi)',
  '[x](//intranet/x)',
  '[x](mailto:info)',
  'href=javascript:alert(1)',
  'href="javascript:alert(1)"',
  'x,javascript:alert(1)',
  '[a](\\\\srv\\x)',
  'data:,x',
  'tel:(070)',
  '[x]:javascript:alert(1)',
  '[x]:data:text/html,hi',
  'x“javascript:alert(1)”',
  'x»tel:+46701234567',
  'x*mailto:info*',
  'x(data:,x)',
  'x(_javascript:alert(1)_)',
  'x!//intranet/x',
  'x:\\\\srv\\x',
  '[x](java\nscript:alert(1))',
];

const NONE = [
  '',
  't.ex.',
  't.ex',
  'a.m.',
  'm.fl.',
  '(m.fl.)',
  '-m.fl.',
  'fr.o.m.',
  't.o.m. 5',
  'bl.a.',
  'o.dyl.',
  'o.likn.',
  'o.dyl',
  '1.5',
  '4.2 l',
  'etc.',
  'and so on...',
  'Technical data: engine',
  'Tel: 070',
  'File: x',
  'https',
  'www',
  '3.5:1',
  '1.6/2.0 l',
  'l/100 km',
  'km/h',
  'and/or',
  'kl. 9:30',
  'version 2.0.',
  '1.2.3',
  '256.1.1.1',
  '1.2.3.4.5',
  '2@3.5',
  '@y',
  'The end. The start',
  'sam_power',
  'constructor',
  '__proto__',
  '\uD800',
  't.ex.(a)',
  'm.fl,x',
  'bl.a—b',
  'fr.o.m(5)',
  'Reg.nr',
  'Reg.nr saknas',
  'Org.nr 556',
  'Org.nr.',
  '(Art.nr)',
  'tel.nr:',
  'Ref.nr',
  'Tot.vikt',
  'Mått (b x h): 3 x 4',
  'Färg: röd, blå',
  'pris=100',
  'a, b; c | d',
  'Bränsle (bensin/diesel)',
  '1/2, 3/4',
  'och/eller',
  'Teknisk-data:5',
  'Mått: 3 x 4 (data: se nedan)',
  'Skala 1:50, vinkel 45°/90°',
];

/** What one call takes, the least of several, so that other work on the machine does not count. */
function work(text: string): number {
  let least = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 7; round++) {
    const before = performance.now();
    looksLikeAddress(text);
    least = Math.min(least, performance.now() - before);
  }
  return least;
}

describe('looksLikeAddress', () => {
  for (const text of ADDRESSES) {
    it(`address: ${JSON.stringify(text)}`, () => {
      expect(looksLikeAddress(text)).toBe(true);
    });
  }

  for (const text of NONE) {
    it(`no address: ${JSON.stringify(text)}`, () => {
      expect(looksLikeAddress(text)).toBe(false);
    });
  }

  it('address: runs of marks are cut before they are read, and hide nothing', () => {
    const marks = '\u0300\u0316'.repeat(50);
    expect(looksLikeAddress(`example${marks}.com`)).toBe(true);
    expect(looksLikeAddress(`e${marks}xample.com/${marks}`)).toBe(true);
    expect(looksLikeAddress(`a${marks} b`)).toBe(false);
  });

  it('linear: a text four times as long is about four times the work', () => {
    // Squared work would be sixteen times as much.
    const parts = [
      'a',
      'a.',
      'a-',
      '-',
      '.',
      '(',
      '/',
      'm.fl,',
      'm.fl',
      '1.',
      'a@',
      '\t',
      'x@1.',
      '1.1.',
      'a:',
      '\\',
      '()[]{}<>"\'`=,;|',
      'a=',
      '(a:',
      ',/',
      '(_',
      '*.-',
      ':data',
    ];
    const texts = parts.map((part) => part.repeat(Math.ceil(120_000 / part.length)));
    // Marks that Unicode has to sort, half after half and in turn, with the two that become marks.
    texts.push(`${'\u0300'.repeat(5_000)}${'\u0316'.repeat(5_000)}`, '\uFF9E\u0316'.repeat(5_000));
    for (const text of texts) {
      const name = JSON.stringify(text.slice(0, 5));
      const long = text.startsWith('\u0300')
        ? `${'\u0300'.repeat(20_000)}${'\u0316'.repeat(20_000)}`
        : text.repeat(4);
      expect(work(`${long} 1`) / Math.max(work(`${text} 1`), 1), name).toBeLessThan(11);
    }
  });
});
