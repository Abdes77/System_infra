// The OIDC client secret of a company sign-on connection (docs/design/part-12.md 3.2, Q12.51):
// sealed with the part-8 secret box for its tenant and its connection row, stored as the box in
// `tenant.sso_connections.oidc_client_secret`. No second sealing code: this file only names the
// one secret and maps the box's "no keys" error. No secret, key or box content reaches a message
// or a log line.
import type { ValidationIssue } from '@erp/db';
import {
  openSecrets,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
  secretsKeysProblem,
} from '../connectors/secret-box.ts';

/** The one name the client secret has inside its box. */
const CLIENT_SECRET = 'clientSecret';

/** Seals the client secret for one tenant and one connection; throws without usable master keys. */
export function sealClientSecret(
  tenantId: string,
  connectionId: string,
  secret: string,
): SecretBox {
  return sealSecrets(tenantId, connectionId, { [CLIENT_SECRET]: secret });
}

/** Opens a box sealed for this tenant and connection; any other box throws the box's own error. */
export function openClientSecret(tenantId: string, connectionId: string, box: SecretBox): string {
  const value = openSecrets(tenantId, connectionId, box)[CLIENT_SECRET];
  // A box that opens but holds no client secret is as unusable as one that does not open.
  if (typeof value !== 'string')
    throw new SecretsUnavailableError('the secret box cannot be opened');
  return value;
}

/**
 * The validation issue for a seal that failed because the master keys are missing or malformed
 * (the save answers VALIDATION with it and stores nothing); null for any other error.
 */
export function secretKeyIssue(error: unknown): ValidationIssue | null {
  return error instanceof SecretsUnavailableError
    ? { path: 'oidc.clientSecret', code: 'secret_key_missing' }
    : null;
}

/**
 * The start-up warning of Q12.51: one line when TENANT_SECRETS_KEYS is missing or malformed, since
 * company sign-on then cannot store OIDC client secrets. It never stops the start (other features
 * work) and never prints a key: the problem text names the variable and the entry only.
 */
export function warnSsoSecretsConfig(): void {
  const problem = secretsKeysProblem();
  if (problem === null) return;
  console.warn(
    `TENANT_SECRETS_KEYS is missing or malformed (${problem}): single sign-on cannot store OIDC client secrets until it is set`,
  );
}
