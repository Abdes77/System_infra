# TPO12S01b: The contract of `@erp/posts` takes a documented empty answer to a removal

## Gate

`node autobuild/steps/tpo12-checks.mjs verified TPO12S01` (the session's run, common file section 4), `pnpm test packages/posts`, then `node autobuild/steps/tpo12-checks.mjs contract`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. You run no full verify; the session runs it on your commit.

**The only step of this track that changes `packages/posts`.** The package belongs to track TPO9, whose last steps chain E still builds, and other tracks run the same cases. So: two optional members, both off, nothing else. It needs no other step.

## Outcome

A wire whose network documents `{}` as "removed" can pass `wireCases` honestly, and must then read it so. For every wire that says nothing about it, every case stays letter by letter as strict as today.

**Why.** Google's reference, `https://developers.google.com/my-business/reference/rest/v4/accounts.locations.localPosts/delete` (page of 15 April 2026, read on 24 December 2026): "If successful, the response body is an empty JSON object." The case `answers beside the sending that say nothing` demands that `errorOf(200 {}, <the DELETE>)` is `unclear`, so every successful removal at Google would be read as lost. The same case builds its requests with the id `p`, which a wire that checks its ids refuses with a `TypeError`.

## Read

- `packages/posts/src/stand-in/sending.ts` (`Stage`, `STRANGE`, `EMPTY`); `packages/posts/src/stand-in/contract-beside.ts` (`acknowledged`, `sayNothing`, the block `if (remove)`)
- `packages/posts/test/stand-in/sending.test.ts` lines 1 to 90: `failing` (lines 52 to 66) is local to that file, a form to copy, not to import; `beside.test.ts` from line 455 for the stage of a wire; `test/stand-in/sample.ts`
- `packages/posts/src/wire.ts`: `errorOf` at the end of `PostWire`

## Owns

`packages/posts/src/stand-in/sending.ts`, `packages/posts/src/stand-in/contract-beside.ts`, `packages/posts/test/stand-in/removed.test.ts` (new); `docs/DECISIONS.md` (lines at its end).

## Do not change

Every other file of `packages/posts`, the existing tests among them: they prove that nothing was loosened. `EMPTY` and `STRANGE` stay as they are.

## Interfaces

Two members of `Stage`, additions only:

    /** The network documents an empty JSON object as its answer to a removal that was done. Then exactly
     *  this has to be read as done, and all else that says nothing stays `unclear`. Default: no. */
    removedIsEmpty?: true;
    /** An id in the network's form, for requests that are only built. Default: `p`. */
    someId?: string;

- `sayNothing`: `someId ?? 'p'` in every place that writes `'p'` today. With `removedIsEmpty`, for `remove` alone, status 200 with the body `{}` must give `null` from `errorOf`, **and it is a failure when it does not**; the other answers of `STRANGE` and `EMPTY` stay `unclear`. A stage that sets the member for a wire without `remove` fails with a sentence.
- A look, a list, a change, a sending and the accounts never profit from it: Google documents no other empty answer.

## Done when

- All tests of `packages/posts` that stood there pass unchanged (`git diff --stat` shows no other test file), and the names and number of the cases of a stage without the members are the same as before.
- `test/stand-in/removed.test.ts`, with a pretended wire whose `errorOf` takes `{}` after its own removal as done: fails without the member; passes with it; with it a wire that still says `unclear` fails; one that takes an empty body or HTML as done fails; one that takes `{}` as done after a change fails; one that refuses the id `p` passes with `someId` and fails without.
- `docs/DECISIONS.md` has the line `- TPO12S01b: …`: what was added, Google's sentence with its address and day, that it is off for every other wire, and that chain E (TPO9) and the tracks TPO10, TPO11, TPO13 to TPO16 need do nothing.
- The report has the line `For chain E:` with the two members and the two files; the coordinator sends it to chain E when the step is committed.
- The gate's commands exit 0.

## Out of scope

The type `PostWire` (its `errorOf(r, sent)` can say all this already), the pretended networks, a second list of allowances, the empty list of Google (documented nowhere: it stays `unclear`).

## Review

You did not see the work. Try to loosen something with it: a wire without the member that believes `{}` after a removal, a wire with it that believes `{}` anywhere else, half a body, a 204. Does each fail? Compare the case names before and after (the old files by `git show HEAD~1:<file>`, or a worktree under `.tmp` that you remove again; never `git stash`). Is there a line in the diff that is not needed for the two members? Then take it out. Section 5 of `autobuild/steps/TPO12-COMMON.md`, items 2 and 6, holds as well.
