# Review of TPO9S08b: Pretended networks: the rest

## Problems found and fixed

1. **Medium: a case of `wireCases` did not test what its name says.** "one comment is read, and not once it is removed" never removed a comment; it only compared two ids. It now removes the comment and wants `not_found`. For this `Stage.network` got the optional `removeComment` (line in `docs/DECISIONS.md`). A new test shows that the case fails for a wire that misreads a removed comment.
2. **Medium: the cases for names and notices read only the first page.** `CommentWire.names` comes in steps and `WirePage.items` may be empty while `next` is not null, so a correct real LinkedIn wire would have failed. The cases now follow `next`. Tested with a wire whose first page of names is empty.
3. **Medium: the facts did not count what was posted.** `postedToday` counts on top of what is posted at the network, and the quota did so, but `facts` and `accounts` always told the starting number. Where an account has the number, both now tell it with the posts of the last 24 hours, by the same count as the quota. Tested before and after 24 hours.
4. **Low: missing fault cases.** The report and the head of `contract-beside.ts` say that every fault meets every new call. There were none for `granted`, `facts`, `one`, `notices` and `names`. Added.
5. **Low: comments of a removed post could still be edited, hidden and removed** on the network, against its own description, while the wire no longer found them. They now throw a TypeError. Tested.
6. **Low: an unreadable row of figures counted as 0 at LinkedIn.** Only a post that is missing is 0 now; a row that is no object is `unclear`. Tested.
7. **Low: the second page of names had no test.** Added.

## Seen and left

- When a comment is removed, the answers under it stay readable by id, but can no longer be listed. The brief does not say what should happen to them.
- At LinkedIn a figure never set of a post that is listed is 0 as well. The brief names only the missing post; the builder recorded the choice in `docs/DECISIONS.md`.

## Checked without a finding

- The members of all seven wires against the rule files; `verify` with no header, no secret and a wrong one.
- A changed text goes through the judge of TPO9S08a; a removed post is not made again from its draft.
- The move of code from `contract.ts` to `sending.ts` weakened nothing. No test file of TPO9S08a changed.
- No frozen contract file changed, no file was copied, no dependency was added.

## Commands

- `npx vitest run packages/posts`: 18 files, 3344 tests passed. Package tests: 12 s.
- `node autobuild/steps/tpo9-checks.mjs step TPO9S08b`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pnpm verify` did **not** run to its end. Typecheck, lint and check passed in it. I stopped its test part after about 29 minutes, shortly before the 30-minute limit I had started it with. Its output showed no failed test up to then; roughly two thirds of the test files had appeared in it. The brief leaves the full run to TPO9S02 and TPO9S10, and no other package imports `@erp/posts`.
