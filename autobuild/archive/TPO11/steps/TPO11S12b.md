# TPO11S12b: Histories: faults, kills, refusals nobody can read

## Gate

As `TPO11-COMMON.md` section 4, with step `TPO11S12b`; first of all `… closed TPO11S12a`; besides `node autobuild/steps/tpo11-checks.mjs kpi`.

## Outcome

A caller who does what the design says never doubles a post on LinkedIn and never believes a wrong end, whatever is lost, repeated or cut on the way.

## Read

- `autobuild/steps/TPO11-COMMON.md`
- `docs/design/part-58.md` lines 196 to 229 (section 6)
- `autobuild/reports/TPO11S12a.review.md`, its findings; `packages/posts-wire-linkedin/test/rest/**`, `test/contract.test.ts`, `test/lost.ts` (the caller's model), `test/little.test.ts` (the hostile texts)
- `packages/posts/src/stand-in/sending.ts` (`FAULTS`, `Sending`); `packages/posts/src/wire.ts`

## Owns

`packages/posts-wire-linkedin/test/pretended.test.ts`, `test/rest/**`, new files under `test/recorded/`; `packages/posts-wire-linkedin/src/**` where a case shows a fault, with a test beside it; `docs/DECISIONS.md`.

## Do not change

- The paths under `protect` of this step.

## What is built, in `test/pretended.test.ts`

- The stage comes from `stageOf(options, wire)` of `test/rest/stage.ts`; ids outside of the front are URNs. `failsAfterMs`, `refusesDuplicates` and `accounts` (a second token, without the right to a post) are options; the files a plan names have to stand in `files`. A test may not write a member `skip` (`pure.test.ts`): a fault is put directly before its call. The front saves and loads nothing: a kill is of our side alone.
- For words, article, picture, pictures and video: a caller in short (prepare until null, publish once, on `unclear` look at 1, 5, 15 and 60 minutes; what counts as found is decided by `test/lost.ts` alone, used here and not written again: every page read, each id once, the code in the link where the plan has one, else exactly the text, never another target's, two that fit are none, `working` is "may still appear"; an error in answer to a look, whatever its class, is no move) through every fault of the network at every call, with a kill after every call (`done` through JSON). **Doubled posts: 0.** Every end agrees with `standing`: published and there, refused and not there, or unsure. A post is `accepted` at its 201, so every history ends with a look.
- **Unreadable refusals**: the same histories with a proxy in front that replaces each answer in turn by a 401, 403, 404, 409, 422 or 429 with an empty body, once after the network acted and once before: never a second post.
- **What arrives**: the pretended network holds, for every form, the text sign for sign (200 of the hostile texts of `test/little.test.ts`), each picture in its order with its alternative text, the link and its title. A look by the list names the same link, sign for sign, for every form.
- Comments from the notice to the answer, removed; 51 answers under one comment, ours the last of them and its answer lost: `list` with `under`, read to its end, finds it once; a text changed; a post removed twice, and one removed without the right to it, which must still count as standing; a readable 404, 409 and 422 after a lost sending: the look finds the first one; the same three without one before: nothing stands there and nothing is sent again; figures of a post with none.

## Done when

- The report counts histories and doubled posts (0), by form and fault.
- A planted fault in `src` for each of: a readable 404 to a post read as `not_found`, a 422 to a post read as `refused`, a 500 read as `later`, a 401 with an empty body read as `sign_in`, is found by these tests alone (tried and restored; the report says which case fell).
- Every fault of `src` that was found is repaired with a recorded answer or a test of its own.
- The gate's commands exit 0, and the report has its line `Verify: open, the session runs it on the final commit`; the package's tests stay under 60 s; the report has `Plan changes needed:` (or `none`).

## Out of scope

The sender, the database, two workers at once (TPO2).

## Review

As `TPO11-COMMON.md` section 5. Above all: does the caller of the tests do what design section 6 says, or something kinder? Write three histories of your own that end in a doubled post if one cell of the table of errors is wrong.
