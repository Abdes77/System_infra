# Plan review of track TAS8

Three critics read the first plan (12 steps) on 23 December 2026 and did not see each other's work. Their findings, in short, and what was done. `node autobuild/ab.mjs validate`: 17 steps, 0 errors, 2 warnings (answered below).

## Models, gates, time

| Finding | Done |
| --- | --- |
| Fable in `models` lets a fourth build attempt or a third review try run on Fable | `models` is haiku, sonnet, opus; Fable comes in for one review only ("Hand-over") |
| S12's review on Sonnet compares numbers nobody else checks | Opus, high |
| `pnpm verify` planned as 12 to 17 minutes, run by builder, reviewer and acceptance | 20 to 27 minutes; once per build step, last; reviewers run it only after changing product code (S11's never); each brief says that this replaces that sentence of the prompt and reviewer rule 4. S12: one full run, `skip_verify`, `verify` out of its accept list. S10b changes no code and has no full run |
| S12 made BLOCKED the expected end of a failing suite | It records the finding, writes the documents with the failed reading, and the check fails; the repair is a new opus/high step by `replan` |
| Checks run twice in one gate | Taken out: `check:migrations`, `check:contract`, `check:selftest`, `findings --report`, the action check once it is live (all in `--only check`); `client-functions`, `procedures`, the attack cases (in K1); the parity test alone (in `kpi:assistant`) |
| New tests eat the room of verify, self-test (60 s) and K1 (240 s) | Grounds and parity 20 to 30 s; four parity cells in the normal suite, 16 in the KPI command; the 5 ms limit is judged only by `kpi:assistant --gate`; fixtures are three folders that break all rules at once with one fake contract; `Selftest:` (at most 55 s, checked) and `K1:` (at most 235 s) lines in the reports |
| A shallow clone breaks the frozen check and the comparison with `main` | First check of S01, S10b and S12, with the repair command in the brief |

## Steps

| Finding | Done |
| --- | --- |
| S08 too big; the expected answers written by its reviewer cannot be proven independent | S08a writes cases and table before `decide.ts` exists (checked); S08b has both files under `protect`; S08c the permit; S08d reactions. The conditional shell check and S10's fallback are gone |
| S07 holds two subjects; clause 5.6 is hidden in a test step | S07a grounds, S07b cards; S10a parity and attacks, S10b the clause, whose reviewer only reports |
| The KPI command came after the numbers it records | It is made in S06 (`KTAS8F`), S08b adds `KAS2`, S10a `KAS1` |
| Wrong or missing order; protected paths that may not exist (then git guards nothing) | S08b, c, d depend on S06; S07a, S07b, S08b, which edit the same rule files, follow each other. Every protected path exists at the start of its step or is made by a step it depends on |
| The list of all feature keys in the contract test was not named | In S02's brief and checks; S09 names the procedure table of `docs/ARCHITECTURE.md`, which the same test reads |

## Safety

| Finding | Done |
| --- | --- |
| A plain `records.update` can cancel a booking or close a conversation, which `schedule.cancel` and `inbox.*` ask for | `schedule` and `inbox` register as reactions for the types they are bound to; tests name both cases; HOWTO: code that polls registers too |
| The check passes what it cannot read | Fails closed on an unresolved topic and on wildcards that cover `record.` |
| An update without a type could hit the wrong type | Name unique over all types the user may read, that type updatable; a type name left out or different, or given and not in the message: asks. Three-way answer of `resolveName`; 20 people is unclear |
| "This" with another record named (Acme, with Bosch open) | Only with a word for "this", or when every word of the message is accounted for |
| Parts of numbers read as numbers | Closed list of what a piece may not touch, each a case; no currency asks |
| Rule 3 of the check missed `spend`; a new `write` row slips in | Grant with any effect but `read`, or `spend`: at least `always`; closed list of nine; `covers` on two rows only |
| A caller of `runAction` can forget to ask | Required `approval`; the platform's mode is asked there too. S09 comes before S06 for this; no cycle, since `mode.ts` imports nothing of `assistant/` |
| Tests that prove nothing (empty outputs, no "reached", ids on cards) | Each has a named list of exceptions with reasons, a minimum, and a count from the contract |
| `builder.draftGet` gives the whole draft | `never`, page `/builder` |

## Where the stricter reading was taken

- `ask_always` and `read_only` are refused in `runAction` too, not only `off`.
- "The message holds no other record name" cannot be asked of all records. It counts as true only when every word of the message belongs to a piece, a field or type name, or a short list of filler words.
- "That one record is updatable" is checked for the type before the save; a condition on the record itself is judged by the store when it saves, which refuses.
- The self-test checks a fixture only as a whole, so "a fixture for each rule" is one folder that breaks every rule, with the full report expected line by line.

## Warnings of `validate`

- "Milestone M2 (M3) has no integrate step": S10a compares both doors over everything built in M1 to M3 and may repair seams, and S11 reads the whole track. A further step would read the same code a third time.

## Hand-over to Fable for the review of TAS8S11r

Tried on 23 December 2026 with `ab.mjs` in a scratch repository, three steps, both directions; the outputs were as written here. `replan` refuses while a step is in progress, and `gate` issues the next step at once unless the run is paused, so the pause comes **while the review agent of TAS8S10br** (or of the last step before TAS8S11r, if that one was replaced) **still runs, or at the latest before its gate**.

1. `node autobuild/ab.mjs pause hand-over to the Fable review of TAS8S11r`
2. When the agent has finished: `node autobuild/ab.mjs gate --wait 540`. It answers `pass`, then `paused`. If it answers `fail`: `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`, start that review again, and begin at 1.
3. Read the week's Fable usage of this account: `list_events` with kinds `["rate_limit_event"]` on this session; `usageScopes.*.utilization` is the meter for Fable, `unifiedWindows.seven_day.utilization` the week of all models (`autobuild/COORDINATOR_RUNBOOK.md`, "Reading the usage"). If the Fable meter is not there, take the larger number.
4. Under 0.70, in `autobuild/plan.json`: `models` = `["haiku","sonnet","opus","fable"]`, `max_attempts` = 2, `review` of TAS8S11r = `{ "model": "fable", "effort": "high" }`. Two attempts keep the builder on Opus.
   At 0.70 or more, or when it cannot be read: leave `plan.json` and add to `autobuild/FABLE_OWED.md`:
   `| TAS8 | TAS8S11r | independent review of what the assistant may do for a user (permissions), done on Opus at high | autobuild/archive/TAS8/reports/TAS8S11r.review.md |`
5. `node autobuild/ab.mjs validate`, `node autobuild/ab.mjs replan` (it commits and answers `paused`), `node autobuild/ab.mjs resume`, `node autobuild/ab.mjs next`.

**The way back**, only after the Fable branch, while the review agent of TAS8S11r runs or before its gate: steps 1 and 2 again (`pause back from the Fable review`, `gate --wait 540`), then `models` = `["haiku","sonnet","opus"]`, `max_attempts` = 4 **and** the review of TAS8S11r back to `opus` (`validate` refuses a review model that is not in `models`; that the review ran on Fable stands in its
report and in one line here), then step 5.

While Fable is in `models`: never `ab.mjs retry` (it builds on the strongest model). A TAS8S11r that fails twice goes to rescue; the way out is `replan` with an opus/high step, written by an opus/high agent. A third review try would also run on Fable; that is within the rule.

The way back was taken on 25 December 2026: the review of TAS8S11r ran on Fable at high (chain F, usage under 70 %).
