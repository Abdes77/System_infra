# Third review of the TAS5 plan draft (plan-draft-2)

Read only: the repository, both installs. No test, gate or database command was run.

## install-1: may go in after finding 1

**1. MUST · `steps/TAS5S11r.md` line 49 (Clause) and the check of S11r in `plan.json` that greps it (both installs).**
The new wording ends "a block whose filter holds any other value goes". For a calendar that is not what the code does:
`SCREEN_REFS.calendar` has one filter for each entry of `sources`, `takeOut`/`valuesStay` judge each entry as a unit of its own, and
TAS10 pins it ("dropText takes only the entry of a calendar that has a free value", `screens.test.ts:1891`): the entry goes, the block
stays. The clause is frozen and the gate holds it word for word, so neither builder nor reviewer could mend it later without a new
contract line. Correction, in both places: replace
`; a block whose filter holds any other value goes.` by
`; a block, or the entry of a calendar, whose filter holds any other value goes.`

**2. SHOULD · `steps/TAS5S11r.md`, "Done when", the preview.** `previewRoles` (`context.ts`) ignores `x-config-preview-roles` without
a word unless the workspace has the feature `builder.role_preview`; `share_preview` proves only that `x-config-preview` counts, so the
case "as the roles of an admin" could stay as empty as the test it replaces. Add after "`share_preview` to the same caller": "; the
workspace has `builder` and `builder.role_preview`, and for the roles header show it too: `config.resolved` answers that caller as the
admin's role with it and not without it".

Looked at, no finding:
- The rest of the clause is exact: `literalStays` keeps a date, a time, yes or no, an option of the field (`own.options`), a record the
  viewer's store returns; text, numbers, money, users, units, files and addresses go; `now`, `today` and `user.id` are no written values.
  D15 decides just this, and a contract may name it. No conflict with `docs/REQUIREMENTS.md` (section 20: what the viewer's permissions
  allow; no personal fields, D16): a date in a filter is what the sender asked, not a value read for the viewer.
- Floors: today 21, 10 and 4 cases; the brief names at least 5, 1 and 2 more: 26, 11 and 5 can be reached.
- S11m: protect list, the two diff checks and the floors hold. `move-decisions.mjs`, `guard.sh` and the commands fit the state
  (`TAS5S11r`, phase `build`, attempt 3; the install waits for `rescue`).

If finding 1 is taken, `steps/TAS5S11r.md` and `plan.json` change in both installs: pack both again, or `guard.sh install-2 install-1` will name them.

## install-2: no MUST of its own (it carries finding 1 in its copies)

**3. SHOULD · `steps/TAS5S14r.md`, "Read" line 1 and the list "For the independent reviewer".** Both send the reader to "clause 5.7 in section 6" of
`docs/design/part-46.md`, whose words ("no ... typed filter value") were left behind on purpose. The reviewer would measure the code by a rule that no longer holds.
Correction, both places: "clause 5.7 in `docs/contracts/permissions.md` section 5 (the sentence in section 6 of the design is the older one and does not count: D15)".

**4. SHOULD · `steps/TAS5S28.md`, "Take back".** (a) A round of the list that began before the take back can answer after it and writes the old row back: the old badge with
"Take back" again; when that answer holds no share that is `sending`, no further round comes and it stays so. (b) After `setQueryData` on the state alone the addresses go on
saying "waiting", though they were cancelled. (c) Nothing says what happens when the dialog is closed while the call runs and the call then fails.
Add: "A round of the list under way is cancelled (`cancelQueries`) before the row is changed, and the list is asked once more after the answer. A failure that arrives after the
confirmation was closed is said in the status line of the page." Two cases more in `describe('own shares')`: a round begun before and answered after the take back leaves
"Taken back"; closed while it runs, then an error: the text is on the page. Floor `own shares` 19 to 21 (S28, S14r).

**5. SHOULD · `steps/TAS5S19.md`, item 6.** "Any other answer of the server: one general text" also takes a 5xx, a 502 or 504 of a proxy included, after which the share may exist
(`endedWithoutAnswer` in `data/errors.ts` calls everything with a code or a status an answer). Somebody told that it failed closes the form, opens it again, gets a new command and
mails up to five people twice. Correction: "**No answer at all, or a 5xx**: 'It is not known whether ...'", and in the case of the network one stand-in more that answers 503.

**6. SHOULD · `steps/TAS5S19.md`, item 1, the sentence on the link.** `literalStays` also takes a block filtered by a chosen person, unit or file. Correction: "nor any part filtered
by a number, an amount, a typed text or a chosen person; a date in a filter stays".

Looked at, no finding:
- The ten findings of `plan-review-2.md` are all in, as asked: S22 (signal as today), S25/S28 (words for `unconfirmed`), two installs, S27 (`hiddenFor`, gaps, floor 38, own filter
  checked first, line above the bounded lists), S25 depends on S24, S12r's entry of today, S24's pattern with its three examples, S26's optional `tookNothing`.
- `commandId` and the comparison by content fit `createShare`; `networkMode: 'always'` is right (neither query client sets a default for mutations, F-TAS5-13 is true); the failed take
  back matches `revokeShare` (a second call writes nothing).
- S18: the app's own client has `refetchOnWindowFocus: false`, `always` turns the re-read on reconnect off, the router does not preload: one call at a visit holds, F-TAS5-12 is true.
  **Leaving S2 out is right**: nothing new is shown, each new opening is refused, no requirement asks for more, and S14r rates it.
- S28: `bundle:report` builds with the manifest, its keys are relative to `apps/client`, and a page drawn into the shell or into another chunk turns the check red. Protect lists of S19
  and S28 leave open what they own and nothing about sign-in.
- S20: the added size changes and the aborted call cost seconds; the gate measures 120 s for the test, the suites have 189 s (a11y) and about 310 s (e2e) of room at the last reading.
- Floors: S18 17, S19 23 and 24, S28 19 and 25 can be reached from the cases named; S14r and S16r hold the last value of each. Every step stands after what it depends on.
- S14r: its questions and its reading list cover S11m, S26, S27 and S28.
