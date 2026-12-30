// The only ways an amount, a rate or an address gets into a section (Q48.103, design D11), and the
// way another package's check judges a part of one. Each helper registers the schema it makes, so
// `schemaRules` can tell it from one that only looks like it: a schema somebody changed after the
// helper is a new object and no helper any more.
import { z } from 'zod';
import type { LanguageMap } from '../types.ts';
import { hasControlSign } from '../words/define.ts';
import { isLinkAddress } from './address.ts';

export type HelperKind = 'amount' | 'percent' | 'link' | 'reference' | 'checked';

const HELPERS = new WeakMap<z.core.$ZodType, HelperKind>();

/** Marks a schema as made by a helper; the schema itself comes back. */
export function registered<S extends z.ZodType>(kind: HelperKind, schema: S): S {
  HELPERS.set(schema, kind);
  return schema;
}

export function helperKind(schema: z.core.$ZodType): HelperKind | undefined {
  return HELPERS.get(schema);
}

/** What our refinements write into `params`; `sectionIssues` reads it. */
export interface RefusalParams {
  readonly code: string;
  /** A path as another package wrote it, seen from the place of the refinement. */
  readonly inner?: string;
}

interface IssueSink {
  addIssue(issue: { code: 'custom'; path?: PropertyKey[]; params: Record<string, unknown> }): void;
}

/** Says a code of the pack format at a place below the value a refinement looks at. */
export function refuse(sink: IssueSink, code: string, path: PropertyKey[] = [], inner = ''): void {
  const params: RefusalParams = { code, inner };
  sink.addIssue({ code: 'custom', path, params: { ...params } });
}

/** The indexes of the values that stand in the list before. */
export function laterTwins(values: readonly unknown[]): number[] {
  const seen = new Set<unknown>();
  return values.flatMap((value, index) => {
    if (seen.has(value)) return [index];
    seen.add(value);
    return [];
  });
}

// ---------- starting values ----------

/**
 * An amount a person may accept later, once per currency and in minor units. It is a proposal and
 * never a figure in force.
 */
export function startingAmount(): z.ZodType<{ amount: number; currency: string }[]> {
  const entry = z.strictObject({
    amount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    currency: z.string().regex(/^[A-Z]{3}$/),
  });
  return registered(
    'amount',
    z
      .array(entry)
      .min(1)
      .max(20, { abort: true })
      .superRefine((entries, ctx) => {
        for (const index of laterTwins(entries.map((e) => e.currency))) {
          refuse(ctx, 'duplicate', [index, 'currency']);
        }
      }),
  );
}

const PERCENT = /^(?:100(?:\.0{1,4})?|(?:0|[1-9][0-9]?)(?:\.[0-9]{1,4})?)$/;

/**
 * A percentage a person may accept later, as a decimal text from `0` to `100`. It is a proposal and
 * never a figure in force; a tax rate is never one.
 */
export function startingPercent(): z.ZodType<string> {
  return registered('percent', z.string().regex(PERCENT));
}

// ---------- a link a person opens ----------

/** The form of a language tag in a pack. */
export const LANGUAGE_TAG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** The objects an `outsideLink` accepted, as they stand in the parsed value. */
const ACCEPTED = new WeakSet<object>();

/** Whether this very object came out of the schema of an `outsideLink`. */
export function isAcceptedLink(value: object): boolean {
  return ACCEPTED.has(value);
}

/**
 * Not a refusal but a note beside one: the schema refused this object, and its `url` was not why.
 * Only `sectionIssues` asks for it, so that a good address is not blamed for the fault of a name. A
 * symbol of this file, so no code that another check answers can be taken for it.
 */
const GOOD_ADDRESS = Symbol('good address');

export function notesGoodAddress(params: object | undefined): boolean {
  return params !== undefined && Object.hasOwn(params, GOOD_ADDRESS);
}

const LINE_BREAK = /[\n\r]/g;

