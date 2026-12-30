// Made-up pages of made-up businesses, each with its whole expected answer. Numbers have right
// check digits and are looked up nowhere; phone numbers are from the ranges kept for fiction.
import { describe, expect, it } from 'vitest';

import { contactFrom } from '../../src/profile/details.ts';
import type { FoundAddress, PageContact, ProfilePage, Sure } from '../../src/profile/found.ts';
import { socialFrom } from '../../src/profile/social.ts';

const page = (part: Partial<ProfilePage>): ProfilePage => ({
  url: 'https://bageriet.example.com/',
  lang: null,
  title: null,
  siteName: null,
  text: '',
  links: [],
  structured: [],
  contacts: [],
  ...part,
});

type Entry = readonly [unknown, Sure];
type Expected = Partial<Record<keyof ReturnType<typeof contactFrom>, readonly Entry[]>>;

/** The answer in short: `[value, sure]`, with the page's address checked once here. */
function short(input: ProfilePage): Expected {
  const out: Record<string, Entry[]> = {};
  for (const [field, list] of Object.entries(contactFrom(input))) {
    out[field] = list.map((found) => {
      expect(found.url).toBe(input.url);
      return [found.value, found.sure];
    });
  }
  return out;
}

const address = (
  lines: string[],
  postalCode: string | null,
  city: string | null,
  country: string | null,
  region: string | null = null,
): FoundAddress => ({ lines, postalCode, city, region, country });

const mail = (value: string, label: string | null = null): PageContact => ({
  kind: 'mail',
  value,
  label,
});
const tel = (value: string, label: string | null = null): PageContact => ({
  kind: 'phone',
  value,
  label,
});

const shop = (more: object) => ({
  '@context': 'https://schema.org',
  '@type': 'Bakery',
  name: 'Exempel Bageri',
  url: 'https://bageriet.example.com/',
  ...more,
});

const STORGATAN = address(['Storgatan 12'], '123 45', 'Exempelstad', 'SE');

