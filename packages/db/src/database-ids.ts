// In which database each tenant is, as `tenant_runtime` last said it: kept for a short time, by the
// platform database that was asked. Every answer of `tenant_runtime` is noted here, whoever asked
// (platform-api.ts), so a process that has just read a tenant's state does not ask the same question
// again to open its database (tenant-db.ts). A tenant that moved meanwhile is refused by the database
// itself (`hosting.enter`), and then asked for anew. Internal to this package.

const KEPT_MS = 60_000;

/** `askedAt`: when the question was sent, so an answer is never taken for newer than it is. */
const known = new Map<string, { databaseId: string; askedAt: number }>();

const keyOf = (platformUrl: string, tenantId: string): string => `${platformUrl}|${tenantId}`;

/** The database of a tenant, when it was asked for in the last 60 s. */
export function knownDatabaseId(platformUrl: string, tenantId: string): string | undefined {
  const found = known.get(keyOf(platformUrl, tenantId));
  return found && Date.now() - found.askedAt < KEPT_MS ? found.databaseId : undefined;
}

/** Notes an answer; one that was asked for before the noted one does not replace it. */
export function noteDatabaseId(
  platformUrl: string,
  tenantId: string,
  databaseId: string,
  askedAt: number,
): void {
  const key = keyOf(platformUrl, tenantId);
  const found = known.get(key);
  if (!found || found.askedAt <= askedAt) known.set(key, { databaseId, askedAt });
}

/** Drops the noted database of a tenant while it still is `databaseId` (a refusal). */
export function forgetDatabaseId(platformUrl: string, tenantId: string, databaseId: string): void {
  const key = keyOf(platformUrl, tenantId);
  if (known.get(key)?.databaseId === databaseId) known.delete(key);
}
