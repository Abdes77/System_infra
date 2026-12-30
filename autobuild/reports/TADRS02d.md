STATUS: DONE

## Done when

1. The toy passes and each mistake is found, by its own rule only (`foundOnly` in `PS/saying.test.ts`: at least one finding, and every finding matches the rule). `C quick PS/`: 9 files, 686 tests passed, 46 of them in `PS/saying.test.ts` in about 1 s; typecheck, lint and check exit 0.

   | Broken | Found as |
   | --- | --- |
   | speaker: a member renamed, which the wire does not read | `body.currency_code is in none that is recorded`, `body.currency is missing` |
   | speaker: an amount as text, which the wire reads all the same | `body.balance_minor is a string, not a number` |
   | speaker: the cursor dropped (null, or left out) | `"nextCursor" is read as null, not as "c4"`; `body.next is missing` |
   | speaker: two columns of a CSV swapped | `body is the columns campaign_id,day,..., not the columns day,campaign_id,...` |
   | speaker: an error with the form of an answer (a member more, or the status 200) | `it has the form of no recorded error: ...`; `the status 200 is in no recorded error` |
   | speaker: the members of several recorded errors together | `it has the form of no recorded error` |
   | speaker: the end of a day said in UTC | `for an account in Asia/Tokyo: "endDay" is read as ...`, in the east alone |
   | speaker: a code nobody knows is said | `the code NO_SUCH_CODE, which nobody knows, is said` |
   | speaker: always the first recorded answer | tried at each of the seven operations alone, found by `given`; and for everything, found also by the errors |
   | wire: the blamed field dropped | `its field is read as null, not as "daily_budget"` |
   | wire: a message of its own | `its message is read as "Something went wrong.", not as ...` |
   | wire: the wait lost | `its retryAfterMs is read as null, not as 30000` |
   | wire: a 5xx read as `not_applied`, also when the table of errors believes it | `the status 503 is read as not_applied, and the core would send the change again` |

2. At least ten broken speakers in all, one for each rule of Q41.2204: a fixture no operation claims, an operation without a `build`, a number that comes back as text and a name on `unheard` that stands in the request are in `PS/speaker-check.test.ts` (TADRS02c); an operation without an `answer` fixture is new here. Broken speakers: 8 rows of the first table of TADRS02c's report, 9 rows above.
3. `PS/speaker-check.test.ts` is unchanged (`git diff --stat`), 73 tests passed.
4. `C types`: ok. `C free`: ok. `C scope TADRS02d`: ok. `C quick PS/`: ok (above). The full verify is started after this report as the last command; the track session reads its result.

**Tried with what exists, outside the repository** (scratch copies, nothing taken over): the real speakers of LinkedIn, Meta and TikTok from the branches the track fetched earlier, and at Microsoft the recorded answers played back. No run takes more than about half a second. LinkedIn with its own `given` and `lost.json`: only fixtures its own check never said (below). This found four faults of the check, which are repaired: a batch judged entry by entry was taken for a refusal, two operations with one request did not share their recorded forms, an error could only have the form of one of its own operation, and a code with two outcomes could not be expressed. **Google was not tried**, and the class and outcome of LinkedIn's table were not compared, because its table does not hold them.

Rule 14: the header row of a CSV is read with `csv-parse`, which the server already depends on, and the test packs with `fflate`; no new package. The rest is specific to this track.

Provides:
- `PS/speaker-check.ts`: `SayingSubject`, `sayingProblems(subject: SayingSubject): string[]`, `csvForm(text: string, own?: number): { columns: string[] }`, all as in the brief.
- `PS/check/form.ts`: `bodyOf(response, own?)`, `formOf(value, texts): Form`, `formProblems(said, known)`; `PS/check/said.ts`: `talk(subject, asked)` (build, hear, say, read), `valueProblems(subject)`, `isRefusal(fixture)`, `errorsIn(value)`, `firstBuild(subject, operation)`; `PS/check/refused.ts`: `refusalProblems(subject)`; `PS/check/request.ts`: `Shown`, `standsAnyway(shown, path, text, others)`; `PS/check/heard.ts`: `Asked`, `hearBy(speaker, ctx, request)`, `differences(got, wanted, path, how?)`.
- `PS/toy/kit.ts`: `toySaying(): SayingSubject`.