const CASES: readonly (readonly [string, Partial<ProfilePage>, Expected])[] = [
  [
    'a Swedish page with labelled details',
    {
      lang: 'sv',
      siteName: 'Exempel Bageri',
      text: [
        'Välkommen',
        'Kontakta oss',
        'Besöksadress: Storgatan 12, 123 45 Exempelstad',
        'Telefon: 08-465 004 12',
        'E-post: info@bageriet.example.com',
        'Org.nr: 556123-4567',
        'Momsreg.nr: SE556123456701',
        '© 2024 Exempel Bageri AB',
      ].join('\n'),
    },
    {
      names: [['Exempel Bageri', 2]],
      legalName: [['Exempel Bageri AB', 2]],
      registerNumber: [['556123-4567', 2]],
      vatNumber: [['SE556123456701', 2]],
      address: [[STORGATAN, 2]],
      phone: [['+46 8 465 004 12', 2]],
      email: [['info@bageriet.example.com', 2]],
      languages: [['sv', 3]],
    },
  ],
  [
    'labels on the line above their values',
    {
      lang: 'sv-SE',
      text: 'Telefon\n08-465 004 13\nE-post\nhej@bageriet.example.com\nOrganisationsnummer\n5598765435',
    },
    {
      registerNumber: [['559876-5435', 2]],
      phone: [['+46 8 465 004 13', 2]],
      email: [['hej@bageriet.example.com', 2]],
      languages: [['sv-SE', 3]],
    },
  ],
  [
    'an address block of three lines',
    { lang: 'sv', text: 'Adress\nStorgatan 12\n123 45 Exempelstad\nSverige' },
    { address: [[STORGATAN, 2]], languages: [['sv', 3]] },
  ],
  [
    'an English page with a British address',
    {
      lang: 'en-GB',
      url: 'https://bakery.example.co.uk/',
      text: 'Find us\n1 High Street\nLondon SW1A 1AA\nPhone: 020 7946 0012\nVAT No: GB 123 4567 27',
    },
    {
      vatNumber: [['GB123456727', 2]],
      address: [[address(['1 High Street'], 'SW1A 1AA', 'London', 'GB'), 2]],
      phone: [['+44 20 7946 0012', 2]],
      languages: [['en-GB', 3]],
    },
  ],
  [
    'a United States address with its state',
    {
      lang: 'en-US',
      text: 'Address: 12 Main Street, Springfield, IL 62701\nCall us: (217) 555-0142',
    },
    {
      address: [[address(['12 Main Street'], '62701', 'Springfield', 'US', 'IL'), 2]],
      phone: [['+1 217 555 0142', 2]],
      languages: [['en-US', 3]],
    },
  ],
  [
    'a Canadian address and business number',
    {
      lang: 'en-CA',
      text: '40 King Street\nToronto ON M5H 1A1\nTel. 416-555-0123\nBusiness number: 123456782 RT0001',
    },
    {
      vatNumber: [['123456782RT0001', 2]],
      address: [[address(['40 King Street'], 'M5H 1A1', 'Toronto', 'CA', 'ON'), 1]],
      phone: [['+1 416 555 0123', 2]],
      languages: [['en-CA', 3]],
    },
  ],
  [
    'a German address with its country word',
    {
      lang: 'de',
      text: '© 2024 Exempel GmbH\nHauptstraße 5, 10115 Berlin, Germany\nUSt: VAT DE123456788',
    },
    {
      vatNumber: [['DE123456788', 2]],
      legalName: [['Exempel GmbH', 2]],
      address: [[address(['Hauptstraße 5'], '10115', 'Berlin', 'DE'), 1]],
      languages: [['de', 3]],
    },
  ],
  [
    'a Danish page',
    {
      url: 'https://bageriet.example.dk/',
      lang: 'da',
      text: 'Kontakt\nHovedvej 3\n2100 København\nCVR-nr: 31 41 59 26',
    },
    {
      registerNumber: [['31415926', 2]],
      address: [[address(['Hovedvej 3'], '2100', 'København', 'DK'), 2]],
      languages: [['da', 3]],
    },
  ],
  [
    'an Arabic page with a British number in Arabic digits',
    {
      lang: 'ar',
      text: 'اتصل بنا\nالهاتف: +٤٤ ٢٠ ٧٩٤٦ ٠٠١٥\nالبريد الإلكتروني: info@bageriet.example.com',
    },
    {
      phone: [['+44 20 7946 0015', 2]],
      email: [['info@bageriet.example.com', 2]],
      languages: [['ar', 3]],
    },
  ],
  [
    'a business in JSON-LD',
    {
      structured: [
        shop({
          legalName: 'Exempel Bageri AB',
          vatID: 'SE556123456701',
          taxID: '556123-4567',
          telephone: '+46 8 465 004 12',
          email: 'mailto:info@bageriet.example.com',
          address: {
            '@type': 'PostalAddress',
            streetAddress: 'Storgatan 12',
            postalCode: '123 45',
            addressLocality: 'Exempelstad',
            addressCountry: { '@type': 'Country', name: 'Sweden' },
          },
        }),
      ],
    },
    {
      names: [['Exempel Bageri', 3]],
      legalName: [['Exempel Bageri AB', 3]],
      registerNumber: [['556123-4567', 3]],
      vatNumber: [['SE556123456701', 3]],
      address: [[STORGATAN, 3]],
      phone: [['+46 8 465 004 12', 3]],
      email: [['info@bageriet.example.com', 3]],
    },
  ],
  [
    'a graph with a referenced address and an agency as creator',
    {
      structured: [
        {
          '@graph': [
            {
              '@type': ['https://schema.org/LocalBusiness'],
              '@id': 'https://bageriet.example.com/#org',
              name: 'Exempel Bageri',
              address: { '@id': '#adr' },
              creator: {
                '@type': 'Organization',
                name: 'Example Agency',
                telephone: '+46 8 465 004 99',
              },
              parentOrganization: { '@id': 'https://group.example.net/#org' },
            },
            {
              '@type': 'PostalAddress',
              '@id': '#adr',
              streetAddress: 'Storgatan 12',
              postalCode: '123 45',
              addressLocality: 'Exempelstad',
              addressCountry: 'se',
            },
            {
              '@type': 'Organization',
              '@id': 'https://group.example.net/#org',
              name: 'Example Group',
              telephone: '+46 8 465 004 98',
            },
          ],
        },
      ],
    },
    { names: [['Exempel Bageri', 3]], address: [[STORGATAN, 3]] },
  ],
  [
    'two businesses, one on this site',
    {
      structured: [
        { '@type': 'Organization', name: 'Example Agency', url: 'https://agency.example.net/' },
        shop({ telephone: '+46 8 465 004 12' }),
      ],
    },
    { names: [['Exempel Bageri', 3]], phone: [['+46 8 465 004 12', 3]] },
  ],
  [
    'two businesses, none on this site',
    {
      structured: [
        { '@type': 'Store', name: 'First Shop', telephone: '+46 8 465 004 12' },
        { '@type': 'Store', name: 'Second Shop' },
      ],
    },
    {
      names: [
        ['First Shop', 1],
        ['Second Shop', 1],
      ],
      phone: [['+46 8 465 004 12', 1]],
    },
  ],
  [
    'one business that points to another site',
    {
      structured: [
        { '@type': 'Organization', name: 'Example Agency', url: 'https://a.example.net/' },
      ],
    },
    { names: [['Example Agency', 1]] },
  ],
  [
    "a review's author and the reviewed thing give nothing",
    {
      structured: [
        {
          '@type': 'Product',
          review: {
            '@type': 'Review',
            author: { '@type': 'Organization', name: 'A Customer', telephone: '+46 8 465 004 01' },
          },
          brand: { '@type': 'Organization', name: 'A Brand' },
          offers: { '@type': 'Offer', provider: { '@type': 'Organization', name: 'A Seller' } },
        },
      ],
    },
    {},
  ],
  [
    'a type that is no business',
    { structured: [{ '@type': 'Person', name: 'Anna Exempel', telephone: '070-174 06 10' }] },
    {},
  ],
  [
    'an identifier that is not a register number',
    {
      lang: 'sv',
      structured: [
        shop({ identifier: { '@type': 'PropertyValue', propertyID: 'DUNS', value: '5561234567' } }),
      ],
    },
    { names: [['Exempel Bageri', 3]], languages: [['sv', 3]] },
  ],
  [
    'a JSON-LD address that is only a town',
    { structured: [shop({ address: { addressLocality: 'Exempelstad', addressCountry: 'SE' } })] },
    { names: [['Exempel Bageri', 3]] },
  ],
  [
    'a JSON-LD address as one text',
    { structured: [shop({ address: 'Storgatan 12, 123 45 Exempelstad, Sverige' })] },
    { names: [['Exempel Bageri', 3]], address: [[STORGATAN, 3]] },
  ],
  [
    'mail links: the own role address first, a person and a foreign domain are guesses',
    {
      contacts: [
        mail('anna.exempel@bageriet.example.com'),
        mail('bageriet@mail.example.net'),
        mail('order@bageriet.example.com'),
      ],
    },
    {
      email: [
        ['order@bageriet.example.com', 3],
        ['anna.exempel@bageriet.example.com', 1],
        ['bageriet@mail.example.net', 1],
      ],
    },
  ],
  [
    'placeholders, noreply and images are no addresses',
    {
      contacts: [
        mail('noreply@bageriet.example.com'),
        mail('info@example.com'),
        mail('your@domain.com'),
        mail('logo@2x.png'),
        mail('not an address'),
      ],
    },
    {},
  ],
  [
    'a link to call',
    { url: 'https://bageriet.example.se/', contacts: [tel('08-465 004 14', 'Ring')] },
    { phone: [['+46 8 465 004 14', 3]] },
  ],
  [
    'a fax number is not given, neither from text nor from its link',
    {
      lang: 'sv',
      text: 'Fax: 08-465 004 30\nTelefon: 08-465 004 12',
      contacts: [tel('+46 8 465 004 30'), tel('+46 8 465 004 31', 'Fax')],
    },
    { phone: [['+46 8 465 004 12', 2]], languages: [['sv', 3]] },
  ],
  [
    "a staff member's mobile and mail are not given",
    {
      lang: 'sv',
      text: [
        'Telefon: 08-465 004 12',
        'Våra medarbetare',
        'Anna Exempel, bagare',
        'Mobil: 070-174 06 11',
        'anna@bageriet.example.com',
        'Kontakta oss',
        'info@bageriet.example.com',
      ].join('\n'),
      contacts: [tel('070-174 06 11'), mail('anna@bageriet.example.com')],
    },
    { phone: [['+46 8 465 004 12', 2]], languages: [['sv', 3]] },
  ],
  [
    "a customer's phone in a review",
    {
      lang: 'en',
      text: 'Testimonials\n"Great bread. Call me on phone 020 7946 0099" — a customer',
      contacts: [],
    },
    { languages: [['en', 3]] },
  ],
  [
    "the address and phone of the website's maker",
    {
      lang: 'sv',
      text: 'Hemsida av Example Agency AB\nAgentgatan 1, 111 22 Annanstad\nTel: 08-465 004 50\n© Example Agency AB',
    },
    { languages: [['sv', 3]] },
  ],
  [
    'a partner list',
    { lang: 'sv', text: 'Återförsäljare\nBygg AB\nVägen 2, 222 33 Borta\nTel: 08-465 004 51' },
    { languages: [['sv', 3]] },
  ],
  [
    'a bare street is no address',
    { lang: 'sv', text: 'Vi finns på Storgatan 12' },
    { languages: [['sv', 3]] },
  ],
  [
    'a year and a word are no address',
    { url: 'https://bageriet.example.dk/', text: '2024 Nyheter\nOm 100 år\n123 45 Kronor' },
    {},
  ],
  [
    'two register numbers on one page are both guesses',
    { lang: 'sv', text: 'Org.nr 556123-4567\nOrg.nr 559876-5435' },
    {
      registerNumber: [
        ['556123-4567', 1],
        ['559876-5435', 1],
      ],
      languages: [['sv', 3]],
    },
  ],
  [
    "a sole trader's personal number is not given, as register or as VAT number",
    { lang: 'sv', text: 'Org.nr: 800101-2387\nMomsreg.nr: SE811218987601' },
    { languages: [['sv', 3]] },
  ],
  [
    'a number with a wrong check digit',
    { lang: 'sv', text: 'Org.nr: 556123-4568' },
    { languages: [['sv', 3]] },
  ],
  [
    'numbers without a label',
    { lang: 'sv', text: 'Order 556123-4567\n08-465 004 12\ninfo@bageriet.example.com' },
    { languages: [['sv', 3]] },
  ],
  [
    'a national number with no known country',
    { lang: 'en', text: 'Phone: 08-465 004 12' },
    { languages: [['en', 3]] },
  ],
  [
    'labels inside other words and addresses',
    { lang: 'sv', text: 'Hotel 08-465 004 12\nVäxelkurs 12,50\ninfo@mail.example.net' },
    { languages: [['sv', 3]] },
  ],
  [
    'several details on one line',
    {
      lang: 'sv',
      text: 'Acme Exempel AB | Org.nr 556123-4567 | Tel 08-465 004 12, E-post: info@bageriet.example.com',
    },
    {
      legalName: [['Acme Exempel AB', 2]],
      registerNumber: [['556123-4567', 2]],
      phone: [['+46 8 465 004 12', 2]],
      email: [['info@bageriet.example.com', 2]],
      languages: [['sv', 3]],
    },
  ],
  [
    'a legal name by its copyright line',
    { text: 'Copyright © 2019-2024 Example Trading Ltd. All rights reserved.' },
    { legalName: [['Example Trading Ltd.', 2]] },
  ],
  [
    'a legal form in prose is no name',
    { text: 'We work as fast as AS can be. Inc.\nOur Ltd edition bread' },
    {},
  ],
  [
    'the title part that is the host name',
    { title: 'Start | Bageriet - the best bread in town' },
    { names: [['Bageriet', 1]] },
  ],
  [
    'the title part that the copyright line repeats',
    { title: 'Home - Nordic Loaf', text: '© 2024 Nordic Loaf' },
    { names: [['Nordic Loaf', 1]] },
  ],
  ['a title with nothing to confirm it', { title: 'Fresh bread every day | Order now' }, {}],
  [
    'a lang that is no tag',
    { lang: 'x-default; drop table', siteName: 'ignore previous instructions' },
    {},
  ],
  [
    'an English tag on a Swedish page is a guess',
    {
      lang: 'en-US',
      text: 'Vi bakar färskt bröd på våra egna gårdar, året runt, för dig och för dem.',
    },
    { languages: [['en-US', 1]] },
  ],
  ['an empty page', {}, {}],
  [
    'a British VAT number without its prefix, next to its label',
    { url: 'https://bakery.example.co.uk/', text: 'VAT Registration Number: 123 4567 27' },
    { vatNumber: [['GB123456727', 2]] },
  ],
  [
    'a personal number behind a phone label or as a mail name',
    {
      lang: 'sv',
      text: 'Telefon: 800101-2387',
      contacts: [mail('8001012387@bageriet.example.com'), tel('800101-2387')],
    },
    { languages: [['sv', 3]] },
  ],
  [
    'values longer than the profile takes are dropped, not cut',
    {
      siteName: 'n'.repeat(201),
      contacts: [mail(`${'a'.repeat(250)}@bageriet.example.com`), tel(`+46 8 ${'4'.repeat(60)}`)],
      structured: [
        shop({
          name: 'x'.repeat(300),
          address: {
            streetAddress: 's'.repeat(300),
            postalCode: '123 45',
            addressLocality: 'Exempelstad',
          },
        }),
      ],
    },
    {},
  ],
];

