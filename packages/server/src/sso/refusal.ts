// Why a single sign-on is refused (docs/design/part-12.md 2.17 to 2.20, step T12ES07a). Every way in
// (OpenID Connect, SAML) throws the one class; the route shows the code only.

/**
 * - `sso_domain_not_verified`: the address is not of a verified domain of the tenant.
 * - `sso_account_not_company`: a Google account that is not of an organisation with a verified
 *   domain of the tenant (`hd`); for a known person too.
 * - `sso_email_unproven`: the provider says that the address is not confirmed; or it says nothing of
 *   it, its issuer is not known to be the company's own, and nobody has the address yet.
 * - `sso_claims_invalid`: no usable subject, or an address that is not one plain address.
 * - `sso_code_limit`: the address had its codes for this hour.
 * - `sso_code_invalid`: a wrong, expired, used or used-up link code.
 * - `sso_connection_changed`: the connection is no longer active, or was changed since the sign-in
 *   began: sign in again.
 * - `sso_not_member`: the person is no member and the connection adds none.
 * - `sso_state_invalid`: the answer of the identity provider does not belong to a sign-in this
 *   browser began on this host in the last ten minutes.
 * - `sso_provider_unavailable`: the identity provider's settings could not be read.
 * - `sso_response_invalid`: the identity provider refused, or its answer fails a check.
 * - `saml_unsolicited`: the answer names no request this browser made here in the last ten minutes
 *   (a sign-in begun at the identity provider's own page).
 * - `saml_encrypted`: the assertion is encrypted: turn assertion encryption off at the provider.
 * - `saml_weak_signature`: the answer is signed or digested with SHA-1: choose SHA-256 at the provider.
 * - `saml_replayed`: the assertion signed someone in before.
 * - `seat_limit`: the person would be added, but no seat is free.
 */
export type SsoRefusalCode =
  | 'sso_domain_not_verified'
  | 'sso_account_not_company'
  | 'sso_email_unproven'
  | 'sso_claims_invalid'
  | 'sso_code_limit'
  | 'sso_code_invalid'
  | 'sso_connection_changed'
  | 'sso_not_member'
  | 'sso_state_invalid'
  | 'sso_provider_unavailable'
  | 'sso_response_invalid'
  | 'saml_unsolicited'
  | 'saml_encrypted'
  | 'saml_weak_signature'
  | 'saml_replayed'
  | 'seat_limit';

/** A single sign-on the rules refuse; `cause` says which check failed, for the log. */
export class SsoRefused extends Error {
  constructor(
    readonly code: SsoRefusalCode,
    options?: ErrorOptions,
  ) {
    super(`single sign-on refused: ${code}`, options);
    this.name = 'SsoRefused';
  }
}
