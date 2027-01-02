# Review: keeper's repair 69 (a deleted workspace's name)

An independent reading agent that had not seen the work read the change for isolation and correctness; it ran no tests.

Changed frozen file: `docs/contracts/tenancy.md` (§3, `signup_create` and `provision_tenant`).

| Area | Severity | State |
| --- | --- | --- |
| A signup that waited for the name since before the deletion would get it once staff give it free | medium to low | repaired: the runbook looks for it and settles it first |
| Another branch replaces `provision_tenant` from an older body | medium, outside this change | told to the chains: its body is to be joined with that of 6011 |
| A name without a certificate is free (deleted before 1130, or after a restore of the platform database) | low | said in the runbook and the threat model |
| Somebody who pays for a name that was taken meanwhile meets the refusal after the payment | low, as before for living workspaces | the alert `billing_unprovisioned` and the refund by staff |
| The local seed is refused when its company was deleted through the staff application | low, local only | as intended; give the name free |
| Bodies, grants, other ways to a name, races, the answer, a restored company, a rolling release, the index | none | |

After the reading: the suite `not-compared.test.ts` found that functions of the client's role now read `platform.deletion_certificates`. The isolation fingerprint compares that table from now on, and the role still has no privilege on it.

Verdict: ship.
