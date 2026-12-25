# Plan review, track TADL2

23 December 2026. Two critics, one round each. The step-design critic (D) and the completeness critic (C) read only; the
planning agent worked their findings in. `node autobuild/ab.mjs validate`: no errors, no warnings, 23 steps, 6 of them free.

## Step design

| | Finding | Done |
| --- | --- | --- |
| D1 | Nothing stops the run before TADL2S05 | Contract section 6: pause before the last free step's review gate, resume after the merge |
| D2 | Two steps in one working tree are unsafe | Contract section 6: the second is built in a worktree outside the repository and applied as a patch when issued; no git merge |
| D3 | "Heard as its own input" cannot hold for cut windows, hashes and nested unsent members | S04a: `unheard.json` with paths, `changed.json` whose expected value the check computes itself |
| D4 | S04 far over the size | S04a (hears) and S04b (answers); S05 depends on S04b |
| D5 | `plan_limit` is one code at two operations | S01, S06a |
| D6 | S06a did not carry the settled reading of the start table | Under Interfaces and Review |
| D7 | "Do not change" was not enforced | `protect` per step; `tadl2-checks.mjs fixtures` for S04a and S04b |
| D8 | The gates of S01 to S03 passed on the tree of today | `tadl2-checks.mjs casefiles` and `extras` |
| D9 | Reviewers might run the full verify | Contract section 1 replaces reviewer rule 4 and the prompt's sentence |
| D10 | Bid combinations no row has; ids of the manager's points | S01, S06a, S16 |
| D11 | Files shared by parallel steps | Heading in `docs/DECISIONS.md` stands; `cases/more-<step>.json`; corrections of cases wait for S05 |
| D12 | Models | S06, S15 and S21 on Sonnet, medium; a reason in one line for the free steps on Opus |
| D13 | Fable reads only | S09, S18, S19: a Fable reading into `reports/<step>.fable.md`, an Opus agent proves and repairs |
| D14 | S10 also changes `index.ts` | S10 owns it with `registration.test.ts`; S12 after S10 |

## Completeness

| | Finding | Done |
| --- | --- | --- |
| C1 | TADS's briefs at `c4575f279` name nothing of Q41.1519 | Contract section 3 says "asked, not yet"; S05 compares member by member and reports a list |
| C2 | A lost answer to `open_group` would leave money uncounted | `partial` before the request, in its own transaction; sent but not recorded counts as done; S01, S07; Q41.1588, 1589 |
| C3 | S07 needs the simulator's drafts | Moved from S08 to S07 |
| C4 | An end day that starts again, and a LinkedIn campaign alone, did not read what lies under the group | `under` in the same run for both; S01, S06a, S11; Q41.1587, 1588, 1591 |
| C5 | `tieConversion` missing among the operations whose `permission` says nothing | S01, S06a, S14; Q41.1597 |
| C6 | Pauses refused between S06 and S11 | S06 gives the final one-step pause |
| C7 | The pause instead of a refused cut only for some bases | Every basis, called from `apply-job.ts`, S08; Q41.1590 |
| C8 | `index.ts` between S10 and S12 | As D14 |
| C9 | The member for `callWire` had no step | S12; Q41.1587 |
| C10 | `DELETE` was open for connected rows | In `request.ts` or `accounts.ts` for both kinds of row; S01, S09; Q41.1586 |
| C11 | A tie could fail `create_ad_group` | `transient` in `fineWhen`, else no tie at creation; S05, S10; Q41.1597 |
| C12 | A start day that has passed when `start` is sent | "Not verified", `TADL2-2`, a case in S01, run by S07 and S11 |
| C13 | `live.json` and `raising.ts` against TADR | S05 |
| C14 | "No line goes" of the surface test | "Frozen clauses changed" names line 51 |

## Corrections in Part B of autobuild/SPEC.md

Part A and `autobuild/specs/**` are untouched, so the copy in `autobuild/specs/TADL2/` still has the old text.

- Q41.1586, "The door's entries": `DELETE` only for one object, for managed and connected rows.
- Q41.1587: three reads before a LinkedIn campaign is started alone; `under` before an end day that starts again; the optional member for `callWire`.
- Q41.1588: `partial` before `open_group`; sent but not recorded counts as done; the words and points for a LinkedIn campaign alone.
- Q41.1589: the rows "`partial` set, not sent yet" and "answer lost".
- Q41.1590, 4: every basis, called from `apply-job.ts`. Q41.1591: `under` and points 1 to 3 without the end day.
- Q41.1597: `tieConversion` as the seventh operation; `transient` in `fineWhen`.
- "Frozen clauses changed", "Lines this track adds …" (S07, S08), `TADL2-2`, "Not verified".

## Where the plan differs from the spec

- The step outline has 21 steps; the plan has 23: S04 is two, S06a (the pure rules) is new and free. **The plan's list wins.**
- The two dependency lines come in S01, not S04. S12 follows S10 instead of running beside it.
- First table of Q41.1589: "not `ACTIVE`" of a group is `DRAFT` or `PAUSED`; every other word is `changed_outside`, also beside `COMPLETED`.
- A LinkedIn campaign alone that says `ARCHIVED` is `changed_outside`: the spec names no word for it.
- S18 and S19 are steps with a Fable reading, an Opus builder and an Opus review; the outline has a Fable review only.

## Open

- Q41.1519 in TADS (C1): asked by the chain session. Without the exception of Q41.1588 the track cannot start a campaign, and S05 is blocked.
- Whether the core asks `fineWhen` for a `transient` error, and whether its rule for `DATE_TOO_EARLY` keeps to creates: S05.
