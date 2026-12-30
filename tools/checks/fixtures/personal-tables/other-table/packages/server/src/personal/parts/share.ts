import { ownRows, type PersonalUser, type TenantWriteTx } from '@erp/db';

export async function forgetShares(tx: TenantWriteTx, who: PersonalUser) {
  const own = ownRows('personal_users', who);
  return tx.query(`delete from tenant.personal_page_shares where ${own.text}`, [...own.params]);
}
