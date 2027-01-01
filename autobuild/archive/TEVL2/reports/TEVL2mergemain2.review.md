# Independent review of the merge of main 25691b4a5 into TEVL2

By an agent that did not see the work, read only, on the tree before the repairs of this review. **Verdict: PASS**, no MUST, five SHOULD.

- Restrictions: the stricter union holds (`senderProven`, hidden text, delivery states, lead timeline, send, retry, draft, create). No path gives a caller more than either side alone.
- Isolation, audit, outbox, re-checks: nothing lost; both sides' isolation cases and matrix entries are there. No test removed or skipped.
- The month's AI quota (`takeover.test.ts`): the combination (one fixed notice, `inbox.unanswered`) is right. Repairs 6 of the keeper chose "the existing notice", which TINB4S06d had changed; the test is not weakened.
- Migrations additive, no duplicate number; all 54 hashes of the frozen manifest match; no env file changed.
- SHOULD: S1 the month's quota was counted twice in `inbox/leads/job.ts`; S2 a false sentence in `docs/RUNBOOK.md`; S3 findings not recorded in `autobuild/FINDINGS.md`; S4 `unconfirmed` in `inbox.leads.assessment.get` shown to a caller from whom the message text is hidden; S5 the count in `docs/OPEN_QUESTIONS.md`.
- Not checked: anything by running. Asked for a run of `packages/server-admin` (tenant restore).

What was done about each point is in `TEVL2mergemain2.md`, "Repairs after the review".
