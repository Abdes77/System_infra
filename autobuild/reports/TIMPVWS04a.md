STATUS: DONE

# TIMPVWS04a · What changed

Attempt 2. The work of attempt 1 was read through and kept as it was. This attempt changed one thing: the assertion of `stops.test.ts` that the brief now allows. The report of attempt 1 was no longer in the working tree, so this one is written from the code and from runs made now.

## What is there

- `from.ts`: `readFrom`, from where each object of a run of changes is read.
- `gone.ts`: `noteGone`, `notGone`, `goneOf`, and two helpers: `unstage` (a deletion takes a staged row out) and `forgetGone` (a new start takes the ids away).
- `object.ts`: `from` is set when the table is opened; a read of changes that the vendor cannot keep to starts again as a whole read; older rows of a `full` source are recognised.
- `save.ts`: rows, deletions and their counts in the commit of the page; the time and mark kept for the next read at the end of an object.
- `collector.ts` and `outcome.ts` needed no change.

## The correction in `stops.test.ts`

"CW19: a `since` that was kept goes with the table" asked for no `since` at all. It now asks that what stands has the account of the second read (`4711`; the planted one had none) and a time that is not the planted one. 6 lines added, 2 removed, no other test touched. With the call that keeps the time taken out of `save.ts` for one run, this test failed and was the only one of its file that did; the call was put back and the file compared equal.

## Done when

The gate was run once with the plan's own command (`timpvw-gate.mjs tests --wait 1800 <changes, read, stops> 45 'CW25:' ... 'twice in a row:'`): `186 tests passed`, `timpvw-gate tests ok`, exit 0. It also requires each title word below.

- **`changes.test.ts` passes; CW25 to CW30 and CW41 in titles; `since:`, `mark:`, `full:`; `twice in a row:`; `swept:`**: that run.
- **`said nothing:` and `kind changes:`**: that run.
- **Moved between two Outlook folders is a row, deleted during the read is not**: "CW28: Outlook: moved between two folders is a row, deleted during the read is not", in that run.
- **`20 stops:`**: that run. The seeded read with 20 stops gives the same rows and deleted ids as the one with none, and both equal what the test works out from the story itself.
- **`static` exits 0**: `node autobuild/steps/timpvw-gate.mjs static`: typecheck, lint and check each exit 0, `timpvw-gate static ok`.

Besides: the other tests of `test/intake/` and `test/intake/connected/`, through the gate: `1047 tests passed`, exit 0. `timpvw-gate.mjs paths` and `lines 10 .../stops.test.ts`, with the plan's arguments: ok. Not run: `stops.slow.test.ts` (a hundred stops, CW13) and, as the brief says, `pnpm verify`.

Rule 14: no search outside, since this is platform-specific code. Used of this repository: `readSlice`, `askPage`, `addSourceInfo`, `stagePage`, `rowBytes`, `beginObject`, `sinceOf`, `keepSince`, `isSwept`, `startAnew`, the restarts of S04, and the exported fakes. Nothing was copied and no dependency added.

Deviations: each has its line in `docs/DECISIONS.md`, section "Final build, track TIMPVW".

- The newest run that is done and read the object to its end decides. Where it kept nothing, the read is whole; an older run that kept something does not stand in. The brief's "newest run that is `done` and kept one" could be read otherwise, but then a read after `changes_not_kept` would not be whole.
- An object that was started again in a run is read whole, whatever started it.
- How a source tells changes is asked only when a page brings a row older than `since.at`, and the page is then read again. The answer stands in `ObjectPlace.asking`, because `state.ts` is frozen here; a member of its own would be clearer.
- A source that does not say how it tells changes gets every row staged.
- `goneOf` also answers null when the ids on record are not as many as the run counted.
- `rows_repeated` is counted page by page, no longer at the end.
- `goneOf` takes a read transaction or a write one (`TenantReadTx | TenantWriteTx`), where the brief writes `TenantTx`.

Skipped: none.
