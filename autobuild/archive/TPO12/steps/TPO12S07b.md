# TPO12S07b: Repairs of the wire and of the live tool

## Gate

`node autobuild/steps/tpo12-checks.mjs verified TPO12S07` (common file section 4), `… step TPO12S06b`, `… kpi`, `node tools/db/ensure.mjs && node autobuild/steps/tpo12-checks.mjs live`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

## Outcome

What two independent second readings found is repaired: four small faults of the wire, and the places where the live tool would have left a post standing unsaid or printed an answer the run did not prove. The tool runs once, by the owner's hand, on a real profile: a wrong `yes` there becomes a wrong rule in the product.

**Nothing is ever sent to Google by you.** Never start `tools/posts/live-google.mjs` with `--yes` or `--clean`, whatever variables are set; its functions run with a made-up `send` alone.

## Read

`autobuild/steps/TPO12-COMMON.md`; `autobuild/steps/TPO12S07.md` (it still holds, but where this brief says otherwise); `autobuild/reports/TPO12S07.review.md`; `docs/research/posting-google.md`, `## For the live check` and `## Limits`; `tools/posts/live-google.mjs` and its test; `packages/posts-wire-google/src/{post,errors,account-of,read}.ts`.

The points of B, C and D were found at commit `31e9c9e05`, before the review of TPO12S07 changed the tool. What is repaired already gets its test, if it has none, and a word in the report.

## Owns

`packages/posts-wire-google/src/{post,errors}.ts` and tests of the package; `tools/posts/live-google.mjs`, `tools/posts/test/live-google.test.ts`; `docs/DECISIONS.md` (a line `- TPO12S07b: …` at its end).

## Do not change

The paths under `protect` of this step.

## A. The wire

Each with a test in the package that is seen red without the repair.

- `post.ts`, `bodyOf`: a plan whose `text` or `language` is no text (the member lost, `null`, a number, a list) builds a post without its words, or with `"summary":null`. It is refused with a `TypeError` of fixed words, in `prepare` as in `publish`; the empty text `''` stays allowed (a picture without words).
- `errors.ts`: an answer that is itself missing or no object (`errorOf(undefined)`, `errorOf(null, sent)`, `readPublish(undefined, …)`, `readLook(null, …)`) throws an engine's `TypeError`. It is `unclear`: no reader ever throws after a sending.
- `errors.ts`, the comment at `errorOf` about a `sent` that is no request of the wire: for `GET` and `POST` the address is not looked at. A `GET` or `POST` at an address of which `accountOf` knows no row is `unclear` too, if that takes a few lines without a circle of imports; else the comment says what is true.
- `errors.ts`, `isChanged`: the words of the answer are not normalised when they are longer than Google could have made of ours (four times the sent ones and 64 signs more): then the change is `unclear` at once. An answer of 868,759 bytes, `('\u0301'.repeat(255)+'a').repeat(1700)`, took 1.4 s in one call; the test holds the answer, not a time.

## B. The live tool: a post left behind

1. **A first delete answered 404 is no proof.** The review of TPO12S07 repaired the most of it: such a post counts as a lost one, is searched for five minutes in the list and gives exit code 1. What is left: a look by id would still say `LIVE` when the list never shows the post. **At the end every id this run made is asked by its id, also when the list was read**; one that does not answer `not_found` is printed and deleted once more, and one that still stands makes the exit code 1. Play it whole: the create answers 200 with a name, the first delete 404 `NOT_FOUND`, every look by id 200 `LIVE`, the list is readable and never shows it. These looks keep the pause rules and `accountOf`.
2. **A long `retry-after` of a delete**: the wire hands on up to 24 hours, and the tool sleeps so long in silence, while Ctrl-C does nothing (TPO12S07 asked for the wait as Google names it; this replaces it). Now it waits at most 2 minutes, prints before it that a delete is asked again, in how many seconds and which id, and `stop` ends the wait (then the clean-up goes on without it, and the delete is asked once more at once). `sleep` stays the handed-in one.
3. **The second delete of the same post answered `{}`** prints its line and gives exit code 1, but does not end the run: the other questions are still asked. A post that stands by its id after a delete ends it as before.

