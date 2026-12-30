// Made-up pages: what is a profile of the business and what only looks like one.
import { describe, expect, it } from 'vitest';

import type { ProfilePage, Sure } from '../../src/profile/found.ts';
import { socialFrom } from '../../src/profile/social.ts';

const URL_ = 'https://bakery.example.com/';
const page = (part: Partial<ProfilePage>): ProfilePage => ({
  url: URL_,
  lang: 'en',
  title: null,
  siteName: null,
  text: '',
  links: [],
  structured: [],
  contacts: [],
  ...part,
});
const found = (value: string, sure: Sure) => ({ value, url: URL_, sure });
const business = (sameAs: unknown, more: object = {}) => ({
  '@context': 'https://schema.org',
  '@type': 'Bakery',
  url: URL_,
  name: 'Example Bakery',
  sameAs,
  ...more,
});

const CASES: readonly (readonly [string, Partial<ProfilePage>, ReturnType<typeof found>[]])[] = [
  [
    'links to two profiles, without query and fragment',
    {
      links: [
        'https://www.facebook.com/examplebakery?ref=footer#top',
        'http://instagram.com/example.bakery/',
      ],
    },
    [
      found('https://www.facebook.com/examplebakery', 2),
      found('https://instagram.com/example.bakery', 2),
    ],
  ],
  [
    'sameAs of the business',
    { structured: [business(['https://www.linkedin.com/company/example-bakery'])] },
    [found('https://www.linkedin.com/company/example-bakery', 3)],
  ],
  [
    'the same profile as link and sameAs, once',
    {
      structured: [business('https://x.com/examplebakery')],
      links: ['https://x.com/ExampleBakery?s=20'],
    },
    [found('https://x.com/examplebakery', 3)],
  ],
  [
    'share buttons',
    {
      links: [
        'https://www.facebook.com/sharer/sharer.php?u=x',
        'https://www.facebook.com/sharer.php?u=x',
        'https://twitter.com/intent/tweet?text=hi',
        'https://www.linkedin.com/shareArticle?url=x',
        'https://pinterest.com/pin/create/button/',
      ],
    },
    [],
  ],
  [
    'single posts',
    {
      links: [
        'https://www.instagram.com/p/Cabc123/',
        'https://www.youtube.com/watch?v=abc',
        'https://x.com/examplebakery/status/1',
        'https://www.facebook.com/examplebakery/posts/12',
        'https://vimeo.com/123456',
        'https://www.tiktok.com/@examplebakery/video/1',
      ],
    },
    [],
  ],
  [
    'start and log-in pages of the networks',
    {
      links: [
        'https://www.facebook.com/',
        'https://instagram.com/accounts/login/',
        'https://x.com/login',
        'https://www.linkedin.com/feed/',
        'https://www.youtube.com/',
        'https://www.facebook.com/profile.php?id=1',
      ],
    },
    [],
  ],
  [
    'a person on LinkedIn and a Facebook group',
    {
      links: ['https://www.linkedin.com/in/anna-exempel', 'https://facebook.com/groups/bakers'],
    },
    [],
  ],
  [
    'a host that only looks like a network',
    {
      links: [
        'https://facebook.com.example.net/examplebakery',
        'https://notinstagram.com/examplebakery',
        'https://user@facebook.com/examplebakery',
        'javascript:alert(1)',
      ],
    },
    [],
  ],
  [
    'channels, handles and Google Business',
    {
      links: [
        'https://www.youtube.com/@examplebakery',
        'https://www.tiktok.com/@examplebakery',
        'https://www.threads.net/@examplebakery',
        'https://g.page/example-bakery',
        'https://vimeo.com/examplebakery',
        'https://se.pinterest.com/examplebakery/',
      ],
    },
    [
      found('https://www.youtube.com/@examplebakery', 2),
      found('https://www.tiktok.com/@examplebakery', 2),
      found('https://www.threads.net/@examplebakery', 2),
      found('https://g.page/example-bakery', 2),
      found('https://vimeo.com/examplebakery', 2),
      found('https://se.pinterest.com/examplebakery', 2),
    ],
  ],
  [
    'two pages of one network are both a guess',
    {
      links: ['https://www.facebook.com/examplebakery', 'https://www.facebook.com/exampleagency'],
    },
    [
      found('https://www.facebook.com/examplebakery', 1),
      found('https://www.facebook.com/exampleagency', 1),
    ],
  ],
  [
    'the profile the business names against another link',
    {
      structured: [business('https://www.facebook.com/examplebakery')],
      links: ['https://www.facebook.com/exampleagency'],
    },
    [
      found('https://www.facebook.com/examplebakery', 3),
      found('https://www.facebook.com/exampleagency', 1),
    ],
  ],
  [
    "sameAs of the author and of a brand is somebody else's",
    {
      structured: [
        {
          '@type': 'BlogPosting',
          author: { '@type': 'Organization', sameAs: 'https://x.com/someauthor' },
          publisher: business('https://x.com/examplebakery', {
            brand: { '@type': 'Organization', sameAs: 'https://x.com/somebrand' },
          }),
        },
      ],
    },
    [found('https://x.com/examplebakery', 3)],
  ],
  [
    'the profiles of the site builder in its template, and pages of the network itself',
    {
      links: [
        'https://www.facebook.com/wix',
        'https://twitter.com/Shopify',
        'https://www.tiktok.com/@squarespace',
        'https://www.facebook.com/home',
        'https://x.com/compose',
        'https://vimeo.com/ondemand',
      ],
    },
    [],
  ],
  [
    'an Arabic page',
    { lang: 'ar', text: 'تابعونا', links: ['https://www.instagram.com/examplebakery'] },
    [found('https://www.instagram.com/examplebakery', 2)],
  ],
];

describe('socialFrom', () => {
  it.each(CASES)('%s', (_name, part, expected) => {
    expect(socialFrom(page(part))).toEqual(expected);
  });

  it('gives at most 20', () => {
    const links = Array.from({ length: 30 }, (_, i) => `https://www.youtube.com/@channel${i}`);
    expect(socialFrom(page({ links }))).toHaveLength(20);
  });
});
