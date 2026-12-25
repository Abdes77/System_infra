// The feature gate of the verified domains (docs/design/part-12.md 2.17; T12ES05): the domains
// serve both company sign-on (`signin.sso`) and SCIM (`signin.scim`). A procedure's
// `meta.feature` names one key and the request path checks that one only, so these procedures
// name `core` and each handler asks this helper first.

/** Company sign-on (the key of `packages/config/src/features.ts`). */
export const FEATURE_SSO = 'signin.sso';
/** SCIM provisioning (the key of `packages/config/src/features.ts`). */
export const FEATURE_SCIM = 'signin.scim';

/** The keys that open the verified domains. */
export const DOMAIN_FEATURES: readonly string[] = [FEATURE_SSO, FEATURE_SCIM];

/** True when the tenant holds at least one of `keys`. */
export const holdsAnyFeature = (
  features: readonly string[],
  keys: readonly string[] = DOMAIN_FEATURES,
): boolean => keys.some((key) => features.includes(key));

/** Thrown by `requireAnyFeature`; the handler answers it as `NOT_FOUND`. */
export class FeatureOff extends Error {
  constructor() {
    super('the tenant holds none of the features of this procedure');
    this.name = 'FeatureOff';
  }
}

/**
 * Throws `FeatureOff` unless the tenant's `t.features` hold one of `keys`: the handler answers
 * `NOT_FOUND`, so a tenant without them cannot tell that the procedure exists.
 */
export function requireAnyFeature(
  t: { features: readonly string[] },
  keys: readonly string[],
): void {
  if (!holdsAnyFeature(t.features, keys)) throw new FeatureOff();
}
