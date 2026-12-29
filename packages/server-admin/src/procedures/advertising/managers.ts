// `advertisingManagers.*` (Q41.410; track TADH): staff put our credential at an advertising
// platform in, and nobody gets it out. The staff side holds no key that opens anything: the
// credential is encrypted for the public key ADS_MANAGER_PUBLIC_KEY and stored as `inbox` of
// `platform.ads_managers`; only the client side, which holds the private key, opens it
// (migration 4101). The value itself is in no answer, audit row (`REDACTED_INPUT`), log or error,
// and no query here selects `inbox` or `box`.
import {
  ADVERTISING_MANAGER_PLATFORMS,
  type AdvertisingManager,
  type AdvertisingManagerCredentialInput,
  type AdvertisingManagerPlatform,
} from '@erp/api-contract-admin';
import { authDb } from '@erp/db';
import { CompactEncrypt, importJWK } from 'jose';
import { impl } from '../base.ts';

const KEY_ALG = 'ECDH-ES+A256KW';
const CONTENT_ENC = 'A256GCM';

/** The audit target of every change of a platform's manager. */
const targetOf = (platform: AdvertisingManagerPlatform) => `advertising:${platform}`;

interface ManagerRow extends Record<string, unknown> {
  platform: AdvertisingManagerPlatform;
  external_id: string;
  billing_id: string | null;
  credential_set: boolean;
  state: 'received' | 'ready' | 'failed';
  last_error: string | null;
  expires_at: Date | string | null;
  verified_at: Date | string | null;
  set_by: string | null;
  set_at: Date | string | null;
}

/** What staff may see: whether a credential is stored, never `box` or `inbox`. */
const VISIBLE = `platform, external_id, billing_id,
  (box is not null or inbox is not null) as credential_set,
  state, last_error, expires_at, verified_at, set_by::text as set_by, set_at`;

const iso = (value: Date | string | null): string | null =>
  value === null ? null : new Date(value).toISOString();

const answer = (platform: AdvertisingManagerPlatform, row?: ManagerRow): AdvertisingManager => ({
  platform,
  externalId: row?.external_id ?? null,
  billingId: row?.billing_id ?? null,
  credentialSet: row?.credential_set ?? false,
  state: row?.state ?? null,
  lastError: row?.last_error ?? null,
  expiresAt: iso(row?.expires_at ?? null),
  verifiedAt: iso(row?.verified_at ?? null),
  setBy: row?.set_by ?? null,
  setAt: iso(row?.set_at ?? null),
});

/**
 * ADS_MANAGER_PUBLIC_KEY (a P-256 JWK in base64url), or null when it is unset or unreadable. A JWK
 * with its private part is refused too: this side must not hold what opens the credential. No
 * error leaves this function, because its text could quote the variable.
 */
async function publicKey() {
  const raw = process.env.ADS_MANAGER_PUBLIC_KEY?.trim() ?? '';
  if (raw === '') return null;
  try {
    const jwk: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (jwk === null || typeof jwk !== 'object' || 'd' in jwk) return null;
    const { kty, crv, x, y } = jwk as Record<string, unknown>;
    if (kty !== 'EC' || crv !== 'P-256' || typeof x !== 'string' || typeof y !== 'string') {
      return null;
    }
    return await importJWK({ kty, crv, x, y }, KEY_ALG);
  } catch {
    return null;
  }
}

/**
 * The credential as the client side takes it over: a compact JWE whose protected header names the
 * platform and the account, so that it opens for that row only. Null without a usable key.
 */
async function handOver(input: AdvertisingManagerCredentialInput): Promise<string | null> {
  const key = await publicKey();
  if (key === null) return null;
  return new CompactEncrypt(new TextEncoder().encode(input.refreshToken))
    .setProtectedHeader({
      alg: KEY_ALG,
      enc: CONTENT_ENC,
      platform: input.platform,
      externalId: input.externalId,
    })
    .encrypt(key);
}

export const advertisingManagersList = impl.advertisingManagers.list.handler(async () => {
  const rows = await authDb('admin').query<ManagerRow>(
    `select ${VISIBLE} from platform.ads_managers`,
  );
  const byPlatform = new Map(rows.map((row) => [row.platform, row]));
  return { managers: ADVERTISING_MANAGER_PLATFORMS.map((p) => answer(p, byPlatform.get(p))) };
});

export const advertisingManagersSetCredential = impl.advertisingManagers.setCredential.handler(
  async ({ input, context, errors }) => {
    const inbox = await handOver(input);
    if (inbox === null) {
      throw errors.VALIDATION({
        data: { issues: [{ path: 'platform', code: 'not_configured' }] },
      });
    }
    await authDb('admin').transaction(async (tx) => {
      // The old credential goes at once, with all that was known of it: a replaced one may have
      // leaked. Clearing the lease keeps a refresh of the old one that is under way from storing.
      await tx.query(
        `insert into platform.ads_managers
           (platform, external_id, billing_id, inbox, state, set_by, set_at)
         values ($1, $2, $3, $4, 'received', $5::uuid, now())
         on conflict (platform) do update
           set external_id = excluded.external_id,
               billing_id = excluded.billing_id,
               inbox = excluded.inbox,
               state = excluded.state,
               set_by = excluded.set_by,
               set_at = excluded.set_at,
               box = null,
               expires_at = null,
               lease_id = null,
               lease_until = null,
               last_error = null,
               verified_at = null,
               check_requested_at = null,
               updated_at = now()`,
        [input.platform, input.externalId, input.billingId, inbox, context.staff.staffId],
      );
      await context.audit.record(tx, { target: targetOf(input.platform) });
    });
    return { ok: true as const };
  },
);

export const advertisingManagersCheck = impl.advertisingManagers.check.handler(
  async ({ input, context, errors }) =>
    authDb('admin').transaction(async (tx) => {
      const [row] = await tx.query<ManagerRow>(
        `update platform.ads_managers set check_requested_at = now()
          where platform = $1
         returning ${VISIBLE}`,
        [input.platform],
      );
      if (!row) throw errors.NOT_FOUND();
      await context.audit.record(tx, { target: targetOf(input.platform) });
      return answer(input.platform, row);
    }),
);
