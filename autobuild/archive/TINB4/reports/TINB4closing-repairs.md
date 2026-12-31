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
  leaves fields in `merge_cursor.withheld` unfilled. `dismiss` and automatic merges are as before.
- F2: `job.ts` (`markCounts`, `claimRun`), `write.ts` (`lifted`: a status "not a fit" the inbox wrote goes back).
- F3: `match.ts` (`verifiedPairSql`, `verifiedKeySql` instead of `unprovenPairSql`), `jobs.ts`, `merge.ts`.
- F5: `merge.ts` (`strangersSql`, used by the list and by the decision).
- `api-contract/.../inbox.ts`: comments only. No output says whether a caller may merge, so none had to follow.
- `locales/en.json`: the refusal says "nothing proven links them"; the old words were wrong for a direct merge.
- `docs/`: ARCHITECTURE (this section, the row of section 10, "What an email's sender proves"), HOWTO ("Who may merge
  two leads"), DECISIONS (8 lines), F-TINB4-14 and F-TINB4-15 closed (133 findings, 123 closed, 7 accepted, 3 open).
  Their step is `TINB4S11r`: this repair has no step of its own and the check wants an id of that form.

## Decisions

1. A merge needs: the status and `mergedInto` fields open, the update right on conversations with `lead` open (asked also
   when the merged lead has no conversation), and each conversation that moves readable and theirs to update. The same
   `FORBIDDEN` for every reason.
2. Nearest rule for `sales` of the CRM template: it updates only what it owns and the ingest gives conversations no
   owner, so the literal rule would shut it out of every merge. A conversation nobody owns counts as its lead's
   owner's. A colleague's conversation refuses. `admin` is unaffected; `viewer` could not merge before.
3. A value for a field the member may not write is not carried and does not refuse: a refusal would tell that a hidden
   field has a value. The merged lead keeps it and points to the kept one; the audit row has the field ids.
   Exempt: the last message's time, preview and channel, and the channel list, which follow the conversations.
4. A mark is taken where contact facts are. A stored one ends when a second visitor joins, whoever it was made of.
5. With unproven emails only, a mark counts for the mail it was made for and ends with the next stored message.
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

## Proof

- `inbox/leads`, `inbox-leads`, `inbox-merge-rights`, `part-36`: 26 files, 1,036 passed.
- The other folders of `test/inbox`: 48 files, 911 passed. Its top level with the restore of leads, send rights, the
  unread cursor and the assistant: 64 files, 1,814 passed.
- `test/isolation`: 91 files, 4,979 of 4,980 passed; attack 8 failed because its pair shared no key. With the fixture
  repaired its file passes (67); the other 90 files were not run again after that.
- KINB14 (`INBOX_KPI=1`, `merge.test.ts`): 51 passed. KINB11 (`write.test.ts`): 29 passed. `api-contract`: 413 passed.
- `verify --only typecheck`, `lint`, `check`: exit 0. `findings --report`, `report --extras`, `frozen --reviewed`: ok.

## Not proven, and what stays

- Full verify, K1 and K2 were not run. This changes permissions, so it needs an independent review of its own.
- A member with every general right who is refused learns that some conversation of the lead is out of their reach.
- An unproven email that arrives while the marking turn runs is taken for one that turn has read.
- A sender of spam by unproven email is a new lead between their next email and the AI's turn on it.
- A role with a link rule on conversations is asked one query per conversation of the merged lead; not measured.
- `tools/test/count-baseline.json` is unchanged: tests were only added, none renamed.
