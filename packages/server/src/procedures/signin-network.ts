// `signin.networkGet` and `signin.networkSet`: the tenant's network allow-list (Q12.68 to Q12.70;
// docs/design/part-12.md), spread into `signin`. Both need the grant `manageMembers` (checked by
// the request path). They name the feature `core` and ask for `signin.network` here: with the key
// off and no list they answer `NOT_FOUND`; a kept list can still be read and saved, so that it can
// be repaired while staff have the check switched off.
//
// - `networkGet`: the stored list, its version (0 without a row), whether it is applied now and the
//   address the server sees for this request.
// - `networkSet`: no support session, a sign-in no older than 15 minutes, the stored `version`, at
//   most 50 ranges, and a list that is empty or holds the caller's own address; one `commitChange`
//   (audit `signin.network_set`, event `signin.network_changed`). An empty list deletes the row.
import { commitChange } from '@erp/db';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { clientAddress, inRanges, parseCidr } from '../network.ts';
import { FEATURE_SIGNIN_NETWORK, forgetNetworkPolicy } from '../network-policy.ts';
import { impl } from './base.ts';
import { assertFreshAdmin, type Issue, mapped, StaleVersion } from './signin-shared.ts';

/** The most entries a list may be saved with. */
const MAX_RANGES = 50;

/** The kept row (a type, so a query takes it as a row). */
type StoredList = {
  cidrs: string[];
  version: number;
};

async function storedList(t: TenantContext): Promise<StoredList | null> {
  return t.db.read(async (tx) => {
    const rows = await tx.query<StoredList>(
      'select cidrs, version from tenant.network_policy where tenant_id = $1::uuid',
      [t.tenant.id],
    );
    return rows[0] ?? null;
  });
}

/**
 * What both procedures start from: the kept list and whether it is applied now. Null when the
 * tenant neither holds the key nor keeps a list: then the procedures do not exist for it.
 */
async function situationOf(
  t: TenantContext,
): Promise<{ row: StoredList | null; active: boolean } | null> {
  const row = await storedList(t);
  const active = t.features.includes(FEATURE_SIGNIN_NETWORK);
  return active || row ? { row, active } : null;
}

/** The ranges in canonical text, duplicates removed, order kept; or what is wrong with them. */
function rangesOf(entries: readonly string[]): { cidrs: string[] } | { issues: Issue[] } {
  // Counted before any entry is read.
  if (entries.length > MAX_RANGES) {
    return { issues: [{ path: 'cidrs', code: 'too_many_ranges' }] };
  }
  const cidrs = new Set<string>();
  const issues: Issue[] = [];
  entries.forEach((entry, index) => {
    const range = parseCidr(entry);
    if (range === 'invalid_cidr') issues.push({ path: `cidrs.${index}`, code: 'invalid_cidr' });
    else cidrs.add(range.text);
  });
  return issues.length > 0 ? { issues } : { cidrs: [...cidrs] };
}

export const signinNetwork = {
  networkGet: impl.signin.networkGet.handler(async ({ context, errors }) => {
    const t = tenantContext(context);
    const found = await situationOf(t);
    if (!found) throw errors.NOT_FOUND();
    return {
      cidrs: found.row?.cidrs ?? [],
      version: found.row?.version ?? 0,
      active: found.active,
      address: clientAddress({ headers: t.headers }),
    };
  }),

  networkSet: impl.signin.networkSet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const found = await situationOf(t);
      if (!found) throw errors.NOT_FOUND();
      // A support session's address says nothing about the admins, and staff write no tenant table.
      if (t.session.supportStaffId) throw errors.FORBIDDEN();
      assertFreshAdmin(t);
      // Absent counts as 0: no list yet.
      const version = input.version ?? 0;
      if (version !== (found.row?.version ?? 0)) throw new StaleVersion();

      const wanted = rangesOf(input.cidrs);
      if ('issues' in wanted) throw errors.VALIDATION({ data: { issues: wanted.issues } });
      const next = wanted.cidrs;
      // Nobody locks themselves out, also not while the check is switched off.
      if (next.length > 0 && !inRanges(clientAddress({ headers: t.headers }), next)) {
        throw errors.VALIDATION({
          data: { issues: [{ path: 'cidrs', code: 'would_lock_out' }] },
        });
      }
      // No list before and none after: nothing to write.
      if (next.length === 0 && !found.row) return { cidrs: next, version: 0 };

      const written = await commitChange(t.db, {
        actor: t.actor,
        action: 'signin.network_set',
        object: { kind: 'network_policy', id: t.tenant.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const rows = await tx.query<StoredList>(
            `select cidrs, version from tenant.network_policy
              where tenant_id = $1::uuid for update`,
            [tx.tenantId],
          );
          const old = rows[0] ?? null;
          if ((old?.version ?? 0) !== version) throw new StaleVersion();
          const change = { old: old?.cidrs ?? [], new: next };
          if (next.length === 0) {
            await tx.query('delete from tenant.network_policy where tenant_id = $1::uuid', [
              tx.tenantId,
            ]);
            return { ...change, version: 0 };
          }
          // A first version is random: an emptied list deletes its row, and a count from 1 would
          // let a form opened on the old list overwrite a later one.
          const stored = await tx.query<{ version: number }>(
            old
              ? `update tenant.network_policy
                    set cidrs = $2::text[], updated_by = $3::uuid, updated_at = now(),
                        version = version + 1
                  where tenant_id = $1::uuid
                  returning version`
              : `insert into tenant.network_policy (tenant_id, cidrs, updated_by, version)
                 values ($1::uuid, $2::text[], $3::uuid, 1 + floor(random() * 1000000000)::int)
                 on conflict (tenant_id) do nothing
                 returning version`,
            [tx.tenantId, next, t.user.id],
          );
          // A first list saved by someone else meanwhile: the caller's version is stale.
          const saved = stored[0]?.version;
          if (saved === undefined) throw new StaleVersion();
          return { ...change, version: saved };
        },
        audit: (result) => ({ old: result.old, new: result.new }),
        events: (result) => [
          // No handler takes this one, so it is settled.
          { topic: 'signin.network_changed', payload: { version: result.version } },
        ],
      });
      // The next request in this process reads the new list; other processes within 30 s.
      forgetNetworkPolicy(t.tenant.id);
      return { cidrs: next, version: written.version };
    }),
  ),
};