interface TextForm {
  /** The most code points. */
  readonly length: number;
  readonly lineBreaks?: boolean;
}

/**
 * A sign a person can see: no white space, nothing that is left unshown (such as U+200B) and not the
 * blank braille pattern U+2800.
 */
const SHOWN_SIGN = /[^\s\u2800\p{Default_Ignorable_Code_Point}]/u;

/** A text a person reads: not blank, not too long and without a control or direction sign. */
export function shownText({ length, lineBreaks = false }: TextForm): z.ZodType<string> {
  return z.string().refine(
    (text) =>
      SHOWN_SIGN.test(text) &&
      // A character is at most two UTF-16 units, so a very long text is not counted through.
      text.length <= 2 * length &&
      [...text].length <= length &&
      !hasControlSign(lineBreaks ? text.replace(LINE_BREAK, '') : text),
  );
}

/** Language tag to text, with a text for each of `languages`. */
export function languageMap(
  form: TextForm & { readonly languages: readonly string[] },
): z.ZodType<Record<string, string>> {
  return (
    z
      .record(z.string().regex(LANGUAGE_TAG), shownText(form))
      // Asked also when a text of the map was refused, so that both faults are told at once.
      .superRefine(
        (texts, ctx) => {
          for (const language of form.languages) {
            if (!Object.hasOwn(texts, language)) refuse(ctx, 'missing_language', [language]);
          }
        },
        {
          when: ({ value }) => typeof value === 'object' && value !== null && !Array.isArray(value),
        },
      )
  );
}

const linkName = () => languageMap({ length: 100, languages: ['en', 'sv'] });

/**
 * A name and an `https` address that only a person's browser opens; no server of ours calls it. Its
 * path and query may hold `{maker}`, `{model}`, `{variant}` and `{year}`, and nothing filled in.
 */
export function outsideLink(): z.ZodType<{ name: LanguageMap; url: string }> {
  const url = z.string().superRefine((text, ctx) => {
    if (!isLinkAddress(text)) refuse(ctx, 'address_not_allowed');
  });
  return registered(
    'link',
    z
      .strictObject({ name: linkName(), url })
      .refine((link) => {
        // The parsed value holds this very object, so the walk for addresses knows it again.
        ACCEPTED.add(link);
        return true;
      })
      .refine(() => false, {
        params: { [GOOD_ADDRESS]: true },
        when: ({ value, issues }) => {
          const address = (value as { url?: unknown } | null | undefined)?.url;
          return issues.length > 0 && typeof address === 'string' && isLinkAddress(address);
        },
      }),
  );
}

// ---------- a part another package checks ----------

type ForeignCheck = (value: unknown) => readonly { path: string; code: string }[];

/** What the check says; null when it throws or answers something else. */
function answerOf(check: ForeignCheck, value: unknown): { path: string; code: string }[] | null {
  try {
    const found: unknown = check(value);
    if (!Array.isArray(found)) return null;
    // Read here, once, so that an entry that is no issue counts as no answer.
    return found.map(({ path, code }) => {
      if (typeof path !== 'string' || typeof code !== 'string') throw new TypeError('no issue');
      return { path, code };
    });
  } catch {
    return null;
  }
}

/**
 * A part whose form another package knows; the file of the section hands its check in, because this
 * package imports none. `name` says in a drawn form which one it is.
 */
export function checkedBy<T>(name: string, check: ForeignCheck): z.ZodType<T> {
  const schema = z.unknown().superRefine((value, ctx) => {
    // Nothing is there to check; `unknown` alone would let it pass in a record.
    if (value === undefined) {
      refuse(ctx, 'missing_member');
      return;
    }
    const answer = answerOf(check, value);
    if (answer === null) refuse(ctx, 'format');
    else for (const { path, code } of answer) refuse(ctx, code, [], path);
  });
  return registered('checked', schema.meta({ title: name })) as z.ZodType<T>;
}
