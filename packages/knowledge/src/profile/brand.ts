// What a business looks like, read from its own website: its colours, the candidates for its logo
// and its pictures (docs/design/part-45.md, Q45.1102). Pure: nothing is fetched here. What a page
// says is data; a name in it (a variable, a class) is only ever a key of a Map.
//
// Limits, so that no page takes more than its share of time. What is beyond one is not read:
//   page          MAX_BRAND_HTML 2,097,152 characters; reading ends at 512 open elements, after
//                 100,000 elements, or when the depths of all tags come to 8,000,000
//   style sheets  MAX_STYLE_SHEETS 3 linked ones; MAX_BRAND_CSS 524,288 characters for linked
//                 sheets, `<style>` and `style` attributes together, in that order; 500 `<style>`,
//                 2,000 `style` attributes; 50,000 selectors, a rule's 10,000 characters long; a
//                 sheet with which the lines that hold an open string or end on a backslash, and
//                 the quotes, brackets and control characters in a `url()` without
//                 quotes, become more than 20,000 is left out
//   colours       a value of 1,000 tokens; a variable followed 5 steps; 200 tokens for one `rgb()`
//                 or `hsl()`; the 256 heaviest compared; 8 given
//   pictures      2,000 looked at; 40 given by `picturesOf`; an address of 2,048 characters; 300
//                 characters of the text alternative
//   logos         6 given; 50 icons looked at, of at least 96 points; 20 JSON-LD blocks of
//                 100,000 characters, 200 entries of them; 4,096 characters of a class or an id
//   links         500 `<link>` to a style sheet looked at

import { sameSite } from '../frontier.ts';
import { isOtherMedium } from './brand-css.ts';
import { absolute, walk, wordsOf } from './brand-page.ts';
import { altOf, isTracking, Logos, MAX_PICTURES_READ, sourceOf } from './brand-pictures.ts';
import { Palette } from './brand-weight.ts';
import type { Found } from './found.ts';

export const MAX_BRAND_HTML = 2_097_152;
/** All sheets together. */
export const MAX_BRAND_CSS = 524_288;
export const MAX_STYLE_SHEETS = 3;
const MAX_LOGOS = 6;
const MAX_PICTURES = 40;
const MAX_SHEET_LINKS = 500;

export interface BrandInput {
  readonly url: string;
  readonly html: string;
  /** The texts of the sheets `styleSheetsOf` named, in that order. */
  readonly css: readonly string[];
}
/** `value` is the absolute `https:` address. */
export interface LogoCandidate extends Found<string> {
  /** At most 300 characters. */
  readonly alt: string | null;
  readonly kind: 'structured' | 'header' | 'icon';
}
export interface PictureFound {
  readonly src: string;
  readonly alt: string | null;
}
export interface Brand {
  /** `#rrggbb` in lower case, the main colour first, at most 8. */
  readonly colors: readonly Found<string>[];
  /** Best first, at most 6. */
  readonly logos: readonly LogoCandidate[];
}

export function brandFrom({ url, html, css }: BrandInput): Brand {
  const palette = new Palette();
  const logos = new Logos(url);
  const { base } = walk(html.slice(0, MAX_BRAND_HTML), url, {
    open(element, page) {
      palette.open(element);
      logos.open(element, page);
    },
    text(text, parent) {
      palette.text(text);
      logos.text(text, parent);
    },
    close(element) {
      palette.close(element);
      logos.close(element);
    },
  });
  return {
    colors: palette
      .found(css.slice(0, MAX_STYLE_SHEETS), MAX_BRAND_CSS)
      .map(({ color, sure }) => ({ value: color, url, sure })),
    logos: logos
      .found(base)
      .slice(0, MAX_LOGOS)
      .map(({ value, sure, alt, kind }) => ({ value, url, sure, alt, kind })),
  };
}

/** The page's style sheets of the same site, https, in page order, at most 3. */
export function styleSheetsOf(html: string, url: string): string[] {
  const found = new Set<string>();
  let read = 0;
  walk(html.slice(0, MAX_BRAND_HTML), url, {
    open({ name, attributes }, page) {
      if (name !== 'link') return;
      const rel = wordsOf(attributes.rel?.toLowerCase());
      if (!rel.includes('stylesheet') || rel.includes('alternate')) return;
      if (Object.hasOwn(attributes, 'disabled')) return;
      // A sheet for print that changes its own `media` when it is loaded is one for the screen.
      const media = attributes.media ?? '';
      const isLater = /\bmedia\b/.test((attributes.onload ?? '').slice(0, 500));
      if (media.trim() !== '' && isOtherMedium(media) && !isLater) return;
      read += 1;
      const address = absolute(attributes.href, page.base);
      if (address !== null && sameSite(address, url) && samePort(address, url)) found.add(address);
      if (found.size === MAX_STYLE_SHEETS || read === MAX_SHEET_LINKS) page.stop();
    },
  });
  return [...found];
}

/** The page's visible pictures as absolute https addresses with their text alternative, at most 40, each once. */
export function picturesOf(html: string, url: string): PictureFound[] {
  const found = new Map<string, string | null>();
  let read = 0;
  walk(html.slice(0, MAX_BRAND_HTML), url, {
    open({ name, attributes, hidden, inert }, page) {
      if (name !== 'img' || hidden || inert) return;
      read += 1;
      if (!isTracking(attributes)) {
        const src = sourceOf(attributes, page.base);
        // The first text alternative of a picture that stands there twice.
        if (src !== null && (found.get(src) ?? null) === null)
          found.set(src, altOf(attributes.alt));
      }
      if (found.size === MAX_PICTURES || read === MAX_PICTURES_READ) page.stop();
    },
  });
  return [...found].map(([src, alt]) => ({ src, alt }));
}

/** The gate calls the usual port only, or the one the page itself has. */
function samePort(address: string, url: string): boolean {
  const { port } = new URL(address);
  return port === '' || port === new URL(url).port;
}
