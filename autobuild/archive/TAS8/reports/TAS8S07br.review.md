# Review of TAS8S07br

Three defects and one weak assertion repaired. The one full `pnpm verify` of this review **exited 1**: a hook timeout in `tools/kpi/test/kpi.test.ts`, see "Checks".

The brief asks the reviewer to open the builder's report last. I printed it in my first call, together with the brief, so these findings were not formed without it. They come from reading the code and were each reproduced with a failing test.

## Found and repaired

1. **Serious: a null that means "everyone" was shown as "nothing".** `offline.settingsSet` with `roleIds: null` lets every member use the app offline; `[]` lets nobody. The sentence said "Role nothing" for both, so a user could confirm the opposite of what is saved. The same for `offline.workingSetSet` (`filter: null` is every record) and `schedule.settings.set` (`rules.maxPerDay: null` is no limit). The card now says "everyone", "all" and "unlimited" (`nullMeans` in `rules/types.ts`, `rules/offline.ts`, `hoursCard` in `rules/schedule.ts`, both catalogs and the test language).
   Test: "that an empty member means everybody, every record or no limit".
2. **Medium: a text of the data could pass for the server's own word.** A field set to the text `nothing` read exactly like a cleared field ("Description nothing"), and `yes` or `no` like a boolean. Such a text now stands in quotation marks in the sentence (`quoted` in `card.ts`).
   Test: "says values in the language of the user".
3. **Low: `cardOf` threw instead of answering `hidden`.** An unknown member named `constructor`, `toString` or `__proto__` that holds an id found a property every object has, and ended in `TypeError: kinds[kind] is not a function`. The lookup now takes only what the row itself declares (`told` in `card.ts`).
   Test: added to "an unknown member, for a row with its own card and for one without".
4. **Low, test: a clause that could hide a missing value.** In "names each member, and no value is a bare id", any card with an empty text passed for every text member (`|| v === ''`). Removed; the test still passes.

The same test expected a raw `null` for `filter` and `rules.maxPerDay`. It now expects the exact word for these two (`NULL_WORDS`); every other null is checked as before.

Also changed: one line in `docs/DECISIONS.md`, two lines in `docs/HOWTO.md` (`nullMeans`).

## Seen and left

- An unknown member at the top of a `records.*` input is labelled with its raw name, so one called `Stage` looks like a field row. The contract drops such a member, so the card shows more than is saved, never less. The brief asks for it to be shown.
- Ids inside a longer text (a template in a workflow body, a mention of nobody) stay visible as ids. Only a value that is nothing but an id hides the card.
- `notifications.prefsSet` and `defaultsSet`: a null channel is said as "nothing". I did not establish what null does there.
- The test for "names each member" does not check texts of `records.*` rows (an option is shown by its label); the tests of the record cards do.

## Looked at without a finding

- Rights behind each name: list procedures behind the gate, the caller's store, the resolved configuration (its roles are given to every member, its pages only to the roles they are for), mentions, comments, messages, draft objects.
- `IDS_SHOWN`: the two new ids and the parts of a body name nothing a person would need to know. An id a body does not define itself must have a name.
- Nothing is kept between two calls: a reader lives for one card. The 30-second list of people is the existing one.
- Filling in catalog texts is one pass, so a name holding `{{what}}` is not filled in again.
- No copied file, no new dependency, no secret, no screen. No frozen contract file changed.

## Checks

- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: 10 files, 254 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0, on the final code.
- Full `pnpm verify`, run once because product code changed, on the final code: **exit 1 in 1943.5 s**, log `.tmp/verify-TAS8S07br-review.log`. Typecheck, lint and check were ok; in `pnpm test` 1587 files and 62558 tests passed and one file failed: `tools/kpi/test/kpi.test.ts`, `runSuite`, "Hook timed out in 10000ms".
  - That hook starts a Vitest process of its own. The file uses none of the code changed here and passed three times when run alone (22 tests, 11 to 12 s for the file), so I take it for a timeout under load; I did not prove that.
  - I did not change its time limit (outside this step) and did not repeat the full run (the brief allows one). There is therefore no full verify with exit 0 on the reviewed code.
