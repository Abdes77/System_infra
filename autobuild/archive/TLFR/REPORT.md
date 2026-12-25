# Track TLFR: report

Closed 23 December 2026. The track had no `plan.json` and no steps of `ab.mjs`: it was one design session, so there is no `state.json` here.

## What it left in `main`

| Where | What |
| --- | --- |
| `docs/design/part-39.md` | The design. It replaces the one of pull request 50 |
| `autobuild/specs/TLF{K,C,G,S,M,W,P,E,L,N,V,Z}/SPEC.md` | 12 build tracks, 147 steps (the old design: 17 tracks, 303 steps) |
| `autobuild/specs/part-39/HANDOVER.md` | What the part asks of TADY, TADS, TADA, TADP and TADO |
| `autobuild/specs/part-39/DESIGN_REVIEW.md` | The review on Fable, all looks |
| `autobuild/tracks/part-39.json` | The tracks with needs and steps |
| `docs/DECISIONS.md`, "Part 39 (redesign)" | The choices, with what was rejected and why; the owner's words of 22 December, carried over from the old branch |
| `docs/OPEN_QUESTIONS.md`, C19 to C24 | Six questions for the owner, each with the default that is built |

## How it was reviewed

- **The one review on Fable** (`autobuild/COORDINATION.md` section 13, point 4), by a reviewer that did not see the work. First look, head `e7ae385db`: 26 findings, 4 of
  them blockers. Second, head `cff298303`: 11, 2 blockers. Last, head `b63a8b60a`: "cut into tracks: yes", with seven points of text.
- **An agent that made none of the corrections** read them after each round, until it knew of nothing serious that was left. It walked the money by hand; the
  Fable reviewer also simulated it. Neither found an order of events that spends an amount twice.
- **A comparison with the code** (35 points) and one with the faults found in part 44 (23 faults) came before the second look.
- **Read by nobody but the author:** the commits after `b63a8b60a`: the seven points of text, TADS's step numbers, and the points that TADY, TADA and TADO asked for.

`node tools/verify.mjs --only check` exits 0 on the last commit. No other command applies to documents.

## Not verified

- The law: how each row was read stands in design section 6. A lawyer answers the ten questions of section 6.4 before the first letter to a country.
- How many businesses in the open data have a website or a telephone number was open when the track closed. TLFC has counted it since (`docs/research/finder-places.md`): of the 25.2 million
  places kept in the eight open countries 69.5 % have a website and 87.6 % a telephone number; no country is under a fifth.
- The cost and the seconds of the AI for each business, and how often businesses answer.
- What was not built in part 41 when this was written: marked **[41]** in the design.
