STATUS: DONE

A person fills in a form on a page of a website and a lead stands in the CRM. The two halves were merged before this step; this step proves the joint and repairs what did not fit. TWS8S02m did the work, and its gate refused it for two files its plan forbade (`serve.ts` and migration 3817). TWS8S02n carries the same work over, byte for byte: `autobuild/failed/TWS8S02m.patch` applied, and the two files taken from commit 19f87c1735. No code was written in this step. The decisions are the lines `TWS8S02m` in docs/DECISIONS.md.

## What was run

| Command | Result |
| --- | --- |
| `bash autobuild/handoff/TWS8/verify-check.sh S02m` | `verify-check ok: S02m, exit 0 on b70a14fdc046990a32c64ecc28598028760ac149`; again after the tests, the same |
| `pnpm test packages/server/test/sites/entries packages/server/test/sites/door packages/site/test packages/db/test/restore` | `Test Files 79 passed (79)`, `Tests 2260 passed (2260)`, exit 0 |
| `node tools/checks/frozen.mjs` | `frozen ok: 54 frozen files match the manifest` |
| `node tools/checks/site-script.mjs` | `site-script ok: site.js 3600 of 15000 bytes gzip, 5 sources read` |

Not run here, on the track session's word, because the gate runs them: K1, K2, typecheck, lint and check. The whole `pnpm verify` ran on this very code (same hash) in TWS8S02m: exit 0, `Tests 194287 passed | 91 skipped` (`autobuild/handoff/TWS8/verify-S02m.txt`).

## Done when

Tests without a folder are in `packages/server/test/sites/entries/`.

1. **The ticket.** No answer, then a 429 of the route, then a third try: the same ticket three times and one entry. `packages/site/test/ticket.test.ts`, "keeps the ticket over a try without an answer and a 429 of the route: one entry"; the same with the real form script in `packages/site/test/client/form.test.ts`, "then the route's limit, then taken". Any other answer below 500 drops it: the table "after an answer %i of the endpoint" (200, 400, 403, 404, 422, 428, 430 and 499 drop; 429, 500 and 503 keep). The script is inside its size, see above.
2. **The privacy text.** `legal.form.keep` says in English, Swedish and Arabic: deleted after 12 months at the latest when it is not added to the customer records, else kept as long as those. It needed no change. `joined.test.ts`, "the privacy text names the months the cleaning job keeps an entry without a lead", holds the number in each language against the constant of the cleaning job. The second half of the sentence was compared by reading only.
3. **joined.test.ts**, over the real site app, the door and the queue's own runner:
   - a form with the company's questions, filled in without script, becomes one lead with one outcome: "filled in without script, as the page has it";
   - the same sending twice, one: "the same sending twice, %s" (one after the other and at once, and once more when the lead is there);
   - corrected words on a used ticket: "corrected words with a used ticket are asked about, and are then a second entry of one lead";
   - a suspect one: "a suspect one is stored, answered as any other, and makes no lead and no outcome";
   - the mode `pages` and a preview: "one only looked at, and a preview: no entry, no job, no lead";
   - a workspace in `restricted`: "takes the form and gets its lead";
   - between "sent" and the job: "a person erased: no lead comes back", and "a consent %s: the lead comes, with nothing the consent had allowed" (taken back; and the visitor deleted).
4. **Nothing twice.** Found and made one: the pattern of an id (`UUID`, three times in the lead half, now exported by `store.ts`) and the rule of a day (`isDay` in `answers.ts`, also used by `fields.ts`). A helper `lineOf` had the name of the door's `lineOf` and another meaning; it is `oneLine` now. The form tests' helpers moved to `form-support.ts`, and its `siteEntriesOf` uses the lead half's `entriesOf`. No stand-in of the other half is left: `joined.test.ts` uses the real store, job, erasure and form. It still uses a faked visitor (`fakeVisitors`, TWS1's test tool); in the suspect case and the no-answer file the door's count is given by hand. Left as it is: the one-line local type `PersonField` stands in both `index.tsx` and `texts.ts` of the form part, and a list of all top-level names of the two folders shows no other that means the same twice.
5. **The same answer, with and without a lead.** `joined.test.ts`, "is the same, after the same work, whoever is known here already": known by e-mail, by phone, with a waiting entry, erased, and unknown. Status, headers, body and the statements sent to the database are equal, for a browser and for the script.
6. **Tests and K1.** The run above covers the folders this step changed. The rest of `packages/server/test/sites` and `apps/site` was run by the whole verify on the same code. `autobuild/kpi.json` holds K1 as TWS8S02m measured it: 5621 cases, 0 failed.

## Besides

1. **Route limit, refused requests, the door's rule, waiting entries.**
   - The limit is `TICKET_LIMIT`, 120 a minute for one address at one site. `form.test.ts`, "is that of the ticket route: then 429 without a statement, to a person as a page made once": no statement, at most one page drawn for three refusals, no word of the sender in it. "No page is drawn" holds from the second refusal on; the first draws the page that is kept. A process that does not hold the site's document yet reads it once for that first page.
   - The door's rule is that of Q45.811: `joined.test.ts`, "is that of Q45.811, and the eleventh of one address within the hour is a page, stored nowhere".
   - Waiting entries: a form is bounded by the door's numbers per address and site. The limit of a day (Q45.808) does not exist yet; TWS8S04n builds it (its point 6). Nothing was added here.
