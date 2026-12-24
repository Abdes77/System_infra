// One SAML assertion signs in once (docs/design/part-12.md 3.2 `tenant.sso_replay`, 5.4; step
// T12ES08). The id of an assertion is written in the transaction of the sign-in it is used for, so
// both happen or neither, and the primary key decides between two requests at the same moment: the
// second waits for the first and is refused.
import type { TenantWriteTx } from '@erp/db';
import { SsoRefused } from './refusal.ts';

/** How far the clock of an identity provider may be from ours. */
export const SAML_CLOCK_SKEW_MS = 60_000;

/** The longest an id is kept. A longer-lived assertion is held by its sign-in's cookie (./state.ts). */
const KEEP_MAX_MS = 24 * 60 * 60 * 1000;
/** The rows past their time that one sign-in deletes at most. */
const DELETE_MAX = 100;

/** A verified assertion: its id and the end of its validity. */
export interface Assertion {
  id: string;
  notOnOrAfter: Date;
}

/** Notes the assertion as used, or throws `SsoRefused` (`saml_replayed`) when it was used before. */
export async function spendAssertion(tx: TenantWriteTx, assertion: Assertion): Promise<void> {
  // An assertion counts until the skew after its end, so its row stays that long too (twice, for the
  // clock of the database is another one than that of the check).
  await tx.query(
    `with old as materialized (
       select assertion_id from tenant.sso_replay
        where tenant_id = $1::uuid and expires_at < now() - make_interval(secs => $2::int)
        limit $3::int for update skip locked)
     delete from tenant.sso_replay
      where tenant_id = $1::uuid and assertion_id in (select assertion_id from old)`,
    [tx.tenantId, (2 * SAML_CLOCK_SKEW_MS) / 1000, DELETE_MAX],
  );
  const expires = Math.min(assertion.notOnOrAfter.getTime(), Date.now() + KEEP_MAX_MS);
  const written = await tx.query(
    `insert into tenant.sso_replay (tenant_id, assertion_id, expires_at)
     values ($1::uuid, $2, $3::timestamptz)
     on conflict (tenant_id, assertion_id) do nothing returning 1`,
    [tx.tenantId, assertion.id, new Date(expires).toISOString()],
  );
  if (written.length === 0) throw new SsoRefused('saml_replayed');
}
