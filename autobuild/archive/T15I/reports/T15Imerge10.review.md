VERDICT: APPROVED

Merge 37ba2e2da (01980b64c with main 287ac68c8; base 13d894911) and d09d7607a (the hand-back only). No product code, test, check or limit of either side is lost, doubled or weaker. No change to the merge is needed. By reading and git only: no test, typecheck, check or database command was run by me.

## 1. The join
- **Blobs by script**, all paths of base, both sides and result: 354 changed by ours and 799 by main alone. Each is that side's blob, except 52 of main's under `autobuild/{steps,failed}` that are left out (F1). No path changed that neither side changed.
- **19 paths changed by both**, per line, ours + main's - base = result, except the title in `contract.test.ts`, `cache.ts` and the merge line in DECISIONS, as the hand-back says.
- **Feature keys:** 113 in `feature-keys.ts` and in the test's list, same order, none twice; the title names `invoicing.core` and main's three intake keys. No JSON key twice in `en.json` and `ar-XB.json`.
- **Limits and checks:** `vitest.config.ts`, `tools/accept`, `tools/bundle`, `package.json`, `.dependency-cruiser.cjs` and `docs/acceptance` equal main's. Main's own changes there only tighten (a11y at least 59, was 46; the import rule `blocks-formula-server`) or keep the limit.
- **Frozen contracts and migrations:** main changed no contract document, no frozen test and no migration; right that there is no merge line.

## 2. cache.ts
- **Moment: right.** Direct write: `rereadType` in `onSettled`, after the server's answer. Queue: `binding.ts` calls `readAgain` after `place(landed)` and after the item was settled, only for `applied`; the other tabs on `wrote`. A read under way that already has data is cancelled and asked again, so an older figure does not win.
- **Once: yes per call of `readAfterWrite`; not always once per write.** See F2.
- **Another user: no data comes late.** `rereadType` keeps `cache.mine()`, and `settle` in `invoicing.ts` with its case (`invoicing.test.tsx:425`) is untouched. `readAgain` has no such guard, on main neither. It only marks keys of its own tenant old and puts in no value: what is read then is answered by the server under the session of that moment. The row itself goes through `place`, which asks `namesSomebodyElse` before and after its wait. A change of user resets the queries in `followOwner`, so a figure under way for the user before is dropped.

## 3. Main's new rules and our code
- **Import rule, optional runtime members, `ValuesPatch`, `madeOn`:** met. A draft invoice whose create waited on the device is saved with version 1, not 0.
- **Connectors** (`call.ts`, `sources: ['import']`): no code in `server/src/invoicing` calls a connector. **Assistant screens** (`SCREEN_REFS`, older versions): ours registers no block.
- **`draftPolicy` in `workflows.check`:** can only hide more; it names no type, so the document types get the same rule.
- **History of a record:** key under `['records', tenant, type]`, reached by our `settle` after a posting or payment. `invoicing_payments` and `invoicing_settings` are no record types and have none.
- **Isolation and permissions:** main changed nothing in `packages/db`, `permissions`, `records`, `server-admin/src`, `docs/contracts` or the invoicing code. No new way to invoice data found. The three new sources only read a vendor; nothing starts a read yet.

## Findings
- **F1, low, not a fault of the merge.** Main has the run files of TUI02 and TUI09 (50 in `steps`, 2 in `failed`), brought by #295 against `CHAIN.md:58-61` ("they never reach `main` at these paths"). Leaving them out follows that rule, but our pull request will then DELETE them on main, and a TUI02 or TUI09 branch that merges main afterwards can lose its own briefs without a conflict. "As in every merge" is not exact: merges 5, 6, 8 and 9 left out nothing.
- **F2, info.** With offline use on, one save on screen in the tab that sends asks for the figures twice: `readAgain` (`binding.ts:676`), then `settle` in `submit` (`RuntimeDataProvider.tsx`). Our `queryFn` takes no signal, so both `calculate` calls can reach the server; the last answer stands. Many waiting lines give one call each. Main's lists and computed values do the same. Only load, no wrong figure.
- **F3, info, text.** "Before, only a direct write did" is not right: a save through the queue answered while the person waited already read the figures again by `submit` and `rereadType`. New are changes sent later and the other tabs. The DECISIONS line can be read the same way; harmless.
- **F4, low, for TUI12 and T15IS20.** Main's form now shows a default and SENDS it (TUI05S12), and works `TODAY()` out in UTC (`blocks/form/formula.ts:65`). A form with `issue_date` on it therefore sends the UTC day as if a person had chosen it. Correction 14/16 of merge 9 must say that the page sets the company's day itself; having the field on the form does not do it.
- **F5, info.** `tools/test/count-baseline.json` is main's and names the contract test by main's title, so `count.mjs --compare` will report that title as lost. No gate of `package.json` or `tools` runs it.

Open: tell the keeper before T15I's pull request merges that it deletes the 52 run files of TUI02 and TUI09 on main (F1)
Open: no test asks for the invoice figures after a write from the offline queue (hand-back doubt 1 stands); one key more in the case at `binding.test.ts:799` would do
Open: F4 belongs in the texts of T15IS20 and in the order to TUI12
Open: the test counts and exit codes of the hand-back are its author's; full verify, K1 to K7, isolation and browser suites are owed
Open: origin/main is e7da8fba17 (TUI08) by now, and the branch has 04a94aefc on top; neither is covered here
