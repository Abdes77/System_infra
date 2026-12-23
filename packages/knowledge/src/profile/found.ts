// What reading the web finds for the business profile (docs/design/part-45.md section 6): one value,
// the address it was read at and how sure the reader is. Types only. The values of the fields have
// the shapes of the stored profile (./fields.ts of track TWS5); knowledge/brand.ts of the server
// binds the two.

/**
 * 3: the page says it in data made for machines (JSON-LD, a `mailto:` or `tel:` link, a meta tag).
 * 2: the visible text names it ("Org.nr", "Phone", a heading "Öppettider").
 * 1: only its form says so. A value of 1 never wins against one of 2 or 3.
 */
export type Sure = 1 | 2 | 3;

export interface Found<T> {
  readonly value: T;
  /** The page it was read at. */
  readonly url: string;
  readonly sure: Sure;
}

export type FoundDay =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export interface FoundAddress {
  /** Street or box, at most 3 lines. */
  lines: string[];
  postalCode: string | null;
  city: string | null;
  region: string | null;
  /** Two capital letters (ISO 3166-1). */
  country: string | null;
}

/** All seven days; `HH:MM`, `open` before `close`, at most 3 a day; an empty list is closed. */
export type FoundHours = Record<FoundDay, { open: string; close: string }[]>;

/** What one page gives. A field with several values has several entries, the surest first. */
export interface FoundFields {
  names?: readonly Found<string>[];
  legalName?: readonly Found<string>[];
  registerNumber?: readonly Found<string>[];
  vatNumber?: readonly Found<string>[];
  address?: readonly Found<FoundAddress>[];
  phone?: readonly Found<string>[];
  email?: readonly Found<string>[];
  hours?: readonly Found<FoundHours>[];
  /** BCP 47 tags. */
  languages?: readonly Found<string>[];
  /** `#rrggbb` in lower case. */
  colors?: readonly Found<string>[];
  /** `https:` addresses. */
  social?: readonly Found<string>[];
}
export type FoundFieldName = keyof FoundFields;

/** The finds of one page: of the business's own website, or of a public page about it. */
export interface PageFound {
  readonly url: string;
  readonly from: 'website' | 'public';
  readonly fields: FoundFields;
}

/** A `mailto:` or `tel:` link: the address without its scheme and query, decoded. */
export interface PageContact {
  readonly kind: 'mail' | 'phone';
  readonly value: string;
  /** The visible text of the link. */
  readonly label: string | null;
}

/** A read page as the readers of the profile get it. */
export interface ProfilePage {
  readonly url: string;
  /** The `lang` attribute of `<html>`. */
  readonly lang: string | null;
  readonly title: string | null;
  /** The `og:site_name`. */
  readonly siteName: string | null;
  /** The visible text, one block or table cell a line, at most 200,000 characters. */
  readonly text: string;
  readonly links: readonly string[];
  /** Parsed JSON-LD blocks. */
  readonly structured: readonly unknown[];
  readonly contacts: readonly PageContact[];
}
