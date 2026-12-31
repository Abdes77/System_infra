STATUS: DONE

# TAS5S14r · What of one person's screen reaches another? (the builder's eleven answers)

I built or reviewed no other step of this track. No leak was found. Three low faults were repaired, each with a case that
fails on the old code. The independent review (`TAS5S14r.review.md`) is still to come and is not mine.

Findings: 3 (F-TAS5-14, F-TAS5-15, F-TAS5-16; all low, all repaired)
Verify: exit 0 in 4789 s

One full `pnpm verify` in the background after the last code change (22:25 to 23:45 UTC): `verify: ok`, `Test Files 3203 passed | 39 skipped (3242)`,
`Tests 143353 passed | 86 skipped (143439)`. `prune-test-tenants` did not fail.

## The eleven answers

Paths without a folder are under `packages/server/src/share/`, tests under `packages/server/test/share/`.

Q1: holds
- `open.ts:16-22` cuts with `dropText` for everybody but the owner; `assistant/screens.ts:130` (`readableType`) takes out what the policy hides as well, `:632` (`hiddenIn`) takes the whole block for a hidden field in a filter, sort, group or measure, `:652` (`literalStays`) keeps only a date, a time, a yes/no, an option of a seen field and a readable record.
- `generated.test.ts`: 5,000 pairs and 1,032 marked ones, types=0 fields=0 texts=0 values=0. Those pairs hold no filter that compares a literal with no field. `test/assistant/screens.test.ts` has such cases and I ran it: passed. Through the procedure nobody had tried it, so I added to `shared-get.test.ts` "a value compared with no field takes its part along, beside whatever may stay" and "a text in the place of a date, a time or a yes or no is stored by nobody". Both passed with no change to the product.
- Accepted: the title the sender typed, and a real date or time in a filter, which can repeat one the sender saw.

Q2: holds
- `store.ts:408-416` (`openableShare`): an unknown id, a copy, a revoked or expired share and an owner who left are the same null, so one `NOT_FOUND`; `isMember` is asked afresh.
- `shared-get.test.ts`: "is one NOT_FOUND, whatever stands in the way", "tenant B's member with an id of A is told nothing, on either host", "no API key", "a person who is signed in to the customer portal only".

Q3: repaired (F-TAS5-16)
- L3: the card listed one address in two spellings as two, though one mail goes out. `assistant/rules/screens.ts` now shows each once. The case in `test/assistant/card.test.ts` compares the row with `shareAddresses`, the rule of the store.
- The rest holds: only the checked screen is stored, without its title (`procedures/screens-shared.ts:109`); a support session and a preview are refused; sharing and taking back always ask. `rules.test.ts`, `share.test.ts`, `wired.test.ts` "a screen that asks to be sent to somebody is checked and opened, and sends nothing".
- M1 (names of options on the card) is in TAS8's `names.ts`, stands in FINDINGS.md and is not repaired here.

