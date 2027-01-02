// What the privacy text speaks of: one list, one entry a topic. A feature that handles data of
// visitors adds its own entry, and its words to every catalog.
import type { PartRenderInput } from '../../part.ts';
import type { SiteTextKey } from '../../text.ts';

/** What a paragraph can be filled with, from the legal details of the site. */
export type PrivacyValue = 'companyName' | 'address' | 'email';

export interface PrivacyParagraph {
  text: SiteTextKey;
  /** The placeholder in the text; without a value for it the paragraph is left out. */
  needs?: PrivacyValue;
}

export interface PrivacyTopic {
  key: string;
  when(input: PartRenderInput<unknown>): boolean;
  paragraphs: readonly PrivacyParagraph[];
}

export const PRIVACY_TOPICS: readonly PrivacyTopic[] = [
  {
    // Only what is true of every page of every site.
    key: 'base',
    when: () => true,
    paragraphs: [
      { text: 'legal.base.responsible', needs: 'companyName' },
      { text: 'legal.base.address', needs: 'address' },
      { text: 'legal.base.visit' },
      { text: 'legal.base.hosting' },
      { text: 'legal.base.others' },
      { text: 'legal.base.contact' },
      { text: 'legal.base.rights' },
      { text: 'legal.base.write', needs: 'email' },
      { text: 'legal.base.complaint' },
    ],
  },
  {
    // Order 1271 and Q45.303, Q45.310: the times are those the server keeps to.
    key: 'visits',
    when: ({ base }) => base.visits !== null,
    paragraphs: [
      { text: 'legal.visits.what' },
      { text: 'legal.visits.ads' },
      { text: 'legal.visits.cookies' },
      { text: 'legal.visits.time' },
      { text: 'legal.visits.unasked' },
      { text: 'legal.visits.back' },
    ],
  },
];
