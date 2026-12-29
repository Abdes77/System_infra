// Who the company is (E-commerce Directive, article 5) and what happens with the data of a visitor
// (GDPR, article 13). The details are those of the site; the privacy text is ours, in the catalogs.
import type { ReactNode } from 'react';
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import { markdownField, textField } from '../../fields.ts';
import { definePart, type PartRenderInput } from '../../part.ts';
import { CatalogText, Link, Markdown, SectionTitle, shownText } from '../../render/kit.tsx';
import type { SiteTextKey } from '../../text.ts';
import { css } from './style.ts';
import { PRIVACY_TOPICS, type PrivacyValue } from './topics.ts';

export type LegalContent = { title: Text | null; extra: Text | null };

type Input = PartRenderInput<LegalContent>;

const Email = ({ input }: { input: Input }): ReactNode => (
  <Link input={input} to={`mailto:${input.site.legal.email}`}>
    <bdi dir="ltr">{input.site.legal.email}</bdi>
  </Link>
);

/** Name and value of each detail the site has. */
function detailsOf(input: Input): [SiteTextKey, ReactNode][] {
  const { legal } = input.site;
  const { phone, registerName, registerNumber } = legal;
  const rows: [SiteTextKey, ReactNode][] = [];
  const add = (name: SiteTextKey, value: string | null, shown: ReactNode = <bdi>{value}</bdi>) => {
    if (value !== null && value !== '') rows.push([name, shown]);
  };
  add('legal.company', legal.companyName);
  add(
    'contact.address',
    legal.address,
    <address>
      <bdi>{legal.address}</bdi>
    </address>,
  );
  add('contact.email', legal.email, <Email input={input} />);
  add(
    'contact.phone',
    phone,
    <Link input={input} to={`tel:${phone}`}>
      <bdi dir="ltr">{phone}</bdi>
    </Link>,
  );
  add(
    'legal.register',
    registerName ?? registerNumber,
    <>
      {registerName !== null && <bdi>{registerName}</bdi>}
      {registerName !== null && registerNumber !== null && ' '}
      {registerNumber !== null && <bdi>{registerNumber}</bdi>}
    </>,
  );
  add('legal.vat', legal.vatNumber);
  add('legal.supervisor', legal.supervisor);
  return rows;
}

function Details({ input, heading }: { input: Input; heading: ReactNode }): ReactNode {
  const rows = detailsOf(input);
  if (rows.length === 0) return null;
  return (
    <div className="block">
      {heading}
      <dl>
        {rows.map(([name, value]) => (
          <div key={name} className="detail">
            <dt>
              <CatalogText input={input} name={name} />
            </dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Privacy({ input, heading }: { input: Input; heading: ReactNode }): ReactNode {
  const { legal } = input.site;
  const values: Record<PrivacyValue, ReactNode> = {
    companyName: <bdi>{legal.companyName}</bdi>,
    address: <bdi>{legal.address}</bdi>,
    email: <Email input={input} />,
  };
  const paragraphs = PRIVACY_TOPICS.filter((topic) => topic.when(input))
    .flatMap((topic) => topic.paragraphs)
    .filter(({ needs }) => needs === undefined || legal[needs] !== '');
  return (
    <div className="block">
      {heading}
      {paragraphs.map(({ text }) => (
        <p key={text}>
          <CatalogText input={input} name={text} values={values} />
        </p>
      ))}
    </div>
  );
}

export const legal = definePart<LegalContent>({
  key: 'legal',
  feature: null,
  entitlement: null,
  // The check wants `imprint` and `privacy` somewhere on a site, or `full`, which is both.
  variants: ['imprint', 'privacy', 'full'],
  schema: z.strictObject({
    title: textField(120).nullable(),
    extra: markdownField(5_000).nullable(),
  }),
  data: [],
  script: null,
  css,
  render(input) {
    const { content, variant } = input;
    const titled = shownText(input, content.title) !== null;
    const Heading = titled ? 'h3' : 'h2';
    // One of the two alone stands under the title of the section or of the page.
    const heading = (name: SiteTextKey) =>
      variant === 'full' && (
        <Heading>
          <CatalogText input={input} name={name} />
        </Heading>
      );
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        {variant !== 'privacy' && <Details input={input} heading={heading('frame.legal')} />}
        {variant !== 'imprint' && <Privacy input={input} heading={heading('frame.privacy')} />}
        <Markdown input={input} text={content.extra} under={titled ? input.heading : 1} />
      </>
    );
  },
});
