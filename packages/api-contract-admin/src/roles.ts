// The staff permissions and the two staff roles (docs/ARCHITECTURE.md section 13). Roles are rows
// of `staff.roles`, which staff edit; `pnpm seed:platform` only inserts the roles of `STAFF_ROLES`
// that are missing and never changes a row. The contract names only permissions of
// `STAFF_PERMISSIONS`. No imports: the seed script loads this file on its own.

/** Every permission a staff procedure can name. */
export const STAFF_PERMISSIONS = [
  'tenants.read',
  'tenants.write',
  'tenants.restore',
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
  'design.manage',
  'intake.profiles',
  'jobs.read',
  'jobs.manage',
  'fleet.read',
  'alerts.manage',
  'databases.read',
  'databases.manage',
  'recordTypeMoves.read',
  'recordTypeMoves.manage',
  'experiments.read',
  'experiments.manage',
  'experiments.limits',
  'automations.read',
  'automations.manage',
  'staff.manage',
  'totals.manage',
  'advertising.read',
  'advertising.manage',
  'advertising.money',
  'payments.refunds',
  'sites.read',
  'sites.manage',
  'sites.switch',
  'sites.mainDomain',
] as const;
export type StaffPermission = (typeof STAFF_PERMISSIONS)[number];

/**
 * The roles as first inserted. `owner` holds all of them (`staff.manage`, `tenants.restore`,
 * `totals.manage`, `databases.read`, `databases.manage`, `payments.refunds` and the two of the
 * automations only here); `support` holds the read side and the support sign-in, and sees the background jobs (`jobs.read`) without
 * retrying or discarding them (`jobs.manage`), reads the fleet (`fleet.read`) and acknowledges its
 * alerts and runs the isolation check (`alerts.manage`), sees the moves of large record types
 * (`recordTypeMoves.read`) without acting on them (`recordTypeMoves.manage`), reads the tests with
 * real visitors (`experiments.read`) without moving them or switching them off
 * (`experiments.manage`), and sees advertising, its managers, funds and fees, and lead finding
 * (`advertising.read`) without changing how they run (`advertising.manage`) or their money
 * (`advertising.money`), and sees the tenants' websites and the reports about them (`sites.read`)
 * without stopping or clearing one (`sites.manage`), switching all of them off (`sites.switch`) or
 * giving the main domain (`sites.mainDomain`). A name added here for `support` reaches existing databases through a
 * migration, since the seed never changes a row.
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
    'fleet.read',
    'alerts.manage',
    'recordTypeMoves.read',
    'experiments.read',
    'advertising.read',
    'sites.read',
  ],
} as const satisfies Record<string, readonly StaffPermission[]>;
export type StaffRoleKey = keyof typeof STAFF_ROLES;

/** The permissions the seeded roles hold between them: the vocabulary of the contract. */
export const ROLE_VOCABULARY: ReadonlySet<string> = new Set(Object.values(STAFF_ROLES).flat());

export const isStaffPermission = (value: unknown): value is StaffPermission =>
  typeof value === 'string' && (STAFF_PERMISSIONS as readonly string[]).includes(value);
