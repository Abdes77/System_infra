# TIMPSS10, review

The load is sound: both planted faults turn KIMP4 red, and it is green without them. I changed no code of the load, so the detached run of KIMP4 and KIMP5 still counts and I started none. I made two small repairs to the measurements. One interface of the brief is still missing: `KIMP4_SEED`.

## Found and repaired

1. **Low, `tools/kpi/intake-load.mjs`: it said it counts every link and amount in the database, and did not.** The amounts were only the product's own two sums, compared with each other, so an amount read wrongly in both was not seen. The number of links was not counted. Now the amount and currency of every deal are compared in the records with what the file says, and the links are counted. Trial of 1,000 records: right. With the expected amount one unit off: `right amounts of deals: 0, not 300; no reading`, exit 1. The recorded reading of 100,000 was made before these two checks; I did not repeat it.
2. **Low, `load-once.slow.test.ts`: the command for one seed left out the check against the source.** `-t 'seed 1'` compares a stopped load only with the one nobody stopped, so a fault in both can pass. The comment now gives `-t 'nobody|seed 1'` and says why. No assertion changed.

## Open

- **`KIMP4_SEED=<n>` is not built (low).** I asked the gate again: `.env.example` belongs to TIMPSS12a, "Change nothing there". TIMPSS12a changes that file anyway and can add it: the line `KIMP4_SEED=` there, and the `SEEDS` line in the builder's report. Its brief does not say so yet. Until then only the seeds 1, 2 and 3 can be run.
- **`estimatedSeconds` says too little for a small load.** 1,000 records: it says 10 s, the load took 25.8 s, mostly waiting in the queue. At 100,000 it is right (1,000 s said, 954 s measured). The brief asks for one constant, so I left it.
- `packages/server/test/intake/zz-review.test.ts`, the scratch file of S10b's review, is still in the tree. I left it: its removal was refused before.

## Faults planted

One at a time in the source, each removed; the three source files were then compared with their copies and are the same.

| Fault | KIMP4 with seed 1 |
| --- | --- |
| None | green, 0 differences |
| A settle lost: one that was stopped is taken for done when the job runs again | red, 805 differences |
| A batch handed over twice with new command ids, when its turn runs again | red, 3,347 differences |
| One row of every batch not settled, in every load | red, 1 difference: the number of settled rows, 6,009 and not 6,007 |

- My first form of the doubled hand-over stayed green. It needed a stop inside the commit of a hand-over that the same batch then repeats, and most likely never fired with seed 1. The second form also fires after a stop before that commit.
- The third fault shows point 2: with a seed alone it was seen by one count only. The unstopped load settled 6,007 rows where the test wants 6,000, so the test against the source would fail too; I did not run that one with the fault in.

## The repair after the merge of main (6525813c23)

Reviewed: **the preview judges a row as the import now does.** No change needed.

- Main changed `dryCheck`: it now gives the defaults itself, for every kind of field and with the id of the record. The preview hands the row over as it is, so defaults are given once. Giving them twice let a default read another default, which the store does not do.
- I put the old lines back: 2 of the 3 new tests turn red (`all`, `mailless`). `needless` stays green, since it is refused for the right before any default.
- The tests compare the preview with what the store itself says to the same rows, not only with a written list.
- The second pass of a new row is checked as an update without a context. That is right: an update gets no defaults, and no plan can fill a legal entity (`targets.ts`).

## What KIMP5 does not count

Beside what the builder names (the disk, reading the files and the proposal, other workspaces, a network):

- **Updates.** All 100,000 records are new, as are the 250,000 previewed rows. A second import over linked records, whose preview reads each record, has no measured time. KIMP4 covers that it is right, not how fast it is.
- Texts, phones, e-mails and stages of the records are not compared with the file.
- The limit of 5 seconds holds for the two previews only. The load ran with the worker's own limit of 30 s; its log shows no transaction over half of that.

KIMP4 runs one job at a time. Two workers on one load are not part of it, and a stop is a thrown error, not a killed process. None of the three seeds stops at the commit that ends the load; `load.test.ts` ("a load that is stopped") stops there.

## Checks

- `pnpm test packages/server/test/intake`: 139 files, 7,658 tests passed.
- `preview.test.ts`, `preview-procedures.test.ts`, `tools/kpi/test/intake-load.test.ts`: 67 passed.
- KIMP4 with `-t 'nobody|seed 1'` after my change: 2 passed, 100 stops, 0 differences. Seeds 2 and 3 were not run again.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each.
- `timps-gate.mjs owns TIMPSS10` and `measured TIMPSS10 KIMP4 KIMP5`: ok.
- The full verify was not run.

Files changed: `tools/kpi/intake-load.mjs`, `packages/server/test/intake/load-once.slow.test.ts`. No protected file, no frozen contract file and no case was changed. Nothing was copied, so no row in `THIRD_PARTY.md`.
