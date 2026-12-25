No changes needed.

What I checked, by running it unless it says "read":

- **The reading.** `first-try.ts --round 1` prints `first try: 53 of 60 (88.3 %), round 1`, with the seven misses and causes the
  report names. `--gate` exits 1 (round 2 has no answers yet), which the brief allows because the report asks for the next round.
- **The evidence.** `recorded/round-1/**` and all case files are unchanged between the commit of TADWS09c3 and this step.
- **`firstTry` (read).** It uses the case's own input, the name of `businessNameOf`, the number of texts, and repeats of earlier texts and
  of other variants. A warning does not refuse. A case without an answer never passes and fails the gate. A missing round or a bad
  argument exits 2.
- **Rules left as they are.** Read strictly, the brief calls a rule that refuses a fine line wrong. The report says so and gives its
  reasons. The three bad lines it quotes are refused today by those words, the rule format has no exceptions, and each of the
  three cases has no other error, so lifting all three gives 56, still below 57. The next step would be the same.
- **The prompt.** The additions are general. The quoted samples are refused, or taken, by the checker as the prompt says. None of the sample
  phrases stands in a brief. The tests were only added to; `sameText` moved to `first-try.ts` unchanged.
- **Round 2.** `recording.ts render --round 2` accepts the committed manifest, so it matches today's prompt and cases.
- **The report.** `Plan changes needed:` has the brief's wording; `Rounds:` and `Limits of the recording:` are there. docs/DECISIONS.md
  has the `TADWS09d` lines at the end of the track's section.
- **Tests.** `pnpm test packages/server/test/ai-eval/ads-text-cases.test.ts packages/ads-text packages/server/test/ai`: 29 files and
  1411 tests passed.
- **The full verify.** I did not run it again, as the gate note says for a review that changes only its report, nor typecheck, lint and
  check on their own. The hash of the present files is `72eaa2ab3c60c59b8fd038948e3135bf4714631c`, the one of the builder's proof. That
  proof holds 1509 files, 56636 passed, 0 failed, 48 skipped, and a passing entry for `ads-text-cases.test.ts`.

Minor, left alone (a change of the prompt would need a new manifest and a new full run):

- The new first point under "Claims" says a listed word fails "outside a proven claim". A later point also allows an own brand that holds
  the word. The first is only stricter, so at worst a model avoids such a brand name; it causes no refused line.
- The credit point says loan words fail "also in a line that only offers to explain them". The checker takes some of these ("Interest
  explained", "Loan payments explained"). Again only stricter than the rules.

No frozen contract file changed. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