## C. The live tool: answers that the run did not prove

An answer is `yes` or `no` only when nothing else explains what was seen; else `unclear (<code>)`.

1. **The length sent is the length asked about.** The review ended the texts of `text_max` and `heading_max` with a full stop instead of a blank; hold it by a test for all four members: the exact length, no blank at an end.
2. **`text_max`, `heading_max`, `code_max`, `terms_max`**: a 200 to the create is not enough, for Google may cut the text in silence. `yes` only when the member in the answer is what was sent, sign for sign (after `normalText`, as the wire compares); cut or otherwise changed: `no (cut)`; not in the answer: `unclear (not_shown)`. What `yes` and `no` mean stays as the question of the research page puts it: read it there first.
3. **`picture_png`**: Google fetches the picture after the create. `yes` only when the post is seen `published` by its id within the usual looks; `refused` is `no`; else `unclear (not_live_yet)`.
4. **A control before a `no`**: a 400 to a limit, to the picture or to the offer's button says `no` only when the plain post of the same kind was made in this run (plain, offer, event); else `unclear (control_refused)`. Hotels may not post offers, and every offer is refused then. The refusal of `call_state` is `unclear` unless it names more than a 400, for a profile without a telephone number may give the same.
5. **`look_order`**: one pair of two kinds proves no order. `yes` only when the two posts stand newest first **and** every entry of the first page that has a `createTime` is not older than the next one; `no` when one of the two fails; with fewer than three entries `unclear (too_few)`.
6. **`id_form`**: without a page token in the run it is `yes (no page token seen)`.
7. **`edit_state`**: the state in the answer to the change counts as well as the look after it; a post that was `PROCESSING` in between is told so.

## D. The live tool: what the owner reads

1. A link or picture address that the wire refuses (`{{` in it) ends with 2 before anything is sent and names the variable, not its value.
2. The head comment says besides: where the account's name comes from (the list of accounts, which the tool itself reads; Google's profile page does not show it) **as the research page says it, and nothing that no page says**; that the token should be fresh; which size and form the two pictures need, with the numbers of the research page; to run at an hour when the day of the place and the day in UTC are the same, for offers and events begin today.
3. A place that is not there, an account that does not hold it and another name are told by three different sentences, none with the name that was found.

## Done when

- The gate's commands exit 0; the 25 names of TPO12S07 are still there, and there is a test for each point of A, B, C and D1, D3, each seen red once without its repair: the report has the table (point, test, what was undone).
- One test plays a Google that does everything right and is asked every question: the lines of all keys, exit code 0, no post left; and one plays each of these over a whole run: every offer refused; every text cut; every first delete answered 404 with the post still standing. In none is an answer false and a post left unsaid.
- The report names every question whose `yes`, `no` or `unclear` now comes otherwise than TPO12S07 built it, for TPO12S08 writes them into `docs/HUMAN_TODO.md`; `Skipped: the live run (docs/HUMAN_TODO.md, 12.TPO-8)`; `Rule 14: …`; a line `For TPO9:` that `MANY_MARKS` in `packages/posts/src/text.ts` is slow on long hostile text (3.5 s on a million signs) and that `/(?<!\p{M})\p{M}{256}/u` gave the same answers in 50 ms.

## Out of scope

Running the tool; the research page (a question whose words do not fit any more goes under `Plan changes needed:`); `packages/posts`; documents but the one line.

## Review

As section 5 of the common file. For the tool: play histories of your own through a made-up `send`, above all kills, late posts and answers that lie, and go through **every** question: can its line be printed although another cause explains what was seen? For the wire: inputs of your own for each repair, and that no good answer of `test/recorded` reads otherwise than before.
