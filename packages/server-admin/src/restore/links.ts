// The public links of the portal end with a restore (finding T20D-F5; docs/contracts/permissions.md
// §5.9). `tenant.portal_links` is never rewound (`keep`), so a revoked link stays revoked. But what a
// link is judged by goes back with the rows: its creator's roles, the portal role, the page, the
// record and the portal's switch. So a link that is suspended now could open again, also when its
// creator is no member any more, which only the sign-in store knows. The built-in step
// `portal.links.revoke` of the swap ends every link that is neither revoked nor expired, whoever made
// it. It does not ask whether the feature `portal.links` is on: a link made before it was switched off
// would open once it is on again. Without such a link it costs one statement by the key and writes
// nothing.
import { type Actor, type Row, type TenantWriteTx, writeAuditEntry } from '@erp/db';

type Query = (text: string, params?: readonly unknown[]) => Promise<Row[]>;

export const LINKS_REVOKE = 'portal.links.revoke';

/** The links of the tenant `$1` that are neither revoked nor expired. */
const OPEN_LINKS = 'tenant_id = $1::uuid and revoked_at is null and expires_at > now()';

/** How many links a restore would end now; only reads. */
export async function openLinks(q: Query, tenantId: string): Promise<number> {
  const [row] = await q(`select count(*)::int as n from tenant.portal_links where ${OPEN_LINKS}`, [
    tenantId,
  ]);
  return Number(row?.n ?? 0);
}

/**
 * Ends them and answers how many. Every statement names the tenant itself, whatever policy binds the
 * role. A link another transaction committed while this one waited for its lock is younger than
 * `now()`, the time this transaction began: no link ends before it was made.
 */
export async function revokeOpenLinks(
  tx: Pick<TenantWriteTx, 'query' | 'tenantId'>,
): Promise<number> {
  const ended = await tx.query(
    `update tenant.portal_links set revoked_at = greatest(now(), created_at)
      where ${OPEN_LINKS} returning 1 as one`,
    [tx.tenantId],
  );
  return ended.length;
}

/**
 * The step of the swap. The swap holds the tenant's records lock, so a link under way was either
 * committed before and ends here, or is judged by the restored roles after the swap. One audit row
 * tells of it, with the number alone, as for a creator who is removed (`revokeLinksOf` of
 * `@erp/server`); the ended rows carry the time of the swap.
 */
export async function endLinks(
  tx: TenantWriteTx,
  actor: Actor,
  object: { kind: string; id: string },
): Promise<number> {
  const links = await revokeOpenLinks(tx);
  if (links > 0) {
    await writeAuditEntry(tx, {
      actor,
      action: 'portal.link.revoke',
      object,
      detail: { runId: object.id, links },
    });
  }
  return links;
}