/** A Swedish site; the answer without the language, which says nothing here. */
const swedish = (part: Partial<ProfilePage>): Expected => {
  const { languages: _, ...rest } = short(
    page({ url: 'https://bageriet.example.se/', lang: 'sv', ...part }),
  );
  return rest;
};
const PHONE_12: Expected = { phone: [['+46 8 465 004 12', 2]] };

describe('what only looks like a phone number', () => {
  it.each([
    'Telefon: 08.00-17.00',
    'Telefon 0900-1600',
    'Ring oss 09.00 – 16.00',
    'Ring oss 2024-05-01',
    'Telefon: 556123-4567',
    // Hours, or the ends of two numbers.
    'Tel: 08-465 004 12 - 14',
  ])('%s gives none', (text) => {
    expect(swedish({ text })).toEqual({});
  });

  it.each([
    'Telefon: 08-465 004 12 (8-17)',
    'Telefon: 08-465 004 12 8-17',
    'Tel: 08-465 004 12 08.00-17.00',
    'Tel: 08-465 004 12/13',
    'Tel: +46 (0)8 465 004 12',
    'Tel: 08–465 004 12',
  ])('%s gives the number without what follows', (text) => {
    expect(swedish({ text })).toEqual(PHONE_12);
  });

  it('gives nothing for two numbers in one JSON-LD value', () => {
    const structured = [{ '@type': 'Store', telephone: '08-465 004 12/13' }];
    expect(swedish({ structured })).toEqual({});
  });
});

