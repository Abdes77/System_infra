# Review: Keeper repairs 15, who may hand out what (permissions)

Independent review on Fable, effort high, by a reviewer who did not see the work and was told to break it, in three
rounds: 98ab9704c (against `origin/main` 76bcacd23), its repair 1b57312e6, and the second repair 4b6390f60. The reviewer
changed no source and wrote throw-away probes against the real procedures, deleted afterwards.

This is a short version made by the builder: the repository is public (order 685), so it names number, area, severity
and state only. The reviewer's whole text went to the chain session.

**Changed frozen file:** `docs/contracts/permissions.md` (clauses §2.15 and §2.16 new).

**Verdict of the third round:** no "must" left; one "should" (T1), repaired after it and tested.

**After round three:** the repairs of T1 and T2 were read on 1 January 2027 by the chain session of chain E, which did not
build this work, in the code and with their tests (the map judges a role beside every role the new map gives and every role it
takes away; a member's own id counts only beside a field): both close what the reviewer described. Nothing open of them.

| # | Round | Severity | Area | State |
| --- | --- | --- | --- | --- |
| M1 | 1 | must | permissions, §2.15 | repaired, confirmed in rounds 2 and 3 |
| M2 | 1 | must | permissions, §2.15 | repaired, confirmed in round 2 |
| M3 | 1 | must | the record line of the frozen contract | written after the verdict, as agreed |
| S1 | 1 | should | permissions, end of a membership | decided, written down in §2.15 and docs/DECISIONS.md |
| S2 | 1 | should | permissions, the directory's map | repaired, confirmed in round 2 |
| S3 | 1 | should | who is refused under §2.15 | decided: place first, hand the role out after |
| S4 | 1 | should | the text of a refusal | repaired |
| S5 | 1 | should | cost of a role write | repaired, confirmed by reading in round 2 |
| S6 | 1 | should | the matrix test | repaired, confirmed in round 2 |
| R1 | 2 | must | permissions, invitations | repaired, confirmed in round 3 (raced) |
| R2 | 2 | should | permissions, a refused removal | repaired, confirmed in round 3 (raced) |
| R3 | 2 | should | permissions, §2.15 | repaired, confirmed in round 3 but for T1 |
| R4 | 2 | note | permissions, §2.15 | repaired, confirmed in round 3 but for T2 |
| R6 | 2 | note | the text of a refusal | repaired |
| T1 | 3 | should | permissions, the directory's map | repaired after round 3 |
| T2 | 3 | note | permissions, §2.15 | repaired after round 3 |
| N2, N4, N5, R7, T3 | 1 to 3 | note | tests, harmless refusals, reads | left as they are |
| N1, N3, R8, R9 | 1, 2 | note | permissions, older than this work | given to the chain session |

**Held in all rounds:** everything else that a role id opens (§2.16) and the reasons for what is not judged; whom a move
concerns; the order of the locks, with concurrent writes; made files; ordinary administrators with full rights.