Q4: holds
- `cut.ts:14`, `copy.ts:132` (built under the sender's right to export; `exportsLess` `:88` adds the line, `countMissing` `:61` the number). A read that fails stops the copy.
- `copy.test.ts` "holds no row and no figure of a record the person reads but may not export", "counts what is missing", "is not made when a board, a list on paper, cannot be read"; `wired.test.ts` "mails a chart with every currency". F-TAS5-7 to 9 are known and unchanged.

Q5: holds
- `send.ts:176` (`standingNow`) and `:217` (`ask`) run before each claim.
- L2: the three missing cases through the send job are in `send.test.ts`: "sends nothing from a workspace that is shut", "... whose trial has ended", and "waits for a mail under way when the account closes, and never calls it "not sent"" (the run waits for the lease, then `unconfirmed` and `cancelled`, and the sender is told). All passed with no change to the product.
- Accepted: the PDF is built once per run, so a change of rights is seen by the check before each mail, a changed record value only by the next run.

Q6: holds
- `store.ts:570-575` (8 tries, 23 h, one key per address), `:715` (`takeRecipient`), `send.ts:361` (`keyTaken` only when a dead attempt is taken up). `kill.slow.test.ts`: 2 passed.

Q7: holds
- `store.ts:252` (`createShare`): the limit of 50 a day is counted under a lock; `addresses.ts:8`: five addresses at most; the audience is fixed at the first claim.
- `share.test.ts` "refuses the 51st share of a day; a colleague still shares", "makes one share of ten equal commands at once"; `wired.test.ts` "reaches the member and not the outsider where no external mail may go".

Q8: repaired (F-TAS5-14)
- `plain-line.ts:35-45`: `evil.test./login`, `1.2.3.4/login` and `evil.test\a` (also `\\host\share` and `https:\\host`) in a typed title came into the subject of our mail. They now count as web addresses and the subject falls back to the catalog text. Rated low: only a member who may share can do it, to five addresses, and the body quotes the title as theirs.
- `mail.test.ts` "F-TAS5-14: leaves %s out of the subject too" (10 forms); `Release 1.2.3.4`, `Rows 1.2.3/4` and `North\South` stay words.

Q9: holds
- Audit rows and events hold ids, counts, domains and hashes; errors hold codes. `share.test.ts` "writes no title, note, address or word of the screen but in the row"; `copy.test.ts` "says renderer_refused, and the error holds nothing of the screen".
- F-TAS5-10 (what `sent` against `not_sent` lets the sender infer): low, accepted; the list gives four words and no reason.
- TAS5-merge3-L1: `packages/jobs/src/run.ts` runs no job of a `closed` account, so its addresses stay past the 30 days until the workspace is deleted. Low, not this track's file; see "For the chain session".

Q10: holds
- Low, accepted: `noteOpening` (`procedures/screens-shared.ts:156`) swallows a failed write. A reader cannot cause one, the code is logged, and the test is "answers when the opening cannot be noted, and logs the code alone".
- A share can be taken back without the feature and in every billing stage: `procedures.test.ts` "takes a share back without the feature too", "takes a link back in the stage shut". The restore keeps the live rows, so a revocation survives it. The export names both tables.
- What T12I (erasure of one person) will have to empty: `shared_screens` (owner, addresses, note) and `shared_screen_opens` (`user_id`).

Q11: repaired (F-TAS5-15)
- `store.ts:196-300`: a repeat of a command was answered with its first share even when that one had been taken back or had expired, so the form said the link was ready and gave a dead one. It is now `commandId` `key_reused`, and the form takes a new command. `store.test.ts`, two cases "F-TAS5-15: ...". Nothing was opened to anybody.
- The rest holds: `next-path.ts:72` leads only to `/shared/<uuid>`; the shared page is not kept. I added to `shared-screen.test.tsx` "an answer that comes after somebody else signed in is not drawn: they get their own" and "what was drawn and typed is gone in the moment somebody else is signed in"; both passed with no change to the product. The second checks the drawn page only and types nothing, despite its title.
- F-TAS5-12 (a page already open stays after the link is taken back): low, accepted; the next request is refused.

Also changed: the label of `screens.share.rights_changed` said "because my access changed" (TAS5-S25-1) and now names the set-up as its body does. It is asserted in `kinds.test.ts` and is a text, not counted as a finding.

## Done when

1. `node tools/checks/findings.mjs --closed TAS5S14r`, `--schema`, `--report`: each `findings ok`, exit 0.
2. All with exit 0:
   - `pnpm test packages/runtime/test/share apps/client/test`: 63 files, 1,347 tests passed.
   - `pnpm test packages/server/test/assistant/rules.test.ts packages/server/test/assistant/card.test.ts`: 70 passed.
   - `pnpm test:e2e e2e/a11y/shared-screens.spec.ts`: 1 passed.
   - `SHARE_KPI=1 pnpm test packages/server/test/share`: 17 files, 507 passed; `shared_get_p95=25.8ms copy_12=313.7ms`.
   - `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`: 2 passed.
   - `pnpm kpi:k1 --gate`: 0 leaks, 4552 cases. `pnpm kpi:k2 --gate`: 100% (24383 of 24383).
   - `pnpm test packages/server/test/assistant/screens.test.ts packages/server/test/notifications/kinds.test.ts`: 331 passed.
3. The new cases against the old sources (put back for one run, then restored, checksums equal): 14 failed, 150 passed. The 14 are exactly the cases of F-TAS5-14, 15, 16 and of the label.
4. `pnpm verify`: see the top.

Rule 14: everything is specific to this product or small glue, as the brief says; no package was searched, none added.
Reuse: the existing `key_reused` refusal and the form's handling of it, `shareAddresses` as the judge of the card, and the billing helpers of `send-support.ts`.
Deviations: two. The rule for double addresses stands twice (`addresses.ts` and `rules/screens.ts`), because a file of the rules may import nothing from outside its folder; the case compares the two. In `shared-screen.test.tsx` the fake server now fixes its answer at the moment of the call and not when it is let go, as a real one does; without that the new case would prove nothing.
Skipped: none.
For the chain session: TAS5-merge3-L1 (low): `packages/jobs/src/run.ts` skips a `closed` account, so `screens.share.expire` does not empty its addresses after 30 days. The fault is not in this track's files. Found by reading, not by a test. No fault in `packages/server-admin`.
