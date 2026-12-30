# TPO10S15a: review

Three gaps in the documents, closed by added lines. No code and no test was changed. The step's range changes no frozen
contract file, and nothing was copied from elsewhere.

## Found and changed

1. **Medium: `docs/HOWTO.md`, "Move the posting wire of Meta to a new API version", step 4, left out a case.** It says
   that a recorded request does not name the version, so an unchanged one stays. The upload address of a Reel holds the
   version. Tried: with the constant and every `v27.0` in the test code at `v28.0`, and the recorded files left as they
   were, 6 tests of `recorded.test.ts` fail. Added which four files hold the sample address. With only these four
   changed, `recorded.test.ts` passes (821).
2. **Medium: `docs/ARCHITECTURE.md` said of every request that it carries the token and the proof.** The upload of a Reel
   carries `OAuth {{secret:oauthAccessToken}}` and no proof, and its `secrets` names the token alone (`src/facebook/reel.ts`,
   `upload`). TPO1 builds the gate that sends from this section. A paragraph was added after "Whose account". The
   builder's table calls this statement right; it is right for all requests but this one.
3. **Low: the caller's list in `docs/ARCHITECTURE.md` did not say that names of `readAccounts` are not cleaned.** It
   stood only in reports. `textOf` (`src/read.ts`) replaces only half characters and U+0000. One line added.

## Noted, not changed

- `Verify: exit 0` in the builder's report is GitHub's run on `4fb3776b5`, not a local run; the report says so, and the
  hand-over note records the rule that allows it. Read back through the API: `static`, `tests` 1 to 8, `verify`, `browser`
  1 to 3, `second-factor` and `e2e` are green, and the eight logs add up to 151,063 passed and 89 skipped, as reported.
  `e52c669c2` differs from that commit only in the builder's report and `autobuild/state.json`. The three added
  passages above came after that run.
- `docs/HUMAN_TODO.md` shows one changed line against `main` (12.TPO-8): the track only added words at its end.
- `packages/server/src/posts/` does not exist, on this branch or on `origin/main`: `Wires: handed to TPO1` is right.

## What was run

| Command | Result |
| --- | --- |
| `tpo10-checks.mjs docs`, `kpi-log.mjs TPO10-K1` | ok, before and after the changes |
| `tpo10-checks.mjs kpi` (38 of 38), `step TPO10S14b`, `tools/db/ensure.mjs` and `live` | ok, before the changes |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | ok, before the changes |
| `verify.mjs --only typecheck` | exit 0, before the changes, which are in Markdown only |
| `verify.mjs --only lint`, `--only check` | exit 0, before and after |
| `vitest run packages/posts-wire-meta tools/posts` | 4,390 passed, after |
| full `pnpm verify` | not run: `TPO10-COMMON.md` section 5 asks for none when no code changed |

## Faults put in to try the tests

Each was put in alone in `packages/posts-wire-meta/src` and taken out again. Every one made tests fail.

| Place | Fault | Failed tests; one of the files |
| --- | --- | --- |
| `errors.ts` | 4/2207051 as `later` | 2; `errors.test.ts` |
| `errors.ts` | `not_supported` on a `DELETE` not `by_hand` | 7; `errors.test.ts` |
| `errors.ts` | `is_transient` ignored | 19; `errors.test.ts` |
| `account-of.ts` | the owner of a post always from its id | 74; `account-of.test.ts` |
| `account-of.ts` | two accounts in one request not refused | 37; `account-of.test.ts` |
| `accounts.ts` | no ceiling of 50 a day | 8; `accounts.test.ts` |
| `facebook/post.ts` | a picture without `published: false` | 220; `caller.test.ts` |
| `facebook/reel.ts` | no mark for AI | 2; `facebook/reel.test.ts` |
| `facebook/reel.ts` | finish as `DRAFT` | 100; `caller.test.ts` |
| `facebook/look.ts` | another app's post not `ours: false` | 20; `caller.test.ts` |
| `facebook/figures.ts` | people reached asked for a Reel | 6; `figures.test.ts` |
| `facebook/comments.ts` | `own` always false | 7; `comments.test.ts` |
| `instagram/post.ts` | mark for AI on a child | 4; `instagram/post.test.ts` |
| `instagram/post.ts` | an old day's limit not asked again | 63; `errors.test.ts` |
| `instagram/post.ts` | six waits for five | 8; `recorded.test.ts` |
| `instagram/look.ts` | `FINISHED` read as `draft_gone` | 65; `caller.test.ts` |
| `instagram/change.ts` | another post in `deleted_id` taken as done | 6; `change.test.ts` |

## What was compared

- **Requirements:** all 33 test names quoted in the table exist in the files named, and so do the keys of its last column in
  the research page. Read for whether the test proves the sentence: Q58.1003, Q58.1004, Q58.1006, Q58.1009, Q58.1010.
  They do.
- **`docs/ARCHITECTURE.md`, the wire's section,** against `packages/posts-wire-meta/src`: the calls of each form, the look,
  the classes of an error, `accountOf` with the builder's two added paragraphs, comments, figures, webhook fields.
  Right but for 2 and 3 above. Not compared line by line: `src/notice.ts` (only its header) and `src/json.ts`, `src/time.ts`.
- **The caller's rules and the `For ...` lines** against the TPO10 lines of `docs/DECISIONS.md` from TPO10S08c on, and the
  `For` lines found by search in the earlier reports; those reports were not read whole.
- **`docs/HOWTO.md`** by the trial above. **`docs/HUMAN_TODO.md`:** the seven variables are those of the live tool, and
  the research page has 18 questions marked `(by hand)`.
- **After the merge of `main`:** the track's sections are whole and in place; against `origin/main` no file is deleted.
