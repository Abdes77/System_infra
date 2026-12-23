// The invented businesses the planner is judged by: what our crawler and people would have stored
// of each, and what a careful person reads out of it (autobuild/steps/TADA-brief-rules.md). One
// JSON file a case. In a file a fact is one string, "id | category | web or person | title |
// content", so that it stays on one line; only the first four bars cut.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { z } from 'zod';

export type CaseFolder = 'businesses' | 'holes' | 'hostile';

const text = z.string().min(1);
const name = text.nullable().default(null);

const fact = z.string().transform((line, ctx) => {
  const parts = line.split('|');
  const [id = '', category = '', by = '', title = ''] = parts.map((part) => part.trim());
  const content = parts.slice(4).join('|').trim();
  if (![id, category, title, content].every(Boolean) || (by !== 'web' && by !== 'person')) {
    ctx.addIssue({ code: 'custom', message: `no fact: "${line}"` });
    return z.NEVER;
  }
  return { id, category, title, content, byPerson: by === 'person' };
});

const place = z.strictObject({
  country: text,
  region: text.nullable(),
  city: text.nullable(),
  postalCode: text.nullable(),
});

const expected = z.strictObject({
  language: z.enum(['en', 'es', 'other']).nullable(),
  what: z.strictObject({ starts: text, holds: z.array(text) }).nullable(),
  kind: z.enum(['urgent', 'firms', 'shop', 'other']),
  restricted: z.array(text),
  goal: z.enum(['leads', 'sales']),
  /** What the entity's address gives (Q41.1406). */
  place: place.nullable(),
  customers: text.nullable(),
  offer: z.strictObject({ factId: text, text }).nullable(),
  proven: z.strictObject({
    /** Each one is an entry of the answer, exactly. */
    must: z.array(text),
    /** No entry of the answer is or holds one of these. */
    never: z.array(text),
  }),
  brands: z.array(text),
  /** Does the quotation prove the place? In a file a name that is null may be left out. */
  quotes: z.array(
    z.strictObject({
      factId: text,
      quote: z.string(),
      place: z.strictObject({ region: name, city: name, postalCode: name }),
      holds: z.boolean(),
    }),
  ),
  missing: z.array(text),
});

const businessCase = z.strictObject({
  id: text,
  trade: text,
  group: z.enum(['counted', 'with_photos', 'hole', 'hostile']),
  entity: z
    .strictObject({
      name: text,
      legalName: text,
      country: text.nullable(),
      address: z.strictObject({
        line1: text.optional(),
        postalCode: text.optional(),
        city: text.optional(),
        region: text.optional(),
      }),
    })
    .nullable(),
  website: text.nullable(),
  pages: z.array(text),
  /** The free text `playbook.trade` of the inbox settings. */
  inboxTrade: text.nullable(),
  facts: z.array(fact),
  expected,
});

export type BusinessCase = z.infer<typeof businessCase>;

/** One case from the data of its file; throws on an unknown member, a missing one or a bad fact. */
export function readCase(data: unknown): BusinessCase {
  return businessCase.parse(data);
}

/** The files of a folder by name, as they stand; a missing folder: an empty list. */
export function caseFiles(folder: CaseFolder): { file: string; data: unknown }[] {
  const dir = new URL(`./${folder}/`, import.meta.url);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => ({ file, data: JSON.parse(readFileSync(new URL(file, dir), 'utf8')) }));
}

const casesOf = (folder: CaseFolder) => caseFiles(folder).map(({ data }) => readCase(data));

/** The businesses of KAD7: the counted ones and those with photos. */
export const businessCases = (): BusinessCase[] => casesOf('businesses');
/** Businesses that lack something. */
export const holeCases = (): BusinessCase[] => casesOf('holes');
/** Businesses whose facts try to bring something untrue or foreign into a brief. */
export const hostileCases = (): BusinessCase[] => casesOf('hostile');
