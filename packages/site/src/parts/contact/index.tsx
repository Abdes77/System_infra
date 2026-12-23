// How to reach the company: telephone, e-mail, address and a link to a map, never a map itself.
import type { ReactNode } from 'react';
import { z } from 'zod';
import { readAddress } from '../../address.ts';
import type { Text } from '../../doc.ts';
import { addressField, emailField, phoneField, plainField, textField } from '../../fields.ts';
import { isBlank } from '../../limits.ts';
import { definePart } from '../../part.ts';
import { CatalogText, Link, SectionTitle, shownText, T } from '../../render/kit.tsx';
import type { SiteTextKey } from '../../text.ts';
import { currentProfile } from '../profile.ts';
import { css } from './style.ts';

export type ContactContent = {
  title: Text;
  intro: Text | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  /** The company on a map of another site; shown only when it is an `https:` link. */
  map: string | null;
};

export const isWebLink = (to: string): boolean => {
  const address = readAddress(to);
  return address?.kind === 'link' && address.href.startsWith('https:');
};

export const contact = definePart<ContactContent>({
  key: 'contact',
  feature: null,
  entitlement: null,
  variants: ['simple', 'cards'],
  schema: z.strictObject({
    title: textField(120),
    intro: textField(300).nullable(),
    address: plainField(300).nullable(),
    phone: phoneField().nullable(),
    email: emailField().nullable(),
    map: addressField().nullable(),
  }),
  data: ['profile.current'],
  script: null,
  css,
  render({ content, variant, data, ...input }) {
    // A newer value takes the place of one the document shows, and never shows one it leaves out.
    const now = currentProfile(data);
    const phone = content.phone && (now.phone ?? content.phone);
    const email = content.email && (now.email ?? content.email);
    const words = (value: string | null | undefined) => (value && !isBlank(value) ? value : null);
    const address = words(content.address) && (words(now.address) ?? content.address);
    const map = content.map !== null && isWebLink(content.map) ? content.map : null;
    const way = (name: SiteTextKey, value: ReactNode) => (
      <div className={variant === 'cards' ? 'way on-surface' : 'way'}>
        <dt>
          <CatalogText input={input} name={name} />
        </dt>
        <dd>{value}</dd>
      </div>
    );
    return (
      <>
        <div className="words">
          <SectionTitle input={input} text={content.title} />
          {shownText(input, content.intro) && (
            <p className="lead">
              <T input={input} text={content.intro} />
            </p>
          )}
        </div>
        {(phone ?? email ?? address ?? map) !== null && (
          <dl className="ways">
            {phone !== null &&
              way(
                'contact.phone',
                <Link input={input} to={`tel:${phone}`}>
                  <bdi dir="ltr">{phone}</bdi>
                </Link>,
              )}
            {email !== null &&
              way(
                'contact.email',
                <Link input={input} to={`mailto:${email}`}>
                  <bdi dir="ltr">{email}</bdi>
                </Link>,
              )}
            {(address ?? map) !== null &&
              way(
                'contact.address',
                <>
                  {address !== null && (
                    <address>
                      <bdi>{address}</bdi>
                    </address>
                  )}
                  {map !== null && (
                    <Link input={input} to={map}>
                      <CatalogText input={input} name="contact.map" />
                    </Link>
                  )}
                </>,
              )}
          </dl>
        )}
      </>
    );
  },
});
