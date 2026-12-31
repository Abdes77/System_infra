// The state of the drawer that invites or changes a person of the portal (`PersonDrawer.tsx`): what
// stands in its fields, what a save sends and what a newer version leaves of what was typed.
import type { PortalUserRow } from './queries';

export type PersonValues = {
  email: string;
  name: string;
  /** '' when the person stands for no record. */
  typeId: string;
  /** Null while no record of the type is chosen. */
  recordId: string | null;
  roleIds: string[];
};

export type PersonField = 'email' | 'name' | 'record' | 'roleIds';

export const valuesOf = (user: PortalUserRow | null): PersonValues => ({
  email: user?.email ?? '',
  name: user?.name ?? '',
  typeId: user?.record?.typeId ?? '',
  recordId: user?.record?.id ?? null,
  roleIds: user?.roleIds ?? [],
});

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** The server trims and lower cases an address, and trims a name. */
const SAME: Record<PersonField, (a: PersonValues, b: PersonValues) => boolean> = {
  email: (a, b) => a.email.trim().toLowerCase() === b.email.trim().toLowerCase(),
  name: (a, b) => a.name.trim() === b.name.trim(),
  record: (a, b) => a.typeId === b.typeId && a.recordId === b.recordId,
  roleIds: (a, b) => sameSet(a.roleIds, b.roleIds),
};
const FIELDS = Object.keys(SAME) as PersonField[];

/** The fields in which `a` and `b` differ. */
export const differing = (a: PersonValues, b: PersonValues): PersonField[] =>
  FIELDS.filter((field) => !SAME[field](a, b));

/**
 * `stored`, with every field of `typed` that was changed since `was`. Of the roles only those that were
 * ticked or unticked since: the others are as they are stored.
 */
export function rebase(typed: PersonValues, was: PersonValues, stored: PersonValues): PersonValues {
  const next = { ...stored };
  for (const field of differing(typed, was)) {
    if (field === 'record') {
      next.typeId = typed.typeId;
      next.recordId = typed.recordId;
    } else if (field === 'roleIds') {
      const ticked = typed.roleIds.filter((id) => !was.roleIds.includes(id));
      const unticked = was.roleIds.filter((id) => !typed.roleIds.includes(id));
      next.roleIds = [...new Set([...stored.roleIds, ...ticked])].filter(
        (id) => !unticked.includes(id),
      );
    } else next[field] = typed[field];
  }
  return next;
}

/**
 * Whether `stored` holds already every field that `typed` changed since `was`, but for the roles that
 * are gone. Changed roles count as a whole: a set that is not the one on screen is not what was saved.
 */
export function storedAlready(
  typed: PersonValues,
  was: PersonValues,
  stored: PersonValues,
  goneRoles: (id: string) => boolean,
): boolean {
  const live = (values: PersonValues) => ({
    ...values,
    roleIds: values.roleIds.filter((id) => !goneRoles(id)),
  });
  const other = differing(live(typed), live(stored));
  return differing(typed, was).every((field) => !other.includes(field));
}

/** A type is chosen and no record of it: the two go together or not at all. */
export const recordMissing = (values: PersonValues): boolean =>
  values.typeId !== '' && values.recordId === null;

const recordOf = ({ typeId, recordId }: PersonValues) =>
  typeId === '' || recordId === null ? null : { typeId, id: recordId };

export function inviteInput(values: PersonValues) {
  const record = recordOf(values);
  return {
    email: values.email,
    name: values.name,
    ...(record ? { record } : {}),
    ...(values.roleIds.length > 0 ? { roleIds: values.roleIds } : {}),
  };
}

/**
 * Only what differs from the stored person. Changed roles are sent without the ids of
 * `goneRoles`, which the server would refuse and which give nothing.
 */
export function changeOf(
  values: PersonValues,
  stored: PersonValues,
  goneRoles: (id: string) => boolean,
) {
  const changed = differing(values, stored);
  return {
    ...(changed.includes('email') ? { email: values.email } : {}),
    ...(changed.includes('name') ? { name: values.name } : {}),
    ...(changed.includes('record') ? { record: recordOf(values) } : {}),
    ...(changed.includes('roleIds')
      ? { roleIds: values.roleIds.filter((id) => !goneRoles(id)) }
      : {}),
  };
}