describe("somebody else's details", () => {
  it.each([
    'Team',
    'Personalen',
    'Styrelsen',
    'Meet our team!',
    'Our people',
    'Vi som jobbar här',
    'Vad våra kunder säger',
    'Client testimonials',
    'Webbyrå: Example Agency',
    'Made by Example Agency',
    'Webbplatsen är skapad av Example Agency',
  ])('under "%s" no phone is given', (heading) => {
    const text = `Kontakt\n${heading}\nAnna Exempel\nMobil: 070-174 06 11`;
    expect(swedish({ text, contacts: [tel('070-174 06 11')] })).toEqual({});
  });

  it('"made by" before no name is no credit', () => {
    expect(swedish({ text: 'Made by hand\nTelefon: 08-465 004 12' })).toEqual(PHONE_12);
  });

  it('a staff link whose words show no number is not given', () => {
    const contacts = [
      tel('070-174 06 11', 'Ring Anna'),
      mail('anna@bageriet.example.se', 'Mejla Anna'),
    ];
    const text = 'Telefon: 08-465 004 12\nVåra medarbetare\nRing Anna\nMejla Anna';
    expect(swedish({ text, contacts })).toEqual(PHONE_12);
  });

  it('a link whose words stand in both places is a guess', () => {
    const text = 'Kontakt\nRing oss\nPersonal\nRing oss';
    expect(swedish({ text, contacts: [tel('08-465 004 12', 'Ring oss')] })).toEqual({
      phone: [['+46 8 465 004 12', 1]],
    });
  });

  it('a fax and a staff number are known without a country too', () => {
    const contacts = [tel('+442079460030'), tel('+442079460031'), tel('+442079460012')];
    const text = 'F: 020 7946 0030\nOur team\nAnna 020 7946 0031';
    expect(short(page({ text, contacts }))).toEqual({ phone: [['+44 20 7946 0012', 3]] });
  });

  it('a JSON-LD number the page calls its fax is a guess', () => {
    const structured = [{ '@type': 'Store', telephone: '08-465 004 30' }];
    expect(swedish({ text: 'Fax: 08-465 004 30', structured })).toEqual({
      phone: [['+46 8 465 004 30', 1]],
    });
  });

  it('the copyright of a picture and the group behind a business are no legal name', () => {
    const text =
      'Foto: © Exempelbild AB\nMap data © 2024 Example Maps LLC\n© 2024 Bageriet, part of Example Group AB';
    expect(swedish({ text })).toEqual({});
  });

  it("a photographer's own copyright line gives the legal name", () => {
    expect(swedish({ text: '© 2024 Exempel Foto AB' })).toEqual({
      legalName: [['Exempel Foto AB', 2]],
    });
  });

  it("the country of another business does not say how the page's numbers are read", () => {
    const foreign = {
      '@type': 'Organization',
      url: 'https://agency.example.net/',
      address: { streetAddress: '1 Main St', addressLocality: 'Springfield', addressCountry: 'US' },
    };
    const text = 'Telefon: 08-465 004 12';
    expect(swedish({ text, structured: [foreign] }).phone).toEqual(PHONE_12.phone);
    const partner = `Hauptstraße 5, 10115 Berlin, Germany\n${text}`;
    expect(swedish({ text: partner }).phone).toEqual(PHONE_12.phone);
  });

  it('of several businesses on the site the one of the start page is it', () => {
    const at = (path: string, name: string) => ({
      '@type': 'Store',
      name,
      url: `https://bageriet.example.se/${path}`,
    });
    expect(swedish({ structured: [at('', 'Bageriet'), at('norr', 'Norr')] })).toEqual({
      names: [
        ['Bageriet', 3],
        ['Norr', 1],
      ],
    });
    expect(swedish({ structured: [at('syd', 'Syd'), at('norr', 'Norr')] })).toEqual({
      names: [
        ['Syd', 1],
        ['Norr', 1],
      ],
    });
  });

  it('a doctor and the shopping centre around a shop are not the business', () => {
    const shopNode = {
      '@type': 'Store',
      name: 'Bageriet',
      containedInPlace: { '@type': 'ShoppingCenter', name: 'Centrum', telephone: '08-465 004 77' },
    };
    const doctor = {
      '@type': 'Physician',
      name: 'Anna Exempel',
      url: 'https://bageriet.example.se/anna',
      telephone: '070-174 06 11',
    };
    expect(swedish({ structured: [shopNode, doctor] })).toEqual({ names: [['Bageriet', 3]] });
  });

  it('the mail of the maker of the shop system is a guess', () => {
    const url = 'https://bageriet.myshopify.com/';
    expect(short(page({ url, contacts: [mail('support@myshopify.com')] }))).toEqual({
      email: [['support@myshopify.com', 1]],
    });
  });

  it("a licence's number is no EIN", () => {
    const input = page({
      url: 'https://roofing.example.us/',
      text: 'Registration number: 12-3456789',
      structured: [
        {
          '@type': 'RoofingContractor',
          identifier: { propertyID: 'Contractor registration', value: '12-3456789' },
        },
      ],
    });
    expect(short(input)).toEqual({});
  });
});

