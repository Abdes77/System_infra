CHANGES MADE: one repair. Code in `packages` changed after the whole verify, so `verify-S02m.txt` no longer holds for this tree and `verify-check.sh S02m` fails until the whole verify has run again.

Changed: `packages/server/src/sites/entries/answer-page.ts` and `packages/server/test/sites/entries/form.test.ts`; one line at the end of `docs/DECISIONS.md`. No path that was closed to the builder was changed.

## Found and repaired

1. **A refused request cost database work (medium).** The brief asks that a request the route refuses costs no statement. The new page for a 429 needs the site's document, and `keptDoc` read it once for each request that came while the first reading ran. Requests the door turns away at once (400) use up the route's limit without the document ever being read, so this was open to one address. Measured with 120 such requests and then 300 at once: all 300 got 429 and cost 1,500 statements. Whoever asks during a reading now waits for that one: 5 statements, which is one reading, and none afterwards.
   Test: `form.test.ts`, "a flood of refused ones at once, before anything of the site was read, costs one reading". On the old code it failed (200 statements for 40 requests, where one reading is 5).
   One reading for a version and process stays, as the builder's report says: without the document there is no page to show.

## Read and found right

- **serve.ts.** The limiter is asked before `route.handle`, as before. Only a POST whose `Accept` names text/html and not JSON gets the page, with the same status and `Retry-After`; everybody else gets the bare 429. The form is the only POST route today.
- **refusal-page.ts.** The key of a kept page holds tenant, site, version, host, reason, page and language. Page and language are chosen from the document, so a stranger cannot make more keys. Nothing of the request is in the page or the log. When the document cannot be read, the status is answered alone. With the repair, requests that come together while the database is silent share one reading too; this case was read, not measured.
- **Migration 3817 against 3816, by `diff`.** Outside comments the one difference is `'site_entries'` in the list of point 1.
- **The plan, 298cc12c8b to fa4a86ed73, compared by a script.** S02n has the checks of S02m with its own report's name. `protect` lost `serve.ts` and `packages/db/migrations`; the patterns in its place leave open tenant files that begin with `3817`. The later steps have as many checks as before, with new ids and the mark `package_tests`. That mark lets the gate after a review skip package tests that passed on the same files. No check is weaker.
- **Merges bac5a776a5 and 2b0ea2c34f.** Every file both sides changed was compared line by line with both parents. Outside the run files the only lines missing are those that were joined: counts, the lists of 6.1 and 6.2, and hashes. In `tenant-tables.test.ts` the counts are one more than main's, for `site_entries`.
- **By hand, over the real app with a counter in memory.** Hostile words: 422, no markup of theirs in the page. A ticket of another company's site: a question, nothing stored. Another company's version: 404. Another origin: 403. Forged tenant and host headers: no effect. Both languages of a page: each in its own. The same sending 12 times at once: one entry. Six different texts at once with one ticket: one stored, five asked about. The other company had no entry, and no line was logged.
- **The ticket and the privacy text.** Only a 429 joined the answers that keep the ticket. The sentence says the same in English and Swedish; the number 12 stands in all three languages.
- **Tests.** The divided test of `store.test.ts` keeps every expectation, and no time limit was raised. Nothing that is to be proved is mocked away.

## Frozen contract files, changed by the merge of main (2b0ea2c34f), not by this step

Each has its merge line in `docs/DECISIONS.md`, and its hash is the one in `tools/contract-frozen.json`.

- `docs/contracts/permissions.md`: right. 6.1 names main's twelve importers and `packages/server/src/sites/entries/records.ts`; 6.2 has main's text whole, then the sentence of TWS8S03. That sentence was read against the file: five functions, no update, no removal, no list, no value of a record given out.
- `packages/permissions/test/contract/system-importers.test.ts`: right. Exactly thirteen entries, no expectation dropped.
- `packages/permissions/test/contract/system-importers.allow.json`: right. The same thirteen.

## Written down, not changed

- The key of a kept refusal page does not hold the site's mode. Today no request can tell: a POST in the mode `pages` ends before the limit, and the form draws the same for `open` and `presentation`. A later route with `goesOn` and a limit would need the mode in the key.
- While a document cannot be read, each refused request writes one line to the log.

## Run after the change

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/sites packages/site apps/site` | 102 files, 2661 tests passed |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `node tools/checks/site-script.mjs` | exit 0 |
| `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | exit 0 each |

Not run: the whole `pnpm verify` (the track session runs it), and `packages/db/test/restore`, whose files did not change.
