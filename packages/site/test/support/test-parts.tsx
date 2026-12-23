// Parts for the tests of the check and the renderer, and a site made of them that `checkSite`
// accepts. The parts of the product are tested by their own steps.
import { z } from 'zod';
import {
  actionField,
  addressField,
  definePart,
  designFrom,
  emailField,
  imageField,
  keyField,
  markdownField,
  type PartDef,
  type PartRenderInput,
  phoneField,
  plainField,
  type SiteAction,
  type SiteImage,
  type Text,
  textField,
  timeField,
} from '../../src/index.ts';

export type EveryContent = {
  title: Text;
  body: Text | null;
  who: string;
  link: string;
  opens: string;
  email: string;
  phone: string;
  plan: string;
  picture: SiteImage | null;
  action?: SiteAction | undefined;
  tone: 'calm' | 'loud';
  items: { label: Text; to: string }[];
  /** One of two shapes. */
  extra: { kind: 'note'; note: Text } | { kind: 'count'; count: number } | null;
};

/** Every kind of field, in every kind of schema a part may use. */
const every = definePart<EveryContent>({
  key: 'every',
  feature: null,
  entitlement: null,
  variants: ['plain', 'wide'],
  schema: z.strictObject({
    title: textField(80),
    body: markdownField(5_000).nullable(),
    who: plainField(50),
    link: addressField(),
    opens: timeField(),
    email: emailField(),
    phone: phoneField(),
    plan: keyField(),
    picture: imageField().nullable(),
    action: actionField().optional(),
    tone: z.enum(['calm', 'loud']),
    items: z.array(z.strictObject({ label: textField(40), to: addressField() })).max(20),
    extra: z
      .union([
        z.strictObject({ kind: z.literal('note'), note: textField(40) }),
        z.strictObject({ kind: z.literal('count'), count: z.number().int().max(9) }),
      ])
      .nullable(),
  }),
  data: [],
  script: null,
  render: ({ content, language, heading }) => {
    const Heading = heading === 1 ? 'h1' : 'h2';
    return (
      <section>
        <Heading>{content.title[language]}</Heading>
        <p>{content.who}</p>
        <ul>
          {content.items.map((item) => (
            <li key={item.to}>{item.label[language]}</li>
          ))}
        </ul>
      </section>
    );
  },
});

type TitleContent = { title: Text };
const titleOnly = {
  feature: null,
  entitlement: null,
  variants: ['plain'],
  schema: z.strictObject({ title: textField(80) }),
  data: [],
  script: null,
  render: ({ content, language, heading }: PartRenderInput<TitleContent>) => {
    const Heading = heading === 1 ? 'h1' : 'h2';
    return <Heading>{content.title[language]}</Heading>;
  },
};

/** Behind a feature. */
const gated = definePart<TitleContent>({ ...titleOnly, key: 'gated', feature: 'sites.test' });
/** Behind an entitlement. */
const paid = definePart<TitleContent>({ ...titleOnly, key: 'paid', entitlement: 'test-paid' });
const legal = definePart<TitleContent>({
  ...titleOnly,
  key: 'legal',
  variants: ['imprint', 'privacy', 'full'],
});
const quotes = definePart<TitleContent>({ ...titleOnly, key: 'quotes' });
/** Names its texts itself, with a shorter length than its schema has. */
const short = definePart<TitleContent>({
  ...titleOnly,
  key: 'short',
  texts: (content) => [{ path: 'title', text: content.title, max: 10 }],
});

export const TEST_PARTS: readonly PartDef<unknown>[] = [every, gated, legal, paid, quotes, short];

export const TEST_OPTIONS = {
  features: ['sites.test'],
  entitlements: ['test-paid'],
  imageIds: new Set(['img-1', 'img-2']),
};

// biome-ignore lint/suspicious/noExplicitAny: a document the tests break on purpose
type Loose = any;

/** A fresh document that the check accepts with `TEST_PARTS` and `TEST_OPTIONS`, without a note. */
export function testSite(): Loose {
  const text = (word: string) => ({ sv: `${word} sv`, en: `${word} en` });
  const section = (id: string, part: string, variant = 'plain') => ({
    id,
    part,
    variant,
    content: { title: text(id) } as Loose,
    facts: ['f1'],
  });
  const page = (key: string, path: string, sections: Loose[]) => ({
    key,
    path,
    title: text(key),
    description: text(`About ${key}`),
    noindex: false,
    sections,
  });
  const content: EveryContent = {
    title: text('Title'),
    body: text('A **bold** word and [a page](about).'),
    who: 'Somebody',
    link: 'https://a.example.com/',
    opens: '08:00',
    email: 'a@example.com',
    phone: '+46 31 390 06 12',
    plan: 'small',
    picture: { image: 'img-1', alt: text('A door'), width: 800, height: 600 },
    action: { label: text('Go'), to: 'about' },
    tone: 'calm',
    items: [{ label: text('Item'), to: 'about' }],
    extra: { kind: 'note', note: text('Note') },
  };
  return {
    format: 1,
    name: 'A site',
    languages: ['sv', 'en'],
    design: {
      colors: designFrom({ main: '#8a3b12', accent: null, dark: false }),
      radius: 'small',
      font: 'system',
      density: 'normal',
      header: 'bar',
    },
    legal: {
      companyName: 'A',
      address: 'B',
      email: 'a@example.com',
      phone: null,
      registerName: null,
      registerNumber: null,
      vatNumber: null,
      supervisor: null,
    },
    nav: ['about'],
    footer: ['legal'],
    pages: [
      page('home', '/', [{ ...section('s1', 'every'), content }, section('s2', 'gated')]),
      page('about', '/about', [section('s3', 'paid'), section('s4', 'quotes')]),
      page('legal', '/legal', [section('s5', 'legal', 'full')]),
    ],
  };
}
