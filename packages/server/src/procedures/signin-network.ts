// `signin.networkGet` and `signin.networkSet`: the tenant's network allow-list (Q12.68 to Q12.70;
// docs/design/part-12.md), spread into `signin`. Both need the grant `manageMembers` (checked by
// the request path). A saved list holds whatever the plan says (../network-policy.ts); the key
// `signin.network` only opens its editor. So they name the feature `core`, are lock-exempt and ask
// for the key here: with the key off and no list they answer `NOT_FOUND`, and a kept list can be read
// and emptied, but not changed. Nobody is held by a list they may no longer change.
//
// - `networkGet`: the stored list, its version (0 without a row), whether one holds (`active`),
//   whether the plan lets it be changed (`editable`) and the address the server sees.
// - `networkSet`: a sign-in no older than 15 minutes, the stored `version`, at most 50 ranges, and a
//   list that is empty or holds the caller's own address; one `commitChange` (audit
//   `signin.network_set`, event `signin.network_changed`). An empty list deletes the row. Without
//   the key, in a workspace that is read-only or shut, and from a support session (which gives a
//   reason, kept in the audit row) only the empty list is taken.
import { commitChange } from '@erp/db';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { stageRefusal } from '../middleware/stage.ts';
import { clientAddress, inRanges, parseCidr } from '../network.ts';
import { FEATURE_SIGNIN_NETWORK, forgetNetworkPolicy } from '../network-policy.ts';
import { impl } from './base.ts';
import {
  assertFreshAdmin,
  type Issue,
  mapped,
  reasonGiven,
  StaleVersion,
} from './signin-shared.ts';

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
 * What both procedures start from: the kept list and whether it may be changed. Null when the
 * tenant neither holds the key nor keeps a list: then the procedures do not exist for it.
 */
async function situationOf(
  t: TenantContext,
): Promise<{ row: StoredList | null; editable: boolean } | null> {
  const row = await storedList(t);
  const editable = t.features.includes(FEATURE_SIGNIN_NETWORK);
  return editable || row ? { row, editable } : null;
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
      active: found.row !== null,
      editable: found.editable,
      address: clientAddress({ headers: t.headers }),
    };
  }),

  networkSet: impl.signin.networkSet.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const found = await situationOf(t);
      if (!found) throw errors.NOT_FOUND();
      const emptying = input.cidrs.length === 0;
      // A support session's address says nothing about the admins: it saves no list. It may empty
      // one, for a workspace whose whole list lies behind it has nobody else inside.
      if (t.session.supportStaffId && !emptying) throw errors.FORBIDDEN();
      // Lock-exempt for the empty list only: the stage refuses any other as the request path would.
      const refused = emptying ? null : stageRefusal({ effect: 'change' }, t.runtime.billing.stage);
      if (refused) throw errors[refused]();
      assertFreshAdmin(t);
      // Absent counts as 0: no list yet.
      const version = input.version ?? 0;
      if (version !== (found.row?.version ?? 0)) throw new StaleVersion();

      if (!found.editable && !emptying) {
        throw errors.VALIDATION({ data: { issues: [{ path: 'cidrs', code: 'editing_locked' }] } });
      }
      const why = reasonGiven(t, input.reason);
      if ('issue' in why) throw errors.VALIDATION({ data: { issues: [why.issue] } });
      const wanted = rangesOf(input.cidrs);
      if ('issues' in wanted) throw errors.VALIDATION({ data: { issues: wanted.issues } });
      const next = wanted.cidrs;
      // Nobody locks themselves out.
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
        audit: (result) => ({ old: result.old, new: result.new, ...why }),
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
