Changed outside `autobuild/` and `docs/`: `packages/site/src/client/consent.ts`, `packages/site/src/client/visit.ts`, `packages/site/test/client/consent.test.ts`, `packages/site/test/client/tabs.test.ts`.

# Review of TWS3S08 · The script: it asks, and then it tells

No way was found to store or send something before a yes where the law asks, nor to get a typed character, a text of the page or a click id without advertising into a request. Six faults in what is shown or counted were found and corrected. Each has a test that fails on the builder's code.

## Found and changed

1. **The question appeared after a refusal** (medium). A first view under "not asked" can be answered `{ "do": "ask" }` late. If another tab had said no (or yes) meanwhile, the page still showed the question, although `quiet` means nothing is asked. It now reads cookie and signal again and goes on from there (`asked` in consent.ts).
2. **A yes was shown as saved that the next page takes back** (medium). When only the script sees the browser's signal (an extension without the header `Sec-GPC`), the server stores an ordinary `yes`. The section closed as if saved, nothing was told, and the next page sent the refusal. A yes now counts as saved only when `standing` is `track` afterwards; else "could not be saved". The same holds for a device whose clock is wrong by a year. Line in docs/DECISIONS.md.
3. **A yes pressed while a no was already on its way told no view** (medium). The no ended the visitor, the yes made a new one, and the page went on "in the same view". A visitor without a view looks like the lost twin and is deleted within a day. It is now a new view.
4. **Two views for one return with the back button** (small). Question open, link followed, yes given there, then back: where the browser says "visible" before `pageshow`, as the HTML standard orders it, both started a view. Between `pagehide` and `pageshow` the first is now ignored.
5. **The source was lost when the server asked for the question** (small). The server keeps nothing of a view it answers with `ask`, but the view after the yes had no `from` and `ref` any more. It has them now.
6. **Parts seen and depth were lost for good when an answer was changed from all to statistics** (small). What waits is thrown away at the press, which is right, but it stayed marked as told. It can now be told when the same view goes on. After a no nothing of it leaves, as before.

## Seen and left

- A yes by hand with a signal the server does not see cannot win over it: no field of the contract says so. Making it work needs the server (**For the chain session:**). Until then the visitor is not tracked and is told that it was not saved.
- A device whose clock is wrong by a year is asked on every page, whatever was answered. Nothing is told there.
- The refusal for the signal waits two seconds for its ticket: a visitor who leaves each page sooner keeps the old row, but nothing is told meanwhile. The reason for not using `unasked` holds (read in consent/routes.ts).
- `utm_*` values and the path can hold personal data if the one who made the link put it there. The contract allows both.
- When no ticket can be fetched the form goes the ordinary way; with no network that is the browser's own error page (`doorClient`, not changed).
- Without `navigator.locks`, a yes on its way is not stopped by a second refusal of the same day, because the cookie's text is the same. Named in "Honest weak points".
- The builder's other deviations were read and are right.

## Run, on the final code

- `pnpm test packages/site/test/client packages/site/test/imports.test.ts packages/site/test/render/consent.test.tsx packages/server/test/sites/app.test.ts packages/server/test/sites/keep.test.ts tools/kpi/test/sites.test.ts`: `Test Files 12 passed (12)`, `Tests 803 passed (803)`.
- The new and changed tests against the builder's two source files: 7 failed, as they should.
- `pnpm build:site-script`: 6,897 bytes gzip of 15,000 (before the review 6,839). `node tools/checks/site-script.mjs`: ok.
- `KWS_STEP=TWS3S08 node tools/kpi/sites.mjs --only KWS1 --gate`: exit 0, 100 points, largest content 1.65 s as before. It wrote `autobuild/kpi.json` and `docs/KPI_LOG.md`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. After them only the line in docs/DECISIONS.md was added.

## Only read

`ticket.ts`, `words.ts`, `render/consent.tsx`, `consent/routes.ts`, `visits/route.ts` and `message.ts`, the preview (it has no question, so the script starts nothing there), `tools/kpi/sites/lib.mjs`. All callers of the changed functions are in the two source files. The script was not tried again in a real browser against the real server: the builder did that before these changes, and the order of events in fault 4 was not observed in one. `--only KWS2` was not repeated: no markup changed. `pnpm verify` was not started (brief).

No file under "Do not change" and no frozen contract file was changed.

Verify: exit 0, code f53b2dc05e857281, 5600 s, 2027-01-01 13:36 UTC, 1 commands of the brief
