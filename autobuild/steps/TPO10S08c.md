# TPO10S08c: The look: whose post, and in how much time

## Gate

As `TPO10-COMMON.md` section 4, with step `TPO10S08c`.

## Outcome

Two readings of TPO10S08 found four faults: a removal that was refused counts as done, a visitor's copy of our post can pass for ours, and two kinds of answers hold up the server for seconds. After this step none does (Q58.1005, Q58.1006, Q58.1010), and the caller's rules for what counts as found are written down.

## Read

- `autobuild/steps/TPO10-COMMON.md`
- `packages/posts-wire-meta/src/{errors,json,read,account-of}.ts`, `src/{facebook,instagram}/look.ts` and their tests
- `packages/posts/src/text.ts` (`composed`); `packages/posts/src/wire.ts` (`LookPost`, `SendPlan.appId`)
- `docs/research/posting-meta.md`: `fb.look.feed`, the row `-2/2207020`, the question `fb_feed_fields`; `docs/design/part-58.md` lines 218 to 229; `grep -n 'for TPO2' docs/DECISIONS.md`

## Owns

`packages/posts-wire-meta/src/{errors,json}.ts`; `src/account-of.ts` (the list of `feed` in `FIELDS`, nothing else); `src/{facebook,instagram}/look.ts`; `test/{errors,read,account-of,change}.test.ts` (`change`: only new rows), `test/{facebook,instagram}/look.test.ts`, `test/recorded/fb.look.feed/**`; the three places of `docs/research/posting-meta.md` named above; `docs/DECISIONS.md`.

## Do not change

- The paths under `protect` of this step.
- Any request but `fields` of `fb.look.feed`; what a reader answers, but where a rule below says so.

## Interfaces

1. **A refused removal is not done.** `-2/2207020` in answer to a `DELETE` is `refused`, `gone_or_no_right`, as 803 and 100/33: `not_found` there is booked as removed while the post stands. All else about the row stays. The research page's row says so.
2. **Who wrote it.** The list of `feed` becomes `id,message,created_time,is_published,from{id},application{id},attachments{unshimmed_url,url}`: no name is asked for. Meta's page on the Page feed (read 25 December 2026): `from` is "The name and id of the Page, group, or event that created the post. If you read this field with a User access token, it returns only the current User."; the feed holds posts of the Page, of "visitors to this Page, and public posts in which the Page has been tagged"; and "User information will not be in included in responses unless you make the request with a Page access token." Put the first and the last into `fb.look.feed`, and `from.id`, the Page's own for our post, into the question `fb_feed_fields` (its key stays, so the counts of TPO10S13 and S15 do too). `ours`:

   | `application.id` | `from.id` | `ours` |
   | --- | --- | --- |
   | another than `t.appId` | any | false |
   | `t.appId` | missing, or the Page | true |
   | `t.appId` | another (another customer's Page that names this one) | null |
   | missing, or `t.appId` null | another than the Page, and not the first number of the post's id | false |
   | missing, or `t.appId` null | else | null |

   A missing or unreadable `from` is never a reason for false. The first number is left open, for a Page of the new kind may write under another number than its own.
3. **Comparing captions.** In `src/instagram/look.ts` our own text is put into its plain form once for each answer, not for each entry, and `normalize` works as `composed` of `packages/posts/src/text.ts` does (in pieces where 256 marks follow each other; that function is no import this package may have): its time grows with the square of such a run, 16 s for 400 kB.
4. **Reading JSON.** `readJson` gives the same values as before, but for two: a whole number of more than 40 digits stays the number the engine gives, which is no id anywhere and still the longest wait in a header; and a nesting too deep for the repairing function, undefined until now, may be read where the text takes the short way. Nothing may throw on such a value, in any reader or in `errorOf`.
   - An answer with a reader is parsed once: `readAnswer` and `errorOf` share one inner function that takes the parsed body.
   - The function that repairs numbers runs only where a text can need it: 16 digits or points in a row that begin like a number (after `[`, `:`, `,`, `-`, white space or at the start), or an exponent. Ids stand in quotes, so nearly every answer takes the short way (1 MiB of small values: 290 ms, then 6).

**For TPO2**, each a line in `docs/DECISIONS.md` and under `For TPO2:` of the report:

- At Facebook the machine takes only a candidate with `ours: true`, other than TPO9S04's line on one fitting candidate: one that is true wins over any that are null, two that are true are none. A fitting one with null is shown to the person as a suggestion; until the person takes it, it is neither changed nor deleted. `SendPlan.appId` is never null for Meta, else nothing is ever found, and the look goes out with the Page's token.
- After `isPublic` at Instagram a single fitting candidate is taken only at the last look, for a post made by hand may stand there before ours does. None or two then: `published` without an id.
- *Send it again* always looks once more first: what is found, or is public, is not sent. While that look cannot be read, nothing goes out and the choice is not offered. "We could not look" is a message of its own, never "not found".
- A post without text and link: null is the same as `''`, and only `ours: true` is found, so at Instagram never one from the list. A candidate whose `at` is null never fits, at both networks.
- Where an earlier sending has no known end, `keptUntil` drops no container, other than its comment in `wire.ts`: the old one is asked first, and only `EXPIRED` lets a new one be made, after the list (step `media`) was read once more without a fit, for no page says how long a published container says `PUBLISHED` (`ig_published_kept`). Pictures uploaded to Facebook cannot be asked: past `keptUntil` they are uploaded anew, after the look of the line above.
- Before every second step, by machine or person, `prepare` runs until it is null: a Reel that came to `unsure` from `preparing` has no `ready`, and `publish` is then a `TypeError`.

## Done when

- `-2/2207020` with a `DELETE` at both wires, without one, and with `is_transient`.
- Every row of the table, `from` and `application` each missing, `{}`, with an id as a number and as a text, and unreadable; `t.appId` null; a tagged post `<other>_<n>` of that other; recorded `answer-visitor.json` beside `answer.json` with `from`. The guard knows the new list, and the old one is null.
- Two looks at Instagram, each under 1 s: a caption of 1 MiB of alternating marks, and 5,000 entries beside a text of 2,200 marks with an `@`. A caption without its `@`, with a letter in two parts, is still our text.
- `readJson` against the function as it was, kept in the test: 20,000 generated texts (fixed seed; numbers of 1 to 40 digits, points, exponents, any white space, long numbers inside texts) give the same. An id of 1 MiB digits is `unclear` and a wait of 500 digits is a day, each at once; 40 and 41 digits. 100,000 whole nestings, alone and beside `success: true`: no reader and no `errorOf` throws. A body is parsed once, with and without an error.
- Old tests change only so, each reason in `docs/DECISIONS.md`: the row `-2/2207020` with a `DELETE`; the list of fields in `test/facebook/look.test.ts` and `request.json`. None is removed.
- The gate's commands exit 0; the report has its `Verify:` line.

## Out of scope

Choosing among candidates and what a person sees (TPO2); the lists of comments (TPO10S10).

## Review

As `TPO10-COMMON.md` section 5. Above all: is there an entry of our own that comes out as `ours: false`, or a stranger's as true? And hold the six lines for TPO2 against those of TPO9S04, S07, S07b and S08: where two contradict each other, the later one has to say so.
