# Corrections of the fixtures

Whoever changes a fixture, or `fixtures.ts`, after the step that wrote it adds a row here with the step and the page
(or "contract", or "repository rule") that proves the old value wrong; a new fixture needs none.

| File | Step | Page | What it says |
| --- | --- | --- | --- |
| `fixtures.ts` | TADBS03a, review | contract; repository rule (brief of TADBS03a) | A body is JSON, so a byte order mark in front of it is refused. A message from Microsoft is compared exactly, also where the answer stands in the file as `text`. |
| `fixtures.ts` | TADBS09 | contract (Q41.820) | A fault of `sendResults` is no `ok: false`: the same error stands on every entry sent. So an `error*.json` of this one operation must have `ok: true` and a list in which every entry has an error; an empty list or one applied entry is refused. |
| `submitReport/answer-longest-id.json` | TADBS10 | https://learn.microsoft.com/en-us/advertising/reporting-service/submitgeneratereport?view=bingads-13 | "The string has a length up to 40": the id in the file had 39 characters, now 40. |
| `submitReport/error-id-of-41.json` | TADBS10 | https://learn.microsoft.com/en-us/advertising/reporting-service/submitgeneratereport?view=bingads-13 | The same sentence: the id in the file had 40 characters, which is allowed, now 41. |
| `pollReport/build-longest-id.json` | TADBS10 | https://learn.microsoft.com/en-us/advertising/reporting-service/pollgeneratereport?view=bingads-13 | "The string has a length up to 40": the id in the file had 39 characters, now 40. |
| `pollReport/throws-id-of-41.json` | TADBS10 | https://learn.microsoft.com/en-us/advertising/reporting-service/pollgeneratereport?view=bingads-13 | The same sentence: the id in the file had 40 characters, which is allowed, now 41. |
| `changes/cases.json` | TADBS13b | contract | `WireError.outcome`: "'not_applied' only when the platform certainly did nothing; else 'unknown'". An error without a usable `Index` among several items may mean one of them, and no id says whether the others were done: `unknown`, was `not_applied`. Two cases: without an `Index`, and with one outside the count. |
| `sendResults/answer-error-without-index.json` | TADBS13b | contract | `WireError.outcome`: "'not_applied' only when the platform certainly did nothing; else 'unknown'". An error without a usable `Index` among several items may mean one of them, and no id says whether the others were done: `unknown`, was `not_applied`. A result with only hashes that is sent again could count twice. |
