/**
 * An input `recordTypeMoves.settingsSet` refuses (`quietFrom` ends at 23), for the tests that call
 * every procedure of the staff contract on the shared `erp_test`: the input they generate is valid
 * and, as owner, would switch `auto_switch` on in the one settings row of the platform, which the
 * test of the tables (`packages/db/test/platform/record-type-moves.test.ts`) expects at its
 * defaults.
 */
export const REFUSED_SETTINGS = {
  autoSwitch: true,
  quietFrom: 24,
  quietTo: 5,
  maxTablesPerDatabase: 200,
};
