STATUS: DONE

Verify was owed at the build (see the last line): one whole run with TINB4S08g, TINB4S08j and the merges (order 1031). No full `pnpm verify` was run for this step.

## Done when

- **Full verify**: owed, see above. Run here instead: the suites that `autobuild/plan.json` names for the step together with `isolation/inbox.test.ts`: 4,247 passed, 1 failed in 367 s. The one is `packages/server/test/inbox/unsent-meeting.test.ts`, "200 conversations of the day …": 2,025 ms a sweep against its limit of 2,000 ms, under the load of the other suites. Alone the file passes (30 of 30), at 400 and 450 ms a sweep; without this step's change of the sweep 385 and 539 ms. See FINDINGS.
- **Attack cases**: `TINB4 attack 1` to `17`, all pass; the count of distinct titles is 17 (at least 16 asked).
- **Growth of the two suites**, from the run above (four files at a time): `isolation/inbox.test.ts` 17.3 s for the 17 cases (49 older cases 34.8 s), `part-36.test.ts` 2.9 s for 265 cases (254 older 4.2 s): 20.2 s together. Each file alone: 15.1 s and 2.8 s, 18 s together. Making the shared people of the cases adds about 2 s to a `beforeAll`. Against the seconds after TINB2 (30.3 s and 4.2 s) the files stand at 52.1 s and 7.1 s, because the steps between added cases too. The slowest new case takes 2.2 s.
- `pnpm kpi:k1 --gate`: exit 0, "0 leaks (4865 cases, 0 failed; tenant tables covered 161 of 161; tenant procedures 364 of 364; tenant jobs 82 of 82)", 318 s.
- `pnpm kpi:k2 --gate`: exit 0, "100% (24811 of 24811 matrix cases pass, 0 fail)", 103 s.
- `node tools/checks/findings.mjs --closed TINB4S09`, `--schema`, `--report`: exit 0 each.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok each.

## The attack cases: the line each guards, and the red seen without it

Every line was taken out, the case run and seen red, and the line put back. Paths under `packages/server/src/`.

