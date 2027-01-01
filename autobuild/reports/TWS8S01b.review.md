Source outside autobuild/ and docs/ was changed: `packages/server/src/sites/entries/form.ts`, `packages/server/src/sites/entries/fields.ts`, and their tests `packages/server/test/sites/entries/form.test.ts`, `fields.test.ts`. None of them is a path the builder was not allowed to change. No frozen contract file was changed, by the step or by this review. One line was added to docs/DECISIONS.md.

## Found and repaired

1. **Corrected words could be lost behind "sent" (serious, rare).** `storeEntry` says `repeated: true` when an entry of this command stands already, and form.ts did not look at it. As long as the log of commands knows the ticket, `claimCommand` decides first and all is well. The log is swept after 14 days, but the door carries the command of a ticket that ran out on without an end. So: a page left open for more than 14 days after a sending, words corrected, sent, button pressed: the claim was new, the insert met the old entry, the person read the thanks, and the new words were nowhere. Now the change rolls back and the person is asked once more, with a new ticket, as for every other sending of other words. Test: `corrected words with a ticket the log of commands forgot: asked about, never lost`. It was red before the repair (303 where the question is due). The price, in docs/DECISIONS.md: the same words after so long a time are asked about too, and a further press stores them twice.
2. **An e-mail address could make the answer a 500 (small).** `normalizeValue` measures an address as typed, the entry's own check in lower case. A letter that grows in lower case (U+0130) passed the first and was refused by the second, inside the change. It is now `bad_email` beside the field. Test: `an e-mail too long in lower case`, red before.

## Seen, not changed

- After a sending that succeeded, back, reload, yes and one more press store the same words again. The builder's report says so (A); it follows from the brief. Not a fault of the code.
- On a page with two forms the thanks are those of the first form, whichever was sent: the address of the thanks carries page and language alone, as the brief lays down. S02 should know it before an example site has two forms on one page.
- After a wrong field the page carries a new ticket, not the one that came. The brief says the same one; the door gives no ticket's text back. Nothing was stored with the first, so nothing is stored twice. Accepted.
- One point for the track session, told in the final message.

## The nine points of "What a caller owes"

1. Rule, driver and `CALLER_KEEPS` are there; the claim is made inside the one change with `ticket.command` and the digest. Held, but for finding 1.
2. The question shows words, ticket and place; `no-store`; the referrer policy is `strict-origin-when-cross-origin`.
3. `formPlace`: live or `mayBeShown`, of this site, the section a form that is shown; one 404 for all else, before a person is asked anything.
4. `doorState` is in health.ts.
5. The site comes from the gate (`refOf`), never from the request.
6. `/_s/ticket` and `doorRefusal` are used.
7. 503 without `x-door`, nothing stored.
8. `suspect` is stored and told to nobody; the answer is made before the change.
9. `too_many` says so and how to get back to the form.

Also asked by the brief: a stranger cannot show his words to somebody else (a foreign `Origin` is refused before the body counts, and `p` and `l` only choose among what the document has). No statement asks for a lead. In serve.ts only the body of the refusal differs, and its type; the JSON for the script is as before; the place in the order is the same; the page does not say why, and nothing that was sent is read.

## The tests changed by a ruling

- **Commit 8813b5c3e8, accepted.** `docOf` in packages/server/test/sites/store-support.ts leaves out the sections with the part `form` and nothing else; no assertion of a store test changed, and what those tests check (versions, hashes, yes, previews) does not hang on a form. Both tests of form-feature.test.ts hold: without the check `feature_missing` the first is red; the second saves, previews and publishes the whole document.
- **attack.test.ts, accepted.** The old promise stands for every part but `form`, and is tried with hostile texts as well. For `form` there are closed lists of elements, types, names and `autocomplete`. An address in a preview turns it red.
- **check/examples.test.ts, accepted.** "No problem and no note" stays; `sites.forms` is given only where the document has a form, and the new case shows the refusal. Red without `feature_missing`.
- **parts/conformance.test.ts and support/test-parts.tsx, accepted.** One text of one part is looked for on the page after a sending, and must not be seen before. Thanks shown too early turn it red.

## Run

- `pnpm test packages/site packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/server/test/isolation/site-entries.test.ts packages/server/test/procedures/sites.test.ts`, after the repair: 87 files, 2,191 tests passed.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0. `pnpm test:e2e e2e/sites.spec.ts`: 1 passed.
- Six mutations, each red and each taken out: `feature_missing` off; `mayBeShown` not asked; `key_reused` answered "sent"; any host as the sender's page; the thanks shown before a sending; an address in a preview's form.

## Only read, or not run

- The first half in packages/site (`git diff 569abe3a6b 872e667d04 -- packages/site`): code and tests read, its tests run above; nothing to change.
- `node tools/kpi/sites.mjs --only KWS2 --gate` was not run again: nothing of packages/site changed in this review, and it writes autobuild/kpi.json. The walk in a browser without script was not repeated; the builder's account of it was read.
- No whole `pnpm verify`, by orders 1007 and 1263: the gate runs the rest.
- Nothing was copied from elsewhere, so THIRD_PARTY.md needs no row.
