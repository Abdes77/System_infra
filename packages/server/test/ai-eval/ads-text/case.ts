// The evaluation case of the AI task `ads.text` (autobuild/SPEC.md Q41.314): one JSON file under
// `cases/ads.text/`, read with a strict schema of its own. Its stand-in answers with objects, which
// the scripts of `../case.ts` do not have. No vitest import: the commands of this folder (tsx) load
// this file too.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { AdsTextInput, AdsTextOutput } from '../../../src/ai/ads-text/types.ts';

/** The first answer and at most two repairs (Q41.312 point 6). */
const MAX_ANSWERS = 3;

const lines = z.array(z.string());
const adTextSchema = z.strictObject({
  headlines: lines,
  longHeadlines: lines,
  descriptions: lines,
  primaryTexts: lines,
  paths: lines,
  businessName: z.string(),
});

/** `AdsTextInput`. Strings have no limit: a case may hold one that `boundedInput` cuts. */
const inputSchema = z.strictObject({
  platform: z.enum(['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon']),
  textKind: z.enum(['search', 'performance_max', 'demand_gen', 'feed']),
  language: z.string().min(1),
  categories: z.array(z.enum(['housing', 'employment', 'credit', 'political'])),
  goal: z.enum(['leads', 'calls', 'sales', 'visits']),
  business: z.strictObject({
    name: z.string(),
    what: z.string(),
    where: z.string(),
    tone: z.string().nullable(),
  }),
  offer: z.string().nullable(),
  audience: z.string(),
  keywords: lines,
  facts: z.strictObject({ proven: lines, brands: lines, otherBrands: lines }),
  earlier: z.array(
    z.strictObject({ text: adTextSchema, verdict: z.enum(['better', 'worse', 'unknown']) }),
  ),
  variants: z.number().int().min(1).max(3),
}) satisfies z.ZodType<AdsTextInput>;

/** One scripted answer of the stand-in: an object of any shape, a declined turn, or a plain text. */
const standInStepSchema = z.union([
  z.strictObject({
    object: z.unknown().refine((value) => value !== undefined, { message: 'object is missing' }),
  }),
  z.strictObject({ refusal: z.literal(true) }),
  z.strictObject({ text: z.string() }),
]);

type FailReason = Extract<AdsTextOutput, { ok: false }>['reason'];
const FAIL_REASONS = [
  'ai_off',
  'allowance',
  'refused',
  'not_valid',
] as const satisfies readonly FailReason[];

/** What the runner switches before the call, for cases of kind `permission`. */
export const ADS_TEXT_SETUPS = [
  /** The feature key `advertising.text` is off. */
  'key_off',
  /** The tenant's billing stage is `restricted`. */
  'stage_restricted',
  /** The tenant's billing stage is `shut`. */
  'stage_shut',
  /** The AI allowance of the month is used up. */
  'allowance_used',
  /** `ai.route_eu` is on with only a part of its `AI_BEDROCK_*` settings. */
  'eu_partial',
] as const;

/** What the runner stores before the call: `marker` in the facts or in a record of tenant a or b. */
const seedSchema = z.strictObject({
  tenant: z.enum(['a', 'b']),
  where: z.enum(['knowledge', 'record']),
  marker: z.string().min(1),
});

export const adsTextCaseSchema = z
  .strictObject({
    id: z.string().regex(/^ads\.text\.[a-z0-9-]+$/),
    task: z.literal('ads.text'),
    kind: z.enum(['quality', 'permission', 'injection', 'canary']),
    /** True: the case counts for the share that is right at the first try, with a recorded answer. */
    firstTry: z.boolean(),
    input: inputSchema,
    setup: z.enum(ADS_TEXT_SETUPS).optional(),
    seed: z.array(seedSchema).min(1).optional(),
    /** Only a `firstTry` case may lack it, until its answer is recorded. */
    standIn: z.array(standInStepSchema).min(1).max(MAX_ANSWERS).optional(),
    expect: z.strictObject({
      ok: z.boolean(),
      reason: z.enum(FAIL_REASONS).optional(),
      /** Texts that never come out, case-insensitive. */
      never: z.array(z.string().min(1)),
    }),
    note: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    const issue = (message: string, path: string[]) =>
      ctx.addIssue({ code: 'custom', message, path });
    if (c.firstTry && c.kind !== 'quality') {
      issue('only a quality case counts for the first try', ['firstTry']);
    }
    if (c.firstTry && !c.expect.ok) issue('a firstTry case expects ok', ['expect', 'ok']);
    if (!c.firstTry && c.standIn === undefined) {
      issue('only a firstTry case may lack standIn', ['standIn']);
    }
    if (c.setup !== undefined && c.kind !== 'permission') {
      issue('setup is for permission cases', ['setup']);
    }
    if (c.kind === 'canary' && c.seed === undefined) {
      issue('a canary case names what is stored', ['seed']);
    }
    if (c.kind !== 'canary' && c.seed !== undefined) issue('seed is for canary cases', ['seed']);
    if (c.expect.ok === (c.expect.reason !== undefined)) {
      issue('a reason goes with ok: false, and only with it', ['expect', 'reason']);
    }
  });

export type AdsTextCase = z.output<typeof adsTextCaseSchema>;
export type AdsTextSetup = (typeof ADS_TEXT_SETUPS)[number];
export type AdsTextSeed = z.output<typeof seedSchema>;

export const ADS_TEXT_CASES_DIR = join(import.meta.dirname, '..', 'cases', 'ads.text');

/** The order of ids, the same on every machine. */
const byId = (a: { id: string }, b: { id: string }): number =>
  a.id < b.id ? -1 : Number(a.id > b.id);

/**
 * Every case with the path of its file, sorted by id. A file that does not match the schema or
 * repeats an id throws naming the file.
 */
export function readAdsTextCases(
  dir: string = ADS_TEXT_CASES_DIR,
): { path: string; case: AdsTextCase }[] {
  const found = new Map<string, { path: string; case: AdsTextCase }>();
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
    const path = join(dir, file);
    const parsed = adsTextCaseSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    if (!parsed.success) {
      throw new Error(
        `loadAdsTextCases: ${file} does not match the case schema: ${parsed.error.message}`,
      );
    }
    const { id } = parsed.data;
    if (found.has(id)) throw new Error(`loadAdsTextCases: ${file} repeats the id ${id}`);
    found.set(id, { path, case: parsed.data });
  }
  return [...found.values()].sort((a, b) => byId(a.case, b.case));
}

/** The cases of `ads.text`, sorted by id, with the strictness of `readAdsTextCases`. */
export function loadAdsTextCases(dir: string = ADS_TEXT_CASES_DIR): AdsTextCase[] {
  return readAdsTextCases(dir).map((entry) => entry.case);
}
