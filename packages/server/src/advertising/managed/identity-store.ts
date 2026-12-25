// The columns of a request's Page (TADM contract section 6, points 10 and 18), written here and by a
// new round (`beginAgain`) alone: a Page is set, replaced or cleared with everything that was known of
// the one before, so nothing of one Page is ever read for another. Every function works in the
// caller's transaction and locks the row of the caller's own tenant first. The route, the audit row
// and the event are the caller's; a new Page passes `identityAllowed` before it comes here.
import type { TenantWriteTx } from '@erp/db';
import { type Access, type AccessStep, accessStep, wasGranted } from './identity-rules.ts';
import { instant } from './look-times.ts';
import { lockRequest, noIdentity, type RequestRow, write } from './request.ts';
import type { ManagedPlatform } from './rules.ts';

async function locked(tx: TenantWriteTx, platform: ManagedPlatform): Promise<RequestRow> {
  const row = await lockRequest(tx, platform);
  if (row === null) throw new Error('the tenant has no request there');
  return row;
}

/**
 * Sets the Page, or puts it in the place of another. The Page that stands there already is no
 * change: what is known of it stays, whether its owner was asked above all, and only the better way
 * it was named is noted (`signed_in` over `staff`). When its route had gone meanwhile, the hold has
 * ended: whoever claims the route anew for the same Page calls `clearIdentity` first.
 */
export async function setIdentity(
  tx: TenantWriteTx,
  input: {
    platform: ManagedPlatform;
    identityId: string;
    proof: 'signed_in' | 'staff';
    now: string;
  },
): Promise<RequestRow> {
  const { platform, identityId, proof } = input;
  const row = await locked(tx, platform);
  if (row.identityId !== identityId) {
    const fresh = { ...noIdentity(input.now), identityId, identityProof: proof };
    return write(tx, platform, fresh);
  }
  if (proof === row.identityProof || proof === 'staff') return row;
  return write(tx, platform, { identityProof: proof });
}

/** The request has no Page any more. Without one nothing is written: `identity_changed_at` stays. */
export async function clearIdentity(
  tx: TenantWriteTx,
  input: { platform: ManagedPlatform; now: string },
): Promise<RequestRow> {
  const row = await locked(tx, input.platform);
  return row.identityId === null ? row : write(tx, input.platform, noIdentity(input.now));
}

/**
 * Whether a proof was written after the last change of the Page. It decides the state alone; whether
 * a proof counts now is `proofOf`'s to say.
 */
function vouchedFor(row: RequestRow): boolean {
  const before = [row.identityChangedAt, row.identityMissingAt];
  return [row.identitySignedAt, row.identityStaffAt].some(
    (at) => at !== null && before.every((change) => change === null || at > change),
  );
}

/** What a whole answer changes. `asked`: this round asked for access, now or before. */
function answered(
  row: RequestRow,
  access: Exclude<Access, 'unreadable'>,
  asked: boolean,
  now: string,
): Partial<RequestRow> {
  const had = wasGranted(row);
  // Whoever gives us access again may be another owner. So the proofs from before count no more, once
  // when it goes and once more when it comes back; also when the clock went back since they were made.
  const changedAt = [row.identitySignedAt, row.identityStaffAt].reduce<string>(
    (last, at) => (at !== null && at > last ? at : last),
    now,
  );
  const gone = { identityState: 'none', identityChangedAt: changedAt } as const;
  if (access === 'none') {
    const step = accessStep({
      access,
      askedAt: row.identityAskedAt,
      wasGranted: had,
      noneAt: row.identityNoneAt,
      now,
      provedNow: false,
      staffAllowed: false,
    });
    const twice = step === 'withdrawn' || step === 'lost';
    return {
      identityNoneAt: row.identityNoneAt ?? now,
      // `none` is left to the Page that was withdrawn (`wasGranted`).
      ...(had ? {} : { identityState: 'asked' }),
      ...(twice && row.identityState === 'granted' ? gone : {}),
    };
  }
  if (access === 'pending') {
    // A request can only wait where access is missing, so this ends it without a second read.
    if (row.identityState === 'granted') return { identityNoneAt: null, ...gone };
    return { identityNoneAt: null, identityState: had ? 'none' : 'asked' };
  }
  // Open to us though this round did not ask and nobody vouches: not ours to use, so not `granted`.
  const ours = had || asked || vouchedFor(row);
  const back = had && row.identityState === 'none';
  return {
    identityNoneAt: null,
    identityState: ours ? 'granted' : 'asked',
    ...(back ? { identityChangedAt: changedAt } : {}),
  };
}