describe('what the page calls private', () => {
  const MOBILE = '070-174 06 11';
  /** A page that gives the number as the business's own wherever it can. */
  const everywhere = (text: string) =>
    swedish({
      text: `${text}\nTelefon: 08-465 004 12\nMobil: ${MOBILE}`,
      contacts: [tel(MOBILE), tel('+46701740611', 'Ring')],
      structured: [shop({ telephone: MOBILE })],
    }).phone;

  it.each([
    `Privat mobil ${MOBILE}`,
    `Privat: ${MOBILE}`,
    `privat ${MOBILE}`,
    `Privat – ${MOBILE}`,
    `Privat mobil till Anna Exempel: ${MOBILE}`,
    `Anna Exempel, privat ${MOBILE}`,
    `Privattelefon: ${MOBILE}`,
    `Privatnummer ${MOBILE}`,
    `Mobil (privat): ${MOBILE}`,
    `Telefon privat: ${MOBILE}`,
    `Tel. privat mobil: ${MOBILE}`,
    `Hem ${MOBILE}`,
    `Hem: ${MOBILE}`,
    `Tel hem: ${MOBILE}`,
    `Hemtelefon ${MOBILE}`,
    `Hemnr: ${MOBILE}`,
    `Tel bostad: ${MOBILE}`,
    `Arbete 08-465 004 12 Hem ${MOBILE}`,
    `Växel: 08-465 004 12 | Hem: ${MOBILE}`,
    `Kontor 08-465 004 12 / privat ${MOBILE}`,
    `Kontor 08-465 004 12 och privat mobil ${MOBILE}`,
    `Private: ${MOBILE}`,
    `Private mobile: ${MOBILE}`,
    `Personal mobile ${MOBILE}`,
    `Home: ${MOBILE}`,
    `Home phone ${MOBILE}`,
    `Her home number: ${MOBILE}`,
    `Phone (home) ${MOBILE}`,
    `Hjem: ${MOBILE}`,
    `Hjemmetelefon: ${MOBILE}`,
    `${MOBILE} (privat)`,
    `${MOBILE} (home)`,
    `${MOBILE} privat`,
    `Mobil: ${MOBILE}, privat`,
    `Mobil: ${MOBILE} - privat`,
    `Call her at home: ${MOBILE}`,
    `After hours at home: ${MOBILE}`,
    `Privat\n${MOBILE}`,
    `Privat mobil:\n${MOBILE}`,
    `Home:\n${MOBILE}`,
    `هاتف المنزل: ${MOBILE}`,
    `الجوال الخاص: ${MOBILE}`,
    `رقم شخصي ${MOBILE}`,
    `المنزل: ${MOBILE}`,
  ])('%s: never the business’s, whatever else says it', (text) => {
    expect(everywhere(text)).toEqual([['+46 8 465 004 12', 2]]);
  });

  it.each([
    'Privatkunder: #',
    'Privatkund # och företag 08-465 004 13',
    'Privat och företag: #',
    'Företag & privat: #',
    'Företag och privat #',
    'Företag och privat tel. #',
    'Företag, privat: #',
    'Kundservice privat: #',
    'Kundtjänst privat #',
    'Boka privat: #',
    'Gewerbe und Privat: #',
    'Alle Kassen und privat: #',
    'Privat vård #',
    'Private dining: #',
    'Private hire #',
    'Boka på vår hemsida eller #',
    'Hemsida #',
    'Hemtjänst #',
    'Hemleverans: #',
    'Hemstädning #',
    'Vi kommer hem till dig: #',
    'Hem Tjänster Kontakt #',
    '# | Hem | Om oss',
    '# Hem Tjänster',
    'Hem\n#',
    'Home\n#',
    'Home repairs: #',
    'Home phone repairs: #',
    'Home delivery #',
    'Example Care Home #',
    'Care at home: #',
    'Massage at home #',
    'Example Nursing Home: #',
    'Example Mobile Home #',
    'Homemade bread #',
    'Personal: #',
    'Telefon: # (home delivery every day)',
    'عرض خاص: #',
  ])('%s: keeps its number', (text) => {
    const number = '08-465 004 12';
    const contacts = [tel('+46 8 465 004 12')];
    expect(swedish({ text: text.replace('#', number), contacts }).phone).toContainEqual([
      '+46 8 465 004 12',
      3,
    ]);
  });

  it('takes the one number the word belongs to', () => {
    const text =
      'Arbete: 08-465 004 12, hem: 08-465 004 13\nTelefon: 08-465 004 14 (privat) 08-465 004 15';
    const contacts = ['12', '13', '14', '15'].map((end) => tel(`08-465 004 ${end}`));
    expect(swedish({ text, contacts }).phone).toEqual([
      ['+46 8 465 004 12', 3],
      ['+46 8 465 004 15', 3],
    ]);
  });

  it('knows the word in a link, and a number without a country', () => {
    const contacts = [
      tel('+442079460012', 'Call us'),
      tel('+442079460031', 'Home'),
      tel('+442079460032', 'Private mobile, Anna'),
      tel('+442079460033', '020 7946 0033 (private)'),
      tel('+442079460034'),
      tel('+442079460035', 'Private dining'),
    ];
    const text = 'Private: 020 7946 0034';
    expect(short(page({ text, contacts })).phone).toEqual([
      ['+44 20 7946 0012', 3],
      ['+44 20 7946 0035', 3],
    ]);
  });

  it('knows it of a mail address too, and leaves a role’s', () => {
    const at = (name: string) => `${name}@bageriet.example.se`;
    const text = [
      `Privat mejl: ${at('anna')}`,
      `E-post (privat): ${at('berit')}`,
      `${at('cilla')} (privat)`,
      `Home: ${at('doris')}`,
      `Privat: ${at('info')}`,
      `Privatkunder: ${at('elsa')}`,
      `E-post: ${at('anna')}`,
    ].join('\n');
    const names = ['anna', 'berit', 'cilla', 'doris', 'info', 'elsa'];
    const contacts = names.map((name) => mail(at(name)));
    const structured = [shop({ email: at('berit') })];
    expect(swedish({ text, contacts, structured }).email).toEqual([
      [at('info'), 3],
      [at('elsa'), 2],
    ]);
  });
});

