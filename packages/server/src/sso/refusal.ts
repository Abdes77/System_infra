// Why a single sign-on is refused (docs/design/part-12.md 2.17 to 2.20, step T12ES07a). Every way in
// (OpenID Connect, SAML) throws the one class; the route shows the code only.

/**
 * - `sso_domain_not_verified`: the address is not of a verified domain of the tenant.
 * - `sso_claims_invalid`: no usable subject, or an address that is not one plain address.
 * - `sso_code_limit`: the address had its codes for this hour.
 * - `sso_code_invalid`: a wrong, expired, used or used-up link code.
 * - `sso_connection_changed`: the connection is no longer active, or was changed since the sign-in
 *   began: sign in again.
 * - `sso_not_member`: the person is no member and the connection adds none.
 * - `seat_limit`: the person would be added, but no seat is free.
 */
export type SsoRefusalCode =
  | 'sso_domain_not_verified'
  | 'sso_claims_invalid'
  | 'sso_code_limit'
  | 'sso_code_invalid'
  | 'sso_connection_changed'
  | 'sso_not_member'
  | 'seat_limit';

/** A single sign-on the rules refuse. */
export class SsoRefused extends Error {
  constructor(readonly code: SsoRefusalCode) {
    super(`single sign-on refused: ${code}`);
    this.name = 'SsoRefused';
  }
}
