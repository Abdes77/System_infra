# TADF2S02a: review

No fault in the code of the step. Two weak tests, both in `packages/ads-wire-meta/test/dsa.test.ts`, repaired. No source file changed.

## Found and changed

1. **Low, a test that did not prove its title.** `dsa-set: a name that is only other blanks throws` held two ordinary spaces, the same as the case above it. It now holds a no-break space and an ideographic space (`\u00a0\u3000`). The code already refused them. Proof that the case now counts: with a check for plain spaces only in `sendable`, it is the one test that fails.
2. **Low, an assertion that said almost nothing.** For an answer with the account's id beside status 500 the test only wanted a class other than `permission`. It now wants `transient`.

## The question of the brief: does a wrong answer read as "both missing"?

17 answers beyond those of the step's tests were given to `readDsaDefaults`.

- Errors: a name that is `false`, `0` or an object; cut JSON; HTML; status 302; an id with a space, in a list, one level deeper or named `ID`; an empty `error` beside the id.
- A blank name reads as a blank text, not as none. The frozen `names.json` has cases for blank names.
- Three read as both missing, all with the right account's id at the top: `{"id"}` with status 204, the names one level deeper under `data`, and a name under `Default_dsa_payor`. No page of Meta shows such answers. Apart from the status they say what an account without names says (`answer-absent.json`), so nothing was changed.

## Checked

- Both pages of Meta were read again on 23 December 2026: the read of the two names and its example answer, both or none, two empty texts unset them, `success` as the return type of an update; the edge `page_backed_instagram_accounts`, its repeat, the empty response, `instagram_user_id` beside `page_id`. Fixtures and notes say no more than these pages do.
- `createAd` builds what it built before: its fixtures and `ad.test.ts` are unchanged and pass. `src/wire.ts`, `src/registry.ts`, `src/account-of.ts` and `runner.test.ts` are unchanged.
- The fixture run: `EFFECTS` and the first line are as before, a folder of neither run is a problem, no case of `entry`, `harden` or `account-of` was removed or loosened.
- Six more faults put into `dsa.ts` and `instagram.ts` one at a time (no check of the id, null as absent, 513 characters, no proof of success, two Instagram accounts, an unchecked Instagram id) each made tests fail. All were taken out again.
- `TADF2-8` in `docs/HUMAN_TODO.md` is the spec's text word for word, directly after `TADF-2`.
- No secret, nothing copied (no `THIRD_PARTY.md` row needed), no stub, no frozen contract file changed.

Not changed, for S04c and S09b: `setDsaDefaults` sends a name made only of signs nobody sees that are no blanks (such as U+200B). The brief does not list them as refused.

## Commands, after the repair

- `tadf2-checks.mjs free`, `untouched`, `scope TADF2S02a`, `types`, `report TADF2S02a ...`: each ok.
- `tadf2-checks.mjs tests` with the six files: 370 passed; `KAD14 meta: 31 of 31 operations complete (100 %)` and `KAD14 meta extras: 5 of 5 operations complete (100 %)` printed.
- `pnpm test packages/ads-wire-meta`: 31 files, 2100 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run again: only a test file of `packages/ads-wire-meta` changed (`TADF2-common.md`, section 3). The builder's log ends with `TADF2-EXIT 0`; it is older than this repair.
