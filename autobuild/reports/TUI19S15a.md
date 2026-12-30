STATUS: DONE

# TUI19S15a: payment alerts, close with a note

The full run was started last, after the last code change, on a renewed `erp_test` with nothing else running (log `.tmp/TUI19S15a-verify.log`, record `.tmp/TUI19S15a-vitest.json`). It was still running when this report was written, so its result is not known here: the coordinator adds the line, and "DONE" depends on it.

**The start condition.** `git grep -c "ALERT_NOTE_MIN"` finds it on `origin/main` (2) and on `HEAD` (2). The contract in the tree says the same as `autobuild/handoff/TUI19/alerts-resolve-contract.md`: codes, 3 to 500 characters, refusals. No screen for `alerts.*` came with TUI08.

## Done when

1. **The full run.** Started as the gate note says. Its line and its seconds are still to be added.
2. **The button.** `billing-alert.test.tsx`, "follows the server alone": `resolvable` true, false and missing, with and without `alerts.manage`, for 22 alerts (every rule with every state and reason, unknown ones, and one that is no payment), each open, acknowledged and closed. These six cases replace "no way to close it while the staff API has none".
3. **The note.** `alerts.test.tsx`: empty, blanks, `MIN - 1` (also with spaces around it), `MIN`, `MAX`, `MAX` with spaces, `MAX + 1`, line breaks, and an emoji that ends at 500 and at 501. The hint is found through the field's `aria-describedby`.
4. **Refusals.** 422 on `note` (3 codes) at the field; `invalid_id`, 403, 404, `already_resolved` and `not_allowed` for the whole question, each with its words and the new read of list and count; both 422 at once. After 404 and 409 nothing more can be sent. A lost connection and a server error: "not known", the note kept, the second try sent. Two clicks in one turn send once. The 60 s read (closed by a colleague, then failing) leaves the question, the note and the focus.
5. **`closedBy`.** A colleague, "you", `name` null, missing with and without `resolvedBy: 'staff'`; markup, `{{who}}` and `$t()` in a note stand as text. Neither `staffUsers.list` nor `audit.list` is called.
6. **The real client.** `alerts-real-client.test.tsx`: `alerts/resolve` with `{ id, note }` and the trimmed note, the message, `alerts/list` and `fleet/overview` read again; and a 409 on the same way.
7. **The menu's number** goes from "Alerts, 1 open" to "Alerts". Without `fleet.read` nothing is called, `alerts.resolve` included.
8. **The staff journey.** 42.6 s in the last run, 46.0 s in the one before; "12 states scanned". Afterwards `erp_e2e` holds 0 alerts. `CARE_FULL=1` passed: "2 states scanned" (`alerts-full`, `alerts-close-full`).
9. **Pictures.** `pictures 3000 alerts alerts-close`: "4 pictures, 267.69 kB". I looked at all four in the first set. They were taken once more after one sentence changed; of that set I looked at `alerts-close-desktop` only. No cut text, no sideways scrolling. In `alerts-phone` the short message lies over the last isolation check until it goes away.
10. **`lazy alerts`:** "1 marks outside the first load; first load of the console: 113 files, 614.99 kB gzip", beside the 521.22 kB of S15 (before the merge of TUI08). I built `HEAD` without this step too: 613.03 kB in 113 files, so the step adds 1.96 kB. The contract is in the page's own chunk: a name that only the contract has (`notifiedAt`) is found there and in no other chunk.

The gate's component command: 8 files, 252 tests passed. All of `apps/admin`: 50 files, 1,566 passed. `views`: "1 views get everything by props". `--only typecheck`, `--only lint`, `--only check`: exit 0.

**Guards taken out and put back** (three test files, 160 cases):

| Taken out | Red |
|---|---|
| `resolvable === true` became `!== false` | 1 |
| the row that offers nothing until the new read | 1 |
| the focus back to the alert | 3 |
| the focus in a question that is over | 3 |
| the check who is signed in, before sending | 2 |
| `who_unread` can be sent again | 1 |
| the new count | 6 or more |
| `closing.asking` in `useSameStaff(asking \|\| closing.asking)` | **0** |

