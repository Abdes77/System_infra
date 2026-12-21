// The rule for a limit key, shared by the limits of a plan (`plans.setLimit`) and of a tenant
// (`overrides.setLimit`).

/**
 * A limit key: segments separated by dots, each starting with a lower-case letter and holding
 * letters, digits and `_`, at most 64 characters in all. Capital letters inside a segment are part
 * of the fair-use and workflow keys (`roles.perUser`, `config.rolesPerItem`, `org.unitsPerUser`,
 * `email.perDay`, `workflows.runsPerMonth`).
 */
export const LIMIT_KEY = /^(?=.{1,64}$)[a-z][A-Za-z0-9_]*(?:\.[a-z][A-Za-z0-9_]*)*$/;
