import type { TenantReadTx } from './contract.ts';

export const UNEXPORTED_PERSONAL_TABLES: readonly string[] = ['personal_users'];

export const whoHasALayer = (tx: TenantReadTx) =>
  tx.query('select user_id from tenant.personal_users where tenant_id = $1::uuid', [tx.tenantId]);
