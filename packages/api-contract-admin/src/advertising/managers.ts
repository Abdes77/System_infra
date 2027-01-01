// `advertisingManagers.*` (Q41.410; track TADH): our company's own credential at each advertising
// platform. Staff put one in and see its state; no answer holds the credential, sealed or not.
import { z } from 'zod';
import { adminProcedure } from '../meta.ts';

/** The platforms a manager credential can be set for, in the order `list` answers them. */
export const ADVERTISING_MANAGER_PLATFORMS = [
  'google',
  'meta',
  'microsoft',
  'tiktok',
  'linkedin',
] as const;
export const advertisingManagerPlatformSchema = z.enum(ADVERTISING_MANAGER_PLATFORMS);
export type AdvertisingManagerPlatform = z.infer<typeof advertisingManagerPlatformSchema>;

/** What staff see of one platform; every value is null (`credentialSet` false) before a first set. */
export const advertisingManagerSchema = z.object({
  platform: advertisingManagerPlatformSchema,
  externalId: z.string().nullable(),
  billingId: z.string().nullable(),
  /** A credential is stored, handed over or already sealed. */
  credentialSet: z.boolean(),
  /** `received`: not opened yet by the client side; `ready`: usable; `failed`: see `lastError`. */
  state: z.enum(['received', 'ready', 'failed']).nullable(),
  /** A code, never a text of the platform. */
  lastError: z.string().nullable(),
  expiresAt: z.string().nullable(),
  verifiedAt: z.string().nullable(),
  /** The id of the staff member who set the credential. */
  setBy: z.string().nullable(),
  setAt: z.string().nullable(),
});
export type AdvertisingManager = z.infer<typeof advertisingManagerSchema>;

const accountId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);

// Strict: a field the contract does not know is refused, so a credential sent under a wrong name
// never reaches the summary of the input in an audit row.
export const advertisingManagerCredentialInputSchema = z.strictObject({
  platform: advertisingManagerPlatformSchema,
  /** Our manager account at the platform. */
  externalId: accountId,
  /**
   * Who pays for the accounts below it, where the platform has that: a payment portfolio at TikTok; at
   * Meta `group:<digits>` for one invoice group, any other text for our credit line without a group.
   */
  billingId: z.union([accountId, z.string().regex(/^group:[1-9][0-9]{0,19}$/)]).nullable(),
  /**
   * The platform's long-lived credential: a refresh token (Google, Microsoft, LinkedIn) or the
   * token without an end (Meta, TikTok). Printable ASCII, the characters RFC 6749 allows in a token.
   */
  refreshToken: z
    .string()
    .min(1)
    .max(8192)
    .regex(/^[\x20-\x7e]*$/),
});
export type AdvertisingManagerCredentialInput = z.infer<
  typeof advertisingManagerCredentialInputSchema
>;

export const advertisingManagers = {
  /** All five platforms, also those without a credential. */
  list: adminProcedure('advertising.read').output(
    z.object({ managers: z.array(advertisingManagerSchema) }),
  ),
  /**
   * Replaces the platform's credential; the old one is gone at once. `VALIDATION` `not_configured`
   * (path `platform`) while the server has no usable key to encrypt it for.
   */
  setCredential: adminProcedure('advertising.money')
    .input(advertisingManagerCredentialInputSchema)
    .output(z.object({ ok: z.literal(true) })),
  /** Asks the client side to try the credential; `NOT_FOUND` before a first `setCredential`. */
  check: adminProcedure('advertising.money')
    .input(z.strictObject({ platform: advertisingManagerPlatformSchema }))
    .output(advertisingManagerSchema),
};
