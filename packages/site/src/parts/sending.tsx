// What the parts that send something to the server share: the head of the section, a notice, the other
// ways to reach the company, the way back from a page that answers, and the hidden fields of the door.
import type { ReactNode } from 'react';
import type { Text } from '../doc.ts';
import type { PartRenderInput } from '../part.ts';
import { cleanText } from '../render/clean.ts';
import { CatalogText, Link, SectionTitle, shownText, T } from '../render/kit.tsx';
import type { SiteTextKey } from '../text.ts';
import { FORM_HIDDEN } from './form/texts.ts';
import { currentProfile } from './profile.ts';

type Input = PartRenderInput<{ title: Text; intro: Text | null }>;
type AnyInput = PartRenderInput<unknown>;

/** Where a sending belongs, as the door's tickets name it. */
export interface SendingPlace {
  versionId: string | null;
  pageKey: string;
  sectionId: string;
}

export function Head({ input }: { input: Input }): ReactNode {
  const { title, intro } = input.content;
  return (
    <div className="words">
      <SectionTitle input={input} text={title} />
      {shownText(input, intro) && (
        <p className="lead">
          <T input={input} text={intro} />
        </p>
      )}
    </div>
  );
}

export const Notice = ({ input, name }: { input: AnyInput; name: SiteTextKey }): ReactNode => (
  <p className="notice on-surface">
    <CatalogText input={input} name={name} />
  </p>
);

/** How else the company is reached: as the site says, or newer. */
export function Ways({ input }: { input: AnyInput }): ReactNode {
  const { legal } = input.site;
  const now = currentProfile(input.data);
  const ways: [SiteTextKey, string, string | null][] = [
    ['contact.phone', 'tel:', legal.phone && (now.phone ?? legal.phone)],
    ['contact.email', 'mailto:', legal.email && (now.email ?? legal.email)],
  ];
  const shown = ways.filter(([, , value]) => value);
  if (shown.length === 0) return null;
  return (
    <dl className="ways">
      {shown.map(([name, scheme, value]) => (
        <div key={name}>
          <dt>
            <CatalogText input={input} name={name} />
          </dt>
          <dd>
            <Link input={input} to={`${scheme}${value}`}>
              <bdi dir="ltr">{value}</bdi>
            </Link>
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const Back = ({ input }: { input: AnyInput }): ReactNode => (
  <p>
    <a className="back" href={input.base.page(input.page.key, input.language)}>
      <CatalogText input={input} name="form.back" />
    </a>
  </p>
);

export const Hidden = (props: { name: string; value: string | null | undefined }): ReactNode =>
  props.value === null || props.value === undefined ? null : (
    <input type="hidden" name={props.name} value={cleanText(props.value)} />
  );

/**
 * What the door reads beside the words: the place, the ticket of a page that answers, and the trap
 * with the id `trap`, which nobody sees (`.more` of the part's CSS). `children` stand before the trap.
 */
export function DoorFields(props: {
  input: AnyInput;
  trap: string;
  /** Where the sending belongs; without it the place of this page. */
  place: SendingPlace | null | undefined;
  ticket: string | null | undefined;
  children?: ReactNode;
}): ReactNode {
  const { input, trap, ticket, children } = props;
  const place = props.place ?? {
    versionId: input.base.version,
    pageKey: input.page.key,
    sectionId: input.sectionId,
  };
  return (
    <>
      <Hidden name={FORM_HIDDEN.version} value={place.versionId} />
      <Hidden name={FORM_HIDDEN.page} value={place.pageKey} />
      <Hidden name={FORM_HIDDEN.section} value={place.sectionId} />
      <Hidden name={FORM_HIDDEN.ticket} value={ticket} />
      {children}
      <div className="more">
        <label htmlFor={trap}>
          <CatalogText input={input} name="form.trap" />
        </label>
        <input id={trap} name={FORM_HIDDEN.trap} type="text" tabIndex={-1} autoComplete="off" />
      </div>
    </>
  );
}
