// The bearer tokens a tenant gives its directory for SCIM (docs/design/part-12.md 2.21, 3.2
// `tenant.scim_tokens`, 4.3; autobuild/SPEC.md Q12.59; step T12ES11). The platform keeps only the
// SHA-256 of a token: the token itself leaves `createScimToken` once and is written nowhere, and no
// audit row, event or answer of this file holds it or its hash. A tenant has at most two tokens that
// are not revoked (one to rotate to), and a revoked one stays revoked.
//
// The procedures are `../procedures/signin-sso.ts`; the SCIM server (T12ES12a) calls
// `findScimToken` and `touchScimToken` for every request. Whether the directory feed decides the
// members is `scimTokensActive` of `../sso/membership.ts`. Every write is a `commitChange`.
import { createHash, randomBytes } from 'node:crypto';
import {
  type Actor,
  commitChange,
  getTenantDb,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { isText } from '../sso/connections.ts';

/** The most tokens of one tenant that are not revoked. */
export const MAX_ACTIVE_SCIM_TOKENS = 2;
/** A token is this many random bytes, base64url. */
const TOKEN_BYTES = 48;
const NAME_MAX = 100;
/** `last_used_at` moves at most once in this many seconds. */
const TOUCH_SECONDS = 60;

/** A token as the list shows it: never the token, never its hash. */
export interface ScimToken {
  id: string;
  name: string;
  createdAt: Date;
  createdBy: string | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

export type ScimTokenIssueCode = 'name' | 'too_many_tokens';

/** A refusal of the rules: the issue code (path `name`) of the VALIDATION answer. */
export class ScimTokenRefused extends Error {
  constructor(readonly code: ScimTokenIssueCode) {
    super(`scim token refused: ${code}`);
    this.name = 'ScimTokenRefused';
  }
  get issues(): { path: string; code: string }[] {
    return [{ path: 'name', code: this.code }];
  }
}

/** The tenant has no token with the id. */
export class ScimTokenNotFound extends Error {
  constructor() {
    super('no such scim token');
    this.name = 'ScimTokenNotFound';
  }
}

/** Rolls a change back that found its row already as wanted: nothing is written. */
class Unchanged extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What is stored of a token: the lower-case hex SHA-256 of its text. */
const hashOf = (token: string): string => createHash('sha256').update(token).digest('hex');

/** Runs a change that may find nothing left to do; false when it wrote nothing. */
async function unlessUnchanged(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch (error) {
    if (error instanceof Unchanged) return false;
    throw error;
  }
}

type Row = {
  id: string;
  name: string;
  created_at: Date;
  created_by: string | null;
  last_used_at: Date | null;
  revoked_at: Date | null;
};

const COLUMNS = 'id::text, name, created_at, created_by::text, last_used_at, revoked_at';

const viewOf = (r: Row): ScimToken => ({
  id: r.id,
  name: r.name,
  createdAt: r.created_at,
  createdBy: r.created_by,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
});

/** The tenant's tokens, the revoked ones included, oldest first. */
export function listScimTokens(db: TenantDb): Promise<ScimToken[]> {
  return db.read(async (tx) =>
    (
      await tx.query<Row>(
        `select ${COLUMNS} from tenant.scim_tokens
          where tenant_id = $1::uuid order by created_at, id`,
        [tx.tenantId],
      )
    ).map(viewOf),
  );
}

async function readToken(tx: TenantReadTx, id: string): Promise<ScimToken | null> {
  const [row] = await tx.query<Row>(
    `select ${COLUMNS} from tenant.scim_tokens where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, id],
  );
  return row ? viewOf(row) : null;
}

/**
 * Makes a token and returns it, the only time it exists outside the directory. `check` throws when
 * the caller may not have one; it is asked in the transaction. Throws `ScimTokenRefused`: `name` (1
 * to 100 characters after trimming), `too_many_tokens`.
 */
export async function createScimToken(
  db: TenantDb,
  actor: Actor,
  name: string,
  check: (tx: TenantWriteTx) => Promise<void> = async () => {},
): Promise<{ id: string; name: string; token: string }> {
  const wanted = name.trim();
  if (!isText(wanted) || [...wanted].length > NAME_MAX) throw new ScimTokenRefused('name');
  const id = newId();
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  await commitChange(db, {
    actor,
    action: 'scim.token.create',
    object: { kind: 'scim_token', id },
    authorize: check,
    validate: async () => {},
    apply: async (tx) => {
      // One writer at a time per tenant, so the limit cannot be raced.
      await tx.query(
        `select pg_advisory_xact_lock(hashtextextended('scim_tokens:' || $1::text, 0))`,
        [tx.tenantId],
      );
      const [active] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.scim_tokens
          where tenant_id = $1::uuid and revoked_at is null`,
        [tx.tenantId],
      );
      if ((active?.n ?? 0) >= MAX_ACTIVE_SCIM_TOKENS) {
        throw new ScimTokenRefused('too_many_tokens');
      }
      await tx.query(
        `insert into tenant.scim_tokens (tenant_id, id, name, token_hash, created_by)
         values ($1::uuid, $2::uuid, $3, $4, $5::uuid)`,
        [tx.tenantId, id, wanted, hashOf(token), actor.userId],
      );
    },
    audit: () => ({ id, name: wanted }),
    events: () => [{ topic: 'scim.token.create', payload: { id } }],
  });
  return { id, name: wanted, token };
}