| Case | Guarding line | Red without it |
| --- | --- | --- |
| 1 | `inbox/leads/match.ts:163` (`suggestMerge`: a lead the tenant does not know) | a suggestion is written instead of null |
| 1 | `inbox/leads/merge.ts:710` (`checkLeads`: a lead that is not there) | the merge is not ended as `dismissed` |
| 2 | `inbox/leads/api.ts:72` (`mayUpdate` of each lead) | 200 instead of 403 |
| 3 | `inbox/leads/api.ts:279` (both leads returned by the caller's store) | the list fails on the lead it may not show |
| 4 | `inbox/leads/job.ts:124` (no usable binding, no run) | a stale binding wrote (audit rows of the assessment) |
| 5 | `inbox/leads/job.ts:442` (the history is all the model gets): with the record's values added to it | the marker is in the prompt |
| 6 | `inbox/leads-resolve.ts:402` and the `joins` line above it (`source = 'channel'`) | the owner of the address lands on the writer's lead |
| 7 | `inbox/leads/job.ts:274` (the conversation must be one of the lead's) | the model is asked |
| 8 | `inbox/leads/jobs.ts`, `mergeSuggested` reads in the run's own tenant: with the tenant taken from the event | B's rows change |
| 9 | `inbox/leads/match.ts:131` (`reasonOf`: verified on both sides) | the pair gets `shared_channel_key` |
| 10 | `inbox/leads/job.ts:287` (a typed-only visitor on a proven lead) | an assessment runs in the visitor's conversation |
| 11 | `inbox/leads/merge.ts:426` (`confirmPeople`), `:322` (strangers), `inbox/lead-scope.ts:62` (both sides proven) | the visitor is in the scope; 200 instead of 422; the scope holds the visitor before the merge |
| 12 | `inbox/ai/reply/handoff.ts:370` (`capReached`) | 7 notices instead of 5 |
| 13 | `inbox/lead-scope.ts:62`, `inbox/leads/fields.ts:472` (the quote is in a customer's message) | red each; without the second B's address is on the record |
| 14 | `inbox/ai/reply/claim.ts:131` (`!row.marked`), `inbox/lead-scope.ts:181` (`unheardMail`: the mark, and strangers with unproven mail), `inbox/ai/reply/handoff.ts:357` (forged mail counted apart) | no notice for the forged mail; an assessment from it; V's record changed; the customer's notice held back |
| 15 | `inbox/leads/job.ts:485` (`unproven`), `inbox/ai/reply/generate.ts:359` (contact details), `inbox/lead-scope.ts:181`, `inbox/lead-scope.ts:297` (the tools need a proven mail) | the marks are missing; the number is the customer's phone; the form takes the place of V's word; the sender gets tools |
| 16 | `inbox/leads/merge.ts:765` (`moveCallerHolds`), `inbox/leads/merged.ts:18` (`leadMergedAway`), `schedule/booking-callers.ts:702` (several bookings) | the merge does not end (step 7 finds the booking left) and the case times out; the merged lead books; a meeting is cancelled |
| 17 | `inbox/ai/reply/handoff.ts:350` (the cap of the conversation's own channels) | the email customer's notice is held back |

Two lines are not proven by a case here, because another line stands behind them: `quiet: true` of `listSuggestions` (case 3 passes without it: three hidden pairs are too few to use up a scan) and `inbox/leads/write.ts:364` (case 15: a verified lead does not hear the form at all).

`part-36.test.ts`: the 11 qualification fields of the lead, 3 roles, 4 operations, both storages (264 cases) and one check against `lead-map.json`. With `budget` hidden from `viewer` in the template 3 of them are red.

What the first runs changed in the drafted cases: 8 of 16 failed and 86 s were needed. Cases 4, 6, 8, 13, 14, 15 and 16 were partly right for the wrong reason (an id of no type instead of a type B has; a model that found no key; a suggestion of B its own job would not merge either; the model's own call read as a leak; no turn at all for the unproven mail; no planted phone number or budget; a made-up time) and exercise the real path now, each with a positive control.

## Repairs

- **F-TINB4-S08i-8 = finding F-TINB4-1 (medium)**: the sweep finds a conversation whose last reply run died with its lease, and staff are told once (`deadTurns` of `inbox/ai/reply/claim.ts`, `leftUnanswered` of `inbox/ai/reply/job.ts`, `inbox/sweep.ts`). `packages/server/test/inbox/dead-run.test.ts` was red without the call in the sweep. No index was added: on 200,000 conversations of one tenant the query takes 22 ms (EXPLAIN ANALYZE; 0.05 ms for a tenant with 20), once in five minutes. A lease counts as dead after 10 minutes: a run is ended after 30 s and tried again after at most 300 s.
- **F-TINB4-S08i-2, the small part**: in a conversation longer than the hundred messages a turn is given, the AI's next answer is no longer taken for its first (`inbox/ai/reply/{generate,job}.ts`). Red without the line in `job.ts`, through the reply job. How much of a long conversation a turn is given stays.
- **F-TINB4-S08j-1, the small part**: `inbox.leads.list` gives `lastInboundAt` as null to a caller from whom `last_message_at` or the text of messages is hidden (`inbox/leads.ts`, `packages/server/test/procedures/inbox-lead-times.test.ts`, red without either condition). For the web client: the type is unchanged (it was nullable); null may now also mean "not told". `unreadCount` is still given: it holds no time, and the filter `unreadOnly` and `markRead` of the same member work with it. A suggestion's `reason`, `keyKind` and `betweenStrangers` stay: a member decides on them.
- **F-TINB4-S08i-3** (inbox, low): open. **-4** and **-5** were repaired by TINB4S08i (`autobuild/FINDINGS.md`).

`SHARED WITH TEVL2:` `readContext` has a new optional input `answeredBefore`, and `firstReply` of `ReplyContext` can be false in a long conversation. `extractLeadFacts`, `assessLead`, the lead settings, `decideTurn` and the type `ReplyContext` are unchanged.

FINDINGS:
- F-TINB4-S09-1: `packages/server/test/inbox/unsent-meeting.test.ts`, "200 conversations of the day with a meeting do not hold up the sweep, nor what waits behind them": its limit of 2,000 ms a sweep was passed by 25 ms in one run of the inbox suites; alone 400 to 450 ms.

NOT FROM BLOCKS: none; the step has no screen.

Existing code: no generic piece was written, so nothing was searched (rule 14).

Deviations:
- Case 12 has two website chats more than the cap of five, not thirty, and its email and its emergency are case 17: thirty chats through every job took 23 s, and `notice-cap.test.ts` has the thirty. The notices of earlier chats in that hour are partly written as rows, as are the thirty of forged mail in case 14.
- The cases register the inbox's own jobs alone: webhooks, workflows and formulas of each record event took three quarters of their time.
- `dead-run.test.ts` stands in `packages/server/test/inbox/`, not in `inbox/ai/`, which the plan protects.
- No migration was needed.

Skipped: no live check belongs to this step.

Verify: exit 0 in 4867 s. The one whole run of 30 December 2026 on commit 069ba9b5d9 (163,378 passed, 0 failed, 89 skipped), which holds this step's code, its review's repairs and main c504fa1d67, shared by TINB4S08g, TINB4S08j and TINB4S09 (order 1031: small steps of one package).
