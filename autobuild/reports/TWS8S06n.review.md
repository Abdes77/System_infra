Changed outside autobuild/ and docs/: yes, one test and no product code: `packages/server/test/sites/entries/lead.test.ts`. The result of the whole verify (`verify-S06.txt`) is void by it.

Frozen contract file changed by the step: `docs/contracts/permissions.md`, clause §2.18 ("Who applies it", three system policies instead of two). **Approved.** The reasons are under "Offers"; its hash is the one of the record line in `docs/DECISIONS.md`, and `node tools/checks/frozen.mjs` is green. This review did not change it.

## Found

1. **Changed. Low: nothing held the way a new lead's number is written.** The step may change no written value, and the brief asks the reviewer to write the phone as typed. With that mutation in `entries/job.ts` all 570 tests of `sites/entries`, `sites/door` and `procedures/site-entries` stayed green, and so did KWS8. New case in `lead.test.ts`: "writes the number of a new lead in E.164, whichever way it was typed". It is red with the mutation (`0046702000060` instead of `+46702000060`) and green without.
   KWS8 stays green there rightly: every writing is searched for, so nothing is lost, doubled or changed. The form of the number is no part of its target, so the judge was left as it is.

No fault was found in the code of the product or in the measurement.

## Offers (`entries/records.ts`, §2.18)

- No entry is lost or fails for good: the store refuses before it writes, `makeLead` answers `refused`, the entry waits with `lead_refused`, and the daily walk, a publishing, a changed setting or "accept" queues it again. Two entries of one person end as one lead.
- A lead that is there is found, held and linked with the policy that is not narrowed. Only `makeLead` narrows, and it has one caller, `makeLeadOf`, outside every transaction.
- A lead the same command made before and somebody deleted stays `gone` under an offer that leaves the kind out, and is not made again: the repeated command is seen before the right is asked for. Tried with a test of my own, taken out again.
- Kinds that cannot be read throw, as in the two other files; the job is tried again, and the entry waits with `job_failed` if that goes on.
- The sender learns nothing: the answer is given when the entry is stored, before the job runs. Staff read "the lead could not be saved", which does not name the offer.

## Numbers (`entries/keys.ts`, `read.ts`)

A script over 69,903 valid numbers, made from the sample mobile number of each country (taken out again):
- 0 of the searched forms had another key than the number itself, and 0 keys differed from those the code before this step makes.
- At most 8 forms for one number. 0.045 ms to make the forms, 0.003 ms for a key; each candidate is compared by its key alone. `samePhone` does the same.
- Not found: only numbers with a telephone carrier's code in front, in Brazil, Colombia, South Korea and also Bolivia, which the builder's list does not name. Accepted as a known limit.

## KWS8

Read: the judge, the child, `kws8-process.ts`, `kws8-site.ts`, `kws8-jobs.ts`, `kws8-seams.ts`, `kws8-database.ts`, `kws8-people.ts`, `kws8-visitors.ts`, `kws8.mjs`, most of the plan. Of `kws8-faults.ts` and the judge's tests only the output and the names.

- The judge imports nothing of `packages/`. It goes by what was typed, what was answered, the rows, and a log that triggers write.
- The kills at `row`, `commit` and `done` are made while the change stands still in the database, and the database is asked afterwards whether it was rolled back or committed. Those at the other seams are made by the process itself.

Each with `--seed 5 --histories 60`, about 25 s:

| mutation | KWS8 |
|---|---|
| none | passed, 23 faults planted and seen |
| the unique command away | red, 49 stored twice |
| the person's lock away | red, 1 lead doubled: a narrow margin with 60 histories |
| "sent" answered before the commit | red, 18 lost |
| the job writes a field and the version of the lead | red: every lead "written again"; the run stops at its proof, before it counts |
| `visitorNow` out of the job and out of `recordSiteOutcome` | red, 3 traces |
| the search forms as before this step | red, 8 leads doubled |
| the phone written as typed | passed, see "Found" |

My first try at "the job writes a field" passed because it wrote to the wrong record table and changed no row; the row of the table is the second try, which checks that it wrote.

## Browser

`pnpm test:e2e e2e/sites.spec.ts`: passed once, 48.5 s. With the scripts of the form's page blocked: red, at the thanks. `node tools/checks/e2e-gate.mjs`: exit 0. `removeSite` locks the entries before it deletes them, and a job that comes later makes no lead.

## The three repairs of the track session

- `packages/db/src/person-tables.ts`: right, the same eraser as `site_outcomes`. Nothing in `packages/*/src` outside `sites/` calls `eraseSitePerson` yet; that was so before and is T12I's.
- `packages/server-admin/test/sites/whole-way.test.ts`: right. It asks for exactly `sites.entries.resume` and no more, and every later list is as strict as before.
- `packages/db/test/workspace-names-held.test.ts`: right. It makes only the plan it needs and changes none that is there.

## Ran

- `sites/entries`, `procedures/site-entries`, `test/offers`, `whole-way`, `workspace-names-held`, `person-tables`, `sites-forms`, with the new case: 40 files, 528 tests passed.
- `pnpm typecheck`, `pnpm check`, biome on the changed file: exit 0.
- Not run: the whole verify, KWS8 with 1,000 histories, KWS9, the rest of the gate's test group. The builder's figures for those are read, not repeated.

All mutations are out again and no server runs. Nothing was copied from elsewhere. Refused: none.