/**
 * Revokes a token and answers when. A token already revoked keeps its first time and nothing is
 * written. Throws `ScimTokenNotFound` for an id the tenant does not have.
 */
export async function revokeScimToken(
  db: TenantDb,
  actor: Actor,
  id: string,
): Promise<{ id: string; revokedAt: Date }> {
  if (!UUID.test(id)) throw new ScimTokenNotFound();
  const wanted = id.toLowerCase();
  const stored = await db.read((tx) => readToken(tx, wanted));
  if (!stored) throw new ScimTokenNotFound();
  if (stored.revokedAt) return { id: wanted, revokedAt: stored.revokedAt };
  let revokedAt: Date | null = null;
  const written = await unlessUnchanged(() =>
    commitChange(db, {
      actor,
      action: 'scim.token.revoke',
      object: { kind: 'scim_token', id: wanted },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [row] = await tx.query<{ revoked_at: Date }>(
          `update tenant.scim_tokens set revoked_at = now()
            where tenant_id = $1::uuid and id = $2::uuid and revoked_at is null
            returning revoked_at`,
          [tx.tenantId, wanted],
        );
        // Another call revoked it since the read above.
        if (!row) throw new Unchanged();
        revokedAt = row.revoked_at;
      },
      audit: () => ({ id: wanted, name: stored.name }),
      events: () => [{ topic: 'scim.token.revoke', payload: { id: wanted } }],
    }),
  );
  if (!written) revokedAt = (await db.read((tx) => readToken(tx, wanted)))?.revokedAt ?? null;
  if (!revokedAt) throw new ScimTokenNotFound();
  return { id: wanted, revokedAt };
}

/**
 * The token of the tenant `tenantId` that `bearer` is, or null: looked up by its hash inside that
 * tenant only, and never a revoked one. `bearer` is the token itself, without the word `Bearer`.
 */
export async function findScimToken(
  tenantId: string,
  bearer: string,
): Promise<{ id: string } | null> {
  const hash = hashOf(bearer);
  return getTenantDb(tenantId).read(async (tx) => {
    const [row] = await tx.query<{ id: string }>(
      `select id::text from tenant.scim_tokens
        where tenant_id = $1::uuid and token_hash = $2 and revoked_at is null`,
      [tx.tenantId, hash],
    );
    return row ? { id: row.id } : null;
  });
}

/**
 * Notes that the token was used at `now`: `last_used_at` moves only when it is empty or more than
 * 60 seconds older, so a busy directory costs one write a minute. `id` is one `findScimToken` gave.
 */
export async function touchScimToken(db: TenantDb, id: string, now: Date): Promise<void> {
  const due = `tenant_id = $1::uuid and id = $2::uuid and revoked_at is null
    and (last_used_at is null or last_used_at < $3::timestamptz - make_interval(secs => $4))`;
  const values = (tenantId: string) => [tenantId, id, now.toISOString(), TOUCH_SECONDS];
  // Asked first without a write, so the requests between two notes open no write transaction.
  const open = await db.read((tx) =>
    tx.query(`select 1 from tenant.scim_tokens where ${due}`, values(tx.tenantId)),
  );
  if (open.length === 0) return;
  const via = `scim:${id}`;
  await unlessUnchanged(() =>
    commitChange(db, {
      actor: { userId: null, staffId: null, requestId: via },
      action: 'scim.token.use',
      object: { kind: 'scim_token', id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        // The condition again, under the row's lock: of two requests at once, one writes.
        const rows = await tx.query(
          `update tenant.scim_tokens set last_used_at = $3::timestamptz where ${due} returning id`,
          values(tx.tenantId),
        );
        if (rows.length === 0) throw new Unchanged();
      },
      audit: () => ({ id, via }),
      events: () => [{ topic: 'scim.token.use', payload: { id } }],
    }),
  );
}
