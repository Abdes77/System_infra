# Independent review: chain F, keeper 54 (permissions: a field that two roles open together)

Done on Fable by an agent that did not see the work, by reading only, before anything was pushed. This record is
written by the builder from the reviewer's reports. Nothing here says how an open fault is used (order 685).

Changed frozen files, read against the code: `docs/contracts/permissions.md` (clause §2.17, new) and
`docs/contracts/configuration.md` (clause §7.14, the issue `field_opened`).

Round one: **do not ship** (ten points). What became of them:

| No | Area | Severity | State |
| --- | --- | --- | --- |
| 1 | publish did not ask when a role hides only by the tags of a type's rule | high | repaired, test red before |
| 2 | a rule with a link counted as held when written the same | medium | repaired: held only without a condition; `user.id` written down |
| 3 | a field that comes back counted as shown before | medium | repaired |
| 4 | refused where the field stays unread | medium | repaired |
| 5 | a rewritten rule of the role that hides counts as another one | low | kept, written down in §2.17 |
| 6 | a field calculated from a hidden one was named | low | repaired (`applied`) |
| 7 | the actor's policy was built for every set | low | repaired, built once; measured |
| 8 | a refusal says that somebody has both roles | low | kept, written down in §2.17 |
| 9 | tests of one side and two roles only | low | repaired: three roles, reading and writing, both directions |
| 10 | texts against the code | low | repaired |
