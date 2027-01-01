# Modules recycled from customer-support: part 37 (10 December 2026)

Source: the owner's decision of 10 December 2026 (`docs/DECISIONS.md`, line "OWNER (10 December
2026, in the chain session): recycle as much as possible…"). Design: `docs/design/part-37.md`.
Port source (builder rule 15): `https://github.com/Abdes77/customer-support`, branch
`claude/autobuild`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1` (read-only clone used:
`/home/user/abdes77/customer-support`). The inbox tracks (part 36: TINB, TINB2, TINB3, TINB4) are
in `autobuild/designs/tinb.md`.

## Tracks

Part 37, state `prepared`, branches `claude/final-build-<id in lower case>`. "Merged only" means
every need is on `main` today (T00, T02A, T03, T08A, T12A, TOBS as named in each spec).

| Id | Name | Needs | Steps | Priority | Spec |
| --- | --- | --- | ---: | ---: | --- |
| TKNW | Knowledge base: website crawl, facts, retrieval | merged only (T00, T02A, T08A) | 14 | 3 | `autobuild/archive/TKNW/SPEC.md` |
| TKNW2 | Knowledge in AI answers; industry playbooks | TKNW, TINB3, T13C | 10 | 4 | `autobuild/archive/TKNW2/SPEC.md` |
| TSCH | Scheduling: availability engine, bookings, Calendly | merged only (T00, T02A, T03, T08A) | 14 | 4 | `autobuild/archive/TSCH/SPEC.md` |
| TSCH2 | Booking from the inbox AI; Google and Microsoft calendars | TSCH, TINB3, TOAU | 10 | 4 | `autobuild/archive/TSCH2/SPEC.md` |
| TOAU | OAuth 2 connections for connectors | merged only (T00, T02A, T08A) | 10 | 4 | `autobuild/archive/TOAU/SPEC.md` |
| TINT | Integrations behind one adapter: HubSpot, GoHighLevel, Housecall Pro | merged only (T00, T02A, T03, T08A) | 14 | 4 | `autobuild/specs/TINT/SPEC.md` |
| TINT2 | Jobber and ServiceTitan (OAuth integrations) | TINT, TOAU | 7 | 4 | `autobuild/specs/TINT2/SPEC.md` |
| TEVL | AI evaluation toolkit `@erp/ai-evals` | merged only (T00) | 10 | 4 | `autobuild/archive/TEVL/SPEC.md` |
| TEVL2 | Evaluation set of the inbox AI | TEVL, TINB4 | 6 | 4 | `autobuild/archive/TEVL2/SPEC.md` |
| TSET | Typed settings registry for modules | merged only (T00, T12A) | 10 | 4 | `autobuild/archive/TSET/SPEC.md` |
| TOBX | Observability extras: route limiter, readiness | merged only (T00, TOBS) | 5 | 6 | `autobuild/archive/TOBX/SPEC.md` |
| TWEM | Chat widget client (logic only) | TINB2 | 6 | 4 | `autobuild/archive/TWEM/SPEC.md` |

Total: 116 steps. Start today (merged needs only): TKNW, TSCH, TOAU, TINT, TEVL, TSET, TOBX.
Priority: TKNW is 3 (the owner named the crawl; it feeds the inbox's answers); TOBX is 6 (with
part 11's operations tracks); the rest 4 (with the AI and API tracks).

Migration blocks (part 37): TKNW `3700`–`3709`, TKNW2 `3710`–`3719`, TSCH `3720`–`3729`, TSCH2
`3730`–`3739`, TOAU `3740`–`3749`, TINT `3750`–`3759`, TEVL/TEVL2/TINT2/TOBX/TWEM none, TSET
`3790`–`3799`. Requirement ids `Q37.1` to `Q37.153` (ranges in each spec). Fixed CRM ids:
`schedule_booking` `0190f200-0000-7000-8000-000000037201`, fields `...0372NN`.

## Lines reused and written (estimates from the source at that commit)

| Track | Source lines ported (code + tests) | New lines (estimate) | Main source files |
| --- | ---: | ---: | --- |
| TKNW | about 2,550 + 1,250 | 1,500 | `knowledge/src/crawl/{robots,frontier,html,extract,store,job}.ts`, `knowledge/src/knowledge/{items,retriever,service,text}.ts` |
| TKNW2 | about 2,740 + 2,100 | 900 | `knowledge/src/playbooks/*`, `model-calls.ts`, knowledge parts of `ai/src/prompt/business-block.ts` |
| TSCH | about 3,580 + 2,460 | 1,600 | `scheduling/src/availability/*`, `time.ts`, `calendly/*`, `server/{bookings,facts,event-text,handlers,jobs}.ts` |
| TSCH2 | about 1,280 + 400 | 700 | `scheduling/src/calendars/*`, `server/connections.ts`, scheduling tools of `ai/src/tools/definitions.ts` |
| TOAU | about 860 | 900 | `integrations/src/oauth.ts`, `scheduling/src/oauth.ts`, `channels/email/src/providers/oauth.ts`, `server/oauth-state.ts` |
| TINT | about 4,860 + 3,060 | 1,400 | `integrations/src/{connectors/{common,hubspot,gohighlevel,housecall-pro,registry},mapping,payload,http,server/*}.ts` |
| TINT2 | about 840 + 300 | 200 | `integrations/src/connectors/{jobber,servicetitan}.ts` |
| TEVL | about 7,080 + 3,850 | 600 | `evals/src/{scenarios,simulate,grade,run,report,calibration}/*` |
| TEVL2 | about 1,800 | 500 | `evals/src/fixtures/*`, `scenarios/{personas,profiles}.ts` |
| TSET | about 3,370 + 2,450 | 900 | `settings/src/{define,fields,validate,resolve,presets,docs,hash,access}.ts`, `server/*` |
| TOBX | about 460 + 330 | 250 | `observability/src/{limiter,readiness,scrub}.ts`, `apps/web/src/server/health/readiness.ts` |
| TWEM | about 400 | 400 | logic of `widget-embed/src/browser/main.ts`, `bundler/*` |
| **All** | **about 29,800 + 16,500** | **about 9,850** | |

Every copied file gets a `THIRD_PARTY.md` row (source URL and branch, the commit, licence "owner's
own code", changes). The source repository holds no third-party file (no copyright or SPDX line in
its `packages/**/*.ts`).

## Dependencies and licences (npm registry, 10 December 2026)

| Package | Licence | Track | Use |
| --- | --- | --- | --- |
| `htmlparser2` (+ `domhandler`, `domutils`, `entities`, `domelementtype`) | MIT (BSD-2-Clause) | TKNW (or TINB first) | HTML to text |
| `esbuild` | MIT | TWEM | development only, the bundle |
| `@anthropic-ai/sdk` | Apache-2.0 | TKNW2 through T13C | not added by these tracks |

No other new package: OAuth, Calendly, the vendors' APIs and the evaluation code are plain HTTPS
through the gate and the platform's own code.

## Overlap with existing tracks

| Track | Overlaps with | How it is kept apart |
| --- | --- | --- |
| TKNW | T08A (merged: the gate), T09F (prepared: data sources and imports), `procedures/csv.ts` | the crawl uses `egress()`; the source's lead-data import is not ported |
| TKNW2 | T13C (prepared: adapter, tasks), T13D (prepared: stored AI conversations) | adds the task `knowledge.playbook` to T13C's list; T13D may call `retrieveKnowledge` later |
| TSCH | T10C (merged: calendar block), T10D (prepared: `interaction` meetings) | its own bound record type; the calendar block shows bookings unchanged |
| TOAU | T08A (merged: connectors), T05 (prepared: sign-in methods) | OAuth for connections only, never for signing people in; changes `docs/HOWTO.md` "Add a connector" |
| TINT | T08A (merged), T09E (prepared: outgoing webhooks), T08E (running: workflows) | sync rules are not workflows (one JSON rule, one journal); the source's signed webhooks are left to T09E |
| TEVL, TEVL2 | T13C (prepared: evaluation world and runner for `chat`) | a separate library; T13C's files and KPI untouched; results in T13C's file shape |
| TSET | T04 (merged: configuration layers), T06C (prepared: tenant limits) | module values only, not configuration objects or plan limits |
| TOBX | TOBS (merged: Sentry), T11D (prepared: health and alerts) | no second reporter; readiness is a fact source T11D may read |
| TWEM | T06A (prepared: live updates) | polling until live updates exist |
| all | T07A (merged: notifications) | each module defines its own notification kinds (TOAU `connections.oauth.failed`) |
| none | T19* (staff scripts) | no overlap: nothing here runs tenant code; TEVL's source `sandbox.ts` (a database sandbox) is not ported |

## Screens for later

For `autobuild/UI_DEFERRED.md` (each track's step adds its rows).

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TKNW | TKNWS10 | Knowledge page: facts by category, edit, archive, pin, reorder, add; each website fact with its quote | `knowledge.items.*` |
| TKNW | TKNWS10 | Website source: address, read now, status, pages, error | `knowledge.sources.*` |
| TKNW | TKNWS10 | Try a question against the knowledge base | `knowledge.search` |
| TKNW2 | TKNW2S06 | Staff: playbooks by segment, generate, compare, edit, publish | `staff.playbooks.*` |
| TKNW2 | TKNW2S07 | Tenant: its segment's playbook by section, replace or reset, choose segment | `knowledge.playbook.*` |
| TSCH | TSCHS10 | Scheduling settings and Calendly connection | `schedule.settings.*`, `connections.*` |
| TSCH | TSCHS10 | Book a meeting from free slots | `schedule.slots`, `schedule.book` |
| TSCH | TSCHS10 | Upcoming bookings with cancel | `schedule.bookings.upcoming`, `schedule.cancel` |
| TSCH2 | TSCH2S06 | Connect and choose a Google or Microsoft calendar | `schedule.calendars.*` |
| TSCH2 | TSCH2S06 | In the lead view: meetings the AI booked | `schedule.bookings.upcoming`, `schedule.cancel` |
| TOAU | TOAUS06 | "Connect with <vendor>", status, reconnect | `connections.oauth.start`, `.status` |
| TINT | TINTS10 | Integration rules with field mapping and a test push | `integrations.rules.*` |
| TINT | TINTS10 | Delivery log with retry | `integrations.events.list`, `.retry` |
| TSET | TSETS06 | Generic settings form per module, layer of each value, reset | `settings.module.*` |
| TSET | TSETS06 | Staff presets per plan | `staff.settingPresets.*` |
| TWEM | TWEMS04 | The widget on the customer's site, built on the client | TINB2's widget routes |
| reference | — | The source's `apps/web/src/components/**` (inbox, playbook, onboarding, knowledge, connections, settings) and pages, as material for the owner's mockups | — |

## The source's `apps/web`

Not a module (Next.js glue). Its server files are read by the tracks that own the subject; the
table is in `docs/design/part-37.md` section 9. Its sign-in, people, admin, portal and business
code is not ported (the platform has its own).

## What remains in TCH

After part 36 (`autobuild/designs/tinb.md`) and part 37: SMS (inbox, alerts; Twilio), Gmail and
Microsoft 365 mailboxes (they can be built on TOAU), voice notes, photo analysis, emergency
escalation by phone, automatic follow-ups, the source's lead-data import (left to T09F and the CSV
import). TCH stays last (priority 9).

## For the chain session (`autobuild/tracks.json`, not edited here)

- Add the twelve tracks of the table (part 37, the needs, steps and priorities shown).
- Add part 37 "Modules recycled from customer-support" to `docs/plan/BUILD_ORDER.md`.
- TCH: scope reduced to "What remains"; needs gain the twelve tracks.
- Shared files: `packages/server/src/inbox/binding.ts` and `inbox/records.ts` (TSCH, TINB3, TINB4), `packages/server/src/domain.ts` (TSCH: `tenantOrigin`), `packages/config/src/features.ts`, `packages/server/src/jobs/index.ts`,
  `packages/server/src/routes/index.ts`, `packages/server/src/connectors/types/index.ts` (TSCH,
  TSCH2, TINT, TINT2, TINB2), `system-importers.allow.json` and `docs/contracts/permissions.md`
  (TSCH, TINT, TINB), `tools/checks/no-crm-code.mjs` (TINT, TINT2), `templates/crm/objects/roles.json`
  (TSCH, TINB, TINB4, T10D), `tenant.connector_calls` source check (TINB2 `inbox`, TINT
  `integrations`; whichever merges second widens it again), `THIRD_PARTY.md`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`, layout and dependency checks (new packages `knowledge`, `scheduling`,
  `ai-evals`, `settings-registry`, `inbox-widget-client`).
- TINB4's lead merge (`inbox.leads.merge`) must repoint `tenant.schedule_holds.caller_key` (where `caller_kind` is `inbox_lead`) of the merged lead under the booking lock (`writeHold`'s settings row lock), or a merged lead could hold two future bookings.

## Conflicts and risks

- **Connector call source.** TINB2 (`3612`, `inbox`), TINT (`integrations`), TSCH (`3723`,
  `schedule`) and T09F (`datasource`, `import`, `script`) each re-create
  `connector_calls_source_check`. The migrator applies every file not yet applied in file order, so
  a file applied later silently drops a value an earlier one added. Every such migration therefore
  re-creates the check with the full union: `test`, `workflow`, `datasource`, `import`, `script`,
  `inbox`, `integrations`, `schedule` (TSCH plan review, 17 December 2026; `docs/DECISIONS.md`).
- **Shared inbox binding (TSCH).** TSCHS04a moves the generic part of
  `packages/server/src/inbox/binding.ts` and `inbox/records.ts` into
  `packages/server/src/binding/by-keys.ts`; both inbox files keep their exports and delegate.
  TINB3 and TINB4, which add keys to `INBOX_FIELD_KEYS`, keep the delegation when they merge.
- **No-CRM check exception.** Vendor API objects (`contacts`, `deals`, `companies`) are strings in
  TINT/TINT2's vendor files. The exception is narrow (vendor files only) and reviewed; the
  alternative (building the strings from parts to dodge the check) would weaken the check.
- **OAuth is sign-in-like.** TOAU's callback writes credentials from an open route; its review is
  independent and on Opus at high, Fable owed.
- **T13C not merged.** TKNW2's playbook generation needs web search through T13C; everything else
  in the modules uses `askModel` as it is on `main`.
- **Vendor details from memory.** Calendly, HubSpot, GoHighLevel, Housecall Pro, Jobber,
  ServiceTitan, Google and Microsoft API details come from the source (read by its builders in
  November 2026); each spec tells the builder to check the vendor's documentation when reachable
  and otherwise keep the stand-in with a `docs/HUMAN_TODO.md` line.
- **Accounts.** None of these vendors is in `docs/ACCOUNTS.md`; all run on fakes; live checks are
  owner work listed in `docs/HUMAN_TODO.md` by the documents steps.
