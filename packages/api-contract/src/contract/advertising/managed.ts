// `advertising.details`: what we know about the customer for the advertising platforms (Q41.1265,
// Q41.1215; TADM contract section 6, point 33). `get` holds everything the customer's screen shows,
// so that it needs no second call: names beside ids, texts beside codes, and what is missing or
// waited for as one list, the oldest first. A member may be added, none renamed or removed.
//
// Only an admin of the workspace may `set`: the grant `config.edit.workflows` and a place among its
// admins at the moment of the call. Whoever has the grant alone may `get`. No API key reaches either.
// No answer holds TikTok's number of a trade, a note of staff, a task for staff or anything of
// another workspace. Instants are ISO texts in UTC.
import { z } from 'zod';
import { procedure } from '../../meta.ts';

const manage = {
  feature: 'advertising.managed',
  scope: 'tenant',
  grant: 'config.edit.workflows',
} as const;

/** The members of the data, in the order of a form. The five of the address are sent together. */
export const ADVERTISING_DETAIL_MEMBERS = [
  'legal_name',
  'country',
  'street',
  'city',
  'region',
  'postal_code',
  'phone',
  'website_url',
  'time_zone',
  'trade',
] as const;
/** Where a value comes from. `knowledge`: the website that is connected, or its own domain. */
export const ADVERTISING_DETAIL_SOURCES = [
  'tenant',
  'staff',
  'entity',
  'stripe',
  'knowledge',
] as const;
/** What a workspace itself can be asked to do. */
export const ADVERTISING_NEEDS = [
  'advertiser_data',
  'page_choose',
  'page_access',
  'tiktok_link',
  'verification',
  'not_possible',
  'platform_not_possible',
] as const;
export const ADVERTISING_PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'] as const;

const memberSchema = z.enum(ADVERTISING_DETAIL_MEMBERS);
const missingSchema = z.array(memberSchema);
const platformSchema = z.enum(ADVERTISING_PLATFORMS);
const instant = z.iso.datetime();

/** `value`, `source` and `sourceText` are null together: not known. */
const detailSchema = z.object({
  label: z.string(),
  value: z.string().nullable(),
  source: z.enum(ADVERTISING_DETAIL_SOURCES).nullable(),
  sourceText: z.string().nullable(),
});

export const advertisingNeedSchema = z.object({
  code: z.enum(ADVERTISING_NEEDS),
  /** What to do and why. */
  text: z.string(),
  /** Null with `platformName`: not about one platform. */
  platform: platformSchema.nullable(),
  platformName: z.string().nullable(),
  /** Our id of the account that waits for it, never the platform's. */
  accountId: z.string().nullable(),
  /** Of `advertiser_data`, as `missing` of the answer; else empty. */
  missing: missingSchema,
  /** Where at the platform it is done; null: here, or by the message the platform sent. */
  link: z.string().nullable(),
  /** The Page or account we asked to use; null also when we do not know its name. */
  pageName: z.string().nullable(),
  /** Since when it is waited for; null: not known. */
  since: instant.nullable(),
  /** When we last looked whether it is done, and when we look again; null: not known. */
  lookedAt: instant.nullable(),
  nextLookAt: instant.nullable(),
});
export type AdvertisingNeed = z.infer<typeof advertisingNeedSchema>;

export const advertisingDetailsSchema = z.object({
  members: z.object(
    Object.fromEntries(
      ADVERTISING_DETAIL_MEMBERS.map((member) => [member, detailSchema]),
    ) as Record<(typeof ADVERTISING_DETAIL_MEMBERS)[number], typeof detailSchema>,
  ),
  /** What `trade` may be; the label is a language map. */
  trades: z.array(z.object({ key: z.string(), label: z.record(z.string(), z.string()) })),
  /** The members without which an account that is wanted cannot be made. */
  missing: missingSchema,
  /** The open tasks of the workspace, the oldest first; empty: nothing is needed. */
  needs: z.array(advertisingNeedSchema),
  /** Whether the caller may `set`. */
  mayChange: z.boolean(),
  /** Who may, by name (`''` for one without a name, as in `people.list`); empty when the caller may. */
  admins: z.array(z.string()),
  /** An account exists: a change is for later accounts, and staff look at those that exist. */
  laterOnly: z.boolean(),
  /**
   * What a platform never lets anybody change once the account is made. `currency` is no member of
   * the data: it is that of the budget.
   */
  fixedForever: z.array(
    z.object({
      member: z.enum([...ADVERTISING_DETAIL_MEMBERS, 'currency']),
      platforms: z.array(z.object({ platform: platformSchema, name: z.string() })),
    }),
  ),
});
export type AdvertisingDetails = z.infer<typeof advertisingDetailsSchema>;

/** A member that is not named stays; null takes back what was saved, so the next source counts. */
export const advertisingDetailsInputSchema = z.strictObject({
  values: z.partialRecord(memberSchema, z.string().nullable()),
});

export const advertisingManaged = {
  details: {
    get: procedure({ ...manage, effect: 'read' }).output(advertisingDetailsSchema),
    /**
     * Saves the named members, all or none. `VALIDATION` has one issue for each member that cannot
     * be used, its name as the path. `FORBIDDEN` for whoever is no admin of the workspace now.
     */
    set: procedure({ ...manage, effect: 'change' })
      .input(advertisingDetailsInputSchema)
      .output(
        z.union([
          z.strictObject({ ok: z.literal(true), missing: missingSchema }),
          /** An account exists already; `get` says what is missing for the others. */
          z.strictObject({ ok: z.literal(true), laterOnly: z.literal(true) }),
        ]),
      ),
  },
};
