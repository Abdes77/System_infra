import { ownRows, type PersonalUser, type TenantReadTx } from '@erp/db';

export async function load(tx: TenantReadTx, who: PersonalUser) {
  const own = ownRows('personal_users', who);
  return tx.query(`select 1 from tenant.personal_users`, [...own.params]);
}