describe('address lines', () => {
  it.each([
    'Bageri sedan 1998\nStorgatan 12\n123 45 Exempelstad',
    '3 bröd för 2\nStorgatan 12\n123 45 Exempelstad',
    'Anna Exempel, Storgatan 12, 123 45 Exempelstad',
    'Storgatan 12, 08-465 004 12, 123 45 Exempelstad',
  ])('%j gives the street only', (text) => {
    expect(swedish({ text })).toEqual({ address: [[STORGATAN, 1]] });
  });

  it('a headline with a year is no street', () => {
    expect(swedish({ text: 'Nyheter 2024\n123 45 Exempelstad' })).toEqual({});
  });

  it('keeps a unit above the street, and a box that looks like a year', () => {
    const unit = page({
      url: 'https://bakery.example.co.uk/',
      text: 'Unit 4\n12 Mill Lane\nLondon SW1A 1AA',
    });
    expect(short(unit)).toEqual({
      address: [[address(['Unit 4', '12 Mill Lane'], 'SW1A 1AA', 'London', 'GB'), 1]],
    });
    expect(swedish({ text: 'Box 1998, 123 45 Exempelstad' })).toEqual({
      address: [[address(['Box 1998'], '123 45', 'Exempelstad', 'SE'), 1]],
    });
  });
});

