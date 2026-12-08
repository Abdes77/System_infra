// The staff permissions and the two staff roles (docs/ARCHITECTURE.md section 13). `pnpm
// seed:platform` writes `STAFF_ROLES` into `staff.roles`; the contract names only permissions of
// `STAFF_PERMISSIONS`. No imports: the seed script loads this file on its own.

/** Every permission a staff procedure can name. */
export const STAFF_PERMISSIONS = [
  'tenants.read',
  'tenants.write',
  'templates.read',
  'templates.write',
  'upgrades.run',
  'config.edit',
  'plans.write',
  'billing.override',
  'support.signin',
  'audit.read',
  'usage.read',
  'credits.read',
  'credits.manage',
  'jobs.read',
  'jobs.manage',
] as const;
export type StaffPermission = (typeof STAFF_PERMISSIONS)[number];

/**
 * `owner` holds all of them; `support` holds the read side and the support sign-in, and sees the
 * background jobs (`jobs.read`) without retrying or discarding them (`jobs.manage`).
 */
export const STAFF_ROLES = {
  owner: [...STAFF_PERMISSIONS],
  support: [
    'tenants.read',
    'templates.read',
    'support.signin',
    'audit.read',
    'usage.read',
    'billing.override',
    'credits.read',
    'jobs.read',
  ],
} as const satisfies Record<string, readonly StaffPermission[]>;
export type StaffRoleKey = keyof typeof STAFF_ROLES;

/** The permissions the seeded roles hold between them: the vocabulary of the contract. */
export const ROLE_VOCABULARY: ReadonlySet<string> = new Set(Object.values(STAFF_ROLES).flat());

export const isStaffPermission = (value: unknown): value is StaffPermission =>
  typeof value === 'string' && (STAFF_PERMISSIONS as readonly string[]).includes(value);