2. **Without script a 429 of the route is a page** with the sentence `form.tooMany`, same status and `Retry-After`; the script gets the bare 429. Same test as above.
3. **A database that does not answer.** `no-answer.test.ts` puts a proxy before the database that falls silent before the entry is written, or after the commit went out. The person reads that nobody knows whether it arrived and how to try again (503, `form.reload`), never "sent". Loaded again, the page sends the same words with the same ticket: one entry in both cases. Cases for the script (5xx without `x-door`, so its ticket stays) and for a connection the server ends.
4. **The slow test of store.test.ts** is divided into one test for each role, state and trace. Every expectation is kept, no limit raised.
5. **The run files and reports of both halves** are in the branch.
6. **The two merges.** Each was made again by git and compared with the commit (`git show --remerge-diff`).
   - bac5a776a5: no source file was in conflict, only docs/DECISIONS.md and run files; no line of text was lost from DECISIONS and the notes.
   - 2b0ea2c34f: in code and contracts the conflicts were in docs/contracts/permissions.md (6.1 and 6.2: main's twelve importers and ours, thirteen), its contract test, packages/db/src/testing.ts, packages/db/test/tenant-tables.test.ts (the counts), sites/register.ts (an import main no longer needs left out, our two kept) and tools/contract-frozen.json. Each holds both sides.
   - What did not fit was the restore rule: main's new rule.test.ts asked that `site_entries` be refused by name. Migration 3817 does it.
7. **Tenants and visitors.** `joined.test.ts`, "a person two companies know: each gets a lead of its own and nothing of the other"; a ticket of one site opens nothing at the other. `no-answer.test.ts` finds no word of the sender in page, log or reported error.

## The source files

| File | What for |
| --- | --- |
| packages/server/src/sites/entries/refusal-page.ts (new; closed-page.ts is gone) | the three refusals that lie in no word of the sender: only looked at (403), too many (429), no answer (503). Each page is made once for a version, page and language, and kept |
| packages/server/src/sites/entries/form.ts | `sendOrTellSo` catches a database that gave no answer, by a list of codes; every other error stays a reported 500 |
| packages/server/src/sites/serve.ts | the route's own 429 is the page for a POST that asks for text/html, everybody else gets the bare one; the import has the new name |
| packages/server/src/sites/entries/answers.ts, fields.ts | one rule for a day, `oneLine` |
| packages/server/src/sites/entries/store.ts, job.ts, clean-job.ts | one `UUID` |
| packages/server/src/sites/entries/answer-page.ts | the new file name in a comment |
| packages/site/src/client/ticket.ts | a 429 without `x-door` no longer drops the ticket |
| packages/site/src/parts/form/index.tsx, sample.ts, client.ts; packages/site/locales/{en,sv,ar}.json | the state `no_answer` with its sentence and sample; a comment in client.ts |
| packages/db/migrations/tenant/3817_restore_rule_site_entries.sql | the function of 3816 whole; by `diff` the one change outside comments is `'site_entries'` in the list of point 1. Without it `erp_admin` could have written an erased entry back through the restore functions |

## Tests corrected, and why

- form.test.ts: "a door that cannot count" expects the page for a person instead of the bare 503, and "the limit of the route" a page instead of a bare 429, as the rulings ask. The cut landing is now checked by the table's own constraint read from the database, no longer by a copy of it.
- store.test.ts: divided, see Besides 4.
- erase-keys.test.ts: the statement that is to fail reads a hash as a uuid. Read as a number, about one in a hundred was refused with another code.
- lead-support.ts: the tables are counted (`analyze`) after many leads are planted, as the server does by itself a minute later.
- resume.test.ts and entry-worker.ts: a run that shares a workspace with a second process may take more passes (5,000). No time was raised.
- packages/site/test/parts/form.test.tsx and client/form.test.ts: the cases of `too_many` also run for `no_answer`; the number of samples is 6 instead of 5.
- packages/db/test/restore/{rule,functions}.test.ts: `site_entries` is one more name no restore function may touch; the texts name 3817.

Used: existing code only: `openDoor` and `kindOf` of the door, `isDbUnavailable` of @erp/db, `byteMemory` of pages.ts, `normalizeValue` of the record model, the queue's own runner. Nothing installed or copied; no search of the registry, since nothing here is a general format or protocol.

Deviations: no new code and no new DECISIONS line, as the last section of the brief and the track session ask. K1, K2, typecheck, lint, check and the whole of packages/server/test/sites and apps/site were not run again here (see "What was run"). The first refusal of a page draws it once (Besides 1).

Skipped: no live check; docs/HUMAN_TODO.md needs no entry.

Refused: nothing in this step. TWS8S02m was refused by its gate for serve.ts and 3817; the plan of this step allows both.

Other tracks' files: packages/server/src/sites/serve.ts (TWS1; the 429 and the import); packages/site/src/client/ticket.ts and packages/site/test/ticket.test.ts (TWS7; the 429); packages/db/test/restore/rule.test.ts and functions.test.ts (the restore functions; the name `site_entries`). Migration 3817 stands in the number row of the restore rule, not in this track's block.

For the chain session: a later re-creation of `tenant_fn.rule_of_restore` takes its text from 3817 and a number above it. The code is final.