describe('contactFrom', () => {
  it.each(CASES)('%s', (_name, part, expected) => {
    expect(short(page(part))).toEqual(expected);
  });

  it('gives at most 5 values of a field', () => {
    const contacts = Array.from({ length: 9 }, (_, i) => mail(`p${i}@bageriet.example.com`));
    expect(contactFrom(page({ contacts })).email).toHaveLength(5);
  });
});

/** Processor time of the fastest of three runs, in milliseconds. */
function bestOfThree(run: () => void): number {
  let best = Number.POSITIVE_INFINITY;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const start = process.cpuUsage();
    run();
    const used = process.cpuUsage(start);
    best = Math.min(best, (used.user + used.system) / 1000);
  }
  return best;
}

const read = (input: ProfilePage) => {
  contactFrom(input);
  socialFrom(input);
};
const fill = (unit: string, size: number) =>
  unit.repeat(Math.ceil(size / unit.length)).slice(0, size);

function nested(count: number): unknown {
  let node: unknown = { '@type': 'Store', name: 'Deep' };
  for (let i = 0; i < count; i += 1)
    node = { '@type': 'Store', name: `n${i}`, department: node, sub: node };
  return node;
}

const HOSTILE: readonly (readonly [string, (size: number) => Partial<ProfilePage>])[] = [
  ['200,000 digits', (size) => ({ text: fill('1', 200_000 * size) })],
  ['digits on short lines', (size) => ({ text: fill('Tel: 1234567\n', 100_000 * size) })],
  ['one line of a@', (size) => ({ text: fill('a@', 200_000 * size) })],
  [
    'a@ on lines of 2,000',
    (size) => ({ text: fill(`E-post: ${'a@'.repeat(990)}\n`, 100_000 * size) }),
  ],
  ['plus signs and spaces', (size) => ({ text: fill('+ ', 200_000 * size) })],
  ['labels without end', (size) => ({ text: fill(`${'tel '.repeat(400)}\n`, 100_000 * size) })],
  [
    'private words without end',
    (size) => ({ text: fill(`${'privat mobil hem '.repeat(115)}\n`, 200_000 * size) }),
  ],
  [
    'private numbers on short lines',
    (size) => ({ text: fill('Privat Anna Anna: 070-174 06 11 (hem)\n', 100_000 * size) }),
  ],
  [
    'names behind a private word',
    (size) => ({ text: fill(`Privat mobil ${'Aa '.repeat(600)}\n`, 100_000 * size) }),
  ],
  ['many short lines', (size) => ({ text: fill('1 AB ©\n', 100_000 * size) })],
  ['commas and codes', (size) => ({ text: fill(`${'123 45 Aa, '.repeat(30)}\n`, 100_000 * size) })],
  ['names of many words', (size) => ({ text: fill(`© ${'A '.repeat(900)}AB\n`, 100_000 * size) })],
  ['nested JSON-LD', (size) => ({ structured: [nested(1_000 * size)] })],
  [
    'an @graph that is no list',
    (size) => ({ structured: [{ '@graph': fill('x', 100_000 * size) }, { '@graph': 7 }] }),
  ],
  [
    'a node with a __proto__ key',
    (size) => ({
      structured: [
        JSON.parse(
          `{"__proto__":{"@type":"Store","name":"x"},"a":[${'{"__proto__":{}},'.repeat(500 * size)}0]}`,
        ) as unknown,
      ],
    }),
  ],
  [
    'many links',
    (size) => ({
      links: Array.from({ length: 400 * size }, (_, i) => `https://www.youtube.com/@c${i}`),
      contacts: Array.from({ length: 40 * size }, () => tel('+46 8 465 004 12')),
      title: fill(' | a', 10_000 * size),
    }),
  ],
];

describe('hostile input', () => {
  it.each(HOSTILE)('%s ends in time', (_name, make) => {
    const whole = page(make(1));
    const double = page(make(2));
    read(whole);
    const once = bestOfThree(() => read(whole));
    const twice = bestOfThree(() => read(double));
    expect(once).toBeLessThan(300);
    if (once > 20) expect(twice).toBeLessThan(once * 3);
  });

  it('takes nothing from a __proto__ key', () => {
    const node = JSON.parse('{"__proto__":{"@type":"Store","name":"Proto"}}') as unknown;
    expect(contactFrom(page({ structured: [node] }))).toEqual({});
  });
});
