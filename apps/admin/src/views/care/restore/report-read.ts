// What the report of a restore run says, read by the page (QU19.7, QU19.8). The contract hands the
// report on as it is, so every part is looked at before it is believed; a part that is not there is
// null, never zero. The two rules by which the server asks at the start are here as well, each named
// with its place in `packages/server-admin/src/restore`. Pure.

export type Part = Readonly<Record<string, unknown>>;

export const objectOf = (value: unknown): Part | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Part) : null;
export const numberOf = (value: unknown): number | null =>
  typeof value === 'number' ? value : null;
export const listOf = (value: unknown): string[] | null =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null;
/** The numbers of an object by its keys, in the order of the keys. */
export const countsOf = (value: unknown): [string, number][] | null => {
  const of = objectOf(value);
  if (of === null) return null;
  return Object.keys(of)
    .sort()
    .flatMap((key) => (typeof of[key] === 'number' ? [[key, of[key]] as [string, number]] : []));
};

// ---- what was deleted since the moment (deleted.ts) ----

/** Things of one kind that were deleted since and would come back; `total` null: not known. */
export interface Taken {
  total: number | null;
  /** Of a long list the first ones only. */
  ids: string[];
}

export interface Deleted {
  records: Taken & { byType: [string, number][] };
  comments: Taken;
  /** Files taken off a record that is still there. */
  files: Taken;
}

const taken = (value: unknown): Taken => {
  const of = objectOf(value);
  return { total: numberOf(of?.total), ids: listOf(of?.ids) ?? [] };
};

/** The report's part `deleted`; null in a report from before the server counted it. */
export function deletedOf(report: unknown): Deleted | null {
  const deleted = objectOf(objectOf(report)?.deleted);
  if (deleted === null) return null;
  return {
    records: { ...taken(deleted), byType: countsOf(deleted.byType) ?? [] },
    comments: taken(deleted.comments),
    files: taken(deleted.files),
  };
}

/**
 * Whether the start has to say what happens to deleted records and comments (`deletedChoice`): when
 * one would come back. Where the preview does not know, it is asked as well.
 */
export const asksDeleted = ({ records, comments }: Deleted): boolean =>
  records.total !== 0 || comments.total !== 0;

/** Whether files come back, which nothing keeps off their record (`deletedChoice`). */
export const asksFiles = ({ files }: Deleted): boolean => files.total !== 0;

// ---- whose access changes (review.ts) ----

/**
 * What of the report the start has to confirm with `confirmAccessChanges`: the server's own rule
 * (`accessToReview`), also for a preview from before the server wrote `review`.
 */
export function accessToReview(report: unknown): string[] {
  const access = objectOf(objectOf(report)?.access) ?? {};
  const review = listOf(access.review);
  if (review !== null) return review;
  return [...(listOf(access.tenantRolesChanged) ?? []), ...changedRoles(access).map((r) => r.id)];
}

export interface ChangedRole {
  id: string;
  /** What is bound to the role and gets its rights with it. */
  apiKeys: number | null;
  portalUsers: number | null;
  webhookEndpoints: number | null;
}

export const changedRoles = (access: Part): ChangedRole[] =>
  (Array.isArray(access.roleDefinitionsChanged) ? access.roleDefinitionsChanged : []).flatMap(
    (entry: unknown) => {
      const of = objectOf(entry);
      if (typeof of?.roleId !== 'string') return [];
      return [
        {
          id: of.roleId,
          apiKeys: numberOf(of.apiKeys),
          portalUsers: numberOf(of.portalUsers),
          webhookEndpoints: numberOf(of.webhookEndpoints),
        },
      ];
    },
  );

export const changedConfig = (access: Part): { kind: string; id: string }[] =>
  (Array.isArray(access.configAccessChanged) ? access.configAccessChanged : []).flatMap(
    (entry: unknown) => {
      const of = objectOf(entry);
      return typeof of?.kind === 'string' && typeof of.id === 'string'
        ? [{ kind: of.kind, id: of.id }]
        : [];
    },
  );

/** One person who gets something back when the start says so (`access.giveBack`). */
export type GiveBack =
  | { kind: 'member'; userId: string; role: string }
  | { kind: 'raise'; userId: string; from: string; to: string };

/** `member:<user>:<role>` and `raise:<user>:<role now>:<role then>`; null: the preview has no list. */
export function giveBackOf(access: Part): GiveBack[] | null {
  const list = listOf(access.giveBack);
  if (list === null) return null;
  return list.flatMap((entry): GiveBack[] => {
    const [kind, userId, first, second] = entry.split(':');
    if (kind === 'member' && userId && first) return [{ kind, userId, role: first }];
    if (kind === 'raise' && userId && first && second) {
      return [{ kind, userId, from: first, to: second }];
    }
    return [];
  });
}

/** The lists that together say whose access a restore changes. */
const WHOSE = [
  'membersRemoved',
  'membersNotRestored',
  'rolesLowered',
  'rolesKeptLive',
  'invitationsRemoved',
  'tenantRolesChanged',
  'roleDefinitionsChanged',
  'orgUnitsChanged',
  'configAccessChanged',
] as const;

/** `nobody` only when the server says so of everything; `part` when it left something out. */
export function accessSaid(report: unknown): 'nobody' | 'all' | 'part' {
  const of = objectOf(report);
  const access = objectOf(of?.access);
  const links = numberOf(objectOf(of?.links)?.revoked);
  if (access === null || links === null || WHOSE.some((key) => !Array.isArray(access[key]))) {
    return 'part';
  }
  const empty = WHOSE.every((key) => (access[key] as unknown[]).length === 0);
  return empty && links === 0 && accessToReview(report).length === 0 ? 'nobody' : 'all';
}

/** What `notConfirmed` names that is no object of the configuration. */
const NO_CONFIG = new Set(['user', 'member', 'raise', 'record', 'file', 'unit']);

/** The ids of the configuration objects that a report names, each once: what its names are read for. */
export function configIdsOf(report: unknown): string[] {
  const of = objectOf(report);
  const access = objectOf(of?.access) ?? {};
  const types = [of?.records, of?.changedRecords, objectOf(of?.deleted)?.byType].flatMap((part) =>
    Object.keys(objectOf(part) ?? {}),
  );
  const since = (listOf(of?.notConfirmed) ?? []).flatMap((entry) => {
    const [kind, id] = entry.split(':');
    return kind && id && !NO_CONFIG.has(kind) ? [id] : [];
  });
  const objects = [...changedRoles(access), ...changedConfig(access)].map(({ id }) => id);
  return [...new Set([...types, ...objects, ...since])].sort();
}
