# Independent review: chain F, keeper 52 (permissions: publishing a role that others have)

Done on Fable by an agent that did not see the work, by reading only, before anything was pushed. Two rounds.
This record is written by the builder from the reviewer's two reports. What is still open carries no steps here
(order 685); chain F's chain session has it.

Verdict of the last round: **ship.**

Changed frozen file: `docs/contracts/permissions.md` (clause §2.15), read against the code; the two sentences
added after round one were found to match it.

| No | Round | Area | Severity | State |
| --- | --- | --- | --- | --- |
| 1 | 1 | publishing beside a hand-out of roles that is under way | high | repaired, confirmed in round two |
| 2 | 1 | several roles of one holder together | medium | there before, the same as when a role is handed out; open, reported |
| 3 | 1 | a field that the write closes is not judged | low | as the contract says |
| 4 | 1 | a type that goes with its rules is judged as taking away | low | kept |
| 5 | 1 | the contract did not name the lock and deleted fields | low | repaired |

Round two also looked for two writes that wait for each other (none found) and for the other ways a role is
given (directory map, sign-on, tokens, keys, webhooks): each holds the published version while it writes.
