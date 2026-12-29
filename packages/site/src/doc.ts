// A website of a tenant as one JSON document, and its strict schema. The document holds no HTML,
// CSS, script or address of a script: a section names a part (code of ours), a variant and content.
// The schema judges shape, limits and characters. What needs more than one value (keys that exist,
// addresses, languages of the site, contrast, the content of a part) is judged by the check.
//
// Issues carry a stable code as their message where zod has none of its own: `bad_text`,
// `bad_color`, `bad_language`, `bad_value`, `text_too_long`, `too_many`.
import { isDesignColor } from '@erp/config/design/schema';
import { z } from 'zod';
import {
  COLOR_PATTERN,
  ID_PATTERN,
  isCleanText,
  KEY_PATTERN,
  LANGUAGE_PATTERN,
  SITE_LIMITS,
} from './limits.ts';

export type Text = Readonly<Record<string, string>>; // language -> text
export interface SiteDoc {
  format: 1;
  name: string;
  languages: readonly string[]; // the first is the default
  design: SiteDesign;
  legal: SiteLegal;
  nav: readonly string[];
  footer: readonly string[];
  pages: readonly SitePage[];
}
export interface SitePage {
  key: string;
  path: string;
  title: Text;
  description: Text;
  noindex: boolean;
  sections: readonly SiteSection[];
}
export interface SiteSection {
  id: string;
  part: string;
  variant: string;
  content: unknown;
  facts: readonly string[];
}
export interface SiteLegal {
  companyName: string;
  address: string;
  email: string;
  phone: string | null;
  registerName: string | null;
  registerNumber: string | null;
  vatNumber: string | null;
  supervisor: string | null;
}
export interface SiteDesign {
  colors: SiteColors;
  radius: 'none' | 'small' | 'large';
  font: 'system' | 'manrope' | 'alexandria';
  density: 'airy' | 'normal';
  header: 'bar' | 'center';
}

export const SITE_COLOR_ROLES = [
  'page',
  'surface',
  'text',
  'muted',
  'line',
  'main',
  'onMain',
  'accent',
  'onAccent',
  'link',
  'focus',
] as const;
export type SiteColorRole = (typeof SITE_COLOR_ROLES)[number];
export type SiteColors = Readonly<Record<SiteColorRole, string>>;

/** What is wrong with a string: its code, or null. The length first, so a huge text costs nothing. */
function stringProblem(
  value: string,
  max: number,
  extra?: (value: string) => string | null,
): string | null {
  if (value.length > max) return 'text_too_long';
  if (!isCleanText(value)) return 'bad_text';
  return extra?.(value) ?? null;
}

/** A string of clean characters and at most `max` UTF-16 units; `extra` names a further fault. */
export function cleanString(
  max: number,
  extra?: (value: string) => string | null,
): z.ZodType<string> {
  return z.string().superRefine((value, ctx) => {
    const problem = stringProblem(value, max, extra);
    if (problem !== null) ctx.addIssue({ code: 'custom', message: problem });
  });
}

/** A string of clean characters that matches `pattern`, which also bounds its length. */
export function patternString(pattern: RegExp, message = 'bad_value'): z.ZodType<string> {
  return cleanString(Number.POSITIVE_INFINITY, (v) => (pattern.test(v) ? null : message));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

/**
 * A `Text`. Not `z.record`: that drops an own member `__proto__` without a word, and here it is
 * refused like every other key that is no language code. Whether a language is one of the site is
 * judged by the check.
 */
export function textSchema(max: number, extra?: (value: string) => string | null): z.ZodType<Text> {
  return z.custom<Text>().superRefine((value: unknown, ctx) => {
    if (!isPlainObject(value)) {
      ctx.addIssue({ code: 'custom', message: 'bad_value' });
      return;
    }
    for (const key of Object.keys(value)) {
      const text = value[key];
      const problem = !LANGUAGE_PATTERN.test(key)
        ? 'bad_language'
        : typeof text !== 'string'
          ? 'bad_value'
          : stringProblem(text, max, extra);
      if (problem !== null) ctx.addIssue({ code: 'custom', message: problem, path: [key] });
    }
  });
}

const color = patternString(COLOR_PATTERN, 'bad_color').refine(isDesignColor, {
  message: 'bad_color',
});

export const siteColorsSchema = z.strictObject(
  Object.fromEntries(SITE_COLOR_ROLES.map((role) => [role, color])) as Record<
    SiteColorRole,
    typeof color
  >,
);

const list = <T extends z.ZodType>(item: T, max: number, min = 0) =>
  z.array(item).min(min, { message: 'bad_value' }).max(max, { message: 'too_many' });

const key = patternString(KEY_PATTERN);
const id = patternString(ID_PATTERN);
const legalText = cleanString(SITE_LIMITS.legalText);

const legalSchema = z.strictObject({
  companyName: legalText,
  address: cleanString(SITE_LIMITS.legalAddress),
  // Empty while the site is unfinished: the check says so. A filled one must look like an e-mail.
  email: cleanString(SITE_LIMITS.legalText, (v) =>
    v === '' || z.regexes.email.test(v) ? null : 'bad_value',
  ),
  phone: legalText.nullable(),
  registerName: legalText.nullable(),
  registerNumber: legalText.nullable(),
  vatNumber: legalText.nullable(),
  supervisor: legalText.nullable(),
});

const designSchema = z.strictObject({
  colors: siteColorsSchema,
  radius: z.enum(['none', 'small', 'large']),
  font: z.enum(['system', 'manrope', 'alexandria']),
  density: z.enum(['airy', 'normal']),
  header: z.enum(['bar', 'center']),
});

const sectionSchema = z.strictObject({
  id,
  part: key,
  variant: key,
  // Judged by the schema of the part, which only the check knows.
  content: z.unknown(),
  facts: list(id, SITE_LIMITS.factsPerSection).readonly(),
});

const pageSchema = z.strictObject({
  key,
  path: cleanString(SITE_LIMITS.path),
  title: textSchema(SITE_LIMITS.pageTitle),
  description: textSchema(SITE_LIMITS.pageDescription),
  noindex: z.boolean(),
  sections: list(sectionSchema, SITE_LIMITS.sectionsPerPage).readonly(),
});

/** The schema with its inferred type, for the type test; everyone else uses `siteDocSchema`. */
export const inferredSiteDocSchema = z.strictObject({
  format: z.literal(1),
  name: cleanString(SITE_LIMITS.siteName, (v) => (v === '' ? 'bad_value' : null)),
  languages: list(patternString(LANGUAGE_PATTERN, 'bad_language'), SITE_LIMITS.languages, 1)
    .refine((all) => new Set(all).size === all.length, { message: 'bad_language' })
    .readonly(),
  design: designSchema,
  legal: legalSchema,
  nav: list(key, SITE_LIMITS.navEntries).readonly(),
  footer: list(key, SITE_LIMITS.footerEntries).readonly(),
  pages: list(pageSchema, SITE_LIMITS.pages, 1).readonly(),
});

export const siteDocSchema: z.ZodType<SiteDoc> = inferredSiteDocSchema;
