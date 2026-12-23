// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ContactContent } from '../../src/parts/contact/index.tsx';
import { contact } from '../../src/parts/contact/index.tsx';
import { all, byClass, hrefs, one, words } from '../render/read.ts';
import { both, empties, longest, show } from '../support/part-page.ts';

const nothing: ContactContent = {
  title: both('Reach us', 'تواصل معنا'),
  intro: null,
  address: null,
  phone: null,
  email: null,
  map: null,
};
const MAP = 'https://maps.example.com/?q=here';
const full: ContactContent = {
  ...nothing,
  intro: both('We answer the same day.', 'نجيب في اليوم نفسه.'),
  address: 'A street 1\n123 45 Town',
  phone: '+46 31 390 06 12',
  email: 'hello@a.example.com',
  map: MAP,
};

describe.each(contact.variants)('%s', (variant) => {
  it('has telephone, e-mail and map as links, each way under its name', () => {
    const { section } = show('contact', variant, full);
    expect(hrefs(section)).toEqual(['tel:+46313900612', 'mailto:hello@a.example.com', MAP]);
    expect(all('a', section).map(words)).toEqual([
      '+46 31 390 06 12',
      'hello@a.example.com',
      'Show on a map',
    ]);
    expect(all('a', section)[2]?.attribs.rel).toBe('noopener');
    expect(all('dt', section).map(words)).toEqual(['Telephone', 'E-mail', 'Address']);
    expect(words(one('address', section))).toBe('A street 1\n123 45 Town');
    // The line breaks of an address are shown by the CSS.
    expect(contact.css).toMatch(/\.part-contact address\{[^}]*white-space:pre-line/);
  });

  it('never embeds anything', () => {
    const { section } = show('contact', variant, full);
    const names = new Set(all('*', section).map(({ name }) => name));
    for (const name of ['iframe', 'img', 'script', 'object', 'embed']) {
      expect(names.has(name)).toBe(false);
    }
  });

  it('has nothing for what is null, and no list when all is', () => {
    const { section } = show('contact', variant, nothing);
    expect(words(section)).toBe('Reach us');
    expect(all('dl', section)).toEqual([]);
    expect(empties(section)).toEqual([]);
    for (const [name, label] of [
      ['phone', 'Telephone'],
      ['email', 'E-mail'],
      ['address', 'Address'],
      ['map', 'Address'],
    ] as const) {
      const one = show('contact', variant, { ...nothing, [name]: full[name] }).section;
      expect(all('dt', one).map(words)).toEqual([label]);
      expect(empties(one)).toEqual([]);
    }
  });

  it('takes an address without words for none', () => {
    for (const address of ['', ' \n ', String.fromCharCode(0x200b)]) {
      const alone = show('contact', variant, { ...nothing, address }).section;
      expect(all('dl', alone)).toEqual([]);
      const { section } = show('contact', variant, { ...nothing, address, map: MAP });
      expect(all('address', section)).toEqual([]);
      expect(hrefs(section)).toEqual([MAP]);
    }
  });

  it('leaves out a map that is no https: address', () => {
    const others = ['about', 'home', 'http://maps.example.com/', 'mailto:a@example.com'];
    for (const map of [...others, 'tel:+46 31 390 06 12', `java${'script:x'}`]) {
      const { section } = show('contact', variant, { ...nothing, map });
      expect(all('a', section)).toEqual([]);
      expect(all('dl', section)).toEqual([]);
    }
  });

  it('holds the longest values whole', () => {
    const [title, intro] = [longest(120), longest(300)];
    const email = `${'a'.repeat(59)}@${`${'b'.repeat(60)}.`.repeat(3)}example.com`;
    const address = 'x'.repeat(300);
    const { section } = show('contact', variant, { ...full, title, intro, email, address });
    expect(words(one('h2', section))).toBe(title.en);
    expect(words(one('p', section))).toBe(intro.en);
    expect(words(one('address', section))).toBe(address);
    expect(hrefs(section)[1]).toBe(`mailto:${email}`);
  });

  it('from right to left keeps the order of a telephone number and an address', () => {
    const { section, dir } = show('contact', variant, full, 'ar');
    expect(dir).toBe('rtl');
    expect(all('dt', section).map(words)).toEqual(['الهاتف', 'البريد الإلكتروني', 'العنوان']);
    // Without a direction of its own the `+` of a number would stand at its end.
    expect(all('bdi', section).map((e) => [e.attribs.dir, words(e)])).toEqual([
      ['ltr', full.phone],
      ['ltr', full.email],
      [undefined, full.address],
    ]);
  });
});

it('has areas of their own in `cards` alone', () => {
  const areas = contact.variants.map(
    (v) => byClass('on-surface', show('contact', v, full).section).length,
  );
  expect(areas).toEqual([0, 3]);
});
