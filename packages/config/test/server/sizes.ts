// The sizes of the configuration tests that measure KF9. `pnpm verify` runs the small size;
// T04S06's check and the acceptance set KF9_FULL=1. T04S12 raises the full number of objects to
// 5000 when the fixed limit of 2000 goes.
export const KF9_FULL = process.env.KF9_FULL === '1';
export const KF9_OBJECTS = KF9_FULL ? 2000 : 300;
export const KF9_ROLES = KF9_FULL ? 300 : 30;
