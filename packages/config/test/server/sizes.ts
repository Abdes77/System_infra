// The sizes of the configuration tests that measure KF9. `pnpm verify` runs the small size;
// T04S06's check and the acceptance set KF9_FULL=1. The full size is 5000 objects, the default
// fair-use limit `config.objects` (T04S12).
export const KF9_FULL = process.env.KF9_FULL === '1';
export const KF9_OBJECTS = KF9_FULL ? 5000 : 300;
export const KF9_ROLES = KF9_FULL ? 300 : 30;
