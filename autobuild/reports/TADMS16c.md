STATUS: DONE

TADMS16c "The proof of a Page: the rules", built in lane 7, left uncommitted. One Done-when property holds only with three named exceptions (first entry under Deviations).

Done when (all in `packages/server/test/advertising/managed/page-proof-rules.test.ts`; `tadm-checks.mjs tests` on it: 62 passed, `tadm-checks tests: ok`):
- Borders, one minute before and after: 48 hours (chain and judging alone), 180 days, 60 minutes (second list; how late an answer may be), 30 and 14 days. Groups "proved", "the chain", "each proof is judged alone", "a lead is judged by its own time" and the two "what is to be done" groups.
- The eight cases of "Who connects it", as columns over time with what becomes of the leads of the named days: `a lead is judged by its own time: who connects it`.
- Attacks: a Page sold and back between two proofs in six ways; staff in the middle of a chain; a proof from before a change; an answer that arrives late; a clock that goes back. No attack case of `attacks/*.json` carries TADMS16c.
- Properties, seeded (1234, 2000 runs): `signedFrom` never before the last gap, `until` never later than the last proof; the order of two answers does not change `proofOf`, but for the exceptions below.
- `slow staff lose nobody's Page`: days 0, 14, 30, 44, 90, 400 give `page_check`, never `lost`; a list that breaks off after 61 minutes is not the second list.
- Plan commands: `needs tadh` ok; `apart` ok (46 files); `contract` ok; `tests` ok; `phases.sh`: typecheck, lint, check exit 0; `scope TADMS16c` ok.

Rule 14: nothing searched: these are this product's own rules. Used `millis`, `instant`, `HOUR_MS`, `DAY_MS` of `look-times.ts`, the type `RequestRow` and `noIdentity` of `request.ts`, and `fast-check`.

Deviations:
1. "The order in which two answers arrive does not change `proofOf`" cannot hold fully with these columns. The property test excludes three cases, each needs two answers that overlap. (a) A run without the Page stands, then a proof and a later list without it, arriving reversed: `identity_missing_at` keeps the first of the run (case M3-10 requires that), so the later list leaves no instant and the reversed order PROVES MORE than the right one (null). (b) Staff vouched after the last sign-in proof, and vouch again while a list asked between the two answers is under way: one column, so reversed has an earlier `signedFrom` (MORE). (c) Two lists with the Page lying on both sides of 48 hours after the last proof: reversed has a later `signedFrom` (fewer, never more). (a) and (b) have named tests under `what the columns cannot hold`. TADMS16b must therefore never have two lists of one request in flight (the lease) and must write each answer on the locked row; the reviewer should judge whether that is enough.
2. "One that is older than what stands changes nothing" holds for the proof that stands (`identity_signed_at`, `identity_staff_at`). An answer at most 1 hour older (a new constant, not in the spec) that only arrived late may move `identity_signed_from` and `identity_proved_from` back; without that the order property fails at the very first two lists. An older list without the Page inside the chain cuts it, and an older answer of staff inside the chain cuts it too (strict).
3. `page_choose` carries no instant: the caller looks again within the hour. It is answered only while nothing proves the Page and no list is due.
4. The test files are about 640 lines and the step about 900, over the aim of 770; no clean cut.

Also changed: none

Provides: `packages/server/src/advertising/managed/page-proof-rules.ts`: `interface PageProof { from: string; signedFrom: string | null; until: string }`, `type ProofColumns`, `afterSignIn(columns, askedAt): Partial<ProofColumns>`, `afterStaff(columns, answeredAt): Partial<ProofColumns>`, `afterListWithout(columns, askedAt): Partial<ProofColumns>`, `afterChange(columns, changedAt): Partial<ProofColumns>`, `proofOf(columns, now): PageProof | null`, `interface ProofFacts { canSignIn; lastTriedAt; pageCheckSince; lastCompleteWithoutAt; refusedAt }`, `type NextProof = { do: 'ask' | 'page_check' | 'page_choose' | 'lost' } | { do: 'wait'; until: string }`, `nextProof(columns, facts: ProofFacts, now): NextProof`. For TADMS16b: `{}` means nothing to write; `lastTriedAt` is the `askedAt` of the last list, also of one that broke off; `lastCompleteWithoutAt` the `askedAt` of the last complete list without the Page; `page_check` is answered again while the task is open (open it once).

Lines for docs/DECISIONS.md:
- TADMS16c: an answer asked at most 1 hour before the proof that stands arrived late and may move the start of the chain and of the hold back; an older one changes neither. A list without the Page or an answer of staff that lies inside the chain cuts it to the last sign-in proof.
- TADMS16c: the 30 days without proof run from the last proof or the last change, whichever is later, so a sign-in that is new has all of them; the 14 days run from the later of the opening of `page_check` and day 30.
- TADMS16c: `afterChange` never dates a change before a proof that stands (a clock that goes back); a sign-in list or an answer of staff asked for at or before the last change writes nothing; exactly 48 hours and exactly 180 days still count.
- TADMS16c: for a Page only staff can prove, `page_check` is due whenever no answer of staff counts at the moment, and from day 150 of one that does.

Lines for autobuild/FINDINGS.md: none

Skipped: none

Verify: exit 0 in 3136 s (2557 test files, 112704 tests)
