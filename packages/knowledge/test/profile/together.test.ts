// The readers of the profile together: what they give for one made-up page is a `PageFound` as it
// is, `mergeProfile` gives every field back, and the readers agree where they read the same thing.
import { describe, expect, it } from 'vitest';

import { brandFrom } from '../../src/profile/brand.ts';
import { contactFrom } from '../../src/profile/details.ts';
import type { PageFound, ProfilePage } from '../../src/profile/found.ts';
import { hoursFrom } from '../../src/profile/hours.ts';
import { mergeProfile } from '../../src/profile/merge.ts';
import { socialFrom } from '../../src/profile/social.ts';

const URL_ = 'https://bakery.example.com/';

const business = {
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
};

const page = (structured: readonly unknown[]): ProfilePage => ({
  url: URL_,
  lang: 'sv-SE',
  title: 'Example Bakery',
  siteName: 'Example Bakery',
  text: 'Example Bakery\nBröd och bullar varje dag.',
  links: [],
  structured,
  contacts: [],
});

const html = `<html lang="sv-SE"><head><style>:root{--primary:#aa3311}header{background:var(--primary)}</style>
</head>
<body><header>Example Bakery</header></body></html>`;

function read(of: ProfilePage): PageFound {
  const { colors } = brandFrom({ url: of.url, html, css: [] });
  return {
    url: of.url,
    from: 'website',
    fields: {
      ...contactFrom(of),
      hours: hoursFrom(of),
      social: socialFrom(of),
      colors,
    },
  };
}

describe('the early readers together', () => {
  it('make one PageFound, and the joining gives each field back', () => {
    const found = read(page([business]));
    const { fields, questions } = mergeProfile({}, [found]);

    expect(questions).toEqual([]);
    const names = [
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
    ] as const;
    for (const name of names) {
      const given = found.fields[name] ?? [];
      expect(given.length, name).toBeGreaterThan(0);
      const values = given.map((find) => find.value);
      const isList = ['names', 'languages', 'colors', 'social'].includes(name);
      expect(fields[name]?.value, name).toEqual(isList ? values : values[0]);
    }
    expect(Object.keys(fields).sort()).toEqual([...names].sort());
  });

  it.each(['creator', 'author', 'sponsor', 'memberOf', 'brand'])(
    'take nothing of the business named as %s for this one',
    (key) => {
      const other = {
        '@type': 'ProfessionalService',
        name: 'Example Agency',
        telephone: '+46 8 465 004 99',
        openingHours: 'Mo-Su 00:00-24:00',
        sameAs: ['https://www.facebook.com/exampleagency'],
      };
      const of = page([{ '@type': 'WebSite', url: URL_, [key]: other }]);
      expect(hoursFrom(of)).toEqual([]);
      expect(socialFrom(of)).toEqual([]);
      expect(contactFrom(of).phone).toBeUndefined();
    },
  );

  describe('take a business named by its @id', () => {
    const graph = (...nodes: unknown[]) => page([{ '@graph': nodes }]);
    const ours = { ...business, '@id': `${URL_}#business` };
    const other = {
      '@id': `${URL_}#other`,
      '@type': 'ProfessionalService',
      name: 'Example Agency',
      telephone: '+46 8 465 004 99',
      openingHours: 'Mo-Su 00:00-24:00',
      sameAs: ['https://www.facebook.com/exampleagency'],
    };
    const nothing = (of: ProfilePage) => {
      expect(hoursFrom(of)).toEqual([]);
      expect(socialFrom(of)).toEqual([]);
      expect(contactFrom(of).phone).toBeUndefined();
    };

    it.each([
      ['Person', 'memberOf'],
      ['Article', 'sponsor'],
      ['Event', 'sponsor'],
    ])('for this one when a %s has it as %s', (type, key) => {
      const of = graph(ours, { '@type': type, name: 'Example', [key]: { '@id': ours['@id'] } });
      const alone = graph(ours);
      expect(hoursFrom(alone)).toHaveLength(1);
      expect(hoursFrom(of)).toEqual(hoursFrom(alone));
      expect(socialFrom(of)).toEqual(socialFrom(alone));
      expect(contactFrom(of)).toEqual(contactFrom(alone));
    });
    it.each(['memberOf', 'sponsor'])('for another one when this one has it as %s', (key) => {
      const bare = { '@type': 'Bakery', url: URL_, name: 'Example Bakery' };
      nothing(graph({ ...bare, [key]: { '@id': other['@id'] } }, other));
    });
    it('for another one when a person is in it and nothing says it is of this site', () => {
      nothing(graph({ '@type': 'Person', memberOf: { '@id': other['@id'] } }, other));
    });
  });

  it('count one profile written two ways on two pages once', () => {
    const social = (url: string, value: string): PageFound => ({
      url,
      from: 'website',
      fields: { social: socialFrom({ ...page([]), url, links: [value] }) },
    });
    const { fields } = mergeProfile({}, [
      social(URL_, 'https://www.facebook.com/ExampleBakery'),
      social(`${URL_}about`, 'https://facebook.com/examplebakery/'),
      social(`${URL_}news`, 'https://x.com/examplebakery'),
      social(`${URL_}shop`, 'https://twitter.com/ExampleBakery'),
    ]);
    expect(fields.social?.value).toEqual([
      'https://www.facebook.com/ExampleBakery',
      'https://x.com/examplebakery',
    ]);
  });
});
