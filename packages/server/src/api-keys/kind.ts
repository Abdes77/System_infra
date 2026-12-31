// The credential kind of an API key (`erpk1_`). Importing this file defines it.
import { getTenantDb } from '@erp/db';
import { type ApiCredentialKind, defineApiCredentialKind } from './credentials.ts';
import { API_KEY_PREFIX, parseApiKey, secretMatches } from './format.ts';
import { readApiKey } from './store.ts';

/** The hash a secret is compared with when there is no row: of the right length, of no known text. */
const NO_ROW_HASH = '0'.repeat(64);

export const apiKeyKind: ApiCredentialKind = {
  prefix: API_KEY_PREFIX,

  tenantOf(text) {
    return parseApiKey(text)?.tenantId ?? null;
  },

  async verify(text, tenantId, now = new Date()) {
    const key = parseApiKey(text);
    // Refused from the text alone, so this tells a caller nothing the text does not say.
    if (key === null || key.tenantId !== tenantId) return null;
    const row = await readApiKey(getTenantDb(tenantId), key.keyId);
    // Always compared, and before anything else of the row is looked at: neither the answer nor
    // the work says whether the id, the secret, the status or the expiry failed.
    const matches = secretMatches(key.secret, row?.secretHash ?? NO_ROW_HASH);
    if (row === null || !matches) return null;
    if (row.status !== 'active') return null;
    if (row.expiresAt !== null && !(row.expiresAt.getTime() > now.getTime())) return null;
    return {
      kind: 'api_key',
      id: row.id,
      name: row.name,
      roleId: row.roleId,
      expiresAt: row.expiresAt?.toISOString() ?? null,
      rate: { kind: 'key', id: row.id },
      meter: 'api_key_calls',
      requestIdPrefix: `apikey:${row.id}`,
    };
  },
};

defineApiCredentialKind(apiKeyKind);
