# Independent review: the events of a change go into the outbox in one statement

Commit b5eb8456a00bfcea576463497bc44e2c07180838 on 9a262aa7a4, read in the worktree, read only.
Code changed: no

## Verdict

Approved by reading. No defect found in what is stored, in which order, for which tenant, or in
what is refused. Nobody has executed the new SQL yet, neither the builder nor this review (no
database was allowed): the runs under "Only a real database can answer" must be green before the merge.

Paths without a folder are `packages/db/src/write-path.ts`; "test" is
`packages/db/test/write-path/events.test.ts`.

## Must

None.

## Should

S1. "Every event is checked before the first is written" is not true for `feed`.
   - Where: the comment at line 231, the first new line of `docs/DECISIONS.md` (19129), and the head
     of the test (lines 1-3: "all of them checked before the first is written").
   - A malformed `feed` is refused by `subjectRow` inside `writeFeed` (328-329), which runs at 346,
     after the inserts of the outbox and of `jobs.due`. A change of 2,004 events whose last has a bad
     `feed` sends its 10 statements and is then refused.
   - Nothing is kept: same transaction, same `InvalidChangeError`, the order the old code had, and
     `packages/db/test/change-feed.test.ts:333-351` holds that nothing is left. So the outcome the
     condition names ("one bad event writes nothing") holds. Its literal wording (every check before
     anything is written) holds for topic, payload and time only. The builder's report says so; the
     code and the decision do not.
   - Repair, either: say "topic, payload and time" in the three places, and that `feed` is checked
     after, as before; or run the checks of `subjectRow` over all events before `insertEvents` and add
     a bad `feed` as a fourth case of the test at line 200. The first is enough.

## Notes

N1. The audit row is sent before the events are looked at (344, then the check in `writeOutbox`).
   Unchanged, and it has to stay: tenancy.md 5.1 fixes the order audit, then `change.events(result)`.
   Moving the check in front would change a contract. The row is rolled back with the change, and the
   test says exactly this (224-226). Acceptable under the condition.

N2. The limit of 500 is not pinned. The test uses the constant for both cases (113-114), so a later
   change to 5,000 stays green. If the number itself is the condition, add
   `expect(EVENTS_PER_STATEMENT).toBe(500)`.

N3. Taking `order by e.place` out (81, 90) would not turn the test red: `unnest` gives the rows in
   that order anyway. The test does go red when the order is really wrong (ids or arrays reversed,
   parts swapped). The clause is right and should stay; it is what makes the order certain.

N4. The limit counts events, not bytes. 500 payloads now travel as one text array: at most 1 GB on
   the server and about 512 million characters in the process, where before each payload had its own
   message. It would take payloads of about 1 MB on average, 500 times in one change. The callers I
   sampled send ids and small facts. No repair asked.

N5. Two faults in one change can now report the other one first. Example: an event the database
   refuses (42501) followed by one with a bad time: before 42501, now `InvalidChangeError`. Refused
   either way. I found no test or caller that depends on it.

N6. For a payload the database refuses (for example the escape for the zero character) the code and
   the message stay; the server's context text differs, since the cast now runs in the statement and
   not on the parameter. I found nobody who maps that text.

N7. The staff topic test (232-251) proves a rule of the database (trigger and policy), not new code
   of this commit. Useful as a guard: it would fail if pointers were ever written before the rows.

## What I tried to refute, and what I found

- Order of `jobs.due.seq`: `seq` is an identity column (0201, line 16). For `insert ... select`, the
  server adds the default above the select, and a select with `order by` is not merged into the
  insert, so numbers are drawn row by row in sorted order. An insert does not run in parallel. No
  `returning` is used, so no answer order is relied on.
- Order of ids: `newId()` in event order (199); `id.ts` counts up within a millisecond and never back.
- Readers of the order: the claim (`run_at, seq`, `queue.ts:1152`; its `returning` never promised an
  order), `processOutbox` (`available_at, id`), rebuild, restore count and tenant deletion
  (`created_at, id`). All see what they saw.
- Rows of one table now come before the pointers instead of taking turns. Nobody outside sees either
  before the commit.
- `now()` is the start of the transaction, the same for every row, part and statement, so
  `available_at`, `run_at` and `created_at` agree as before.
- Triggers: on the outbox tables only the row triggers of 1124, before insert, per row; none on
  `jobs.due`; no statement triggers. No LISTEN/NOTIFY is used anywhere on this path (`queue.ts:1298`).
  The one tick per transaction (`feed.ticks`) is untouched.
