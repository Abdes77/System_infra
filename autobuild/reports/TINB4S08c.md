STATUS: DONE

# TINB4S08c: merges, assessments and notices trust only an email whose sender is proven

## Done when

**1. `forged-sender.test.ts`: real parsed mails through the poll's own path.**
`pnpm test packages/server/test/inbox/leads/forged-sender.test.ts packages/server/test/inbox/email/sender-proof.test.ts`: 40 passed (28 in the new file).
Run against the tree of `git archive HEAD` in the scratchpad (27 cases then; one was split in two later): **24 red, 3 green**. The three green ones say so in their name: a genuine mail is assessed, a lead with unproven mails only, a contact form.

| Mail | Merged without a member | In the assessment of V, who is proven | V's record |
| --- | --- | --- | --- |
| foreign Reply-To under a proven From | no | no | unchanged |
| From forged, `dmarc=fail` | no | no | unchanged |
| `dmarc=pass` in the mailbox of another provider | no | no | unchanged |
| proven stranger writing into V's thread | no, neither V nor the stranger | no | unchanged |
| no header | no | no | unchanged |
| `dmarc=none` | no | no | unchanged |
| own `dmarc=pass` below the receiver's header | no | no | unchanged |
| genuine | yes, also when the pair had waited | yes | assessed |

"Unchanged" is every field the assessment writes, with name, email, phone and status. The ingest still moves `last_message_*` on the lead for the members, as before.

- A lead with only unproven mails is assessed as before, and a contact form is a lead of its own with the visitor's address and name.
- 60 mails from 60 addresses past the AI limit: 30 notices, one closing notice with `count: 30`, 30 held back without an email.
- Also covered: a suggestion open from before; V proven on another channel only; V proving to be there after forged mail, and while the model reads it; a member's merge in both directions; the website chats' own cap; an emergency named before the call broke off.

**2. KPIs.**
- KINB14: weak pairs merged 0, closed merged 0. KINB11: member values overwritten 0. KINB10: 97.1 %, as before.
- KINB1, alone on the machine, before and after in turn (row in `docs/KPI_LOG.md`):

| | 1 | 2 | 3 |
| --- | --- | --- | --- |
| stored p95 before | 4113 ms | 3924 ms | 3869 ms |
| stored p95 after | 3957 ms | 3798 ms | 3958 ms |
| `inbox.ingest` p50 before | 77 ms | 77 ms | 78 ms |
| `inbox.ingest` p50 after | 78 ms | 76 ms | 76 ms |

**3. The checks of the plan and the full verify.**
- Check 1: `1 of 1 new test files, 28 passed, 0 failed, 0 skipped`. Check 2: 13.5 s of 20 s in the green verify.
- Check 3 (existing tests): 1,748 passed. Its first run had one timeout (`F-TINB4-S08c-1` below).
- The three KPI commands, `pnpm kpi:k1 --gate`, and `--only typecheck`, `lint`, `check`: exit 0.
- Full verify: three runs. The first two were each red with one timeout outside the track, a different one each time, and each passed alone. Between the second and the third only the new test file changed (its first group runs concurrently, to be faster). The third: 58,713 passed, 50 skipped (none in the new file).

## What was built

- **The definition** is the bundle's. `sender-proof.ts`, its test and 3618 are byte for byte those of `64dcb4102`; `stage.ts` and `email/poll.ts` have no difference to it.
- **Merging.** `verifiedIdentitySql` (`leads-resolve.ts`): an email address is verified once an email of it is proven. A suggestion is judged when it is written, when its job runs and in the change that starts the merge. An open one that fails becomes `unverified_channel_key`; a later proof writes a new `shared_channel_key`, which merges. `betweenStrangers` judges the same way when read. Which lead a mail lands on is unchanged.
- **Assessment.** `leadProof` and `leadScope` (`lead-scope.ts`), used by `wordsThatCount` and `leadHistory`: the place of the visitors' rule. Conversations without a proven email are left out before the list is cut, so a flood cannot displace V's own.
- **Forged mail that came before V did** is assessed as its writer's own, as the brief says. When V then proves to be there, the next run takes back the `not_a_fit` mark, the keys and the values the inbox wrote, never a member's. Otherwise a stranger could mark V as not a fit before V writes.
- **Notices.** One mechanism with two entries (`NOTICE_CAPS`): website chats 5, all other channels together 30, counted apart.

