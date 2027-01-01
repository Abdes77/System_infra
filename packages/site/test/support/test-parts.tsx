// Parts for the tests of the check and the renderer, and a site made of them that `checkSite`
// accepts. The parts of the product are tested by their own steps. Then honest and wrong parts that
// prove the instruments: the generator of hostile documents, the reader and the conformance test.
import type { ReactElement } from 'react';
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
  followed,
  type KitInput,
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

type EnquiryContent = {
  title: Text;
  fields: { name: string; label: Text; options: { value: string; label: Text }[] }[];
  plan: string;
  send: Text;
};
/** A form: an address of `base.own`, and ids of the document as names, values and ids. */
const enquiry = definePart<EnquiryContent>({
  key: 'enquiry',
  feature: null,
  entitlement: null,
  variants: ['plain', 'wide'],
  schema: z.strictObject({
    title: textField(80),
    fields: z
      .array(
        z.strictObject({
          name: keyField(),
          label: textField(60),
          options: z.array(z.strictObject({ value: keyField(), label: textField(40) })).max(5),
        }),
      )
      .min(1)
      .max(12),
    plan: keyField(),
    send: textField(40),
  }),
  data: [],
  script: 'form',
  render: ({ content, ...input }) => (
    <>
      <SectionTitle input={input} text={content.title} />
      <form method="post" action={input.base.own('form')}>
        <input type="hidden" name="section" value={input.sectionId} />
        <input type="hidden" name="plan" value={content.plan} />
        {content.fields.map(({ name, label, options }) => {
          const id = `${input.sectionId}-${name}`;
          return (
            <p key={name}>
              <label htmlFor={id}>
                <T input={input} text={label} />
              </label>
              {options.length === 0 ? (
                <input id={id} name={name} title={shownText(input, label)?.text} />
              ) : (
                <select id={id} name={name}>
                  {options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {shownText(input, option.label)?.text}
                    </option>
                  ))}
                </select>
              )}
            </p>
          );
        })}
        <button type="submit" formAction={input.base.own('form/send')}>
          <T input={input} text={content.send} />
        </button>
      </form>
    </>
  ),
});

type ReachContent = {
  title: Text;
  phone: string | null;
  email: string | null;
  address: string | null;
  map: { label: Text; to: string } | null;
};
const newer = z.object({
  phone: phoneField().optional(),
  email: emailField().optional(),
  address: plainField(300).optional(),
});
/** Telephone and e-mail as links, newer values from the server, and a map only by `https:`. */
const reach = definePart<ReachContent>({
  key: 'reach',
  feature: null,
  entitlement: null,
  variants: ['plain', 'cards'],
  schema: z.strictObject({
    title: textField(80),
    phone: phoneField().nullable(),
    email: emailField().nullable(),
    address: plainField(300).nullable(),
    map: z.strictObject({ label: textField(40), to: addressField() }).nullable(),
  }),
  data: ['profile.current'],
  script: null,
  css:
    '.part-reach{gap:var(--space)}' +
    '.part-reach .card{border:1px solid var(--edge);background:var(--surface);color:var(--text)}' +
    '@media (min-width:48rem){.part-reach .card{padding:1rem 2rem 1rem;color:var(--muted)}}' +
    '.part-reach .badge{background:var(--accent);color:var(--onAccent);border-color:var(--accent)}' +
    '.part-reach .on-main .line{border-block-start:1px solid var(--onMain)}' +
    '.part-reach .card::before{content:"red #fff left"}',
  render: ({ content, data, ...input }) => {
    const read = newer.safeParse(data['profile.current']);
    const now = read.success ? read.data : {};
    const phone = content.phone && (now.phone ?? content.phone);
    const email = content.email && (now.email ?? content.email);
    const address = content.address && (now.address ?? content.address);
    const map = content.map && followed(input, content.map.to);
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        {phone && <a href={`tel:${phone.replaceAll(' ', '')}`}>{phone}</a>}
        {email && <a href={`mailto:${email}`}>{email}</a>}
        {address && (
          <address>
            {address.split('\n').map((line, at) => (
              <span key={at}>{line}</span>
            ))}
          </address>
        )}
        {content.map && map?.href.startsWith('https:') && (
          <a href={map.href}>
            <T input={input} text={content.map.label} />
          </a>
        )}
      </>
    );
  },
});

/** A single variant, and a feature that exists. */
const booking = definePart<TitleContent>({ ...titleOnly, key: 'booking', feature: 'core' });

