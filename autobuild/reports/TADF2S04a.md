STATUS: DONE

The speaker of Meta now hears and answers figures, the four requests of a Page, a single lead, datasets and results, and says 190 or 200 when a
request carries no Page's token, or the wrong one. All files are below `packages/server/test/advertising/platforms/meta` (PT).

## Done when

- **The nine operations pass the check for all their fixtures.** `speaker.test.ts`: 27 operations give no finding.
  `OPEN` holds nine names, not four (see Deviations).
- **`speaker-leads.test.ts`** (29 tests): each of the four Page operations with its own token, none and another Page's, where `say` with a good
  result or another error still answers 190 or 200; a form nobody knows; `getLead` asks for no token; 250 results with one refused by the wire
  (249 heard and counted); a plain e-mail and a plain number planted in the request throw; a figure read in the wrong unit is found.
- **Tests:** `node autobuild/steps/tadf2-checks.mjs tests .../speaker.test.ts .../speaker-leads.test.ts`: 2 files, 168 passed, `ok`.
  `T`: 10 files, 2756 passed.
- **Gate checks:** `free`, `untouched`, `types`, `scope TADF2S04a`: each `ok`.
- **Phases:** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- **Full run:** `pnpm verify`, last line of `.tmp/tadf2-verify-TADF2S04a.log`: `TADF2-EXIT 0` (`verify: ok in 1524.5 s`).

Verify: exit 0

Rule 14: nothing generic in this step

Not confirmed:
- What Meta does with an empty `data` list of events (the speaker takes it, because the wire sends it when it refused every result; page of server
  events, note of `sendResults/build-all-refused.json`).
- The speaker has no clock: it does not refuse an event older than 7 days (server event page) or figures that start more than 37 months back
  (insights reference).
- The filter on the leads of a form, the question types `POST_CODE`/`ZIP` and whether `key` comes back in a lead (pages named in
  `docs/research/advertising-wire-meta.md`, sections `listLeads` and `createLeadForm`).
- Figures: how a number splits into `7d_click` and `1d_view`; the speaker writes all of it at `7d_click` (reference of ads action stats).
- No new page of Meta was opened; everything rests on the research document and the wire's fixtures.

Provides:
- `PT/speaker.ts`: `refusalOf(heard: Heard, look: Look): string | null`, `metaSpeaker(look: Look): Speaker`
- `PT/speaker/figures.ts`: `hearFigures`, `figureAnswers`
- `PT/speaker/leads.ts`: `hearLeads`, `leadAnswers`
- `PT/speaker/results.ts`: `hearResults`, `resultAnswers`
- `PT/speaker/reads.ts` now also exports `fieldsOf`, `checkFields`, `cursorOf`, `understood`

For TADR:
1. The runner must ask `refusalOf` before the simulated platform does anything, or a refused lead form would exist there. Q41.1503 has no place
   for it. Smallest addition: `Speaker.refusalOf(heard): string | null`.
2. `say` gets the output of `sendResults` (an error per result), but Meta answers a request as a whole. A count that differs can only be read from
   the message of `count_mismatch`; an error for some results only cannot be said. Smallest addition: a result of `say` for results that holds a count.
3. The speaker has no clock, so the simulated platform must judge the age of events. Smallest addition to Q41.1503: `now` in `hear`'s second argument.
4. `listLeads` asks for the Page's token although Meta's guide is wider (Q41.1551, 1); `getLead` asks for none.

Deviations:
- `OPEN` keeps nine names (the manager's four and the five extras). The brief says "only the four of the manager", but TADF2S04b owns
  `speaker/extras.ts` and counts nine open operations. Line in `docs/DECISIONS.md`.
- A heard `clickIds.fbclid` is the whole `fbc` text of the request (`fb.1.<ms>.<fbclid>`). Line in `docs/DECISIONS.md`.
- Outside the three new parts: `speaker/request.ts` keeps a bare `lead_id` of 15 to 17 digits as the text `#<digits>`, so that no digit is lost;
  `speaker-check.ts` writes a fixture's `{"$int": ...}` as the bare number; `speaker/answer.ts` has the texts of five more error codes. The check
  only gained rules (`NAMED_IDS` and `HEARD_AS` lines).
- About 900 changed lines of code and tests, above the guide value of 770.

Skipped: none