Rule 14: nothing was searched. The proof is taken from the bundle; the rest is platform-specific.

## The price

- Only Google mailboxes prove anybody today, and every message older than 3618 proves nobody. In any other mailbox two leads with the same address are only suggested to a member, and mails on a lead with another proven channel are not assessed.
- In a Google mailbox the same holds for a customer whose domain has no DMARC. A lead with only their mails loses nothing.
- **What a contact form said stops counting once that visitor answers with a proven email.** That follows from outcome 2, but it is a common course, so chain session A should know: the facts of the form leave the lead unless the customer repeats them.
- With one unproven email on a verified lead the AI's `mark_not_a_fit` no longer sets the status, because a turn without booking tools may have read that email. The rules and a member still can.

## Deviations:

- **A migration of the track's own, `3634_inbox_lead_unproven.sql`** (one additive column, `inbox_lead_assessments.from_unproven`), not named in the brief. It records that a run was made with unproven emails, which cannot be told later from the values.
- **Hunks not placed word for word.** All added lines of the bundle's `ingest.ts` are there, but five of its hunks were placed by hand, because TINB4 changed the lines around them; `finish` here has one more argument after `sender`. Of `tenant.ts` only the three columns were taken. `leadIsTheirs` is not used and not taken, so two comments taken with the hunks name things that arrive only with the bundle.
- **`ai/reply/job.ts` changed** (`emergencyNow` only, no turn or tool): an emergency named before the call broke off is now told at once on every channel. Without that the new cap could have held it back. The protected emergency tests pass unchanged.
- **Closing notice for the other channels** has its own cause `more_messages` and text, since the existing one speaks of website chats. `notifications/kinds.ts` and `en.json` changed for it.
- In a merge a member decided, the address and name of an unproven email identity still fill empty fields of the kept lead, as for a confirmed website visitor. What was said in the mails is not carried.
- Our own replies in V's own thread stay in the assessment, also one that answered a forged mail there. Facts are taken only from a customer's words.
- **Fixture changed:** `emailMessage` of `packages/server/test/inbox/support.ts` now says `senderProven: true`. No assertion changed.

## Skipped:

None. That Google's real header has the form `sender-proof.ts` expects is the bundle's open live check (its `docs/HUMAN_TODO.md` 12.TSCH2-4).

## Open points

- An unproven mail is still joined to the lead: timeline, unread count, `last_message_*`, and the history of a reply turn without booking tools. Joining only on proof would change TINB2's rule (for chain session A).
- `inbox.handoff` has no cap: many forged mails that each make the AI hand over give one notice per conversation, within the daily AI limit.
- A mark "sender not proven" on the message would help the screens; members see none today.

## FINDINGS

FINDINGS: F-TINB4-S08c-1: packages/server/test/procedures/inbox-leads.test.ts, "pages newest first; a cursor names a returned row, and a scan ends at the cap", timed out at its 5 s in 1 of 2 runs of the plan's third check; 4.9 and 4.4 s in the first two full verifies. Alone 3.6 and 3.7 s with this step, 3.8 and 3.2 s on the tree before it.
FINDINGS: F-TINB4-S08c-2: tools/db/prune-test-tenants.test.ts, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", timed out at 120 s in 1 of 3 full runs, passes alone (known since T15J).
FINDINGS: F-TINB4-S08c-3: packages/server/test/connectors/leak.test.ts, "0 occurrences in every sink, each encoded form included", timed out at 5 s in 1 of 3 full runs (4.3 s in another), passes alone.

## For the orchestrator

- Tell chain session A the definition used (the bundle's, unchanged), the first open point, and the contact form consequence under "The price". Nothing in the bundle's hunks was found wrong.
- 3634 is used now.
- Row for `autobuild/FABLE_OWED.TINB4.md` as the brief gives it.

Verify: exit 0 in 1730 s
