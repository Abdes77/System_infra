// What the server's own figures say of a tenant's test (design part 43, 7.4). Whoever decides by a
// verdict reads it here, in the change of his move; no caller hands over his own.
import type { TenantDb } from '@erp/db';
import { verdictSource } from './apply-fns.ts';

// Track TAB2 (its report of a tenant's test) is connected in this line, asked over the `db` it is
// given; until then there are no figures, and nothing is decided by them.
const source = verdictSource<TenantDb>(async () => null);

/** The newest whole verdict of an open test, read now over `db`; null: there is none. */
export const tenantVerdictOfTest = source.of;

/** Test seam: `next` answers instead, in the process of a software test only. Answers the undo. */
export const setTenantVerdictsForTests = source.replace;
