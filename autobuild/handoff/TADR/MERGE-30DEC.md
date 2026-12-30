# What the merge of main 79c123d8e (30 December 2026) changed for this track

`main` now holds the current wires and the start of TADL2 (`packages/server/src/advertising/platforms/linkedin/`). TADS and TADM are still not in it.

- **LinkedIn, seven more operations**, exported as `linkedinAds`: `deleteDraft`, `imageState`, `pageNames`, `readState`, `setGroupTotal`, `setRun`, `tieConversion`. `PS/fixtures.ts` reads them as `linkedinAds.<name>`. `setRun` and `setGroupTotal` raise, `deleteDraft` lowers, `tieConversion` is setup, the others read.
- **Names of what raises:** `platforms/linkedin/raising.ts` uses bare names (`setRun`), our `RaisingList` wants `linkedinAds.setRun`. Who joins the two (TADRS05b) prefixes them.
- **LinkedIn, rules:** `manager.identityState` counts only rows of our own member (`ctx.accountId`); a row that names no person makes the answer unreadable. An upload address has the exact picture form.
- **LinkedIn at the door:** only the wire's two version headers; `PUT` at the API only for `tieConversion`; `DELETE` only for one bare draft; `organizationsLookup` (`pageNames`) is not in reach for managed accounts.
- **Google, amounts:** a currency with wrong digits throws. Budgets, bids and caps are rounded down to the billed unit (RSD, JOD, TND); when nothing is left it is `amount_too_small` and the harmless read goes out instead (`build-refused*` files). Costs that are read are rounded up.
- **Google, other:** errors of `createLeadForm` carry no text of Google; a text with a placeholder of a secret is `text_not_valid`; an upper age limit also excludes unknown ages.
- **Microsoft:** an operation with an amount refuses an unknown currency or wrong digits (`bad_currency`). An error without an index among several items has the outcome `unknown`; one id given for two items is unreadable at both.
- **Fixtures** (build/answer/error): LinkedIn 76/82/68, Google 238/164/113; the other three as before.