- Tenant binding: `$1::uuid` from `tx.tenantId` for every row; the forced policies check each row of
  a multi-row insert. No read right on `jobs.due` is needed, since nothing is returned. No role, grant,
  policy, trigger or migration changed. The text holds no value of an event; the table name comes
  from the fixed pair.
- Parameters: 5 and 4 per statement, whatever the number of events; 65,535 is out of reach.
- Values: ran the driver's own array encoder (postgres 4.2.0, `types.js`), without a database, on JSON
  null, the text NULL, quotes, backslashes, unicode, escapes of a zero character and of half a
  surrogate pair, and empty times: read back equal; a null time stays a null, the word NULL stays a
  text. A payload is text until the cast, so it never meets the json encoder and is not encoded
  twice. `undefined` is refused as before; big integers and circular values throw from
  `JSON.stringify` as before, now before the first event is written.
- Array types: the driver asks the server for the parameter types first, because an array of texts or
  nulls has no inferred type. `$n::uuid[]` through `tx.query` is already used in `logs.ts:786`.
  The statements are unnamed (`prepare: false`), as before, so there is no statement cache and nothing
  new for a pooler.
- Keys: unique keys are `(tenant_id, id)` and `seq`; no `on conflict`, before or now. Retries: ids are
  made anew in each attempt, as before.
- Locks: the same table locks, no row of anyone else. The time limit of a statement now covers 500
  rows, inside the shorter limit of the transaction; many round trips fall away.
- No event: refused as before (line 228). One event: the same two statements and the same texts.
- Direct callers: `insertEvent` only inside this file; `writeEvent` (`jobs/src/enqueue.ts`,
  `server/src/auth/changes.ts`, `server/src/tenant-payments/prepare.ts`) is unchanged.
- Answer: `writeOutbox` returns the events, `commitChange` what `apply` returned. Unchanged.
- Statement counts pinned elsewhere: `round-trips.test.ts` and the records tests count what runs up to
  `apply`; `fanout`, `flood` and `triggers` compare two runs with each other. None pins the old number.
- Scope: four files, no frozen file, no contract. The numbers in `docs/DECISIONS.md` are right
  (2,004 events: 5 parts, 10 statements, before 4,008).
- `tsc` of `packages/db`: clean.

## Can each new test fail?

- Limit, 1, 2, 500, 501 (105): yes: old code, a wrong cut, wrong order, wrong tenant, a wrong
  default, a pointer that differs from its row. Not for N2 and N3.
- Values as given (150): yes: double encoding, a swapped column, a lost or shifted time.
- Refused before any event is written (200): yes: old code fails it, and so does a check per part,
  because the bad event is behind the first 501.
- Staff topic (232): only when the database rule or the order of the two tables changes (N7).
- Statements are counted, never timed.

## Only a real database can answer

1. Whether both new statements are accepted and give the order, the types and the times, for both
   outbox tables, as the client and as the admin role: `packages/db/test/write-path/events.test.ts`.
2. The frozen clauses 5.1 to 5.3: `packages/db/test/contract/write-path.test.ts`.
3. The change feed, and nothing left after a bad `feed`: `packages/db/test/change-feed.test.ts`.
4. The migrator role under the forced policy: `packages/db/test/write-path/pointers.test.ts` covers one
   event only. An online step with several events is not covered; the policy is the admin role's.
5. Both tables and the parts of `outbox_v2`: `packages/db/test/logs/`, and `pnpm test:logs-v2`.
6. Delivery: `packages/jobs/test/`, `packages/db/test/outbox/`,
   `packages/server/test/webhooks/flood.test.ts` and `fanout.test.ts`,
   `packages/server/test/workflows/triggers.test.ts`, `packages/server/test/isolation/`.
7. The gain itself (4,141 to about 143 statements for the receipt of 1,000 lines) is calculated; only
   the receipt's own test on its branch shows it.
8. Whether the up to about 1,000 pointers `events.test.ts` has for a moment meet another file in a
   whole run. In the files I opened, claims are limited to their own tenants or use a database of
   their own, so I expect no clash; a whole run shows it.

Open:
- S1: the words about `feed`, or the check moved in front.
- The runs above, 1 and 2 before anything else.

Reviewed: b5eb8456a00bfcea576463497bc44e2c07180838 approved
