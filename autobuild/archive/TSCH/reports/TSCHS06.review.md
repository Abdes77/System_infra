# Review of TSCHS06: Calendly connector, the call source schedule, the clean list of callConnector

## Problems found

1. **Minor: a test was missing.** `clean` was proven for the call record of a successful answer
   only. The brief asks for proof in every place a `cleanSecrets` value is cleaned. The record of
   a failed answer (`http_4xx`) goes through the same `record` closure, but no test covered it.
   Added `a clean value is cleaned from the record of a failed answer too` in
   `packages/server/test/schedule/calendly-connector.test.ts`. Calendly answers 404 with the value
   in the path and the body. The test asserts the row is `{source: 'schedule', path:
   '/webhook_subscriptions/[secret]', status: 404, error_code: 'http_404'}` and that the value
   appears in neither the result nor the row. A positive control shows the value really was in
   the sent path. The code needed no change: the test passes.

## Checked, no change needed

- **Input cannot choose host, path or header.** Every URI input passes `idOf`. It must start
  with `https://api.calendly.com/<kind>/`, and the rest must match `[A-Za-z0-9_-]{1,100}`. The
  URI is then rebuilt from that id. This holds for the path of `webhook_get` and
  `webhook_delete`, the `user=` query of `event_types`, and the body URIs of `scheduling_link`
  and `webhook_subscribe`. The tests refuse userinfo, look-alike hosts, `..`, `?`, `#`, `%2F`,
  a trailing `/` and a URI of the wrong kind. Headers and methods are constants. `build`
  returns no `policy`, so `policyFor` bounds every call to `api.calendly.com:443`.
- **The token** travels only as `Bearer {{secret:token}}`.
- **The signing key** goes only in the body, as input. The callback URL must be https, with no
  credentials and no fragment.
- **`clean`.** The values join `cleanSecrets` in `cleanOf`, so they are cleaned in the same
  forms. They are cleaned from:
  - the answer's headers and body (`cleanResponse`);
  - the output that was read (`cleanJson`);
  - the call record on every path: success, http error, gate refusal, `self_host` and
    unusable policy, all through `record`.

  When the connection has no secret box, `clean` still applies. Empty and non-string values
  are filtered out. Nothing else in the gate changed. The audit and outbox hold only
  source, status, code and ids. `registry.ts` has the updated comment.
- **Duplicates.** There is no HTTP client of its own and no second secret mechanism. The step
  uses `defineConnector`, the egress gate and `callConnector`.
- **`ConnectorCallSource`** gains `'schedule'`. The database check allows it. The contract
  types `source` as `z.string()`.
- **Vendor shapes.** They match Calendly API v2 as known: `/users/me` `current_organization`
  and `scheduling_url`; `scheduling_links` `owner_type: 'EventType'`; webhook `callback_url`
  and `state`. The owner's repository is still unreachable: `gh api` answers that access is
  not enabled. The builder's report and DECISIONS say so.
- **Texts.** `connectors.calendly.*` is in `packages/i18n/locales/en.json`, and `ar-XB.json`
  was regenerated. The registry test checks that every label key exists. The registry key
  list now reads `['http','slack','calendly']`.
- **Live test.** Without the variable it prints `live schedule-calendly: skipped,
  CALENDLY_LIVE_TOKEN is not set`. `.env.example` and `docs/HUMAN_TODO.md` have their lines.
- **Other files.** No frozen contract file changed, and no file was copied, so `THIRD_PARTY.md`
  needs no row.
- **Note, no action.** The existing connections screen shows a call's source through
  `t('source.<source>', { defaultValue })`, so a `schedule` call shows the raw word. Other
  sources the database allows (`inbox`, `integrations` and others) behave the same way, and the
  brief owns only the `connectors.calendly` texts.

## Commands run

- `pnpm test packages/server/test/schedule/calendly-connector.test.ts packages/server/test/connectors packages/i18n`: 8 files, 129 tests passed. The connector file passed again on its own after the new test: 21 tests.
- `node tools/checks/egress-only.mjs`: ok. `pnpm check:no-crm-code`: ok.
- `pnpm test:live schedule-calendly`: prints the skip line.
- `pnpm verify`: `verify: ok in 725.1 s`, exit 0. Run after the change.
