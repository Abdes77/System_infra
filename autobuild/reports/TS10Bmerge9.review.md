APPROVED

Independent review of the merge `3cdeab86c5` (track `19d657ef74`, main `2efc83bb8f`). The reviewer did not make it and formed a view from the code before reading `TS10B.merge9.md`. Nothing was changed but this report.

## The merge

- `git show --remerge-diff` and the diff against each parent, read for every file in conflict: no line, test, assertion or decision of either side is lost or weaker.
- Documents, compared line by line as sets with both parents. `DECISIONS.md`: every line of both is there; only lines that stood twice went. `FINDINGS.md`: one older wording of TSI1-merge2-F1 gave way to the track's longer one, and three lines are gone that main itself removed. `HOWTO.md`: main's stricter wording. `BUILD_REPORT.md`: the count line is written anew.
- Contracts: `tenancy.md` and `records.md` are the track's text; main's only change to them (`tenancy.md` 2.5) is in it word for word. The CONTRACT record is a `merge of:` record and names both hashes. The text says what the code does.

## The reply job and the lead job while a type is being moved

Every path of the task was followed in the code. No message stays unanswered for good, no lease is kept, nobody is told twice or never, no reply goes out twice, and no conversation is handed over because of a move.

Tried with tests of my own (a real placement in `switching`; not kept, for they found nothing):

| Tried | Result |
|---|---|
| The move begins between the turn's change and the record of its message (a trigger on the turn row starts it), for a reply, a handover and the AI limit | Turn repaired, lease back, `again`. After the move the reply and the limit's notice go out once; the handover stands, staff were told once, the customer gets no text |
| A cancelled meeting nobody was told of and a meeting to take back, while the bookings move | Nothing during the move; after it the one is taken back and staff are told of the other, once |
| The conversations, not the messages, begin to move while the model writes | The reply and the handover go out, once |
| The answer to a start word while the messages move | Refused and repeated; one answer after the move |
| An event an hour old with nothing moving, run twice | One reply, one turn |

The tests of the merge were tried by breaking the code: without the question before the claim 2 fail (`callers.test.ts`), without the one inside the change 5, without giving the lease back 8, without the age of the event 1.

**The age of the event** is right as the sign of a repeated run. A first run that waited long only does what a repeated run does: it looks for meetings that were left, and finds none. A process clock behind the database's can miss a repeated run; the sweep then sees to the meeting after ten minutes.

**The two leftovers are acceptable.**

- A move that begins between the change and the record: the gap lies between two transactions that follow each other, the handover was the turn's own decision, and staff know of it. Any refusal of the store at that place ends the same way without a move. Closing it needs one transaction for both.
- The late notice of a cancelled meeting: it needs a run that died before it told of a cancel, a second meeting to take back, and a move of the bookings. The notice comes after the move and is not lost. To tell it earlier, the run and the sweep would take the lease during the move, for little.

**A cost that stays:** while only the bookings move, a turn that wants to book asks the model again once a minute. It ends with the move and counts against the daily limit.

## New code of main

Searched in the added lines of main: SQL on `records`, `records_v2`, `record_index` and `record_index_v2`, lists of the tables of schema `tenant`, and every `catch` round a record write in a job. Nothing was missed. `mayAllLinked` asks `tableOf`; the migrations 3811 to 3815 know placed tables; `record_versions` is shared by all types; the record writes of `leads/` pass `RecordTypeMovingError` on.

## Run

On a scratch database of this review (309 migrations, `logs` = `legacy`), without the global setup.

| Command | Result |
|---|---|
| `packages/server/test/inbox` | 1,654 passed (94 files) |
| `packages/server/test/records-moving` | 38 passed (6 files) |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 54 files match and are reviewed |

## Not verified

- The full `pnpm verify`, the browser suites, `pnpm test:moved` and `pnpm test:split`: they use the shared databases.
- The other suites the merge's report lists (records, isolation, restore, lifecycle) were not run again.
