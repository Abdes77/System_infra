STATUS: DONE

Done when:
- `pnpm verify` exits 0: ran it; "verify: ok in 794.9 s" (899 test files passed, 32590 tests passed).
- `pnpm test packages/server/test/schedule/calendly-connector.test.ts packages/server/test/connectors packages/i18n`: 8 files, 129 tests passed. `ar-XB.json` was regenerated with `pnpm i18n:test-language` and holds the `calendly` texts.
- `node tools/checks/egress-only.mjs`: "egress-only ok". `pnpm check:no-crm-code`: "no-crm-code ok: 961 files".
- `pnpm test:live schedule-calendly` without the variable prints `live schedule-calendly: skipped, CALENDLY_LIVE_TOKEN is not set`. `.env.example` has `CALENDLY_LIVE_TOKEN=`.

What was built:
- `packages/server/src/connectors/types/calendly.ts`: connector `calendly`, feature `schedule.calendly`, fixed host `api.calendly.com`, secret `token` sent as `authorization: Bearer {{secret:token}}`. Operations: `current_user`, `event_types`, `scheduling_link`, `webhook_subscribe`, `webhook_get`, `webhook_delete`; `test` is `current_user`.
- Every URI input must be `https://api.calendly.com/<kind>/<id>`. It is reduced to its id and rebuilt from that id, so nothing else of an input reaches a request.
- `call.ts`: `ConnectorCallSource` gains `'schedule'`. `ConnectorCallInput.clean?: readonly string[]` goes through the same `cleanOf` as `cleanSecrets` (all forms), so the values are cleaned from the answer's headers and body, from what the operation read, and from the call record. Nothing else in the gate changed.
- `registry.ts`: the comment of `ConnectorOperation.build` now says this.
- One line in `types/index.ts`, plus an export in `connectors/index.ts`.
- Texts: `connectors.calendly.*` in `packages/i18n/locales/en.json`. `connectors/locales/en.json` needs none, because the connector has no test message.
- `docs/HUMAN_TODO.md` line `12.TSCHS06-1` and DECISIONS lines added.
- Tests: `packages/server/test/schedule/calendly-connector.test.ts` has 20 cases through the real gate and `callConnector`:
  - one case per operation;
  - URIs of another host, scheme, kind or shape refused;
  - `clean` planted in the answer header, body, read output and call record path, and in odd forms (quotes, `/`, `é`);
  - call record source `schedule`;
  - refusal without the feature key.
- `packages/server/test/connectors/registry.test.ts` now lists `['http','slack','calendly']`.
- Live test: `packages/server/test/live/schedule-calendly.live.test.ts`.

Deviations:
- The owner's repository (`Abdes77/customer-support`) was not reachable (`gh api` refused with HTTP 403: access not enabled), and Calendly's documentation is not on the allowed network. So the request and answer shapes are Calendly API v2 as known, not read from the source's `client.ts`. The live check is the proof against the real API. No file was copied, so `THIRD_PARTY.md` has no rows.
- Input names were not given by the brief and are my choice: `userUri`, `eventTypeUri`, `organizationUri`, `url`, `signingKey`, and `uri` of the subscription (`webhook_get` and `webhook_delete`). `scheduling_link` also sends `owner_type: 'EventType'`. `event_types` answers `{ eventTypes: [...] }` with no declared scalar output. All recorded in DECISIONS.
- Rule 14: no search made. Calendly's API is not a generic standard and the connector registry already exists.
- I added `calendly` to the exports of `packages/server/src/connectors/index.ts` so tests can import it as they do `slack`.

Skipped:
- Live call to Calendly: needs `CALENDLY_LIVE_TOKEN`; `docs/HUMAN_TODO.md` entry 12.TSCHS06-1; command `pnpm test:live schedule-calendly`.

UI_DEFERRED lines: none (no screen built).