type Period = { from: string; to: string };
type OpeningContent = { title: Text; days: Period[][]; note: Text | null };
/** A rule across fields: the periods of a day run forwards and do not overlap. */
const opening = definePart<OpeningContent>({
  key: 'opening',
  feature: null,
  entitlement: null,
  variants: ['plain', 'compact'],
  schema: z.strictObject({
    title: textField(80),
    days: z
      .array(
        z
          .array(z.strictObject({ from: timeField(), to: timeField() }))
          .max(3)
          .refine((day) => {
            const times = day.flatMap(({ from, to }) => [from, to]);
            return times.every((time, i) => i === 0 || (times[i - 1] as string) < time);
          }),
      )
      .length(7),
    note: textField(300).nullable(),
  }),
  data: [],
  script: null,
  render: ({ content, ...input }) => (
    <>
      <SectionTitle input={input} text={content.title} />
      <ul>
        {content.days.map((day, at) => (
          <li key={at}>
            {day.map(({ from, to }) => (
              <span key={from}>
                <time dateTime={from}>{from}</time> – <time dateTime={to}>{to}</time>
              </span>
            ))}
          </li>
        ))}
      </ul>
      <p>
        <T input={input} text={content.note} />
      </p>
    </>
  ),
});

/** Every honest part here, for the generator and the reader. */
export const ALL_PARTS: readonly PartDef<unknown>[] = [
  ...PAGE_PARTS,
  booking,
  enquiry,
  opening,
  reach,
];

const both = (en: string, ar: string): Text => ({ en, ar });
const door = { image: 'img-1', alt: both('A blue door', 'باب أزرق'), width: 800, height: 600 };
const title = both('A title', 'عنوان');

/** Of the honest parts that also have the right variants and features. */
export const TEST_SAMPLES: Readonly<Record<string, readonly unknown[]>> = {
  booking: [{ title }],
  enquiry: [
    {
      title: both('Write to us', 'اكتب إلينا'),
      fields: [
        { name: 'name', label: both('Your name', 'اسمك'), options: [] },
        {
          name: 'size',
          label: both('How large', 'ما الحجم'),
          options: [
            { value: 'small', label: both('Small', 'صغير') },
            { value: 'large', label: both('Large', 'كبير') },
          ],
        },
      ],
      plan: 'basic',
      send: both('Send it', 'أرسل'),
    },
  ],
  every: [
    {
      title: both('All of it', 'كل شيء'),
      body: both(
        '## Head\n\nA **bold** word, `code` and [a page](about).\n\n- one\n- [two](https://a.example.com/)',
        '## رأس\n\nكلمة **مهمة** و[صفحة](about).',
      ),
      who: 'Somebody',
      link: 'https://a.example.com/',
      opens: '08:00',
      email: 'a@example.com',
      phone: '+46 31 390 06 12',
      plan: 'small',
      picture: door,
      action: { label: both('Go', 'اذهب'), to: 'about' },
      tone: 'calm',
      items: [{ label: both('Item', 'عنصر'), to: 'mailto:b@example.com' }],
      extra: { kind: 'note', note: both('A note', 'ملاحظة') },
    },
    {
      title,
      body: null,
      who: 'Nobody',
      link: 'about',
      opens: '24:00',
      email: 'a@example.com',
      phone: '112',
      plan: 'small',
      picture: null,
      tone: 'loud',
      items: [],
      extra: { kind: 'count', count: 3 },
    },
  ],
  legal: [{ title }],
  opening: [
    {
      title: both('When we are here', 'متى نكون هنا'),
      days: [
        [
          { from: '08:00', to: '12:00' },
          { from: '13:00', to: '24:00' },
        ],
        ...Array.from({ length: 6 }, () => []),
      ],
      note: both('Closed on holidays', 'مغلق في العطل'),
    },
  ],
  paid: [{ title }],
  pictures: [{ pictures: [door, { ...door, alt: both('A red door', 'باب أحمر') }] }],
  reach: [
    {
      title: both('Where we are', 'أين نحن'),
      phone: '+46 31 390 06 12',
      email: 'a@example.com',
      address: 'Exempelgatan 12\n411 00 Göteborg',
      map: { label: both('On the map', 'على الخريطة'), to: 'https://map.example.com/12' },
    },
    {
      // Its rule leaves this address out, and with it the label.
      title,
      phone: null,
      email: null,
      address: null,
      map: { label: both('On the page', 'في الصفحة'), to: 'about' },
    },
  ],
  short: [{ title }],
};

/** The values of the loaders the test parts name beside those of the product. */
export const TEST_DATA: Readonly<Record<string, readonly unknown[]>> = {
  'test.note': ['A note of the server'],
};