The last one is not held by a test. When somebody else signs in, the shell draws the page anew and the question goes with it, so I found no way to see a difference; it stays as a second safeguard.

## The words, compared with the runbook of the tree

| Code, state or reason | Runbook | Page | Changed |
|---|---|---|---|
| every one the server calls `resolvable` | close with a note | "Then close this alert with a note." | yes |
| `billing_duplicate`, cancelled | refund, write to the payer, close | the same | last sentence |
| `billing_duplicate_late`, cancelled | see the period; owed money is not refunded, the note says so | the same | yes, the note |
| both, `not_cancelled_yet` | wait a day, cancel this one, never the one to keep; cannot be closed | the same, "at once, not at the end of the period" | yes |
| `billing_unattached`, 3 reasons | see who paid, cancel, refund every paid invoice, write, close | the same, "at once" | yes |
| `address_taken` | look first for a workspace of the same payer; then only the second payment is wrong | the same; whoever has it is told so, not to sign up again | yes |
| `failed` | wait a day, no refund before; cannot be closed | the same, "at once" if it is cancelled | yes |
| `other_reference` | properly bought: nothing cancelled or refunded, the note says so; an open payment link is switched off | the same | yes |
| `other_reference` without a signup | cancel, refund, write | the same, "at once" | yes |
| `other_purchase` | can be an honest customer | the same, look first for a workspace, can sign up again | yes |
| `other_subscription`, `unknown_signup` | look first whether they have signed up again | the same, can sign up again | yes |
| a reason nobody knows | not in the list | decide in Stripe; cancel at once | yes |

Also corrected: the line for readers without `alerts.manage`, what "Acknowledge" means and says afterwards (three forms), and the text of the empty list. `signup_plan_unavailable` and `billing_event_open` are in `KNOWN_RULES`: their server texts name their only param.

## The form of this step

1. **Opened and sent without touching anything:** the button is disabled and nothing is sent (tested).
2. **What is sent:** `{ id, note }`, the id of the alert the question was opened for and the trimmed note. Each question starts empty, also for the same alert again and for another one (tested). Nothing is in localStorage or sessionStorage.
3. **A missing or empty member:** the server refuses an empty note with `required`; both members are always sent.

Existing code (rule 14): nothing generic was built, so nothing was searched.

## Closing block

Deviations:
- "Except for a payment that was properly for something else" stands in the question only for `other_reference` with a signup and for unknown reasons of a payment without its workspace. The runbook allows it only at the first; elsewhere it would read as leave to let a subscription run.
- After a 403 and an `invalid_id` the question can be sent again; the brief names only 409 and 404 as final. `who_unread` has the form of a 409 but never reached the server, so it can be sent again too.
- "Cancel" of the question is called "Keep it open".
- `CARE_PICTURES=1` writes every picture of the track; all but `alerts*` were put back from a copy.

Plan changes needed: none

Browser seconds: 42.7 (at most 52)

For the chain session:
- The line of the full run is owed, with its seconds.
- For S16: `docs/RUNBOOK.md` ("The staff app has no page for alerts yet") and `docs/HUMAN_TODO.md` 1.TUI08-1 and 1.TUI08-3 still say that the page and its button are missing.
- The journey was 36.2 s in S15 and 42.6 to 46.0 s now. I did not measure the tree without this step, so the step's share is not known.
- Catalog growth: 86.64 kB to 105.15 kB gzip, 18.51 kB more for the whole track (every customer loads it).

Skipped: none

The full run (coordinator, 30 December, 07:57 to 09:13 UTC, 4555 s): 154,779 passed, 1 red by its 5 s limit, `two-factor-tries.test.ts`, "the right password starts the count anew"; alone green 3 of 3 (2.7 s).

Verify: exit 1, time limits under load only: packages/server/test/security/two-factor-tries.test.ts
