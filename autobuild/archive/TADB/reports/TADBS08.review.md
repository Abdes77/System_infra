# TADBS08: review

No fault found in `src`. One gap in the tests, closed. `src` is unchanged, so the builder's full `pnpm verify` still covers it;
I did not run the full verify again.

## Found and changed

1. **Low, test only.** `setTargets` is done only when there are as many ids as rows **and** all can be read. No test needed the first
   half: with `ids.length === count` taken out, all tests passed, and an answer such as `[id, null, id]` for two rows would have been
   "done" with a place missing. The code was right. Added to `test/targeting.test.ts`: "a row without an id beside one id too many";
   it fails without that half.

## Checked

- **Without places or with the wide intent while the answer says done:** `setTargets` without a wanted place (only the value `true` of
  `hasPlace` counts), refused rows, errors without a usable `Index`, faults beside ids; `readTargets` with `null`, missing or partial lists,
  rows of another type, kind or campaign, two intents, rows not `Active`; `setIntent` with `{}` or an unreadable list. None says done.
- **Do the tests bite:** 12 deliberate faults put into `targeting.ts` and `call.ts`, one at a time, each taken out again. 11 were
  caught; the twelfth is the gap above.
- **Phone:** one example number for each of the 33 countries goes out as the digits of its national form. No refusal quotes a number.
  A number of any other country with the calling code of the country given (`+1`: Canada, Jamaica) passes, as the brief settles; the note
  says so for US and CA.
- **Brief, research document, design 14.1:** inputs, outputs, notes, and the fixtures of `setTargets` and `readTargets` agree. No fixture
  was changed, so there is no row of `CORRECTIONS.md` to look up. I did not open Microsoft's pages.
- **Outside "Owns":** only the word `export` on `readRows` and `MAX_LIST_BYTES` in `src/objects.ts`, which avoids a second reader. The
  changes under `autobuild/` in this diff are the orchestrator's (its lines in `docs/DECISIONS.md`); I did not review them as part of the step.
- No frozen contract file changed, no file was copied, no dependency added, no secret in code or tests.

## Run after the change, each exit 0

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `node autobuild/checks/tadb-checks.mjs`: `tests targeting.test.ts:18 call.test.ts:6` (1762 passed), `fixtures setTargets readTargets
  setIntent createPhone attachPhone`, `changed`, `wire`, `scope`
