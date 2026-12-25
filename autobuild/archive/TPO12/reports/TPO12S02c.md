STATUS: DONE

# TPO12S02c: Hardening of requests, reading and the recorded run

Items 1 to 8 are built. Full `pnpm verify` was not run (the session runs it, TPO12-COMMON section 4).

## Done when

| Item | Command | Result |
| --- | --- | --- |
| Run plants with all 15 bracket names; the nine readers in the made-up removal; lists written out | `pnpm exec vitest run packages/posts-wire-google/test/recorded/run.test.ts` | 158 passed |
| 201, 202, 204, 206, 299 are `unclear`, `unknown`; item 8 | `... test/errors.test.ts` | 125 passed |
| Item 2 | `... test/request.test.ts` | 95 passed |
| Item 3 (and `instantOf`, 2,000 tokens) | `... test/read.test.ts` | 189 passed |
| 13 loose wires, bare 404, every pretended wire | `... packages/posts/test/stand-in/removed.test.ts` | 41 passed |
| Package tests, under 30 s | `pnpm test packages/posts-wire-google` | 652 passed, about 1 s |
| Posts | `pnpm test packages/posts` | 4408 passed |
| Gate | `node autobuild/steps/tpo12-checks.mjs step TPO12S02c` and `contract TPO12S02c` | both `ok` |
| Gate | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | all `ok` |
| `docs/DECISIONS.md` line | last line, `- TPO12S02c: …` | present |

Rule 14: nothing generic in this step.

## Mistakes planted in `src`, each seen red, then restored

`errors.test.ts` (item 8):
- a row `429 UNAVAILABLE` as `later`
- a row `410 NOT_FOUND` as `not_found`
- the reader asked before `errorOf`
- the reader believed at a 404
- a wait on every row
- the word trimmed
- `details` as one object counted
- a quota directly on the detail counted
- `retry-after: 0` as 0

Also red:
- 206 as a success
- the path checked as `${path}` without `typeof`
- a query value turned into text
- no depth limit
- NaN let through
- a `cause` on the body error
- query limit off by one
- token limit counted before encoding
- every joiner taken
- a joiner accepted as the neighbour of a joiner (behind, and ahead; a test with a letter on one side was added for this)
- `instantOf(null)`
- `NEARLY_EMPTY` in both cases

One plant stays green where it must: with 206 as a success, `test/recorded` alone does not fail, because no reader is built yet and the run calls none of `errorOf`. `errors.test.ts` catches it.

## Is anything asked less than before?

No case of the run or of the contract was removed.
- Good answers must have 200 (before: any status that says something).
- Recorded errors at any status but a 4xx (408 excepted) must be `unclear`; 2xx is now among them.
- `{}` at 500, 302 and 408 is asked for every key (before: only with `emptyIs`).
- The query is no longer read with `+` as a blank.
- Without `removedIsEmpty` every wire meets the same answers under the same names.

## Deviations

- **Address limit:** the 8,000 check is there, but cannot be reached. A query of at most 4,000 plus host and three ids of 128 stays under 5,000. The test shows the longest address of a post stays under the limit; no test can reach the refusal.
- **Existing tests of `run.test.ts`:** the new cases make several old plants fail more cases.
  - Their expected lists are written out in full.
  - The plants "a class nobody knows", "an error read …" and "status recorded as more than unclear" now act on the recorded error alone (by its message).
  - The `{}` plant acts at status 200 alone.
  - The made-up codes `lost` and `other` are `unknown` and `gone`.
  - "A good answer of status 400 passes" is turned round, as the brief names.
- **Existing tests turned to the new behaviour:** `%i without a member error is a success` keeps 200; `retry-after "0"` gives null; the paths test gives each path to its own host.

Skipped: none.

## For the steps to come

For TPO1: the gate for posts fills placeholders **for Google in headers only, and for no network in a body**. A customer can write `{{secret:oauthAccessToken}}` into a post; a gate that filled bodies would print the company's access token on its public profile. `packages/egress/src/request.ts` fills address and headers and leaves bodies alone: use it, and test it with exactly this text in a body.

For TPO9: `checkPost` has no limit for the length of an address, Google's wire refuses a link or `redeem_at` over 2,048 characters, so an issue for it would tell the author earlier.

For TPO2: a 401 also comes when an access token has merely run out (about every hour), and the wire cannot tell that from a sign-in that was withdrawn. The sender renews the token once and asks again before it treats `sign_in` as a lost sign-in; a retry after `later` without a wait uses its own growing pause.
