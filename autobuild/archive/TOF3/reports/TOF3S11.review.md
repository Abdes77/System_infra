# TOF3S11 · Independent review

Done on 2 January 2027 by an agent that did not see the work, at high effort: the diff from `311b0721f8`, the brief, design part 42, the two bodies of the function beside each other, the pages drawn in its own tests and the browser test. A last review of this step is owed (`autobuild/FABLE_OWED.md`).

## First look, at `ca88350ee9`

The body of `tenant_next_offer` was moved rightly, and nobody but the billing user is told of `offerAfterEnd`.

| | Finding | What was done |
|---|---|---|
| MUST 1 | In the question before the end "after that day" could be read as the day the data can be deleted | In other words: once access has ended and before the data is deleted; and that it does not happen by itself |
| MUST 2 | Where staff gave a later day, the offer was named with the last paid day, also one that runs out before access would end | `6191` takes the day access would end from where the end itself takes it; with cases |
| SHOULD 1 | While the offers load, or could not be read, a good offer was called one that can no longer be chosen | "The offer that is chosen"; with cases |
| SHOULD 2 | After somebody else's save an offer they had just made was marked as gone | The offers are read anew; with a case |
| SHOULD 3 | An offer whose own plan is retired was not marked, and could be named | Marked, and refused by `plans.save` (`offer_not_offered`); with cases |
| SHOULD 4 | A server that still calls the workspace shut for a moment: the page said nothing of the success | It says so until the workspace is open; with a case |
| SHOULD 5 | Two cases of `ended-notices.test.ts` ran out of time in the long run | Not of this step: they passed by themselves in its run and in mine. Named in the report |
| NOTE 1, 2, 3, 5 | Words: the feature can be given to one company; "can go on" beside "nobody can"; "costs nothing" beside a debt; too many people without what follows | In other words |
| NOTE 4, 7 | That other kinds of record stay readable was said only in the question | Said on the page too, also after a trial where no name is known |
| NOTE 6 | An older server that does not say what follows was sent "nothing" | Left out; with a case |
| NOTE 8 | An answer that was lost although the offer was taken: no word | Said once the workspace is read as open; with a case |
| NOTE 9 | Cases that were missing | Added |

## Second look, at `85eb86e8bf`

By the same reviewer, who compared what is told before a cancellation with what is told after it in 363 combinations: the same each time.

| | Finding | What was done |
|---|---|---|
| MUST 1, the rest | "It does not happen by itself" stood behind "before the data is deleted" and could be read as being about the deletion | "You have to choose that here yourself, once access has ended and before the data is deleted" |
| NOTE 1 | After a lost answer success could be said of something else that was bought meanwhile | Only when the company is on this offer; with a case |
| NOTE 2 | A lost answer, the offer taken, and a server that still says shut: for up to half a minute the page says only what the server says | Left: two rare things have to meet, and the page follows by itself |
| NOTE 3 | After somebody else's save, with the offers unreadable, their new offer was called one that is gone | "The offer that is chosen"; with a case |
| NOTE 4 | A clumsy sentence for an offer that is not in the list | A sentence of its own |

The reviewer asked for no third look. These last repairs were not looked at again; the changed sentence is the one the reviewer proposed.
