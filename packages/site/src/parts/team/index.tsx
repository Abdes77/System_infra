// The people of the company: who does what and how to reach them. Whoever has no picture gets no
// stand-in for a face.
import { z } from 'zod';
import type { Text } from '../../doc.ts';
import {
  emailField,
  imageField,
  phoneField,
  plainField,
  type SiteImage,
  textField,
} from '../../fields.ts';
import { isBlank } from '../../limits.ts';
import { definePart } from '../../part.ts';
import { Link, Picture, SectionTitle, shownText, T } from '../../render/kit.tsx';
import { css } from './style.ts';

export type TeamContent = {
  title: Text;
  intro: Text | null;
  members: {
    name: string;
    role: Text | null;
    text: Text | null;
    picture: SiteImage | null;
    phone: string | null;
    email: string | null;
  }[];
};

export const team = definePart<TeamContent>({
  key: 'team',
  feature: null,
  entitlement: null,
  variants: ['cards', 'list'],
  schema: z.strictObject({
    title: textField(120),
    intro: textField(300).nullable(),
    members: z
      .array(
        z.strictObject({
          name: plainField(80),
          role: textField(80).nullable(),
          text: textField(400).nullable(),
          picture: imageField().nullable(),
          phone: phoneField().nullable(),
          email: emailField().nullable(),
        }),
      )
      .min(1)
      .max(30),
  }),
  data: [],
  script: null,
  css,
  render({ content, variant, ...input }) {
    const { members } = content;
    const firstPictured = members.findIndex((member) => member.picture !== null);
    return (
      <>
        <SectionTitle input={input} text={content.title} />
        {shownText(input, content.intro) && (
          <p className="lead">
            <T input={input} text={content.intro} />
          </p>
        )}
        <ul className="members">
          {members.map((member, at) => {
            const { picture, phone, email } = member;
            const looks = [
              'member',
              ...(variant === 'cards' ? ['on-surface'] : []),
              ...(picture === null ? [] : ['pictured']),
            ];
            return (
              <li key={at} className={looks.join(' ')}>
                {picture && (
                  <Picture
                    input={input}
                    picture={picture}
                    sizes={variant === 'cards' ? 'third' : 'thumb'}
                    first={at === firstPictured}
                  />
                )}
                <div className="about">
                  {!isBlank(member.name) && (
                    <h3>
                      <bdi>{member.name}</bdi>
                    </h3>
                  )}
                  {shownText(input, member.role) && (
                    <p className="role">
                      <T input={input} text={member.role} />
                    </p>
                  )}
                  {shownText(input, member.text) && (
                    <p>
                      <T input={input} text={member.text} />
                    </p>
                  )}
                  {(phone ?? email) !== null && (
                    <ul className="ways">
                      {phone !== null && (
                        <li>
                          <Link input={input} to={`tel:${phone}`}>
                            <bdi dir="ltr">{phone}</bdi>
                          </Link>
                        </li>
                      )}
                      {email !== null && (
                        <li>
                          <Link input={input} to={`mailto:${email}`}>
                            <bdi dir="ltr">{email}</bdi>
                          </Link>
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </>
    );
  },
});
