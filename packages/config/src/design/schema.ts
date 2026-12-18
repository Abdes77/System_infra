// The versioned schema of a design pack (QDSN.1), version 1. Every object is strict, so an unknown
// key is refused at every level; every colour token is required in both sets; every value passes
// the closed grammar of `grammar.ts`. Server, API contracts and tests import this file; the
// browser entry (`index.ts`) does not, so zod stays out of the shell.
import { z } from 'zod';
import {
  DESIGN_KEY_PATTERN,
  isDesignColor,
  isDesignFontList,
  isDesignRadius,
  isDesignShadow,
  isDesignSpacing,
} from './grammar.ts';
import {
  DESIGN_COLOR_TOKENS,
  DESIGN_LAYOUTS,
  DESIGN_SCHEMA_VERSION,
  DESIGN_SIDEBAR_VARIANTS,
  type DesignColorToken,
  type DesignLayout,
  type DesignPack,
  type DesignSidebarVariant,
} from './types.ts';

export * from './grammar.ts';

/** Issue codes of `parseDesignPack`. */
export type DesignPackIssueCode =
  | 'unknown_key'
  | 'bad_color'
  | 'missing_token'
  | 'missing_key'
  | 'unknown_variant'
  | 'bad_value'
  | 'bad_version';
export type DesignPackIssue = { path: string; code: DesignPackIssueCode };
export type DesignPackParse =
  | { ok: true; pack: DesignPack }
  | { ok: false; issues: DesignPackIssue[] };

const color = z.string().refine(isDesignColor, { message: 'bad_color' });
const value = (check: (v: string) => boolean) => z.string().refine(check, { message: 'bad_value' });

const colorSet = z
  .object(
    Object.fromEntries(DESIGN_COLOR_TOKENS.map((t) => [t, color])) as Record<
      DesignColorToken,
      typeof color
    >,
  )
  .strict();

export const designPackSchema = z
  .object({
    schema: z.literal(DESIGN_SCHEMA_VERSION as 1),
    key: z.string().regex(DESIGN_KEY_PATTERN, { message: 'bad_value' }),
    nameKey: z
      .string()
      .regex(/^common:design\.packs\.[a-z][a-z0-9-]{1,39}$/, { message: 'bad_value' }),
    appearance: z.enum(['light', 'dark']),
    colors: z.object({ light: colorSet, dark: colorSet }).strict(),
    radius: value(isDesignRadius),
    spacing: value(isDesignSpacing),
    fonts: z.object({ sans: value(isDesignFontList), mono: value(isDesignFontList) }).strict(),
    shadows: z
      .object({
        xs: value(isDesignShadow),
        sm: value(isDesignShadow),
        md: value(isDesignShadow),
        lg: value(isDesignShadow),
      })
      .strict(),
    layout: z.enum(DESIGN_LAYOUTS as [DesignLayout, ...DesignLayout[]]),
    components: z
      .object({
        sidebar: z
          .enum(DESIGN_SIDEBAR_VARIANTS as [DesignSidebarVariant, ...DesignSidebarVariant[]])
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((pack) => pack.nameKey === `common:design.packs.${pack.key}`, {
    message: 'bad_value',
    path: ['nameKey'],
  });

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function at(root: unknown, path: readonly PropertyKey[]): unknown {
  let node = root;
  for (const p of path) {
    if (!isRecord(node)) return undefined;
    node = node[String(p)];
  }
  return node;
}

const issueCodes = new Set<string>(['bad_color', 'bad_value']);

/** Checks an unknown value against schema version 1 and names each problem with a stable code. */
export function parseDesignPack(input: unknown): DesignPackParse {
  // A pack of another version has another shape: refuse it on the version alone.
  if (isRecord(input) && input.schema !== DESIGN_SCHEMA_VERSION) {
    return { ok: false, issues: [{ path: 'schema', code: 'bad_version' }] };
  }
  const result = designPackSchema.safeParse(input);
  if (result.success) return { ok: true, pack: result.data as DesignPack };
  const issues: DesignPackIssue[] = [];
  for (const issue of result.error.issues) {
    const path = issue.path.map(String);
    const joined = path.join('.');
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys)
        issues.push({ path: [...path, key].join('.'), code: 'unknown_key' });
      continue;
    }
    if (issue.code === 'custom' && issueCodes.has(issue.message)) {
      issues.push({ path: joined, code: issue.message as DesignPackIssueCode });
      continue;
    }
    if (issue.code === 'invalid_format' && issue.message === 'bad_value') {
      issues.push({ path: joined, code: 'bad_value' });
      continue;
    }
    if (at(input, issue.path) === undefined) {
      const isToken = path[0] === 'colors' && path.length === 3;
      issues.push({ path: joined, code: isToken ? 'missing_token' : 'missing_key' });
      continue;
    }
    if (path[0] === 'colors' && path.length === 3) {
      // A colour token that is present but not a string (a number, null, an object) is a bad colour.
      issues.push({ path: joined, code: 'bad_color' });
      continue;
    }
    if (issue.code === 'invalid_value' && (path[0] === 'layout' || path[0] === 'components')) {
      issues.push({ path: joined, code: 'unknown_variant' });
      continue;
    }
    issues.push({ path: joined, code: 'bad_value' });
  }
  // zod may name the same field twice (its own check and the pack-level refinement).
  const unique = new Map(issues.map((i) => [`${i.path} ${i.code}`, i]));
  return { ok: false, issues: [...unique.values()] };
}
