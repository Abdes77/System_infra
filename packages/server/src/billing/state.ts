// What the billing state of a tenant does to the features and limits: the code lives in
// ../middleware/allowance.ts (tenant mail, which the portal bundle loads, reads it too, and the
// portal loads nothing of `billing/`); this file keeps the names of `billing/`.
export {
  allowanceIn,
  applyReadOnly,
  applyTrial,
  type FeaturesAndLimits,
  LOCK_EXEMPT_FEATURES,
  lockExemptFeaturesOf,
  tenantAllowance,
} from '../middleware/allowance.ts';
