# TWS15, early part: review of the plan (2 January 2027)

One agent (Opus, high) that did not write the plan read it against the code. Nothing was run. 11 findings, all accepted and written into the briefs.

| # | Weight | What went wrong | Decided |
| --- | --- | --- | --- |
| 1 | MUST | An address in the loader's data is refused by the conformance test | The server makes it: `SiteBase.signup(ask)` |
| 2 | MUST | Without data, texts of the document were lost | Note and action are shown, the action as plain text |
| 3 | MUST | A fourth example site breaks tests and measurements | The staff example is exported on its own |
| 4 | MUST | The order of prices and the putting together of the terms stayed in signup | S01 moves both |
| 5 | MUST | The project `site` has no `APP_DOMAIN`, so no link in production | S03 documents it and tests it missing; port kept locally |
| 6 | SHOULD | `formatMoney` may not be imported in `@erp/site` | `@erp/money` and `Intl` |
| 7 | SHOULD | "Price at signup" is untrue where nothing is sold | Such a card is left out |
| 8 | SHOULD | Load on the platform database | Rules and a test in S03 |
| 9 | SHOULD | The draft cannot be saved with empty details | Said so in S05 |
| 10 | SHOULD | Nobody owned the K1 case | S03 |
| 11 | SHOULD | Three test files missing from S03 | Added |
