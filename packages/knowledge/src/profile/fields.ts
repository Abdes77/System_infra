// The fields of a business profile: what each one holds and which values it takes. The store of
// the server (packages/server/src/knowledge/profile.ts) checks every value with `parseProfileValue`
// before it is written and again when it is read. Texts are cleaned by `cleanLine`; e-mail and web
// addresses are checked by `zod`, language tags by `Intl`.
import { z } from 'zod';
import { cleanLine } from '../text.ts';

/** Where the value of a field came from; which may replace which is the store's rule. */
export const PROFILE_ORIGINS = ['website', 'public', 'answer', 'person'] as const;
export type ProfileFrom = (typeof PROFILE_ORIGINS)[number];

export interface ProfileField<T> {
  value: T;
  from: ProfileFrom;
  /** The address the value was read at. */
  url: string | null;
  /** When the value was read or given: ISO, UTC. */
  at: string;
}

type Weekday = 'monday' | 'tuesday' | 'wednesday' | 'thursday' | 'friday' | 'saturday' | 'sunday';

export interface ProfileValues {
  names: string[];
  legalName: string;
  registerNumber: string;
  vatNumber: string;
  address: {
    lines: string[];
    postalCode: string | null;
    city: string | null;
    region: string | null;
    /** Two capital letters (ISO 3166-1). */
    country: string | null;
  };
  phone: string;
  email: string;
  /** All seven days, as `WeeklyHours` of `@erp/scheduling`; a day without intervals is closed. */
  hours: Record<Weekday, { open: string; close: string }[]>;
  /** BCP 47 language tags in canonical form. */
  languages: string[];
  /** `#rrggbb` in lower case. */
  colors: string[];
  /** The id of a row of `tenant.knowledge_images`. */
  logoId: string;
  /** `https:` addresses. */
  social: string[];
}
export type ProfileFieldName = keyof ProfileValues;
export type BusinessProfile = { [K in ProfileFieldName]?: ProfileField<ProfileValues[K]> };

export const PROFILE_FIELDS = [
  'names',
  'legalName',
  'registerNumber',
  'vatNumber',
  'address',
  'phone',
  'email',
  'hours',
  'languages',
  'colors',
  'logoId',
  'social',
] as const satisfies readonly ProfileFieldName[];

/** The one refusal of a value, a code of the catalog (`knowledge.error`). */
export const PROFILE_INVALID = 'knowledge_profile_invalid';

/** Half of a character pair (a text cut in the middle of one): the database cannot store it. */
const LONE_SURROGATE = /\p{Surrogate}/u;

/** A text on one line of 1 to `max` characters, counted as the database counts them. */
const line = (max: number) =>
  z
    .string()
    .transform(cleanLine)
    .refine((v) => v !== '' && [...v].length <= max && !LONE_SURROGATE.test(v));

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const interval = z
  .strictObject({ open: z.string().regex(TIME), close: z.string().regex(TIME) })
  // "HH:MM" of one length: the order of the texts is the order of the times.
  .refine((v) => v.open < v.close);
const day = z.array(interval).max(3);

/**
 * The canonical form of a language tag; 35 characters hold every tag in use (RFC 5646, 4.4.1).
 * The canonical form can be the longer one ("sh" is "sr-Latn"), so it is measured too.
 */
const languageTag = line(35).transform((v, ctx) => {
  try {
    const [tag] = Intl.getCanonicalLocales(v);
    if (tag !== undefined && tag.length <= 35) return tag;
  } catch {
    // Not a language tag.
  }
  ctx.addIssue({ code: 'custom' });
  return z.NEVER;
});

/** An `https:` address as a browser writes it (no space, quote or missing slash is left in it). */
const httpsAddress = line(300)
  // `abort`: what is no address must not reach `new URL` below, which would throw.
  .pipe(z.url({ protocol: /^https$/, normalize: true, abort: true }).max(300))
  .refine((v) => {
    const { username, password } = new URL(v);
    return username === '' && password === '';
  });

/** The check of each field. A list holds at least one entry: a field nobody knows is left out. */
const VALUES: { [K in ProfileFieldName]: z.ZodType<ProfileValues[K]> } = {
  names: z.array(line(200)).min(1).max(5),
  legalName: line(200),
  registerNumber: line(60),
  vatNumber: line(60),
  address: z
    .strictObject({
      lines: z.array(line(200)).max(3),
      postalCode: line(60).nullable(),
      city: line(200).nullable(),
      region: line(200).nullable(),
      country: z
        .string()
        .regex(/^[A-Z]{2}$/)
        .nullable(),
    })
    .refine(({ lines, ...rest }) => lines.length > 0 || Object.values(rest).some((v) => v)),
  phone: line(40),
  email: line(254).pipe(z.email()),
  hours: z.strictObject({
    monday: day,
    tuesday: day,
    wednesday: day,
    thursday: day,
    friday: day,
    saturday: day,
    sunday: day,
  }),
  languages: z.array(languageTag).min(1).max(20),
  colors: z
    .array(
      z
        .string()
        .regex(/^#[0-9a-f]{6}$/i)
        .toLowerCase(),
    )
    .min(1)
    .max(8),
  logoId: z.uuid().toLowerCase(),
  social: z.array(httpsAddress).min(1).max(20),
};

/** The value as the profile keeps it (texts cleaned, tags canonical), or the refusal's code. */
export function parseProfileValue<K extends ProfileFieldName>(
  name: K,
  value: unknown,
): { ok: true; value: ProfileValues[K] } | { ok: false; code: typeof PROFILE_INVALID } {
  const schema: z.ZodType<ProfileValues[K]> | undefined = Object.hasOwn(VALUES, name)
    ? VALUES[name]
    : undefined;
  const parsed = schema?.safeParse(value);
  return parsed?.success ? { ok: true, value: parsed.data } : { ok: false, code: PROFILE_INVALID };
}
