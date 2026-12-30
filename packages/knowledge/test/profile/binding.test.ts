// The readers of the profile and the profile itself: the types of the two halves fit, and every
// value a reader gives is one the profile keeps as it is. Pages, companies and numbers are made
// up: a number gets its check digit here and is looked up nowhere.
import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';

import {
  type BusinessProfile,
  brandFrom,
  contactFrom,
  extractPage,
  type FoundFieldName,
  hoursFrom,
  type KnownProfile,
  type MergedValues,
  mergeProfile,
  type PageFound,
  type ProfileFieldName,
  type ProfileValues,
  parseProfileValue,
  socialFrom,
} from '../../src/index.ts';
import { companyNumber } from '../../src/profile/numbers.ts';

describe('the types', () => {
  it('of what the pages give fit those of the stored profile', () => {
    expectTypeOf<MergedValues>().toExtend<Omit<ProfileValues, 'logoId'>>();
    expectTypeOf<BusinessProfile>().toExtend<KnownProfile>();
    expectTypeOf<FoundFieldName>().toExtend<ProfileFieldName>();
    expectTypeOf<Exclude<ProfileFieldName, FoundFieldName>>().toEqualTypeOf<'logoId'>();
  });
});

const URL_ = 'https://bakery.example.com/';
const LISTS: readonly string[] = ['names', 'languages', 'colors', 'social'];

function read(html: string, css: readonly string[] = [], url = URL_): PageFound {
  const page = { url, ...extractPage(html, url, { maxChars: 200_000 }) };
  return {
    url,
    from: 'website',
    fields: {
      ...contactFrom(page),
      hours: hoursFrom(page),
      social: socialFrom(page),
      colors: brandFrom({ url, html, css }).colors,
    },
  };
}

/** Every value of the pages, and every joined one, is taken and stays as it is. Gives the joined ones. */
function bound(...pages: PageFound[]): Record<string, unknown> {
  for (const page of pages) {
    for (const [name, finds] of Object.entries(page.fields)) {
      for (const { value } of finds) {
        const given = LISTS.includes(name) ? [value] : value;
        expect(parseProfileValue(name as FoundFieldName, given), name).toEqual({
          ok: true,
          value: given,
        });
      }
    }
  }
  const joined: Record<string, unknown> = {};
  for (const [name, { value }] of Object.entries(mergeProfile({}, pages).fields)) {
    expect(parseProfileValue(name as FoundFieldName, value), name).toEqual({ ok: true, value });
    joined[name] = value;
  }
  return joined;
}

