# Review of TADF2S04a

Paths are below `packages/server/test/advertising/platforms/meta`. No serious problem. Three places where the speaker was kinder than it should be, and
one test that was missing; all four are repaired.

## Found and changed

1. **Medium: a sale with its value under the name `won` was heard as a good one** (`speaker/results.ts`). The table of Q41.1513 has `Purchase` for a
   sale, and `won` only when there is no value. A wire that sent `won` for every sale gave no finding in `checkSpeaker`, although Meta would not count
   the value as a sale's. The speaker now refuses it; the same planted fault is found. Test: "a value under a name of our own".
2. **Low: the text in `lead_event_source` was neither checked nor heard** (`speaker/results.ts`). Any text passed there, an e-mail address too, and
   nothing showed it. It must now be the name of our tool, `ERP`, as in the wire's fixtures. Test: "an address as the name of our tool".
3. **Low: a lead id sent as the text `"#<digits>"` passed for a bare number** (`speaker/request.ts`), because the speaker marks bare ids the same way.
   It is refused now. Test: "a lead id as text in the form the speaker keeps".
4. **Low: nothing proved the next page of `listConversions`.** No fixture of the wire has one, so a dropped page there is not found by `checkSpeaker`.
   `speaker-leads.test.ts` now says a page with a next one, has the wire read it, and hears the request for the next.

No frozen contract file was changed by the step or by this review.

## Left as it is

- **For TADF2S04b:** `checkSpeaker` still cannot find a dropped page planted in `listConversions`, because no fixture has a next page and the wire
  package is frozen here. Its run that plants each fault in every operation needs its own input for this one.
- `OPEN` holds nine names, not the four the brief names. Right: `autobuild/steps/TADF2S04b.md` owns `speaker/extras.ts` and builds these nine.
- An e-mail address planted as `event_id` does not throw. It is heard as `key`, so it shows in the comparison with the input; the wire refuses such a key.
- `dayBegins` in `speaker-check.ts` takes the offset at midnight UTC. In a zone far east of UTC it is an hour off on the day the clock changes. No
  fixture has such a day, and the result would be a false finding, not a missed one.
- The speaker reads the count of `count_mismatch` from the wire's message. The step's report names this under `For TADR:`.

## Checked

- The diff against the brief, Q41.1504, Q41.1513, Q41.1551 (points 1 and 2), the nine sections of the research document and the wire's code.
- The Page rule: missing, wrong and unknown Page for the four operations; `say` cannot turn it into a success.
- 31 faults planted in a copy of the wire for the nine operations (wrong unit, time, id, Page, window of days, label, address, dropped page, zeroed
  figure). Before the repair two were missed: points 1 and 4. Now only the dropped page of point 4 is.
- No secret or personal data beyond the `example.com` people of the tests; no copied file, so no row in `THIRD_PARTY.md` is needed.

## Commands, after the changes

- `tadf2-checks.mjs tests` with `speaker.test.ts` and `speaker-leads.test.ts`: 172 passed, `ok`
- `pnpm test packages/server/test/advertising/platforms/meta`: 10 files, 2760 passed
- `tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04a`: `ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- The full `pnpm verify` was not run again: `TADF2-common.md`, section 3, asks a reviewer for it only after changes of code outside `P`, `PT` and the
  wire package, and all changes are in `PT`.
