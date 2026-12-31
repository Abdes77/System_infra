STATUS: DONE

Repairs of the independent review before the merge of track TINB4: F1, F2, F3 and F5, on c564237c57. All four were
real. Nothing is committed. No migration, no limit raised, no test skipped or removed.

## Reproduced first (tests written before the code; failing as the review says)

- F1: `procedures/inbox-merge-rights.test.ts` (new): 12 of 16 failed. Each role without a right got 200 and the merge
  wrote; hidden and locked fields of the kept lead were filled.
- F2: `inbox/leads/job.test.ts`: 5 cases failed: a second visitor's mark taken, a stored mark kept when a second one
  came, one that came while the model was asked, and two cases of unproven emails.
- F3: `inbox/leads/merge.test.ts`: a `shared_channel_key` suggestion of two leads with no shared key was automatic.
- F5: `merge.test.ts` and `people-key.test.ts`: a direct merge of two proven people without a suggestion got 200.

## Changed (`packages/server/src/inbox/leads/`)

- F1: `merge-rights.ts` (new), called by `decideMerge` of `api.ts` for `merge` and `suggestions.accept`; `merge.ts`
  fills only the fields of `merge_cursor.fillable` when it is there. `dismiss` and automatic merges are as before.
- F2: `job.ts` (`markCounts`, `claimRun`), `write.ts` (`lifted`: a status "not a fit" the inbox wrote goes back).
- F3: `match.ts` (`verifiedPairSql`, `verifiedKeySql` instead of `unprovenPairSql`), `jobs.ts`, `merge.ts`.
- F5: `merge.ts` (`strangersSql`, used by the list and by the decision).
- `api-contract/.../inbox.ts`: comments only. No output says whether a caller may merge, so none had to follow.
- `locales/en.json`: the refusal says "nothing proven links them"; the old words were wrong for a direct merge.
- `docs/`: ARCHITECTURE (this section, the row of section 10, "What an email's sender proves"), HOWTO ("Who may merge
  two leads"), DECISIONS (8 lines), F-TINB4-14 and F-TINB4-15 closed (133 findings, 123 closed, 7 accepted, 3 open).
  Their step is `TINB4S11r`: this repair has no step of its own and the check wants an id of that form.

## Decisions

1. A merge needs: the status and `mergedInto` fields open, the read and update right on conversations with `lead` open
   (asked also when no lead has a conversation), messages readable with their text, each conversation that moves
   readable and theirs to update, and each of the kept lead readable. The same `FORBIDDEN` for every reason.
2. Nearest rule for `sales` of the CRM template: it updates only what it owns and the ingest gives conversations no
   owner, so the literal rule would shut it out of every merge. A conversation nobody owns counts as its lead's
   owner's. A colleague's conversation refuses. `admin` is unaffected; `viewer` could not merge before.
3. A value for a field the member may not write is not carried and does not refuse: a refusal would tell that a hidden
   field has a value. The merged lead keeps it and points to the kept one; the audit row has the field ids.
   Exempt: the last message's time, preview and channel, and the channel list, which follow the conversations.
4. A mark is taken while the lead is one person's. A stored one ends when a second visitor joins, whoever it was made of.
5. With unproven emails only, a mark counts for the conversation it was made in and ends with a message in another.
6. Strangers are judged by the people on the two leads. This replaces what TINB4S08b read from the suggestions.

## Tests whose expectation changed (the old behaviour was the fault, F5)

- `inbox-leads.test.ts`: "merge joins a pair nobody suggested…" and "a decision on a listed pair does not reach…": the
  direct merge is refused first and then confirmed with the key of the refusal.
- `people-key.test.ts`: "every suggestion of a pair says the same…": the suggestion alone no longer makes a pair known,
  a shared key does. `mergeNow` (used by "changes with who is on either lead…") confirms.

Only the fixture changed, the assertions are the same:

- Leads said to share a key now do (`shareKey` of `inbox/support.ts`): `suggest` of `inbox-leads.test.ts`, "a pair not
  between strangers…" of `people-key.test.ts`, attack 8 of `isolation/inbox.test.ts` (tenants B and C).
- `strangersConfirmed: true` added to a member's merge of two unlinked people: three cases of `merge.test.ts`, the
  merge helper of `job.test.ts`, `leads-merge-shut.test.ts`, `leads-merge-refused.test.ts`.

## Proof (of the first round, on ec430ceb28; the final runs are at the end)

- `inbox/leads`, `inbox-leads`, `inbox-merge-rights`, `part-36`: 26 files, 1,036 passed.
- The other folders of `test/inbox`: 48 files, 911 passed. Its top level with the restore of leads, send rights, the
  unread cursor and the assistant: 64 files, 1,814 passed.
- `test/isolation`: 91 files, 4,979 of 4,980 passed; attack 8 failed because its pair shared no key. With the fixture
  repaired its file passes (67). All 91 files ran again after the second round, see below.
- KINB14 (`INBOX_KPI=1`, `merge.test.ts`): 51 passed. KINB11 (`write.test.ts`): 29 passed. `api-contract`: 413 passed.
- `verify --only typecheck`, `lint`, `check`: exit 0. `findings --report`, `report --extras`, `frozen --reviewed`: ok.

## Not proven, and what stays

- Full verify, K1 and K2 were not run. This changes permissions, so it needs an independent review of its own.
- A member with every general right who is refused learns that some conversation of the lead is out of their reach.
- An unproven email that arrives while the marking turn runs is taken for one that turn has read.
- A sender of spam by unproven email who begins a new thread is a new lead again until a member decides: the AI is
  paused for that address and does not mark it again.
- `tools/test/count-baseline.json` is unchanged: tests were only added, none renamed.

## After the review (of ec430ceb28: one MUST, seven SHOULD; all eight were real)

Each was seen to fail in a test first, except S4, which was a fault of the test itself.

- M1: the kept lead's conversations must be readable too, and messages with their text (`hidesText`); same refusal.
  A colleague's readable conversation on the kept lead still gives 200 to `sales`.
- S1: a mark made from unproven emails stays while its own conversation goes on and ends with a message in a
  conversation no turn marked. Tested with the AI's real turn, with one that also handed over, and with the real
  person writing in the thread they had before. The turn row has a new code, `marked_not_a_fit`, because the outcome
  is `handoff` when a turn does both. No migration.
- S2: a mark is judged by `people.proven || scope.whole` (`onePerson`); contact facts keep their own rule.
- S3: 3 statements for 1 conversation were 32 for 30. Now the count does not grow: `mayAllLinked` (new, `@erp/records`,
  beside `mayWrite`) asks for one that is not allowed, in one statement over the link rows.
- S4: the test sets a mark, then the member takes its status away and sets the same one.
- S5: without the read right the merge is refused also when the leads have no conversation.
- S6: reproduced with a visitor stored between the read and the claim. The run leaves the request open when who is on
  the lead changed, so their own message is assessed.
- S7: reproduced by binding `service` after the decision. The cursor now names the fields the merge may fill
  (`fillable`), not those it may not: it is as short as the bindings, however many fields a role locks.
- Added too: a run resumed after step 4 and after step 6's first write; a name nobody confirmed and a marked value
  where the field is locked; a cursor without the key.

Expectation changed: "The other way round only their own moves" of `inbox-merge-rights.test.ts`: `seesTestOnly` is now
refused (M1), `updatesTestOnly` still merges. Two cases of `job.test.ts` ("counts for the messages…", "is not taken
when a later message came…") kept their assertions; each new mail now has a thread of its own, as a real one has. The
roles of `inbox-merge-rights.test.ts` got the read right on messages, which they lacked.

Stays: V's answer to a mail the AI sent into a forged thread leaves the mark there, for a member to take away.

After the second look (N1): a role that reads messages only under a condition or by a link rule was let through; it is
refused now, in both directions and for both procedures (`messagesOwn`, `messagesInbound`, `messagesByConversation` of
`inbox-merge-rights.test.ts`, red before the repair).

Final runs: `inbox/leads`, the two procedure files, `part-36`, `may-write`: 27 files, 1,063 passed. Other folders of
`test/inbox`: 48 files, 911. Its top level: 29 files, 268. All `procedures/inbox*`, `assistant`, `isolation-jobs`,
`api-contract`: 58 files, 2,128. `test/isolation`: 91 files, 4,980. KINB14: 54. KINB11: 29. The three `--only` phases,
`findings --report`, `report --extras` and `frozen --reviewed`: ok. `formulas.slow.test.ts` is not in the default run.
