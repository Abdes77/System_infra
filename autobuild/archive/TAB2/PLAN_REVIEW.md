# Review of the plan, track TAB2

Round 1, 23 December 2026. Three read-only critics (opus, high): completeness and architecture (13 findings), step
design (15), model, effort and cost (14). Each finding was checked against the code before it was applied; the chain's
track session decided the points marked (decided). `node autobuild/ab.mjs validate`: 0 errors, 0 warnings.

The command lists of `plan.json`, `notes.session`, were played through with `ab.mjs` in a scratch copy with empty
checks (review switched to fable and back, a failed review, a sonnet step that fails, a retry, a block), and the merges
were tried there with the real branches.

## Completeness and architecture

- A1 MUST (S03a, S03b, S07a, S07b): applied. Due units are asked for by the kinds that have `measure`; `again` only after progress; failing tests left out; cases in both homes.
- A2 MUST (S02a, S05a to S05d, S10a): applied. Events `refund.updated`, `refund.failed`; source `refund_failed`; M7; three stories; HUMAN_TODO 43-2.
- A3 MUST (S05d): applied. The cursor keeps the oldest open event; reported and given up after 30 days; case "a company set up on day 5".
- A4 MUST (S05e, S10a, S05c): applied, in the new step S05e. Only invoices are read before a deletion: a later refund finds its person through the stored invoice (M14). Best effort, 10 seconds, never blocks (decided).
- A5 MUST (S10a, S10b, S01a): applied together with D2. One past window of 385 days, one table of rates, ids with the seed, payment dates in the past.
- A6 MUST (S05d): applied. One event is the unit of work, with 5 seconds and the margin left; the cursor moves after each.
- A7 SHOULD (S04a, S04c, S01b, S07a): applied. `ended_at` is the clock of an ended test; one event `figures_closed`; story FS16.
- A8 SHOULD (S03a, S03b, S10c): applied. The kind is asked without a lock; the write locks, compares and adds; the fault is now `no-comparison`.
- A9 SHOULD (S02a): applied. Any stored row of the invoice names the owner; a tenant that is gone after the lock gives a row without a tenant.
- A10 SHOULD (S01a): applied. The sign of the sum is checked; a story refunds an invoice with a negative line.
- A11 SHOULD (S04a, S06b): applied. Goal keys of more than 72 characters or with `:` are refused at the start, in this track's line; `checkTest` belongs to TAB1.
- A12 SHOULD (S07b): applied as a report by code and kind once a day; no fleet alert, because the platform holds no figure of a tenant; written as a decision.
- A13 SHOULD (S07b, S09): applied (decided): one connecting line per home when TAB3's watch.ts is in the tree and TAB3 does not connect itself; otherwise TAB3 connects. No file of TAB3 is changed.

## Step design

- D1 MUST (S12): applied. `skip_verify`, the recorded run and the three phases, as TAB1S13.
- D2 MUST (S10a, S10b): applied with A5; a test over 1,000 seeds.
- D3 MUST (S10a, S10b): applied. `{ company }` in the deliveries; S10b may correct the generator with a hand calculation and the line `Generator changed:`, which the money review judges (decided).
- D4 MUST (S01a, S10a, S05a, S05b): applied. `autobuild/steps/tab2-types.json` and `tab2-checks.mjs types`; tried with a wrong Stripe field, which fails.
- D5 MUST (S05b): applied. No `fast-check`; the seeded source of packages/ads-signals.
- D6 MUST (S01b): applied. `open` takes state, winner, `watchFrom` and dropped versions; `keep`, `kept` and `end` added.
- D7 SHOULD (S03a, S03b, S10c): applied. Option `size`; slices of 10 to 20 units; at least 1,000 overlapping slices, else the run is broken.
- D8 SHOULD (S10c): applied. Fault runs of 200 histories with 40 kills, stopped at the first find; two checks of 900 s.
- D9 SHOULD (S10c, S09): applied. S10c stands before S09, S09 depends on it, repairs with a test are allowed.
- D10 SHOULD (S05d): applied. Without a finished pass 30 days are read; named case.
- D11 SHOULD (S10b): applied. Line `Rule changed:`; the track session edits the rules file while the run is paused.
- D12 SHOULD (S01b): applied. The dependency of server-admin, the lockfile, `check:imports`.
- D13 SHOULD (S05b, S06a, S01b): applied. Ranges in `named` (`MS01..28`), so every story is asked for.
- D14 SHOULD (order, rescue): applied in `notes.session`, 3 and 4. `top opus` is not needed any more: plan.models has no fable.
- D15 SHOULD (`reading` for S12): applied. Test files are left out there too.

## Model, effort and cost

- C1 MUST (all): applied. plan.models without fable; `fable <step> on|off` for the two required reviews; the pause stands before the gate.
- C2 MUST (S12): applied with D1.
- C3 MUST (merge points): applied. Three merge points, each at the end of a review, with the pause before the gate; exact commands.
- C4 MUST (S10b): **rejected** (decided). The chain session's instruction for this track orders one independent Fable review of what touches money, here what each company paid, before the merge. The instruction is quoted in `notes.session.1_review_f.why_money_on_fable`.
- C5 MUST (S10b): applied. The histories are played once and compared with every fault.
- C6 MUST (S10c): applied with D8.
- C7 MUST (S11): applied. Opus, high.
- C8 SHOULD (order of part C): applied: S01b, S02b, S06a, S04a, S06b, S03a, …
- C9 SHOULD (Fable usage): applied. The method and the scope of the runbook stand in the list.
- C10 SHOULD (S07a, S07b, S09): applied. One opus review of both ticks for correctness; S09 asks about isolation only.
- C11 SHOULD (S05c): applied. No review of its own; its questions moved into the money review.
- C12 SHOULD (S10b, S09): applied. No full verify by a reviewer; the runs of S02b and S11 cover the changes.
- C13 SHOULD (S10a, S10c): applied. No full verify; S10c runs KTB 10 with 40 histories, unrecorded.
- C14 SHOULD (S08, reading lists): applied. S08 on opus, high; Stripe's fields stand in TAB2-money.md with a `grep` for the rest; S12 reads the reports by a command.

## Added while the findings were applied

- From TAB3 (S04a, S04c, S12): it builds the whole `Verdict` of `nextMove` from the report. The names `verdict`, `winner`, `drop`, `leads`, `leadsDiffer` are fixed in both homes and for `watchedBy: 'kind'`; a test type-checks that object as `Verdict` and gives it to `nextMove`; S12 writes the DECISIONS line on `drop` and `missing`.
- Merging with git's rename detection would move this track's briefs into the archive of TAB1 once TAB1 archives its own; the merge command switches it off.
