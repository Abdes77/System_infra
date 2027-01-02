// The contract of a part (hero, text, …): code of ours that a document can only name.
import type { ReactElement, ReactNode } from 'react';
import type { z } from 'zod';
import type { SiteLegal, Text } from './doc.ts';
import { fieldsOf } from './fields.ts';

export interface PartDef<C> {
  key: string;
  feature: string | null;
  entitlement: string | null;
  variants: readonly string[];
  /** Every string in it comes from a builder of `fields.ts`; `fieldsOf` throws otherwise. */
  schema: z.ZodType<C>;
  /** Loaders the server fills before rendering. */
  data: readonly string[];
  /** Module of the browser script; all scripts together at most 15 kB gzip. */
  script: string | null;
  /** Constant CSS of ours for this part, joined into the style sheet of the site. */
  css?: string;
  /** `{ path, text, max }` of every text. */
  texts(content: C): readonly TextSlot[];
  render(input: PartRenderInput<C>): ReactElement;
}

export interface TextSlot {
  path: string;
  text: Text;
  max: number;
  markdown?: boolean;
}

export interface PartRenderInput<C> {
  content: C;
  variant: string;
  language: string;
  /** What the loaders of `PartDef.data` gave, by their name. */
  data: Readonly<Record<string, unknown>>;
  base: SiteBase;
  site: PartSite;
  sectionId: string;
  page: { key: string };
  /** The level of the section's own heading: 1 for a `hero` that is the first of the page, else 2. */
  heading: 1 | 2;
  /** Whether the first picture of the page is in this section. */
  firstPicture: boolean;
}

/** What a part may know of the site around it. */
export interface PartSite {
  name: string;
  languages: readonly string[];
  legal: SiteLegal;
  pages: readonly { key: string; title: Text }[];
}

/** The addresses of a rendered site. Made by the server, never from the document. */
export interface SiteBase {
  /** Address of the style sheet. */
  style: string;
  /** Address of the browser script. */
  script: string;
  /** Address of the second script, for the chat; null without a chat. */
  chatScript: string | null;
  /** Id of the version shown, for tickets and visits; null when there is none. */
  version: string | null;
  /**
   * Address of a picture. Any width from 1 to 1,920 must be answered with the nearest file there
   * is: the width in a document is a claim nobody checked. The server makes the files with
   * `pictureWidths(real width)`.
   */
  image(id: string, width: number): string;
  /**
   * A full `https://` address of a page. The default language has no prefix, every other one
   * `/<language>/…`, with the language in lower case.
   */
  page(key: string, language: string): string;
  /**
   * An address of ours under `/_s/`, for forms and scripts: `own('form')`. `path` matches
   * `^[a-z][a-z0-9/-]{0,60}$`.
   */
  own(path: string): string;
  /**
   * The full address of signup, for a plan with the code of an offer and a number of users, or for
   * none; null when it is not known, and then there is no link. Only keys and codes that a part has
   * read with a pattern are given to it.
   */
  signup(ask: { plan: string; offer: string | null; seats: number } | null): string | null;
  /**
   * What the page says about keeping visits. `on`: the question, hidden, with its script, and the
   * link to `/_s/c` in the footer. `link`: the link alone, where nothing new is kept and an answer
   * can still be taken back. Null: nothing, as in every preview.
   */
  visits: 'on' | 'link' | null;
  /** Whether this is a preview and not the public site. */
  preview: boolean;
  /** What the server adds to the footer. */
  footerSlot: ReactNode;
}

/** The part as given; without `texts`, every `text` and `markdown` field of its schema is one. */
export function definePart<C>(
  def: Omit<PartDef<C>, 'texts'> & Partial<Pick<PartDef<C>, 'texts'>>,
): PartDef<C> {
  return { ...def, texts: def.texts ?? ((content) => textsOf(def.schema, content)) };
}

function textsOf(schema: z.ZodType, content: unknown): TextSlot[] {
  const slots: TextSlot[] = [];
  for (const { kind, path, value, max } of fieldsOf(schema, content)) {
    if (kind === 'text') slots.push({ path, text: value as Text, max });
    else if (kind === 'markdown') slots.push({ path, text: value as Text, max, markdown: true });
  }
  return slots;
}
