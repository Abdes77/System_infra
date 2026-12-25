# Review of TIMPVHS09

Nine problems found, all in the documents and all repaired there. None is about a fault in the code. One was an item of the brief that was missing; the others were sentences that said more, or something else, than the code does.

## Found and changed

| # | Weight | Place | Problem | Change |
|---|---|---|---|---|
| 1 | medium | `docs/THREAT_MODEL.md`, known limits | The limit from the second review of S04a was missing: a short numeric client id also blanks numbers that contain it. The brief asks for it as a known limit and as a line in HOWTO; only HOWTO had it. | Added. |
| 2 | medium | `docs/DECISIONS.md`, line on `platformSecrets` | "The one way a value of the platform reaches an API call" is not true: `advertising/transport/secrets.ts` hands the gate `ADS_MICROSOFT_DEVELOPER_TOKEN` by itself. | "of `callConnector` (the advertising transport keeps its own)". |
| 3 | low | `docs/ARCHITECTURE.md`, last paragraph | A row without a box, moved as a whole, "reaches that host with nothing". A connector with `platformSecrets` sends its value there. | Said so. The value goes to every host of the list anyway. |
| 4 | low | `docs/ARCHITECTURE.md`, table of values | A typed secret is not always cleaned from an answer: only when the request used it, or `cleanSecrets` names it (`cleanOf` in `call.ts`). | The cell says so. |
| 5 | low | `docs/THREAT_MODEL.md`, known limits | Trying credentials does not need a new connection each time: giving the client anew ends the 15 minutes after a refusal (K06). The case of an access token whose text the customer chose was in HOWTO only, and nothing in `defineConnector` can find it. | Both added. |
| 6 | low | `docs/HOWTO.md`, refusals | "No full name (a wildcard, a bare domain)": a domain of two parts such as `vendor.example` is accepted as a host. | The examples are now ones `isExactHost` refuses. |
| 7 | low | `docs/HOWTO.md`, example | The label keys lacked the namespace every connector uses (`connectors:slack.name`), so a copy would show no texts. | `connectors:` added. |
| 8 | low | `docs/HOWTO.md`, what the gate guarantees | "Not to the sign-in host" is wrong where both hosts are one, as in the example itself. | "not to a sign-in host that is another one". |
| 9 | low | `docs/BUILD_REPORT.md` | "Nothing changes" left out what every OAuth connector got: the second state box, the cleaning of scopes and errors, a box that does not open refused before the vendor is asked. | One sentence added. |

Also, in `docs/DECISIONS.md` the note for TIMPVW now says a read "must be tied" to its first slice. It said "is tied" and then that nothing does that.

Only lines this step added were changed.

## Checked against the code, nothing found

- `account.ts`, `registry.ts`, `call.ts`, `store.ts` (create, update, remove), `oauth/{flow,start,callback,refresh,revoke,store}.ts`, the refresh job and the runner's code map, against every statement of the new sections: the rules for a platform value, the order of the comparisons in `storeTokens`, what drops a token, the table of answers, the second state box.
- The six limits from the reading before S04a. For the redirect I also read the gate: with `maxRedirects: 0` it gives the 3xx back, so it does count as a refusal. All by reading, not run.
- F1: the text matches "After the repairs" of the independent review in both corrected points and in how it is ended.
- The case ids named, against the test names and files.
- The figures of `docs/BUILD_REPORT.md`, against the reports of S02 to S08 and the three corrections in `TIMPVHS08.review.md`.
- `docs/HUMAN_TODO.md`: exactly the facts marked "not reachable"; nothing of T1 to T4 repeated.
- The two comments the builder names under `Seen:` do promise more than the code holds. They stay, as the brief orders.

## Run after the changes

- All eight checks of the step from `autobuild/plan.json`: exit 0. Among them no removed line against the merge base, nothing changed under `packages`, `apps`, `e2e` or `tools`, and `node tools/verify.mjs --only check`.
- The HOWTO example, taken out of the document as it stands now, with an existing feature key in place of the made-up one: `defineConnector` accepts it, and the host, the policy, the token address and the built URL are as described.
- No full `pnpm verify`: the brief's gate note leaves it out, because no code changed.

No frozen contract file changed, no file was copied, and there is no new test, because no behaviour changed. `autobuild/state.json` was modified before this review and is not mine.
