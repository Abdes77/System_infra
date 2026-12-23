# TADF2S04a · [free] The speaker: figures, lead forms, leads, results

## Outcome

The speaker understands the reading of figures, the four requests of a Page and its forms, a single lead, and the sending of results, and
answers them. It also says when a request carries no Page's token, or the wrong one.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1504 Q41.1513 Q41.1551.1 Q41.1551.2`
- `docs/research/advertising-wire-meta.md`, sections `readFigures`, `listLeadForms`, `createLeadForm`, `subscribeLeads`, `listLeads`, `getLead`,
  `listConversions`, `createConversion`, `sendResults`
- `node autobuild/steps/tadf2-checks.mjs fixtures` with these nine operations, a few at a time
- `packages/server/test/advertising/platforms/meta/`: `speaker.ts`, `speaker/*.ts`, `speaker-check.ts`, `unheard.json`, `speaker.test.ts`;
  `packages/server/src/advertising/platforms/meta/pages.ts`

## Owns

- `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/unheard.json`, `PT/speaker-check.ts`, `PT/speaker.test.ts`, `PT/speaker-leads.test.ts`; `PT/fixtures.ts` (repairs only)

## Do not change

- `PT/cases/**`, `PT/fields.json`; the wire package. The check may gain rules, never lose one.

## Interfaces

`PT/speaker/figures.ts`, `PT/speaker/leads.ts`, `PT/speaker/results.ts`; `refusalOf(heard, look): string | null` in `PT/speaker.ts`.

**Settled**

- **Results are hashed.** `hear` gives e-mail and phone as the hashes the request holds, in the members `email` and `phone`; a plain address or number there
  throws. `HEARD_AS` turns the fixture's input into the same hashes with `node:crypto` and its own cleaning of the text (Meta's page: trimmed, lower
  case; a phone as digits with its country code). Results the wire refuses by itself are not in the request and are not heard. `kind` is read from the event's name as in the table
  of Q41.1513; `clickIds` holds `fbclid` as sent; `consent` is never sent.
- The time filter of `listLeads` is heard as an instant, though the input may be a day: `HEARD_AS`.
- Figures: decimals as text, a row per object and day, `actions` with `lead`, `action_values` with `omni_purchase`, only when above 0. The level's id is `<level>_id`.
- **The Page rule.** `refusalOf` gives `190` when one of the four operations of `P/pages.ts` (`listLeads` too) has `asPage` null, and `200` when `asPage` is another Page than the one the request
  acts on: the id in the address, for `listLeads` the Page of the form by `look.pageOf`; a form nobody knows counts as another Page's. For `listLeads` this is stricter than Meta's guide, and on purpose: Q41.1551, 1 wants the token there, so a call without it must show. `say` answers with that error whatever result it is given. **The runner must ask `refusalOf` before the simulated platform does anything**, or a refused form
  would exist there; Q41.1503 has no place for it, so it goes into `For TADR:`.
- `createLeadForm` answers with an id alone; the open question is told by its label. `subscribeLeads` names exactly `leadgen`.

## Done when

- the nine operations pass the check for all their fixtures; `OPEN` holds only the four of the manager
- `speaker-leads.test.ts`: the Page rule in each combination, and that `say` cannot turn it into a success; 250 results, one refused by the wire among them; a plain e-mail planted in the
  request throws; a figure in the wrong unit planted in the wire is found
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/speaker.test.ts
  packages/server/test/advertising/platforms/meta/speaker-leads.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not confirmed:`, `Provides:`, `For TADR:`

## Out of scope

- The bell (`leadHook`), repeats of a result, which form belongs to whom: S14.
