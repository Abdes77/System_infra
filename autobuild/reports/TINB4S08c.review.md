# Review of TINB4S08c: an email's sender may be forged

**How independent this review is.** The brief says not to open the builder's report before writing down one's own findings. I printed it by mistake in the same command as the brief, so I had read it before the diff. I then worked from the code and did not rely on its claims. The two repaired problems below are not in that report. If the owed second look needs a reader who has not seen it, this review does not count as that.

## Found and repaired

1. **Medium. An email address whose channel kind is unknown counted as verified.** An identity from before migration 3616 whose channel was removed has no kind, so `emailIdentitySql` did not see it as an email. Two leads were merged without a member on an address nobody proved. The kind `''` now counts as an email address (`packages/server/src/inbox/leads-resolve.ts`). Which lead a message joins is unchanged.
   Test: "an address of a channel removed before its kind was kept is proved by nothing". Before the repair the pair was `merged`.
2. **Medium. A stranger could name V's lead.** When V is verified and the lead has no name yet, a forged email with a display name set the lead's name ("Rude Name"). The ingest now leaves the name out for an unproven email on a verified person's lead (`updateLead` in `packages/server/src/inbox/ingest.ts`). The proof is read only when a name would be written.
   Test: "a forged mail does not name V, whose name nobody knows yet; a genuine one does". Red before the repair.
3. **Slow test, point (b) of the brief.** `packages/server/test/procedures/inbox-leads.test.ts`, "pages newest first ...": 3.1 s before, 1.0 s alone and 1.2 s in the full verify now. One page of 2 read the 1,000 rows in chunks of 3; that call now asks for a page of 50, and the three leads are made at the same time. Every assertion is as it was and no limit was raised. The one input that changed is that page size.

Also added: one line in `docs/ARCHITECTURE.md`, two in `docs/DECISIONS.md`, one row in `docs/KPI_LOG.md`.

## Found and not changed

- **Low, for TINB4S08d. A name V gave in a proven email can be missing for a while.** A contact form says "Vic Form" in its text; the visitor answers with a proven email from "Vic Real". The ingest keeps the existing name, then the taking back empties it, and the lead reads "Unknown sender" until a later proven email carries a name. I saw this in a trial run. The name is still on the conversation when that had none. TINB4S08d keeps the name as a fact, which removes the loss; it should also decide whether a proven display name replaces an unconfirmed one. The stored `display_name` of the identity is no safe source, because a forged email replaces it.
- **Low. A name the ingest took from a forged email before V wrote stays on V's lead** after V proves to be there. Only what an assessment wrote is taken back. This too belongs to the name rule of TINB4S08d.
- **Open by the brief:** `inbox.handoff` has no cap, so a stranger whose emails each make the AI see an emergency still causes one notice per conversation, within the daily AI limit. Unproven mail still joins the lead.

## The brief's questions

- **(a) Migration 3634 and the taking back.** By reading `job.ts` and `write.ts`:
  - A value a member set, changed or cleared is marked as theirs from the record's history and is not touched. The step's own test covers a changed address.
  - A run cut off before its end repeats the taking back from proven words only. After a finished run `from_unproven` is false. I did not run a cut-off at each step.
  - It starts only when somebody on the lead is verified. I found no way for a stranger to get a verified identity onto V's lead: it needs a key V's own channel gave.
- **(c) Contact form.** In the trial run the message, its conversation and the lead's email address stayed. The facts, score and status went, as the brief expects, and the name as described above. Values a member set stay, as under (a).
- **One definition of the proof?** Yes: `senderProven` writes it and `provenMailSql` is the one reading for merges and assessments. `sender-proof.ts`, its test, 3618, `stage.ts` and `email/poll.ts` have no difference to `64dcb4102`. `ingest.ts` differs by TINB4's own code, by this step's merge rule and now by repair 2; expect a small conflict there at the closing merge.
- **V's words or V's booking?** This step gives neither to a stranger. The reply engine's side is the bundle's and was not reviewed here.
- **A customer without DMARC** loses nothing on a lead of their own. On a lead with another proven channel their emails are not assessed, and two leads with one address wait for a member. Both are the price the brief accepts.
- No frozen contract file changed. Nothing was copied besides the bundle's own files.

## Checks

- Full verify, first run: exit 1 in 1,537 s, with one red test outside the track (finding below). It passes alone. Second run, with no code or test changed in between: 58,715 passed, 50 skipped, none failed.
- `forged-sender.test.ts`: 30 passed, 14.0 s of its 20 s in the green verify.
- The plan's existing tests, with all of `packages/server/test/procedures`: 2,426 passed.
- KINB10 97.1 %; KINB11 0 member values overwritten; KINB14 0 weak and 0 closed pairs merged; K1 0 leaks.
- KINB1, in turn, "before" being the builder's `ingest.ts` with everything else as now:

| | 1 | 2 | 3 |
| --- | --- | --- | --- |
| stored p95 before | 3151 ms | 3529 ms | 3411 ms |
| stored p95 after | 3464 ms | 3460 ms | 3754 ms |
| `inbox.ingest` p50 before | 63 ms | 68 ms | 67 ms |
| `inbox.ingest` p50 after | 68 ms | 62 ms | 74 ms |

  The median p50 is 67 ms before and 68 ms after, inside the 10 % limit. The median p95 is 3411 and 3464 ms, under 5 s.
- Typecheck, lint and check: exit 0, run again after the last document line.

FINDINGS: F-TINB4-S08c-5: tools/db/prune-test-tenants.test.ts, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", timed out at 120 s in 1 of 2 full runs of the review, passes alone (the same as F-TINB4-S08c-2).

Verify: exit 0 in 1483 s
