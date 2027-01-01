# Independent review: chain E, repairs 17 (permissions: who may publish a configuration)

Done on Fable at high effort, by an agent that did not see the work and was told to break it, in a copy of
its own. Three rounds, each on a local commit before anything was pushed. This record is written by the
builder from the reviewer's three reports. Findings that are still open carry no steps here (order 685);
chain E's chain session has them.

Verdict of the last round: **it may merge.**

Changed frozen file: `docs/contracts/configuration.md` (clause §7.14), read against the code in round two and
found to say what it does, but for finding 10, whose repair round three confirmed.

## Findings caused by the change, all repaired

| No | Round | Area | Severity | State |
| --- | --- | --- | --- | --- |
| 1 | 1 | permissions, publishing | medium | repaired, confirmed |
| 2 | 1 | permissions, publishing | medium | repaired, confirmed |
| 3 | 1 | permissions, publishing | medium | repaired, confirmed |
| 4 | 1 | permissions, publishing | low to medium | repaired, confirmed |
| 8 | 1 | needless refusals of a lesser publisher | low | one repaired; the others kept, `docs/DECISIONS.md` |
| 9 | 2 | publishing answers with an error | medium | repaired, confirmed |
| 10 | 2 | permissions, publishing | low | repaired, confirmed |
| 11 | 2 | two safeguard lines without a test of their own | low | left: an earlier refusal stands before both |
| 12 | 2 | threat model did not name a test file | low | repaired |

## Findings that were there before, open

| No | Area | Severity | Proof |
| --- | --- | --- | --- |
| 5 | permissions, publishing | low | run on stacks |
| 6 | permissions, publishing | low | run in part, read in part |
| 7 | permissions, publishing | low | run in part, read in part |

## Planted faults

Round one: 32, of which 17 stayed green. The tests were added to, and the builder planted 19 again: 18 red,
one green (finding 11). Round two: 30 of the reviewer's own, 27 red; the three green are finding 11 (two) and
one that changes nothing, because row security holds there already.

## Held under attack

Another audience both ways, defaults, a role refused itself beside roles that follow it, support sessions,
the staff API, a write without a principal, and the ordinary administrator of a company on the CRM template
with its upgrades and their rollbacks.

## Not looked at by the reviewer

Whole suites and the KPI scripts (the builder ran them), the staff upgrade and restore paths, the browser's
builder, storage 2 for the reviewer's own runs, posted documents.