const ld = (value: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const shop = (more: object) =>
  `<html><body>${ld({ '@type': 'Bakery', url: URL_, name: 'Example Bakery', ...more })}</body></html>`;

/** The page of ./together.test.ts, as a page. */
const TOGETHER = `<html lang="sv-SE"><head><title>Example Bakery</title>
<meta property="og:site_name" content="Example Bakery">
<style>:root{--primary:#aa3311}header{background:var(--primary)}</style>
${ld({
  '@context': 'https://schema.org',
  '@type': 'Bakery',
  url: URL_,
  name: 'Example Bakery',
  legalName: 'Example Bakery AB',
  taxID: '556123-4567',
  vatID: 'SE556123456701',
  telephone: '+46 8 465 004 00',
  email: 'info@bakery.example.com',
  address: {
    '@type': 'PostalAddress',
    streetAddress: 'Example Street 1',
    postalCode: '111 22',
    addressLocality: 'Stockholm',
    addressCountry: 'SE',
  },
  openingHours: 'Mo-Fr 08:00-17:00',
  sameAs: ['https://www.facebook.com/ExampleBakery'],
})}</head>
<body><header>Example Bakery</header><p>Bröd och bullar varje dag.</p></body></html>`;

describe('every value a reader gives is one the profile keeps', () => {
  it('of a page with every field', () => {
    const values = bound(read(TOGETHER));
    expect(Object.keys(values).sort()).toEqual(
      [
        'names',
        'legalName',
        'registerNumber',
        'vatNumber',
        'address',
        'phone',
        'email',
        'hours',
        'languages',
        'colors',
        'social',
      ].sort(),
    );
  });

  it('of the site of fixtures-brand', () => {
    const fixture = (name: string) =>
      readFileSync(new URL(`./fixtures-brand/${name}.txt`, import.meta.url), 'utf8');
    const url = 'https://www.bjorkdala.example/';
    const css = [fixture('framework.css'), fixture('site.css')];
    expect(bound(read(fixture('site.html'), css, url))).toMatchObject({
      names: expect.arrayContaining(['Björkdala Rör & Värme']),
      languages: ['sv'],
      colors: ['#0b5d3b', '#f2780d'],
    });
  });

  it('an address without a postal code, from data and from text', () => {
    const address = { streetAddress: '1 Example Road', addressLocality: 'Galway' };
    expect(bound(read(shop({ address }))).address).toEqual({
      lines: ['1 Example Road'],
      postalCode: null,
      city: 'Galway',
      region: null,
      country: null,
    });
    const text = '<p>Address: Storgatan 12, 123 45 Exempelstad</p>';
    expect(bound(read(`<html lang="sv"><body>${text}</body></html>`)).address).toMatchObject({
      lines: ['Storgatan 12'],
      city: 'Exempelstad',
    });
  });

  it('two shifts a day', () => {
    const { hours } = bound(
      read(shop({ openingHours: ['Mo-Fr 09:00-12:00', 'Mo-Fr 13:00-17:00'] })),
    );
    expect((hours as ProfileValues['hours']).monday).toEqual([
      { open: '09:00', close: '12:00' },
      { open: '13:00', close: '17:00' },
    ]);
  });

  it.each([
    ['24:00', shop({ openingHours: 'Mo-Su 16:00-24:00' })],
    ['00:00', shop({ openingHours: 'Mo-Su 16:00-00:00' })],
    ['the clock round', shop({ openingHours: 'Mo-Su 00:00-24:00' })],
    ['text', '<html lang="sv"><body><h2>Öppettider</h2><p>Måndag-söndag 16-24</p></body></html>'],
  ])('a closing at midnight (%s)', (_name, html) => {
    const { hours } = bound(read(html));
    expect((hours as ProfileValues['hours']).sunday[0]?.close).toBe('23:59');
  });

  it('eight colours', () => {
    const css = ['c03', '05a', '0a5', 'a50', '50a', 'a05', '5a0', '036', '603']
      .map((color, i) => `.btn-${i}{background:#${color}}`)
      .join('');
    const buttons = Array.from({ length: 9 }, (_, i) => `<a class="btn btn-${i}" href="/">x</a>`);
    const { colors } = bound(read(`<html><body>${buttons.join('')}</body></html>`, [css]));
    expect(colors).toHaveLength(8);
  });

  it('twenty languages, one a page, and a tag in another writing', () => {
    const tags =
      'sv da nb fi de fr it es nl pl pt ro hu cs sk sl hr lt lv et sh SV-se zh-hant-tw'.split(' ');
    const pages = tags.map((tag) => read(`<html lang="${tag}"></html>`, [], `${URL_}${tag}`));
    expect(bound(...pages).languages).toHaveLength(20);
  });
});

/** The first number of the form that has a right check digit: `#` a digit, `@` a letter. */
function made(form: string, country: string): string {
  const places = form.replaceAll(/[^#@]/g, '').length;
  for (let turn = 1; turn < 50_000; turn += 1) {
    let seed = turn * 7_919;
    const text = form.replaceAll(/[#@]/g, (place) => {
      seed = (seed * 48_271) % 2_147_483_647;
      return place === '#' ? String(seed % 10) : String.fromCharCode(65 + (seed % 26));
    });
    if (companyNumber(text, country) !== null) return text;
  }
  throw new Error(`no number of ${country} with ${places} places`);
}

const VAT_FORMS: readonly (readonly [string, string])[] = [
  ['AT', 'ATU########'],
  ['BE', 'BE0#########'],
  ['BG', 'BG#########'],
  ['CY', 'CY1#######@'],
  ['CZ', 'CZ2#######'],
  ['DE', 'DE#########'],
  ['DK', 'DK########'],
  ['EE', 'EE10#######'],
  ['GR', 'EL#########'],
  ['ES', 'ESB########'],
  ['FI', 'FI########'],
  ['FR', 'FR###########'],
  ['GB', 'GB#########'],
  ['HR', 'HR###########'],
  ['HU', 'HU########'],
  ['IE', 'IE#######@'],
  ['IT', 'IT0##########'],
  ['LT', 'LT#######1#'],
  ['LU', 'LU########'],
  ['LV', 'LV4##########'],
  ['MT', 'MT########'],
  ['NL', 'NL#########B01'],
  ['PL', 'PL##########'],
  ['PT', 'PT5########'],
  ['RO', 'RO########'],
  ['SE', 'SE5566######01'],
  ['SI', 'SI########'],
  ['SK', 'SK2#########'],
  ['CA', '#########RT0001'],
];
const REGISTER_FORMS: readonly (readonly [string, string])[] = [
  ['SE', '5566##-####'],
  ['DK', '########'],
  ['FI', '#######-#'],
  ['BE', '0###.###.###'],
  ['NO', '9## ### ###'],
  ['US', '12-#######'],
  ['CA', '#########'],
];

describe('a company number of each country the readers know', () => {
  const at = (country: string, more: object) =>
    shop({
      ...more,
      address: { streetAddress: 'Example 1', addressLocality: 'Example', addressCountry: country },
    });

  it.each(VAT_FORMS)('VAT number of %s', (country, form) => {
    const vatID = made(form, country);
    expect(bound(read(at(country, { vatID }))).vatNumber).toBe(vatID);
  });
  it.each(REGISTER_FORMS)('register number of %s', (country, form) => {
    const taxID = made(form, country);
    expect(bound(read(at(country, { taxID }))).registerNumber).toBe(taxID);
  });
});

describe('a phone number of each country that keeps some for fiction', () => {
  it.each([
    ['sv-SE', 'Telefon: 08-465 004 12', '+46 8 465 004 12'],
    ['en-GB', 'Phone: 020 7946 0012', '+44 20 7946 0012'],
    ['en-US', 'Phone: 212 555 0112', '+1 212 555 0112'],
    ['en-CA', 'Phone: 416 555 0112', '+1 416 555 0112'],
    ['en-AU', 'Phone: 02 5550 0012', '+61 2 5550 0012'],
  ])('%s', (lang, line, phone) => {
    const html = `<html lang="${lang}"><body><p>${line}</p></body></html>`;
    expect(bound(read(html)).phone).toBe(phone);
  });
  it('en-IE, in a link', () => {
    const html =
      '<html lang="en-IE"><body><a href="tel:+3532091%2012345">Call us</a></body></html>';
    expect(bound(read(html)).phone).toBe('+353 20 911 2345');
  });
});