// ---------- parts that are wrong in one place ----------

type WrongPart = {
  what: string;
  part: PartDef<unknown>;
  samples: readonly unknown[];
  /** What the conformance test must say. */
  says: RegExp;
};
const two = { ...titleOnly, variants: ['plain', 'wide'] };
const wrongTitle = (
  what: string,
  says: RegExp,
  change: Partial<PartDef<TitleContent>>,
  samples: readonly unknown[] = [{ title }],
): WrongPart => ({
  what,
  says,
  samples,
  part: definePart<TitleContent>({ ...two, key: 'wrong', ...change }),
});
/** With a picture and a text; `render` gets them. */
type PairContent = { body: Text; picture: SiteImage };
const wrongPair = (
  what: string,
  says: RegExp,
  render: (input: KitInput, content: PairContent, variant: string) => ReactElement,
): WrongPart => ({
  what,
  says,
  samples: [{ body: both('A **bold** word', 'كلمة **مهمة**'), picture: door }],
  part: definePart<PairContent>({
    ...two,
    key: 'wrong',
    schema: z.strictObject({ body: markdownField(500), picture: imageField() }),
    render: ({ content, variant, ...input }) => render(input, content, variant),
  }),
});

type ThanksContent = { title: Text; intro: Text | null; thanks: Text | null };
type Seen = { intro: boolean; thanks: boolean };
/** A part that asks and, once something was sent, thanks; `sees` says what is seen when. */
const thanking = (
  key: string,
  sees: (sent: boolean, input: PartRenderInput<ThanksContent>) => Seen = (sent) => ({
    intro: true,
    thanks: sent,
  }),
): PartDef<ThanksContent> =>
  definePart<ThanksContent>({
    ...two,
    key,
    schema: z.strictObject({
      title: textField(80),
      intro: textField(300).nullable(),
      thanks: textField(300).nullable(),
    }),
    render: (all) => {
      const { content, ...input } = all;
      const answer = input.data['form.answer'] as { state?: unknown } | undefined;
      const seen = sees(answer?.state === 'sent', all);
      return (
        <>
          <SectionTitle input={input} text={content.title} />
          <p hidden={!seen.intro}>
            <T input={input} text={content.intro} />
          </p>
          <p hidden={!seen.thanks}>
            <T input={input} text={content.thanks} />
          </p>
        </>
      );
    },
  });
/** The honest one, under the key of the part that may do so. */
export const THANKING_PART: PartDef<unknown> = thanking('form');
export const THANKING_SAMPLES: readonly unknown[] = [
  {
    title: both('Write to us', 'اكتب إلينا'),
    intro: both('We answer everybody', 'نجيب الجميع'),
    thanks: both('Your words are here', 'وصلت كلماتك'),
  },
  { title, intro: null, thanks: null },
];
const wrongThanks = (
  what: string,
  says: RegExp,
  key: string,
  sees?: Parameters<typeof thanking>[1],
): WrongPart => ({ what, says, samples: THANKING_SAMPLES, part: thanking(key, sees) });

const RED = ['#', 'c00'].join('');
const SIDE = 'left';

