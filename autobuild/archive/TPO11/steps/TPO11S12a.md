# TPO11S12a: A small LinkedIn in front of the pretended network, and the shared cases

## Gate

As `TPO11-COMMON.md` section 4, with step `TPO11S12a`; first of all `… closed TPO11S10`; besides `node autobuild/steps/tpo11-checks.mjs kpi`.

## Outcome

The wire, in LinkedIn's real form, passes the same cases as every other wire: against the pretended LinkedIn, which refuses what the rule file refuses and loses, repeats and delays answers. So far each answer was made up by whoever wrote the reader; here an independent network answers.

## Read

- `autobuild/steps/TPO11-COMMON.md`
- `packages/posts/src/stand-in/{contract,contract-whole,contract-beside,codes,sending,form,wire}.ts`; in `network.ts` `grep -n -A 25 'interface PretendedOptions'`, `interface PretendedNetwork` and `handle(`; in `read.ts` `grep -n -A 20 'opOf'`; `packages/posts/test/stand-in/sample.ts` and the makers of a stage: `grep -n 'WireStage\|stage' packages/posts/test/stand-in/sending.test.ts | head`; `packages/posts/src/wire.ts`
- `packages/posts-wire-linkedin/src/index.ts`; `packages/posts-wire-linkedin/test/calls.ts`; `packages/posts-wire-linkedin/test/recorded/*/{request,answer}.json` (the forms of requests and answers); `docs/research/posting-linkedin.md`, "Requests" and "Errors", section by section. **Open no other file of `src/` before `test/rest/` is written**, and then only where a case fails

## Owns

`packages/posts-wire-linkedin/test/rest/**`, `test/contract.test.ts`, new files under `test/recorded/`; `packages/posts-wire-linkedin/src/**` where a case shows a fault, with a test beside it; `docs/DECISIONS.md`.

## Do not change

- The paths under `protect` of this step. A fault of the pretended network is named under `For TPO9:` with the smallest example, and the case is then written by hand here; it is never skipped.

## What is built