What a platform's track must know:
- What `ctx` of a `given` entry leaves out comes from `<operation>/build.json`, else from the operation's first build fixture. `speakerFor` gets the entry's own name.
- Every operation whose value says something needs a `given` entry with a value no recorded answer has.
- A fixture whose value the speaker cannot say (a cursor the wire makes itself, rows the wire filtered out) goes on `notHeld`, with a `given` entry that has `reads` in its place.
- `formOf` is asked only about a body that is no JSON; undefined means the default. It may put `csvForm(...)` anywhere in what it gives.
- An error for `sendResults` that the wire gives to each entry counts as read; entries never sent keep their own error.
- A code with two outcomes (one item, several items) is two entries; each is held to the request it was recorded for.

Covers: `lost.json`, the codes table, `given` and CSV of the checks that exist

| Where | What | Member that holds it |
| --- | --- | --- |
| LinkedIn | `lost.json`: needed, in a value, not said, a known operation | `lost`, same form |
| LinkedIn | `given` with `reads` | `given`; the bytes of an input are a `Uint8Array`, as in the fixtures |
| LinkedIn | `under` (the name `say` is asked under) | not needed: always the operation that was heard; the forms of `sameRequest` operations are shared |
| LinkedIn | `errors` with operation and code, no success but null | `errors`, now also class, outcome, message, field and wait; "is null" goes into `given`, a finding here |
| LinkedIn | form: names, types, URNs, ids as names, every 5xx as one, one error as a whole | the check itself |
| LinkedIn | form: a text of digits is another type than a text | not here: the brief names JSON types; what the wire reads is compared by value |
| LinkedIn | form: answers of the same `kind` only | not here: the brief compares all of the operation and status |
| Meta | `PROBES` with a value; `forms` from elsewhere; an own look | `given`; a recorded fixture or `sameRequest`; `speakerFor` |
| Meta | `PROBES` with `error` (a value the wire must refuse to read) | **no place in the type**; a test of the platform's own |
| Meta | the error of each `error*` file, `code/subcode` | `errors`; the wire's name of a code is not compared |
| Meta | wait in the header, blamed field, message as said | `retryAfterMs`, `field`, `message`; a curly apostrophe counts |
| TikTok | `NOT_HELD`, all six answers | `notHeld`; one that holds is a finding |
| TikTok | `checkFile` with `OWN_COLUMNS`, zip | `formOf` with `csvForm(text, OWN_COLUMNS.length)` |
| TikTok | `eastOfUtc` | the check itself, for fixtures and `given` |
| TikTok | `asSaid` (the platform's page number for the wire's cursor) | `notHeld` with a `given` entry that has `reads` |
| Microsoft | errors without a message, also inside a value | no `message` in the entry; allowed only where the recorded one has none |

What the three speakers would have to change (seen in the scratch runs):
- TikTok says only members its wire reads: many recorded ones are missing (`create_time`, `modify_time`, `campaign_name`), a finding by the brief.
- Meta says any code made of digits, also one it does not know, and has no entry for `sendResults`.
- LinkedIn's `identityState`, `readState` and `sendResults` answers of the fixtures need `notHeld`, or a `given` entry in their place.

Deviations:
- **A 5xx read as `not_applied` is no finding where a recorded refusal of that very operation, with that code and a 5xx, says `not_applied`** (for a read, of any operation). The brief has no exception, but Microsoft answers refusals it checked itself with 500, and the fixtures in `main` hold it (`manager.createAccount/error-role-missing.json`, `error-address-line.json`; two Google operations that always refuse). These fixtures are marked `confirmed: false`: a live check should confirm them.
- `error !== null` tells a refusal, except for a batch with an error for every entry: there an `error-*` file with a status from 400 on is a refusal. Without that, `sendResults` of Meta and Microsoft would have no recorded refusal at all.
- "Recorded answers of that operation" includes those of an operation with the same request.
- A `content-type` that no fixture has is no finding: many fixtures leave the headers out.
- The toy changed: `getObject` has a `bidMinor` it never says, `toyAds.extra` a last day and an amount in whole units as a number, `sendResults` compares the count. Its three `answer` fixtures changed with it; no request did.
- `standingProblems` of TADRS02c gave its core to `standsAnyway`, so that `lost` is held to the same code; what it finds is the same. `asJson` keeps NaN visible.
- **Size**: about 550 lines for the check, 190 for the toy, 580 for the tests, against the "about 770" of the common file.
- Known limits: a lost member in a packed file is not seen (only the columns are compared), and the wire's own name for a code is not compared. Both stand in the head of `speaker-check.ts`.

Shared types changed: none
Skipped: none
For the screens: none

Full run 1 was red in one test outside the track, `packages/ads-wire-google/test/media.test.ts` (TADR-02d-1 of `autobuild/FINDINGS.md`); the track session took its repair, d4d0c906cd, and started the run again.

Verify: exit 0