export const WRONG_PARTS: readonly WrongPart[] = [
  {
    what: 'a bare string in the schema',
    says: /a string without a builder/,
    samples: [{ title, note: 'x' }],
    part: definePart<{ title: Text; note: string }>({
      key: 'wrong',
      feature: null,
      entitlement: null,
      variants: ['plain'],
      schema: z.strictObject({ title: textField(80), note: z.string() }),
      data: [],
      script: null,
      render: ({ content, ...input }) => <SectionTitle input={input} text={content.title} />,
    }),
  },
  wrongTitle('a colour literal in the css', /css: a colour literal/, {
    css: `.part-wrong p{color:${RED}}`,
  }),
  wrongTitle('a colour by its name', /css: a colour literal/, {
    css: '.part-wrong p{border:1px solid rebeccapurple}',
  }),
  wrongTitle('a colour literal in an attribute', /a colour literal in fill/, {
    render: (input) => (
      <>
        <SectionTitle input={input} text={input.content.title} />
        <svg aria-hidden="true">
          <path fill={RED} d="M0 0h1v1z" />
        </svg>
      </>
    ),
  }),
  wrongTitle('a physical direction', /css: a physical direction/, {
    css: `.part-wrong{@media (min-width:48rem){margin-${SIDE}:1rem}}`,
  }),
  wrongTitle('a physical shorthand', /css: a physical direction/, {
    css: '.part-wrong{padding:0 1rem 0 calc(1rem + 2px)}',
  }),
  wrongTitle('colours that cannot be read on each other', /css: --muted on --main/, {
    css: '.part-wrong p{background:var(--main);color:var(--muted)}',
  }),
  wrongTitle('a colour that has no ground of its own', /css: --accent on --page/, {
    css: '.part-wrong p{color:var(--accent)}',
  }),
  wrongTitle('a ground without its colour', /css: --text on --main/, {
    css: '.part-wrong{background:var(--main)}',
  }),
  wrongTitle('one variant under the key hero', /1 variants, not two or three/, {
    key: 'hero',
    variants: ['plain'],
  }),
  wrongTitle('a feature nobody knows', /feature "sites.nowhere"/, { feature: 'sites.nowhere' }),
  wrongTitle('a loader without a value', /no value of the loader "test.nowhere"/, {
    data: ['test.nowhere'],
  }),
  wrongTitle('`texts` without a text field', /`texts` lacks title/, { texts: () => [] }),
  wrongTitle('no sample', /no sample/, {}, []),
  wrongTitle('a sample its schema refuses', /sample 0: refused/, {}, [{ title: 'A title' }]),
  wrongTitle('a sample without Arabic', /sample 0: title has no ar/, {}, [
    { title: { en: 'A title' } },
  ]),
  {
    ...wrongTitle('no sample with every member', /no sample with every member filled/, {}, [
      { title, body: null },
    ]),
    part: definePart<{ title: Text; body: Text | null }>({
      ...two,
      key: 'wrong',
      schema: z.strictObject({ title: textField(80), body: markdownField(80).nullable() }),
      render: ({ content, ...input }) => (
        <>
          <SectionTitle input={input} text={content.title} />
          <Markdown input={input} text={content.body} />
        </>
      ),
    }),
  },
  wrongTitle('a `style` attribute', /style: /, {
    render: (input) => (
      <div style={{ opacity: 0.5 }}>
        <SectionTitle input={input} text={input.content.title} />
      </div>
    ),
  }),
  wrongTitle('a text as a class', /mark: h2 class=/, {
    render: (input) => {
      const text = shownText(input, input.content.title)?.text;
      return <h2 className={text}>{text}</h2>;
    },
  }),
  wrongTitle('a text that decides on an element', /skeleton: /, {
    render: (input) => {
      const text = shownText(input, input.content.title)?.text ?? '';
      return <div>{text.includes('<') ? <strong>{text}</strong> : text}</div>;
    },
  }),
  wrongTitle('a text only in one language', /title is not in the page/, {
    render: (input) => <h2>{input.content.title.en}</h2>,
  }),
  wrongTitle('a text only with script', /title is not in the page/, {
    render: (input) => (
      <div hidden>
        <SectionTitle input={input} text={input.content.title} />
      </div>
    ),
  }),
  wrongThanks(
    'words of thanks that another part shows only after a sending',
    /thanks is not in the page \(/,
    'wrong',
  ),
  wrongThanks(
    'another text of a form that is seen only after a sending',
    /intro is not in the page \(/,
    'form',
    (sent) => ({ intro: sent, thanks: sent }),
  ),
  wrongThanks(
    'a form that does not thank in one variant',
    /^wide.*thanks is not in the page after a sending/m,
    'form',
    (sent, { variant }) => ({ intro: true, thanks: sent && variant === 'plain' }),
  ),
  wrongThanks(
    'a form that thanks before anything was sent, in one language',
    /thanks is in the page before a sending \(ar\)/,
    'form',
    (sent, { language }) => ({ intro: true, thanks: sent || language === 'ar' }),
  ),
  wrongTitle('an exception in one variant', /throws: no such variant/, {
    render: (input) => {
      if (input.variant === 'wide') throw new Error('no such variant');
      return <SectionTitle input={input} text={input.content.title} />;
    },
  }),
  wrongPair(
    'a text left out of one variant',
    /wide.*body is not in the page/,
    (input, c, variant) => (
      <div>
        {variant === 'plain' && <Markdown input={input} text={c.body} />}
        <Picture input={input} picture={c.picture} sizes="full" />
      </div>
    ),
  ),
  wrongPair('Markdown shown with its marks', /body is not in the page/, (input, c) => (
    <div>
      <T input={input} text={c.body} />
      <Picture input={input} picture={c.picture} sizes="full" />
    </div>
  )),
  wrongPair('a picture without its text', /picture.alt is not in the page/, (input, c) => (
    <div>
      <Markdown input={input} text={c.body} />
      <img src={input.base.image(c.picture.image, 480)} alt="" />
    </div>
  )),
];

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