- `test/rest/`: a small LinkedIn of our own in front of `createPretendedNetwork(rulesOf('linkedin'), …)`: it reads a request in LinkedIn's form, hands the pretended network the same act in its own form (the requests that `pretendedWire` writes for the same `SendPlan` show it), and writes the answer in the form of the recorded answers. It is written from the research page and the recorded files, **not** from `src/`, and imports nothing of `src/` but the wire under test: else both sides share one mistake. That holds for the `little` format above all: its reader is written here from the page's grammar. A request it does not know is a readable 400; a thing that is not there a readable 404; a post without comments a readable 404 too, as LinkedIn's page says, but a comment that is there and has no answers 200 with empty `elements`: no page names a 404 for it, the shared cases ask for a readable empty list, and the wire rightly reads a 404 there as `unclear` (TPO11S15, not to be loosened); an organisation nobody knows, asked for in `organizationsLookup`, a 200 with an entry of 404 in `errors`; a picture without its upload or a part without its bytes is never `AVAILABLE`.
- **Pages.** The pretended network gives 3 posts, comments or notices, 2 accounts and 2 names at a time, by cursors of its own; LinkedIn pages by `start` and `count`. So the front asks the network on, page after page, until it holds every entry, and then cuts its own page out by `start` and `count`: `paging.start` and `paging.count` as asked, a link `next` while entries are left. A batch (`ids=List(…)`) is answered whole. All this is one call of the wire: a fault meets it once, and an act is done once. A list never comes whole on one page: from 51 entries on there is a second one (the shared cases fill each list until they see it, with at most 120).
- **A table of ids.** The pretended accounts, posts and comments have names such as `page-1` and `p`; the contract calls the wire with ids of its own (`p`, `c`, `a`, `person-1` to `person-7`, `nobody`; `person-2` and `person-5` become organisations, all others persons, so that the names take both steps), and our wire takes only digits and URNs. So the accounts are made with the network's option `accounts`: 51 of them, ids of digits, all with the stage's token. The stage names the same 51 ids in its own member `accounts` (`WireStage.accounts`; without it the case `every account is found, on all pages` is left out without a word, and with 50 or fewer it fails, for only pages of names have items). And the stage hands the contract a wrapper that turns each id into its URN on the way in and back on the way out, in `standing` too. Wrapper and stage are plain object literals (the contract derives objects from both, on which a `#private` member throws). An id that is not in the table goes through unchanged, both ways, and never throws: the shared cases put strange words in the place of every word of real answers. The wrapper changes nothing else, and a test proves it. The front also keeps which `mediaId` (`bodyOf`) went to which image or video, for `standing` has to tell the files by our `mediaId`, in order, and the link with its title: an `article` with a thumbnail is one picture with a link.
- **The faults are kept by `test/rest/`, not handed to the network as they come.** The contract puts a fault on the n-th call *the wire* makes before the sending; the pretended network counts *its own* requests, and `video.finish` has no counterpart there, nor has one question about several pictures. So the front counts the wire's requests itself and hands a fault on (`skip: 0`) directly before the one act that fits it; where there is no act it answers for itself: nothing for the three that are lost, twice, late, 429, 401 and 500 in LinkedIn's readable form, and for `unreadable_after` a 200 with half a body (`{"a":` where there is none) and no header.
- **What the readers have asked since TPO11S10** (its report and its review, "Found"): the front writes `author` as the account asked for, or leaves it out (another author makes the look `unclear`); a comment has the same number in `id` and at the end of `commentUrn`, and `object` is the thread that was asked for; a row of a notice names the organisation asked for; each upload started has a URN of its own. A page `0` is a `TypeError`. `test/calls.ts` lists every request that has to be answered.
- The functions of `WireStage` and the makers of a `SendPlan` for each form; then `wireCases` in `test/contract.test.ts` with `it.each`. A case that does not fit LinkedIn's form is left out by name, with the reason, in the test and in the report, and has a case of our own instead. Known, by their full names: `text: a removed post is gone, and a second removal does not find it`, which LinkedIn answers with 204 again; `video: sign_in at each call before it`, because a part carries no token and its 401 is an address that ended (`not_found`, `upload_gone`: ours proves that the video begins anew, that the four other requests answer `sign_in`, and that one post stands). No third one: the cases for the link, the files, all pages, an unreadable 401, 404 or 429, and codes without foreign words all fit LinkedIn. The test holds that exactly these two names are left out, that each still exists in `wireCases`, and that `text: every account is found, on all pages` is among those that run (220 cases when this was planned, 218 of them run).
- **Failing after the 201:** the front can take a post, answer 201, and later say `PUBLISH_REQUESTED` and then `PUBLISH_FAILED`, both without `publishedAt`, for it never stood there; for each form the look says `not_yet`, then `refused`, and never `published`.

## Done when

- `wireCases` pass; the report counts the cases and lists each one left out with its reason.
- A planted fault in `src` for each of: a missing id read as `refused`, `PUBLISH_REQUESTED` read as public, a 201 read as `published`, a picture left out, the last byte of a part, a finish that believes half a body, is found by these tests alone (tried and restored; the report says which case fell).
- Every fault of `src` that was found is repaired with a recorded answer or a test of its own.
- The gate's commands exit 0, and the report has its line `Verify: open, the session runs it on the final commit`; the package's tests stay under 60 s; `Plan changes needed:` for TPO11S12b (or `none`).

## Out of scope

Whole histories with kills and unreadable refusals (TPO11S12b); the sender, the database, two workers at once (TPO2).

## Review

As `TPO11-COMMON.md` section 5. Above all: is the small LinkedIn kinder than LinkedIn's pages? Take five statements of the research page and see whether it holds to them. Does the wrapper or the front's keeping of faults hide anything the contract would have seen?
