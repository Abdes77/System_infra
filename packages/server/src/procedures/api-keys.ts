// `apiKeys`: the workspace's API keys (docs/design/part-09.md 2.10, 4.2; docs/ARCHITECTURE.md
// section 10). The request path has checked the feature and the grant `manageMembers` before a
// handler runs; every handler needs a member's session, so a key's context is refused.
//
// `create` and `rename` are refused with `FORBIDDEN` in a support session (a key outlives the
// support hour) and in a preview (nothing lasting is made from one, `previewAsked`), then for a
// sign-in older than 15 minutes. `../api-keys/store.ts` judges the caller's rights again inside the
// write of `create`. `list` and `revoke` answer in every payment stage and without the feature
// `api.keys`.
import { API_KEY_NAME_MAX, API_KEY_USAGE_DAYS } from '@erp/api-contract';
import { fairUseOf } from '@erp/config';
import { type ApiKeyHour, platformApi, ValidationError } from '@erp/db';
import {
  ApiKeyConflictError,
  createApiKey,
  listApiKeys,
  readApiKey,
  renameApiKey,
  revokeApiKey,
} from '../api-keys/store.ts';
import { assertFreshSignIn, SIGNIN_FRESH_SECONDS, userNames } from '../auth/index.ts';
import { previewAsked } from '../device/mode.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { unstorableText } from '../offline/settings.ts';
import { publishedConfig } from '../role-access.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Runs a write of the store and raises the contract error for what it refused. */
const written = <T>(errors: Record<string, unknown>, run: () => Promise<T>): Promise<T> =>
  mapped(errors, async () => {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof ApiKeyConflictError)) throw error;
      throw (errors as Raise).CONFLICT?.({ data: { reason: error.reason } });
    }
  });

/** Refuses a support session and a preview, then a sign-in that is old or of unknown age. */
function assertOwnFreshSession(t: TenantContext, errors: unknown): void {
  if (t.session.supportStaffId || previewAsked(t.headers)) {
    throw (errors as Raise).FORBIDDEN?.();
  }
  const authenticatedAt = t.session.authenticatedAt ?? new Date(0);
  assertFreshSignIn({ authenticatedAt }, SIGNIN_FRESH_SECONDS);
}

/** The name trimmed, or the issue of path `name` (`required`, `invalid`, `too_long`). */
function checkedName(given: string): string {
  const name = given.trim();
  const refuse = (code: string) => new ValidationError([{ path: 'name', code }]);
  if (name === '') throw refuse('required');
  if (unstorableText(name)) throw refuse('invalid');
  // Characters as the table's `char_length` counts them (code points).
  if ([...name].length > API_KEY_NAME_MAX) throw refuse('too_long');
  return name;
}

/** The tenant's hours with key calls over the last `days`, the running hour included. */
async function hoursOf(tenantId: string, days: number): Promise<ApiKeyHour[]> {
  const to = (Math.floor(Date.now() / HOUR_MS) + 1) * HOUR_MS;
  const from = new Date(to - days * DAY_MS);
  const hours = await platformApi().api_key_usage_of(tenantId, from, new Date(to));
  return hours.filter((h) => h.calls > 0);
}

/** The calls of each key and the start of its last hour with one. */
function usageByKey(hours: readonly ApiKeyHour[]): Map<string, { calls: number; last: Date }> {
  const byKey = new Map<string, { calls: number; last: Date }>();
  for (const { keyId, hour, calls } of hours) {
    const sum = byKey.get(keyId);
    byKey.set(keyId, {
      calls: (sum?.calls ?? 0) + calls,
      last: sum && sum.last > hour ? sum.last : hour,
    });
  }
  return byKey;
}

export const apiKeys = {
  list: impl.apiKeys.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    const tenantId = t.tenant.id;
    const [keys, hours, published] = await Promise.all([
      listApiKeys(t.db),
      hoursOf(tenantId, API_KEY_USAGE_DAYS),
      publishedConfig(tenantId),
    ]);
    const names = await userNames(
      keys.map((k) => k.createdBy),
      t.auth,
    );
    const usage = usageByKey(hours);
    const roleNames = new Map(
      published?.effective.objects.flatMap((o) =>
        o.kind === 'role' ? [[o.id, o.body.name] as const] : [],
      ),
    );
    return {
      items: keys.map((k) => {
        const creator = names.get(k.createdBy);
        const used = usage.get(k.id);
        return {
          id: k.id,
          name: k.name,
          role: { id: k.roleId, name: roleNames.get(k.roleId) ?? null },
          last4: k.last4,
          status: k.status,
          expiresAt: k.expiresAt?.toISOString() ?? null,
          createdAt: k.createdAt.toISOString(),
          createdBy: creator === undefined ? null : { id: k.createdBy, name: creator },
          lastUsedAt: used?.last.toISOString() ?? null,
          calls30d: used?.calls ?? 0,
          version: k.version,
        };
      }),
      limit: fairUseOf(t.limits).apiKeysMax,
    };
  }),

  create: impl.apiKeys.create.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    assertOwnFreshSession(t, errors);
    return written(errors, async () =>
      createApiKey(t.db, t.actor, {
        ...input,
        name: checkedName(input.name),
        limit: fairUseOf(t.limits).apiKeysMax,
      }),
    );
  }),

  rename: impl.apiKeys.rename.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    assertOwnFreshSession(t, errors);
    return written(errors, async () =>
      renameApiKey(t.db, t.actor, { ...input, name: checkedName(input.name) }),
    );
  }),

  revoke: impl.apiKeys.revoke.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return written(errors, async () => {
      await revokeApiKey(t.db, t.actor, input.id);
      return { ok: true as const };
    });
  }),

  usage: impl.apiKeys.usage.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    if (!(await readApiKey(t.db, input.id))) throw errors.NOT_FOUND();
    const hours = await hoursOf(t.tenant.id, input.days);
    return {
      hours: hours
        .filter((h) => h.keyId === input.id)
        .sort((a, b) => b.hour.getTime() - a.hour.getTime())
        .map((h) => ({
          hour: h.hour.toISOString(),
          calls: h.calls,
          errors: h.errors,
          addresses: h.addresses,
        })),
    };
  }),
};
