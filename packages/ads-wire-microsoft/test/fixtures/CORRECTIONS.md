# Corrections of the fixtures

Whoever changes a fixture, or `fixtures.ts`, after the step that wrote it adds a row here with the step and the page
(or "contract", or "repository rule") that proves the old value wrong; a new fixture needs none.

| File | Step | Page | What it says |
| --- | --- | --- | --- |
| `fixtures.ts` | TADBS03a, review | contract; repository rule (brief of TADBS03a) | A body is JSON, so a byte order mark in front of it is refused. A message from Microsoft is compared exactly, also where the answer stands in the file as `text`. |
| `fixtures.ts` | TADBS09 | contract (Q41.820) | A fault of `sendResults` is no `ok: false`: the same error stands on every entry sent. So an `error*.json` of this one operation must have `ok: true` and a list in which every entry has an error; an empty list or one applied entry is refused. |
