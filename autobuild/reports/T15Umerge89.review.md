CHANGES NEEDED

Independent review of (A) the merges c9736891fa (main c504fa1d67) and 9191736fb7 (main 37dc321c4c), (B) the joining
commit eaa0df218e and (C) the repair 65b099467e. A and B are approved as they are. C had two MUSTs, both repaired in
the working tree with tests that are red without the repair; with those changes taken over, all three are approved.
Nothing was committed. This review changed no frozen contract file. The repair of C is itself new code of this review.

## A. The merges: nothing lost

- By script, for every file both sides changed: the lines each side added that the result lacks. First merge (8 files):
  none. Second (24 files): only the `kpi.json` detail text and the two old titles of the count case in
  `packages/db/test/tenant-tables.test.ts`, replaced by the joined one. Files only one side changed equal that side,
  except `autobuild/state.json` (the orchestrator's).
- `--remerge-diff`, by hand: `DECISIONS.md` keeps both blocks; `packages/server/src/automations/exceptions.json` has both
  exceptions (`invoicing.tax_retry`; `advertising.funds`, `advertising.funds-closeout`).
- Every shared JSON file outside `autobuild/` by key (catalogs, templates, frozen list, count baseline, allow lists): no
  value of a side lost, no double key. `client-role.extras.json` is exactly the union (309 entries).
- Tenant tables, counted from the manifest: 167 = 68 restore, 80 keep, 8 guard, 9 transient, 2 counter, as the test says.
- Migration numbers: none twice in a folder. All 54 frozen files have their hash.

## B. The joining commit: the reviewed code, and it meets the new money code without a fault

- The net lines of T15US09 to T15US13 (patches) against eaa0df218e, 91 files: no line missing, extra or different; only
  `autobuild/kpi.json` of the patches is not in it. T15US08 is on the branch itself, not a patch, so it was not compared.
  `stack-09-to-13-and-required-review.patch` reverses cleanly on HEAD.
- Job accounts: `settles` holds `advertising.funds-closeout`, `invoicing.tax_record` and the payment jobs; `waits` holds
  `invoicing.tax_retry`. Both reasons stand in `packages/server/test/jobs/accounts.test.ts`.
- Deletion: main's wait for advertising money lies before the line, where `tenant_settles` is still true, so
  `invoicing.tax_record` goes on. A reference it stores late is caught by `documentsUnchanged` in the closing
  transaction (read, not run). The retained tables of the advertising money and the export columns stand side by side.
- Usage limits: the advertising money adds no item to `limits.status`; the tax questions stand alone there.

## C. The repair of the required review

### M1 (MUST, repaired): the cap did not hold many at once, nor a process that died

- `packages/server/src/invoicing/tax-quotes.ts` (`unpostedLeft`, `countUnposted`) and `post.ts` (`carryOut`), as of
  65b099467e: the counter was only read before the question and raised after the refusal. Of ten postings at once with
  four places left, all ten asked the paid provider; a script could ask without end in parallel. A process that died
  after the question left it uncounted.
- Repair, `postingQuestions` in `tax-quotes.ts`: a place is taken in one exact step before the question and given back
  when the invoice is posted or its draft waits. The shared counters only go up, so what is given back is a second
  counter, read first: never more than the cap are asked. A place that cannot be given back is logged and never makes
  a posted invoice an error.

### M2 (MUST, repaired): an outage used up the day of a caller whose draft cannot wait

- Same place: a staff member acting as a member, or an API key, is refused `provider_unavailable` when the provider is
  down. Each refusal counted, so after 20 to 200 tries they could post nothing until the next UTC day, though nobody
  had answered.
- Repair: a question without an answer gives its place back (`provider-posting.ts`, `taxForPosting`).

Tests, `packages/server/test/invoicing/us-tax/calculate.test.ts`, both red on the code of 65b099467e: "postings that ask
and post nothing end at the cap also when many ask at once, and one is counted while it asks" and "an outage of the
provider uses up nobody's day, also of a caller whose draft cannot wait". The case of the required review stays; only its
helper reads the two counters.

### What held

- Many corrected attempts: 200 a day by default, never under 20; a success gives its place back. A stale version is
  refused before the question and takes none. Two people, and a staff member beside the member they act as, count apart.
- The refusal comes after the right `post`, the version and the hidden total were judged, and tells no more than
  `stale_version` at a wrong total did. Both counters carry the tenant id.
- The retry job stays uncounted for a good reason: its attempts are limited per wait and per run, a refusal ends its
  wait, and a count would let an outage stop the person who asked.

### SHOULD (described)

- S1. All callers without a user or staff id share one counter, `nobody`, per workspace (API keys, a job acting as a
  role), as the quotes do. I found no such caller of a posting today; give it the key or role id when one is added.
- S2. `invoicing:quote.too_many_person` says "The invoice can still be posted", which is wrong for a refused posting. The
  text for that is `invoicing:issue.too_many_person`; the comment of `post` in `packages/blocks/src/hooks.ts` now says so.
  The posting screen must follow it.
- S3. Questions without an answer are not capped (nor were those of a draft that waits): during an outage a script can
  send as many as the request limits let through. An answer that is already expired and leads to a wait is not counted
  either.

## Changed

`packages/server/src/invoicing/{tax-quotes,post,provider-posting,tax-provider-engine}.ts`, the test above, comments in
`packages/api-contract/src/contract/invoicing.ts` and `packages/blocks/src/hooks.ts`, one line in `docs/DECISIONS.md`, row
UT-5 of `docs/THREAT_MODEL.md`.

Run one file at a time after the repair, all green: `us-tax/calculate` 27, `us-tax/post` 57, `us-tax/retry` 38,
`us-tax/harden` 34, `us-tax/engine` 45, `invoicing/post` 73, `invoicing/calculate` 54, `isolation/part-15-us-tax` 11,
`jobs/accounts` 8, `tenant-tables` 9; `tsc` of server, api-contract and blocks; biome of the invoicing code. Not run, as
ordered: `pnpm verify`, K1, K2, the browser suites.

## Independent check of the repair

APPROVED, no MUST. A review of 15933afdf0 that wrote none of it. No code changed; this section is the only edit.

Tried with a throw-away test against the fake provider (removed again), cap 20, and by reading:

- Order of the counters: `given back` is read first and only grows, and `asked` is raised in one locked statement against
  cap + that number, so `asked - given back` never passes the cap, whatever overlaps. By reading; the case "also when many
  ask at once" shows it for ten at once with four places left.
- Another day in between: both counters are written under the time the place was taken. A posting begun at midnight left
  1 and 1 on the same day.
- Twice, or of another posting: the places are a list of the one call, taken off before the write; a second giving back
  finds none. A failed write is not tried again, so it errs towards counted.
- Neither refusal nor success (the adapter throws; a database fault after the question; a commit whose outcome is
  unknown): stays counted, one place. The repeat of the command then asks nobody. An error of the counter itself stops
  the posting before the question.
- A repeat after the posting: no question, no place.
- Two questions of one posting: staff, both answers expired: 2 counted; expired and then no answer: 1 counted, for the
  second alone gave its place back; a person, the same: the draft waits, 0 counted. `unanswered` always meets the place of
  its own question: `waiting` is only ever said after the adapter was called.
- The retry job has no counter, and its wait limits it. `postInvoice` has one caller, `invoicing.documents.post`.
- Readers: no procedure returns these counters; they are reached through the platform functions granted to the two server
  roles. The refusal names the person's own cap only.
- The log line holds the workspace's id and the error's class name: no message, address, account or person.

SHOULD (described, not repaired):

- S4. The same command sent many times at once: every call asks, one posts, the others are answered as its repeat and
  give their places back too. Ten at once: 10 questions, 1 invoice, 0 counted (six with commands of their own: 5 counted).
  Row UT-5, "that posted nothing", is not exact there. Not without end: each round costs a real, numbered invoice, and
  no more than the cap are in flight. Repair: `writePosting` says whether it posted or met a `Replay`, and only the
  first gives back; or say it in UT-5.
- S5. A question in flight holds a place, so somebody close to the cap who posts several good drafts at once can be
  refused `too_many_person` although the places come free a moment later. Nothing is lost; the same call again posts.
- S6. The giving back is awaited after the commit: with a slow database the answer of a posted invoice comes later.
- S7. Head of `tax-quotes.ts`, "A posting and its retry never come here": true of the quotes' caps only, for the file now
  counts postings as well.
- S3 above stands: a question that ran into the time limit gives its place back, though the provider may have
  calculated, and charged, it.
