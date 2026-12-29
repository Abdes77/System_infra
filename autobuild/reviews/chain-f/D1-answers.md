# D1: answers to the adversarial reading of the designs of parts 52 and 56

25 December 2026. Findings: `D1-designs-52-56.md`. Each was checked against the texts and the code it cites. "Design" is `docs/design/part-52.md` or `part-56.md`; Q numbers stand in the spec of the track named. Documents only; nothing was built or run.

| Finding | Verdict | Places changed |
| --- | --- | --- |
| 52-M1 stored yes, other terms | True | TSAL2 Q52.239, 221, 242, new 252, S02, S13; TSAL17 Q52.1723, S05; design 4, 4.6, 6.3, 13 (26) |
| 52-S1 asked price lowered first | True. An online order at the published price is not judged: who may change that price decides it for everybody | TSAL2 Q52.211, 212, new 251, S05, S06; design 6.3, 13 (5) |
| 52-S2 reservation without end | True. Sets held until the end of an offer stay as they were: they end with the offer | TSAL8 Q52.812, S06; TSAL2 Q52.217, S09; design 6.2, 13 (27) |
| 52-S3 two sales under the limit | True; changes the decision in Q52.1326. A buyer entered as a new record each time is only shown to the reviewer | TSAL13 Q52.1301, 1303, 1306, 1326, new 1332, S01 to S03, S07; TSAL8 Q52.809 (`lockBuyer`); TSAL2 Q52.221; design 6.9, 13 (27) |
| 52-S4 code can be guessed | True | TSAL11 Q52.1102, 1103, 1124, 1127, new 1140, S05, S11; design 6.8, 13 (8) |
| 52-S5 yes with a typed name | True: a code for a yes, none for a no or a question | TSAL17 Q52.1704, 1705, 1707, 1708, 1715, 1716, 1719, new 1729, 5231, S01, S03, S04, S08; TSAL2 Q52.221, 239; design 4, 4.5, 6.4, 13 (8), 16 (10) |
| 52-S6 tested texts and versions | True | design A44-52-1; TSAL17 Q52.1728; TSAL2, 7, 12, 15, 18 "Out of scope"; TSI1, TAB6 |
| 52-S7 customer changed after the yes | True | TSAL8 Q52.804, 826, S07; TSAL13 Q52.1308, S08; design 4.2, 13 (28) |
| 52-S8 dead links after a restore | True. Listed, new links by a person's button, not by themselves | TSAL11 Q52.1125, 1127, S09; design 4.6 |
| 52-S9 merge and restore | True. Rows go back; what allows is void, what forbids stays with both | TSAL6 Q52.625, new 628, S05, S08; TSAL13 Q52.1301, 1306, 1321, S01; TSAL15 Q52.1501, 1518, 1527, S01; design 4.6 |
| 52-S10 account that does not pay | True; one rule for all parts | TSAL0 new Q52.022 to 024, S03, 5212; TSAL2 new Q52.253, S14; TSAL8 Q52.812; TSAL11 Q52.1134, S09; TSAL17 Q52.1722, S05; TSAL18; one line in the rules of every spec of parts 52 and 56 but TSAL0 and TSHO18; design 52, 5.4 (A50-52-4), 6.11, 9; design 56, 5 |
| 56-M1 restore and online orders | True in part: with an advance booked since, part 53's guard refuses the restore; without payment, waiting or withdrawn it was as described | TSHO5 Q56.501, new 532, S14; design 4.5 |
| 56-M2 closed account keeps deposits | True | TSHO5 new Q56.533, S14; TSHO13 Q56.1306 (`whenClosed`); design 4.5, 5 |
| 56-M3 deal waits for ever for a check | True | TSHO15 Q56.1507, 1512; design 4.8 |
| 56-S1 unpublished facts at a deal | True | TSHO15 Q56.1505, 1508, S11; TSHO7 Q56.715; TSHO18 Q56.1817; design D36, 4.8, screen 16 |
| 56-S2 where the market stands | True | TSHO7 Q56.711; TSHO18 Q56.1817; design D24 |
| 56-S3 tested texts and versions | True | design A44-56-1; TSHO2, 5, 11 "Out of scope" |
| 56-S4 desk seller and a stranger's order | True in part: design 52, 6.1 already gave the link | TSAL8 Q52.812, S06; TSHO5 Q56.506, 524, S18; design 52, 6.2 |
| 56-S5 a member's own words | True. The deal does not wait for a person: it is booked on a new record until one confirms | TSHO15 Q56.1509, 1523, S11; design 4.8, 5 (case 9) |
| 56-S6 leaving a deal by waiting | True | TSHO15 Q56.1501, 1513, new 1524, S04; TSHO18 Q56.1814; design 4.8 |
| 56-S7 won request lost by a restore | True | TSHO16 Q56.1612, S06 |
| 56-N1 hold and deadline | True | design D17, 4.5; TSHO5 Q56.508 |
| 56-N2 seller deleted | True | TSHO15 Q56.1508, S09; TSHO7 Q56.724 |
| 56-N3 places outside and a closed account | True: closed first, before the account is silent | TSHO13 Q56.1306, S04; design 5 |
| Deploy line of TSAL8 | True: 5210 was missing | TSAL8 Deploy, Owns, head; 5212 went to TSAL0; design 4.7 |
| `marginAllowed`, `openAgreedCase` (parts 53, 49) | Taken over: asked with the buyer, else shown as "for a private buyer in this country"; `origin_differs` | TSAL2 Q52.210; TSHO15 Q56.1507, 1510; design 52, 5.4, 6.3; design 56, 12 |

| Said by the reviewer of parts 49 and 53 | Taken over: lower of price and line, command id of an advance, `account` at every job, owners of the combined-invoice pair | design 52, 5.4 (A50-52-4, A53-52-1, A53-52-3), 6.11; design 56, 5; TSAL0 Q52.022; TSAL10 Q52.1006, S05; TWRK2S09b |
| Said by chain C's reader: the limit per seller | True: the gate looked at one amount at a time. Two requests of one private person cannot be added up, because the platform does not know they are the same | TSHO7 Q56.714; TSHO15 Q56.1511, S02; design 56, D34 |

Steps: part 52 stays at 242, part 56 has 232 (TSHO5 22). New migrations in use: 5212 (TSAL0), 5231 (TSAL17).
