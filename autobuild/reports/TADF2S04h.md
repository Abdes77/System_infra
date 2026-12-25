STATUS: DONE

Leads can now be switched on at a Page only after a reading of what our app already gets there, and with all of it; and what an account has spent by Meta's own
count can be read without a limit. Below, `PT` is `packages/server/test/advertising/platforms/meta`.

Done when:

- **Paper.** The full verify was run with the command of `TADF2-common.md`, section 3: `.tmp/tadf2-verify-TADF2S04h.log` ends `TADF2-EXIT 0`. No code changed
  after it. `node autobuild/steps/tadf2-checks.mjs paper TADF2S04h .tmp/report-TADF2S04h.md`: ok.
- **`page-fields.test.ts`.** From the recorded answers: "%s is known, and all of it is sent with leads" (our app; ours beside another app; our own empty list; two
  entries of the Page; no app; other apps with cursors alone) and "%s is unclear, and nothing can be built" (Meta's own sample; ours without fields; a further
  page; an entry without an id). "1,000 made answers, and a known one never lacks a field of ours": the fields of a known answer are exactly those of the entries
  with our id, or of the Page's when ours is absent, and what is sent is these and `leadgen`.
- **`account-counter.test.ts`.** No limit (absent, null, `"0"`, 0), a limit, PKR with a rest (10,040 and 10,099 read as 100), TWD, BHD, JPY, another account, another
  currency, one we do not know, one Meta does not list, no `amount_spent`, 5,000 broken answers.
- **Writes that throw.** "without a reading, or with one of another Page or without an app, it throws"; "a reading of 60,000 ms passes; of 60,001 ms, from the
  future or without a time it throws"; "off takes leads alone, and nothing is sent when nothing else is left"; "no DELETE is built anywhere"; "only one file
  names the edge, beside the links of the notes".
- **The planted fault `write_without_read`.** In the wire's test: "is found, and the wire as it is has none" (it loses fields after three recorded readings). In
  `PT/faults.ts` it is a fifth fault; `speaker-faults.test.ts` finds it by `checkSpeaker` at exactly `subscribeLeads`.
- `W` (`pnpm test packages/ads-wire-meta`): 34 files, 2273 tests passed. `T` (`pnpm test PT`): 14 files, 3443 tests passed.
- `KAD14 meta: 31 of 31 operations complete (100 %)` and `KAD14 meta extras: 9 of 9 operations complete (100 %)`.
- `node autobuild/steps/tadf2-checks.mjs tests` with the eight files of the brief: ok, 1276 tests passed.
- `tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04h`: ok each.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Verify: exit 0

Rule 14: nothing generic in this step; nothing was searched and nothing copied. The rule of `packages/posts` was taken over in meaning only.

Tests changed:
- `leads.test.ts`, "a subscription without success is unknown", and `entry.test.ts`, "they act on the Page and name the same two secrets": they hand over `seen`.
  The second one also builds the two new operations on a Page.
- `subscribeLeads/*.json`: the five existing files have `seen` in their input; `build.json` has `seen.fields` `[]`, the same body and a new note.
- Counts and lists of the extras (6 to 9, 37 to 40, four Page operations to six): `entry.test.ts`, `account-of.test.ts`, `harden.test.ts`, `conformance.test.ts`,
  `conformance/run.ts`, `PT/fixtures.ts`, `PT/fields.test.ts` (two more files in `WRITERS`), `PT/pages.test.ts`, `PT/speaker.test.ts`, `PT/speaker-leads.test.ts`,
  `PT/speaker-faults.test.ts`, `PT/cases/judgments.test.ts`, `PT/cases/fields.test.ts`, `PT/cases/attacks.test.ts`. In `entry.test.ts` the list of exports has
  three more names.
- `attacks.json` got 22 cases at its end (282 to 304), `fields.json` and `raising.json` three entries each. No existing case changed.

Not confirmed:
- Until every part takes the lock for each Page, a lost `leadgen` is repaired by our daily reading, and polling brings the leads meanwhile.
- **Whose id an entry has.** The brief says that the only sample of Meta's guide has the id of the Page. There is a second sample: the guide of Messenger
  (https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks, read 25 December 2026) shows an entry with `"id": "<APP_ID>"` and
  `"subscribed_fields": ["messages"]`. So the first row of the table is shown by a page of Meta (`readPageFields/answer.json` is confirmed), and the usual answer
  is probably clear. The guides for Pages and for leads still show the id of the Page without fields. Question (1) of TADF2-11 stays open until a live Page was
  read; its text is word for word that of the brief.
- **Whether a second subscription replaces the first.** Said on none of these pages: the reference of the edge, the guides for Pages, leads, Messenger, Instagram.
- **Several fields in one request.** For a Page every example has one field, and the reference says `array<enum>`. "Separate field names with commas" stands on
  https://developers.facebook.com/documentation/instagram-platform/webhooks/setup, for the same edge of an Instagram account. So several go out as text with
  commas, `confirmed: false` in `build-several.json`. The live check should send two fields once.
- **`limit=100`.** The reference of the edge says "This endpoint doesn't have any parameters".
- **The unit of `amount_spent`**, whether `spend_cap` is left out or `"0"` without a limit, and when the count starts anew (reference of the ad account).
- The HTTP status of the errors.

Provides:
- `src/index.ts` of the wire: `metaLeadSubscription: { readPageFields: WireOperation<{ identityId: string; appId: string }, MetaPageFields>; removeLeadField:
  WireOperation<MetaSubscribeInput, { ok: true }> }`; `leadFieldStep(seen: MetaPageFields, wish: 'on' | 'off'): 'send' | 'nothing' | 'only_ours_left' | 'unclear'`;
  types `MetaPageFields`, `MetaSubscribeInput`, `MetaAccountCounter`; `PAGE_TOKEN_EXTRAS`; `metaAds.readAccountCounter: WireOperation<Record<string, never>,
  MetaAccountCounter>`
- `wire.operations.subscribeLeads` throws a `TypeError` without `seen`; its type is unchanged.
- `P/pages.ts`: `PAGE_OPERATIONS` has six names.
- `PT/faults.ts`: `write_without_read` in `MetaFault` and `FAULTS`. `PT/speaker/look.ts`: `subscribedAs?(pageId: string): 'app' | 'page' | 'other_apps' | 'no_app'`.
  The speaker hears both writes as `{ identityId, fields }`.

For the screens: none

Deviations:
- Two entries with our app's id of which one does not name its fields are unclear, not known. The table can be read either way; the twin in `packages/posts` does the
  same, and taking the other entry alone could lose a field.
- `readAccountCounter` throws in `build` for a currency we do not know or wrong digits, as the other operations with amounts do; `parse` answers `bad_currency`. A
  `currency` in the answer that is no three-letter code is `unreadable`: such an answer proves nothing.
- `unheard.json` has no place for a reason, so the reason for `seen` stands beside its lines of `HEARD_AS` in `speaker-check.ts`.
- `extra-notes.ts`: the note of `readSpendByCountry` is written with the same small helper as the new ones; its content is unchanged.
- Choices are recorded in four lines at the end of `docs/DECISIONS.md`.

Skipped: the live check of both open questions, TADF2-11 in `docs/HUMAN_TODO.md`.
