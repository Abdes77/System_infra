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
import {
  Action,
  Link,
  Markdown,
  Picture,
  SectionTitle,
  shownText,
  T,
} from '../../src/render/kit.tsx';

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
  render: (input) => {
    const { content } = input;
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        <Markdown input={input} text={content.body} />
        <p>
          <Link input={input} to={content.link}>
            {content.who}
          </Link>
        </p>
        <p>
          <time dateTime={content.opens}>{content.opens}</time>
          <Link input={input} to={`mailto:${content.email}`}>
            {content.email}
          </Link>
          <Link input={input} to={`tel:${content.phone}`}>
            {content.phone}
          </Link>
        </p>
        {content.picture && <Picture input={input} picture={content.picture} sizes="full" first />}
        <Action input={input} action={content.action} />
        <ul>
          {content.items.map((item, at) => (
            <li key={at}>
              <Link input={input} to={item.to}>
                <T input={input} text={item.label} />
              </Link>
            </li>
          ))}
        </ul>
        {content.extra?.kind === 'note' && (
          <p title={shownText(input, content.extra.note)?.text}>
            <T input={input} text={content.extra.note} />
          </p>
        )}
      </>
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
  render: (input: PartRenderInput<TitleContent>) => (
    <SectionTitle input={input} text={input.content.title} />
  ),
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

/** The one part that may write the `h1`, and a coloured band. */
const hero = definePart<TitleContent & { action: SiteAction | null }>({
  key: 'hero',
  feature: null,
  entitlement: null,
  variants: ['plain'],
  schema: z.strictObject({ title: textField(80), action: actionField().nullable() }),
  data: [],
  script: null,
  render: (input) => (
    <div className="on-main">
      <SectionTitle input={input} text={input.content.title} />
      <Action input={input} action={input.content.action} look="band" />
    </div>
  ),
});
/** Several pictures, and a module of the script. */
const pictures = definePart<{ pictures: SiteImage[] }>({
  key: 'pictures',
  feature: null,
  entitlement: null,
  variants: ['plain'],
  schema: z.strictObject({ pictures: z.array(imageField()).max(20) }),
  data: ['test.note'],
  script: 'pictures',
  css: '.part-pictures{gap:var(--space)}',
  render: (input) => (
    <div>
      {input.content.pictures.map((picture, at) => (
        <Picture key={at} input={input} picture={picture} sizes="third" first={at === 0} />
      ))}
      {typeof input.data['test.note'] === 'string' && <p>{input.data['test.note']}</p>}
    </div>
  ),
});

export const TEST_PARTS: readonly PartDef<unknown>[] = [every, gated, legal, paid, quotes, short];

/** For the renderer: two more, which the tests of the check do not know. */
export const PAGE_PARTS: readonly PartDef<unknown>[] = [...TEST_PARTS, hero, pictures];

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