/**
 * Notes an answer about our access to the Page `identityId`. False: the answer is not about the Page
 * as it stands (it is another one by now, or the row changed or was read anew after this was asked
 * for), and nothing was written. An `unreadable` answer writes nothing.
 *
 * `askedByUs`: our request for access went out with it. That is noted whatever came back, also when
 * nothing did or the same Page changed meanwhile: its owner has the request, and nobody is asked a
 * second time for a lost answer.
 */
export async function noteAccess(
  tx: TenantWriteTx,
  input: {
    platform: ManagedPlatform;
    identityId: string;
    access: Access;
    askedByUs: boolean;
    /** When the platform was asked. */
    askedAt: string;
    now: string;
  },
): Promise<boolean> {
  const { platform, access, askedByUs } = input;
  const askedAt = instant(input.askedAt);
  const now = instant(input.now);
  const row = await lockRequest(tx, platform);
  if (row === null || row.identityId !== input.identityId) return false;
  const { identityChangedAt: changed, identityLookedAt: read } = row;
  const beforeChange = changed !== null && askedAt < changed;
  const late = beforeChange || (read !== null && askedAt < read);
  // A look from before the asking still stands beside a change of the same Page. It is gone when the
  // Page went and came back: then it was asked for in the time before.
  const cameBack = beforeChange && (read === null || read > askedAt);
  if (late && (!askedByUs || cameBack)) return false;

  const patch: Partial<RequestRow> = {};
  if (askedByUs) {
    if (row.identityAskedAt === null || row.identityAskedAt < askedAt) {
      patch.identityAskedAt = askedAt;
    }
    if (row.identityState === 'none' && !wasGranted(row)) patch.identityState = 'asked';
  }
  if (access !== 'unreadable' && !late) {
    const asked = askedByUs || row.identityAskedAt !== null;
    Object.assign(patch, { identityLookedAt: askedAt }, answered(row, access, asked, now));
  }
  if (Object.keys(patch).length > 0) await write(tx, platform, patch);
  return true;
}

/**
 * Notes one answer of a look and says what follows from it. Null: the answer is not about the Page as
 * it stands, so nothing follows. Whether the Page was ours is read before the answer is written, and
 * its proof after it, because access that goes or comes back is itself a change: judged the other way
 * round, a proof from while it was closed would open the account for a new owner.
 *
 * `ask_once` is the answer to every look until the request is noted (`noteAccess` with `askedByUs`):
 * that only one worker at a time asks for a tenant is the caller's to see to.
 */
export async function takeAccess(
  tx: TenantWriteTx,
  input: {
    platform: ManagedPlatform;
    identityId: string;
    access: Access;
    askedAt: string;
    now: string;
    /** `proofOf(row, now) !== null`. */
    proved: (row: RequestRow) => boolean;
  },
): Promise<AccessStep | null> {
  const { proved, ...answer } = input;
  const before = await lockRequest(tx, input.platform);
  if (before === null || !(await noteAccess(tx, { ...answer, askedByUs: false }))) return null;
  const row = await locked(tx, input.platform);
  const { identityStaffAt: allowed, identityChangedAt: changed } = row;
  return accessStep({
    access: input.access,
    askedAt: before.identityAskedAt,
    wasGranted: wasGranted(before),
    noneAt: before.identityNoneAt,
    now: input.now,
    provedNow: proved(row),
    staffAllowed: allowed !== null && (changed === null || allowed > changed),
  });
}

/** The customer asked for a fresh look. It is about the platform: no other Page changes it. */
export async function noteLookAsked(
  tx: TenantWriteTx,
  input: { platform: ManagedPlatform; now: string },
): Promise<void> {
  await locked(tx, input.platform);
  await write(tx, input.platform, { lookAskedAt: instant(input.now) });
}
