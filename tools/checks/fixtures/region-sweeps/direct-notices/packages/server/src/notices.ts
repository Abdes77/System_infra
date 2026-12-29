import { platformApi } from '@erp/db';

export const claim = () => platformApi().billing_notices_claim(200);
export const claimHere = () => platformApi().billing_notices_claim_region('eu', 200);
