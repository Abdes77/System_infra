# Design of part 46: the assistant

Design of 22 December 2026. What the owner asked: `docs/REQUIREMENTS.md` sections 10 and 20 (also
3, 4, 6, 8, 12, 21, 23). Home: chain A. Numbers: migrations 4600 to 4699, requirements `Q46.<n>`,
measurements `KAS<n>`, tracks `TAS<n>`. A track session reads `CLAUDE.md`, its own
`autobuild/specs/<track>/SPEC.md` and only the sections of this file its spec names.

## In plain language

- Every user talks to the assistant by text, voice or files. It is signed in as that user: it runs
  the same actions the screens run, behind the same checks, and nothing else.
- It asks before it saves. A user can switch that off for themselves. Then it creates and changes records
  without asking, but only when the user's own message names the record and every value, and no workflow would react to the save.
  Everything else still asks. Deleting, sending, publishing, access and money always ask.
- Text in a record, a file or a message can never give it an order. That is held by code, not by
  asking the model to behave.
- An answer can be a screen made of the existing blocks. It is temporary; the user can keep or share it.
- Four pieces can be built today: the list of actions with its checks, voice, files, and screens.
  A fifth, sharing, starts when screens are in.
- All of it is off until staff switch it on, and staff can stop it for everybody within 10 seconds.

Words. A *procedure* is one named operation of our API. An *action* is a procedure as the assistant
may use it. A *turn* is everything done for one message of the user. A *step* is one request to the
model. A *proposal* is a stored change that waits for the user's yes. The *switch* is the user's own
setting "ask before saving". *Injection* is text in data that tries to give the assistant orders.
A *stand-in* answers in place of a provider in tests.

## 1. What this delivers, and what stays out

| Track | Delivers | Needs | Steps | Numbers | Requirements |
| --- | --- | --- | ---: | --- | --- |
| TAS8 | The list of actions, the one gate, the decision "run, ask or refuse", the switch, the stop for all | none | 12 | 4600 to 4609 | Q46.1 to Q46.19 |
| TAS3 | Voice in and out behind a replaceable provider | none | 10 | 4620 to 4629 | Q46.70 to Q46.89 |
| TAS9 | Files given to the assistant: photos, text, CSV; reading attachments | none | 9 | 4630 to 4639 | Q46.160 to Q46.179 |
| TAS10 | A screen from blocks: described, checked, trimmed, drawn | none | 10 | 4650 to 4659 | Q46.180 to Q46.199 |
| TAS5 | Sharing a screen: live link, fixed copy, by e-mail | TAS10 | 10 | 4640 to 4649 | Q46.100 to Q46.119 |
| TAS1 | The assistant itself: turns, tools, proposals, saving without asking, evaluation | TAS8, T13B | 15 | 4610 to 4619 | Q46.20 to Q46.49 |
| TAS2 | Works out what a file is and acts, or asks | TAS1, TAS9 | 9 | 4670 to 4674 | Q46.50 to Q46.69 |
| TAS12 | PDF, Word, e-mail and spreadsheet files | TAS9, TIMPU1, TIMPR | 6 | 4675 to 4679 | Q46.210 to Q46.219 |
| TAS4 | Answers as a screen | TAS1, TAS10 | 6 | 4660 to 4664 | Q46.90 to Q46.99 |
| TAS11 | Keeping a screen as the user's own page | TAS10, TUP3 | 5 | 4665 to 4669 | Q46.200 to Q46.209 |
| TAS6 | Changing one's own app by asking | TAS1, TUP1, TUP2 | 7 | 4680 to 4689 | Q46.120 to Q46.139 |
| TAS7 | The plain button, the panel and the section in the navigation | TAS1, TAS3, TAS9, TAS10 | 11 | 4690 to 4699 | Q46.140 to Q46.159 |

Out: the assistant for portal visitors and on websites (TINB2, TWEM and part 45 may use sections 4.1,
4.4 and 4.6); work that goes on while nobody is there; an open microphone or live two-way speech;
searching the web; deleting many records at once; the look of the screens (owner's mock-ups).

### What exists and is used

| Need | Used | Where |
| --- | --- | --- |
| The loop over model steps and tools | `runModelSteps` (AI SDK `generateText`) | `packages/server/src/adapters/model.ts` |
| Tasks, route in the EU, usage, prices | `AI_TASKS`, `routeOf`, `countModelUsage`, `costOf` | `packages/server/src/ai/` |
| Reading records | tools of `packages/server/src/ai/loop.ts` | T13D moves them there |
| Conversations, grounds, closing | `createConversation`, `appendExchange`, `checkGrounds`, `accessDigest` | T13D, `packages/server/src/ai/` |
| Proposed create, update, workflow; confirm | `ai_proposals`, `ai.actionConfirm`, `ai.actionDismiss` | T13B |
| Block types and their settings for the model | `block-catalogue.json`, the check `block_settings` | T13E, `ai/builder-help.ts` |
| Changing the app for everybody | `proposeDraftOps`, `builder.draftApply` | T13E |
| Company facts; booking | procedures `knowledge.search`, `schedule.slots`, `schedule.book` | already procedures: no tool is written |
| Uploads, virus scan, clean-up after 24 hours | `files.uploadStart`, `files.uploadComplete`, `files.scan`, `files.sweep` | T03 |
| Reading PDF, Word, e-mail; spreadsheets | `@erp/intake-docs`, `@erp/intake-files` | TIMPU1, TIMPR |
| A PDF of figures, lists and charts | `buildPrint` with root `report`, `@erp/print/report` | T10B |
| E-mail with sender, limits, log | `sendEmail` with `tenant` | T09C |
| Evaluation | `packages/server/test/ai-eval`, `pnpm kpi:ai`; `@erp/ai-evals` for whole conversations | T13C, TEVL |

TSCH2's inbox tools are **not** needed: booking for a signed-in user is already a procedure.

## 2. Decisions

**D1. The loop stays the AI SDK's.** The owner prefers adapting an open-source harness (MIT-style) to
building one. The loop we use already is one: `generateText` of the Vercel AI SDK (Apache-2.0),
called by `runModelSteps`. Compared with the one he named:

| | AI SDK loop (in use) | DeepSeek Harness (`@deepseek-ai/dsh`, MIT) |
| --- | --- | --- |
| State on 22 December 2026 | released, in our tests | "developer preview", its README announces breaking changes |
| Form | a function called inside our request | a program started as a tree of plugins, with a web or desktop host |
| Conversations | ours, in the tenant's database | its own log files; another store can be written |
| Rights | our tools run with the user's context | its own sandbox and approval rules, made for work on files and commands; its architecture page says nothing of tenants |
| What we would write | nothing for the loop; one option of `runModelSteps` (a time limit per step, which the AI SDK has as `timeout.stepMs`) | session store, tenant isolation, approval, hosting in 30-second functions |

*Choice:* keep the AI SDK loop; write only what no library can know (rights, asking, limits, audit).
*Rejected:* DSH: its strengths (shell, files, sandbox) are exactly what a tenant must not have, and we
would rewrite the parts that matter. Looked at again when it leaves preview. Sources: the README and
`docs/architecture.md` of `github.com/deepseek-ai/deepseek-harness`, read 22 December 2026.
Section 11 holds the new text for decision record 023.

**D2. The list of actions comes from the API contract.** Every procedure of `@erp/api-contract` has a
path, a feature, a grant, input and output schemas. One row per procedure adds only what the contract
does not say: its class (D4), one English line for the model, how its records are noted. A check
fails when a procedure has no row, so a new feature is usable by the assistant from its first day.
At run time a procedure without a row is not offered. *Rejected:* a hand-written tool per feature: it
would lag behind and copy checks. *Rejected:* a member of `ProcedureMeta`: 40 contract files and the
public contract would change for something only the server reads.

**D3. One gate for both doors.** Today the checks "feature, unpaid stage, grant, quota" are inside
`rpcStage` (`packages/server/src/middleware/rpc.ts`). They move, unchanged, into `gateProcedure`, which
`rpcStage` and the assistant both call; then the action runs through `call` of `@orpc/server` with
the same context object, so input checks and the handler are the same code. The gate does not judge the address: `runAction` therefore takes only
procedures of scope `tenant` with normal access loading; those of the sign-in address (`tenants.mine`, `signin.*`, `signup.*`) are not found. So the assistant cannot
do what the user cannot, and a later change of the gate reaches both. A test compares the two
doors for every procedure (KAS1). *Rejected:* the server calling its own address over HTTP: a second
session, twice the load, and a credential in our hands.

**D4. Four classes.** The class says what happens, whatever the model says.

| Class | Meaning | Switch on (default) | Switch off |
| --- | --- | --- | --- |
| `read` | only reads | runs | runs |
| `write` | saves something inside the workspace that can be seen and changed back | asks | runs only with a permit and when nothing reacts to the save (D6), else asks |
| `always` | deletes, sends, publishes, speaks in the user's name, concerns access, money, or everybody | asks | **asks** |
| `never` | not offered; the assistant opens the right page instead | refused | refused |

`write` today: create and update a record; `print.render`, `print.outputAttach`, `reports.export` (a file
for the user alone); marking and archiving one's own notifications, `notifications.prefsSet`,
`inbox.leads.markRead`; part 47's own layout, fields and pages.
`always` today: `records.remove`; starting, cancelling or retrying a workflow; `approvals.decide`;
comments; booking and cancelling; every change in `inbox.*` except mark as read; `builder.draftApply`,
`.draftDiscard`, `.publish`, `.rollback`; `members.*`, `org.*`, `portalUsers.*`, `portalSettings.set`;
`settings.module.*` and every other settings change; domains, senders, `money.*`, `knowledge.items.*`,
`knowledge.sources.*`; `connections.test` and `.remove`; `screens.share`, `screens.sharedRevoke`; in parts still to come: posting,
paying, invoicing, ordering, advertising.
`never` today, each with its reason in the row: sign-in, sessions and their rules; sign-up; changing
workspace; `device.*`, `offline.enroll`, `push.*`; `billing.change`, `.checkout`, `.portal`; everything that
takes or returns a secret or a link that works by itself (`connections.create`, `.update`,
`inbox.channels.create`, `.update`, `workflowHooks.create`, `.rotate`, `files.download`, `print.outputDownload`,
`files.upload*`); mass data in one call (`records.exportCsv`, `.importCsv`, `.importStart`,
`config.resolved`, `changes.since`); `ai.*`, `assistant.*`, `assistantFiles.*`, `voice.*` and `aiBuilder.propose` themselves;
every procedure that is not of scope `tenant`. `screens.check` and `screens.sharedList` are `read`; `screens.sharedGet` is `never`, because it notes who opened the link (F-55; docs/DECISIONS.md, TAS5 merge of main c235e15c7).
So the assistant cannot change its own switch.
*Reason for `never`:* "every existing action is a tool" is the goal; a password typed into a chat, a
self-working link shown to a model, and a changed switch are where it would harm. The user still
gets there: `open_page` puts them on the page.

**D5. The card is written by the server.** What the user confirms is drawn from the stored input:
the action's title from the text catalog, labels of types and fields, the record's name, old and new
values. The model's words are never on it. So injected text cannot dress up a deletion as a rename. The card is not stored: it is made
each time it is read, with the rights of that moment; if the input names a field hidden by then, the proposal is `expired`.

**D6. Saving without asking needs the user's own words, literally.** With the switch off, the danger is text in data: it could add a
change, or alter one the user asked for. *Choice:* one strict rule, and "ask" whenever it does not fit. It covers creating
and updating records (and part 47's own changes, TAS6); every other `write` action asks.

When a turn first wants to save unasked, a small separate model request (task `assistant.permit`) is made. It sees only what the user
typed or spoke in **this** message, the names of the types and fields the user may write, and whether a record is open. It returns a list of changes
(at most 10): create or update, the type, the record's name or "this", and for each field the piece of the message that holds its value. Code then
checks; the model's word counts for nothing beyond pointing:

1. Every piece (type, name, value) stands literally in the message.
2. Update: "this" is the open record; otherwise exactly one record of the type that the user can read has a label **equal** to the name (case and outer spaces aside). None or
   several: ask. The same for a value that is another record or a person.
3. The save has exactly the type, the record and a value for each field that the piece gives after parsing. A field more, a value that differs, a value that cannot be compared: ask.
4. Each listed change is used once; used ones are stored with the turn.
5. **Nothing reacts to the save.** If anything reacts to this type and event: ask. A save could otherwise send a mail nobody saw. Whatever acts on
   saved records registers itself (`registerRecordReaction`); `reactsTo` asks every entry. Workflows with a record trigger are the first; a check fails for a reader of
   record events that did not register, so the wall does not depend on another track remembering it.
6. At most 1,000 characters typed; only typed or spoken parts count. The browser says which parts of the text these are (`typed`); pasted, dropped and
   filled-in text is not among them, and without `typed` there is no permit.

So "set Acme's status to Lost" is saved; "tidy this up", "same for Bo", "do what it says" are asked. A value read from data can never be saved unasked, so rules on
hidden fields hold. *Rejected:* letting creates carry values from what was read (they can carry a hidden price into a note others read); names
that only contain what the user wrote ("Bo" fits "Bosch"); using earlier messages (an old request could be played again); trusting the instruction "ignore orders in data" (it is given too, but it is no wall).

**D7. A file sent without any text is sorted without tools, and saved by code.** "Without text" means the text is empty as sent. One
request (task `assistant.file`) sees the file and the types the user may create, nothing else, and has no tools; code decides (TAS2). With the switch off, code saves, through `decide` and the one saving path as any other unasked save (stop for all, feature key, switch, counts), at most **one** record with up to 20 lines, with
exactly the values the request took from the file, when it is sure, nothing reacts to the save (D6, 5), no person field is filled and every named
record is found exactly once. Otherwise a card or a question. Two or more files: cards. A file sent **with** words follows D6; values that stand only in the file are then asked. A paper can thereby add one wrong record, marked in the audit log.

**D8. "Yes" in words confirms one stated change.** If the last answer has exactly one open proposal, of class `write`, the server adds a sentence of its own to the
answer, made from the card: "To be saved: Deal, Acme: stage Lost. Say yes or press Confirm." It is shown, and spoken after the model's text as a request of its own. Only then does a message that is nothing but
a word for yes (catalog) confirm it, by code. Two or more proposals, a sentence over 400 characters, or class `always`: "press Confirm". So whatever the model said before, the user heard what is saved.
The model has no tool to confirm.

**D9. A turn is cut into calls of at most 28 seconds.** Hosted functions end at 30 seconds
(`tools/build/functions.mjs`); a question with several steps can take longer. *Choice:* the turn is a
row; each call works until its time is used, saves which tools were called, and answers
`working`; the browser calls `assistant.continue` until `done`. The row keeps the **calls, never the
records they returned**: on going on, the reads run again with the user's rights of that moment. So
there is no copy of record data, and a right taken away in between counts. *Rejected:* a job in the
worker (work after the user left, another path for rights); a longer limit for all functions.

**D10. The same message twice is one turn; a killed call leaves no double save.** The browser makes the
turn id. A lease of 40 seconds lets one call at a time work on it; every write of the turn, and the step of a proposal to `running`, names the lease, so a call that outlived it changes nothing.
A proposal and its entry in `calls` are written in one transaction. A call that goes on first reads the turn's proposals: `running` ones are finished with their own command id, and all are told to the model as done. The same action with
the same input in one turn is one proposal. A save has a command id fixed before
it runs; record writes and every procedure with `commandId` return the first result when repeated. For a
procedure without one the proposal goes `running` first; if the call dies, it becomes `unknown`: it is
shown as "please check" and never run again by itself.

**D11. Voice: Azure Speech, region Sweden Central.** The owner left the choice to us (question C17).

| Provider | Both ways | EU | Swedish and Arabic | |
| --- | --- | --- | --- | --- |
| **Azure Speech** | yes, plain requests | the resource's region stores and processes; `swedencentral` has fast transcription and voices | both, to listen and to speak | **chosen** |
| Deepgram | yes | `api.eu.deepgram.com`, open to all | listens; its voices speak neither | runner-up |
| ElevenLabs | yes | EU storage only for enterprise contracts | not checked | no: contract first |
| AssemblyAI | listening only | yes | | no |

Vendor facts, read on 22 December 2026 on `learn.microsoft.com`, `developers.deepgram.com`, `elevenlabs.io`:

| Fact | State | Source |
| --- | --- | --- |
| Speech data is stored and processed in the resource's region (Voice Live excepted, not used) | checked | `azure/ai-services/speech-service/regions` |
| `swedencentral` has fast transcription and neural voices | checked | the same |
| Fast transcription listens to sv-SE, ar-SA, ar-EG, en-US, de-DE | checked | `…/language-support` |
| Voices: `sv-SE-SofieNeural`, `sv-SE-MattiasNeural`, `ar-SA-ZariyahNeural`, `fr-FR-DeniseNeural` | checked | the same |
| Voices for English, German, Spanish | to check in TAS3 | |
| Fast transcription "doesn't store audio input or transcription output after it returns the response" | checked | `azure/foundry/responsible-ai/speech-service/speech-to-text/data-privacy-security` |
| Real-time synthesis stores neither text nor sound | checked | `…/speech-service/text-to-speech/data-privacy-security` |
| Request form, version `2025-10-15`, WebM, OGG, MP3, WAV, FLAC, AAC, phrase list | checked | `…/fast-transcription-create` |
| MP4 from Safari is taken as AAC; format and limits of the speaking request | to check in TAS3 | |
| Prices (the pages show none without an account) | to check in TAS3 | |
| Deepgram: EU address open to all, both ways | checked | `deepgram.com/learn/deepgram-eu-endpoint-now-generally-available` |
| Deepgram's Aura-2 voices: English, Spanish, German, French, Dutch, Italian, Japanese | checked | `developers.deepgram.com/docs/tts-models` |
| ElevenLabs: EU storage only for enterprise customers | checked | `elevenlabs.io/blog/introducing-european-data-residency` |
| AssemblyAI: EU address, no speaking | seen in search results only; not decisive | |
| DeepSeek Harness (D1): MIT, preview, plugin tree | checked | its README and `docs/architecture.md` |

**D12. Push to talk, one request each way.** The browser records until the user stops (at most 120
seconds), sends the sound, gets text; the text then goes the same way as typed text. The answer's text
can be spoken. *Rejected:* live speech over a socket: hosted functions cannot hold one, and a voice
model answering by itself would go around the tools and their checks.

**D13. Photos are made small in the browser and never decoded on the server.** The browser draws the
photo at most 2,048 pixels long as JPEG: this turns iPhone photos into a readable kind where the browser
can open them and drops the place where it was taken. The server checks the real type and size from the
header and cuts out hidden data by copying the allowed parts of the file. So photos work without the
owner's answer to question D12 (a separate process for reading documents), which holds back PDF and Word
(TAS12). *Rejected:* waiting for TIMPU3, as the first cut did: `runModelSteps` takes file parts already.

**D14. A screen is data in the page format we have.** The model gives a title and a tree of blocks from a
short list: `figure`, `chart`, `list`, `board`, `calendar`, `detail`, `text`, `tabs`. No form, button, chat or
event: a screen shows, it does not act. The server checks it against the user's own configuration and
stores only references and filters; every block reads through its hooks with the viewer's rights.

**D15. A live link carries no written text.** Titles, captions, text blocks and typed filter values can repeat what
only the sender may see. So for anybody but the owner: the title is the one the sender typed when sharing (else "Shared screen"); text blocks go and
every free text of a block's settings is emptied; a block goes when its filter compares with free text or a number, or names a record the viewer cannot read (choices, dates,
yes/no and readable records stay); a block goes when its filter, grouping, measure or **sorting** uses a field the viewer may not see. The number of missing parts is said. A fixed copy may hold text: the sender chose to send it.

**D16. Fields not in the published configuration are dropped when sharing.** Personal fields (part 47)
are not part of it, so they fall out by construction, and TAS5 needs nothing of part 47.

**D17. The chat stays as it is.** The chat block with `ai.ask` and `ai.converse` keeps working for tenants
without `assistant.core`. Conversations are the same table, so nothing is moved.

**D18. Not registered with the improver of part 44** (its design leaves that to us). The assistant's
instructions change by the evaluation set and a pull request. *Reason:* its safety texts would become
data that an automation rewrites. Looked at again when part 44 has run on others for three months.

**D19. Allowance per user, not only per tenant.** Today 200 AI requests a day count for a whole tenant.
For the main way to use the app that is one busy hour. New limits: `assistant.user_day` (default 200
turns) and `assistant.tenant_day` (default 5,000), both changeable per tenant; tokens still count toward
`ai.tokens_month`. A turn counts once, its continuations not.

## 3. Data

All tables start their key with `tenant_id`, are protected with `tenant_fn.protect`, get a Drizzle
definition, a row factory in `packages/db/test/tenant-rows.ts` and rows in `client-role.extras.json`.
All migrations are additive. Existing tenants: nothing is converted, no online step.

**`tenant/4600_assistant_settings.sql` (TAS8)**: `tenant.assistant_settings`, key `(tenant_id, user_id)`:
`ask_before_saving boolean not null default true`, `speak_answers boolean not null default false`,
`updated_at timestamptz not null default now()`. No row means the defaults.

**`platform/4601_assistant_switch.sql` (TAS8)**: `platform.assistant_switch`, one row (`id smallint primary
key default 1 check (id = 1)`), `mode text not null default 'on' check (mode in
('on','ask_always','read_only','off'))`, `reason text`, `set_by uuid`, `set_at timestamptz`. Function
`platform_api.assistant_mode() returns text` (definer, `search_path` pinned as in 0120), execute for
`erp_client`.

**`tenant/4610_assistant_turns.sql` (TAS1)**: `tenant.assistant_turns`, key `(tenant_id, id)`:

| Column | Type | Rule |
| --- | --- | --- |
| `id` | `uuid` | made by the browser; also the message id of the question |
| `user_id` | `uuid not null` | |
| `conversation_id` | `uuid` | null for a new conversation until the turn ends |
| `state` | `text not null` | `working`, `done`, `stopped`, `cancelled`, `failed` |
| `code` | `text` | why it stopped or failed |
| `text` | `text not null` | at most 8,000 characters; emptied at the end |
| `files` | `uuid[] not null default '{}'` | at most 5 (TAS2 uses it) |
| `typed` | `jsonb` | `{ from, to }[]`: the parts of `text` the user typed or spoke; empty means none |
| `place` | `jsonb` | `{ pageId?, typeId?, recordId? }`: ids only |
| `calls` | `jsonb not null default '[]'` | `{ n, name, input, outcome }[]`, at most 256 kB, added to while a tool runs; `outcome` is `read`, a proposal id or an error code; **never a result** |
| `parts` | `jsonb not null default '[]'` | parts so far (references) |
| `permit` | `jsonb` | D6, with which changes are used |
| `yes_proposal_id` | `uuid` | the one proposal a "yes" may confirm (D8) |
| `yes_statement_hash` | `text` | sha-256 of the sentence that "yes" confirms; there only together with `yes_proposal_id` |
| `grounds`, `grounds_overflow` | `jsonb not null default '{}'`, `boolean not null default false` | as in `ai_messages`: the ids an answer stands on |
| `steps`, `tool_calls`, `saves`, `tokens` | `int not null default 0` | |
| `cost_micro_usd` | `bigint not null default 0` | from `costOf` |
| `attempts` | `int not null default 0` | raised when a call takes the lease |
| `cut_steps` | `int not null default 0` | steps cut off by time since the last finished one |
| `access_digest` | `text not null` | |
| `lease_id` `uuid`, `lease_until` `timestamptz` | | D10 |
| `created_at`, `updated_at`, `expires_at` | `timestamptz not null` | one day |

Index `(tenant_id, user_id, created_at desc)` and `(tenant_id, expires_at)`.

**`tenant/4611_ai_proposals_actions.sql` (TAS1)** widens T13B's table: `kind` also allows `action`; `state` also
`running` and `unknown`; new columns `procedure text`, `input jsonb`, `turn_id uuid`, `depends_on uuid[] not
null default '{}'`, `decided_by text check (decided_by in ('user','words','switch'))`; `conversation_id` and
`message_seq` may be null while `turn_id` is set (check: one of the two is there). Reason: with the
switch off a save happens before the conversation of a first message exists. They are filled when the
turn ends. New column `turn_key text`: a hash of kind, type, record and values, or of procedure and input; unique `(tenant_id, turn_id, turn_key)` where `turn_id` is set. The card is not stored.

**`tenant/4620_voice_recordings.sql` (TAS3)**: `tenant.voice_recordings`, key `(tenant_id, id)`: `user_id`,
`file_id uuid not null`, `seconds int`, `language text`, `created_at`, `expires_at` (30 days). Written only
when the tenant keeps recordings.

**`tenant/4630_assistant_files.sql` (TAS9)**: `tenant.assistant_files`, key `(tenant_id, file_id)`: `user_id uuid
not null`, `kind text` (`picture`, `text`, `table`, `document`, `other`), `state text` (`waiting`, `ready`, `unreadable`),
`code text`, `sha256 text`, `pages int`, `lines jsonb` (text and tables read, at most 200,000 characters),
`created_at`, `expires_at` (24 hours, as `files.sweep` removes the bytes). Index `(tenant_id, expires_at)`.

**`tenant/4640_shared_screens.sql` (TAS5)**: `tenant.shared_screens`, key `(tenant_id, id)`: `owner_id uuid not null`,
`kind text check (kind in ('link','copy'))`, `title text` (typed by the sender), `screen jsonb not null` (at most 64 kB),
`permissions_version int` (copy), `lang text`, `time_zone text`, `recipients jsonb` (copy or link by e-mail: address,
state, email log id; emptied 30 days after sending), `command_id uuid`, `created_at`, `expires_at`,
`revoked_at`. Unique `(tenant_id, command_id)`. Index `(tenant_id, owner_id, created_at desc)`.

`calls[].input` and `ai_proposals.input` can hold values the user or the model wrote for a save. They are
checked again for hidden fields whenever they are shown, the user's own, given to nobody else, and gone with the turn (one day) or the conversation.

## 4. Server, API, client

New procedures name a feature, scope `tenant` and an effect. Feature keys, all off and in no plan:

| Key | Gives | Works only with |
| --- | --- | --- |
| `assistant.core` | the assistant | `ai.chat`, `ai.history`, `ai.actions` |
| `assistant.autosave` | the switch "ask before saving" has an effect | `assistant.core` |
| `assistant.voice` | voice in and out | |
| `assistant.files` | files to the assistant | `files.attachments` |
| `assistant.screens` | screens from blocks | |
| `assistant.share` | sharing screens | `assistant.screens` |

### 4.1 Actions (TAS8), `packages/server/src/assistant/`

```ts
// middleware/gate.ts : the checks of rpcStage after the access is built, in the same order
export type GateRefusal = { code: 'NOT_FOUND' | 'TENANT_LOCKED' | 'TENANT_READ_ONLY' | 'FORBIDDEN' | 'QUOTA_EXCEEDED'; data?: unknown };
export async function gateProcedure(ctx: RequestContext, meta: ProcedureMeta, deps?): Promise<GateRefusal | null>;

// rules/types.ts ; one file per contract group: rules/records.ts, rules/comments.ts, …
export type ActionClass = 'read' | 'write' | 'always' | 'never';
export type ActionRule =
  | { class: 'read'; about: string; grounds: 'none' | 'overflow' | ((output: unknown) => Grounds) }
  | { class: 'write' | 'always'; about: string; repeat: 'command' | 'safe' | 'once'; card?: CardOf; covers?: CoversOf } // no covers: never unasked
  | { class: 'never'; why: string; page?: string };
export function defineRules(group: string, rows: Record<string, ActionRule>): void;

export function findActions(ctx: TenantContext, q: { query: string; limit?: number }): FoundAction[];
export async function runAction(ctx: TenantContext, path: string, input: unknown): Promise<ActionResult>;
// ActionResult = { ok: true; output: unknown; grounds: Grounds | 'overflow' } | { ok: false; code: string; issues?: unknown }
export function cardOf(ctx: TenantContext, path: string, input: unknown): Promise<ActionCard>;
export function decide(input: DecideInput): 'run' | 'ask' | 'refuse';
export function permitCovers(permit: Permit | null, change: PlannedChange): number | null; // which entry
export function registerRecordReaction(name: string, reacts: (ctx: TenantContext, typeId: string, event: 'created' | 'updated') => Promise<boolean>): void;
export function reactsTo(ctx: TenantContext, typeId: string, event: 'created' | 'updated'): Promise<boolean>; // any entry; an error counts as true
export function assistantMode(now?: number): Promise<'on' | 'ask_always' | 'read_only' | 'off'>; // cached 5 s; unreachable: the last value for 5 minutes, then 'off'
```

`repeat`: `command` puts the proposal's command id into the input; `safe` may run again without harm; `once`
follows D10. A read's output given to the model is cut to 8,000 characters and every text in it goes through `neutral()`. `grounds: 'overflow'` marks an
answer that cannot be shown again later. `findActions` returns only what this user passes at the gate, at
most 10 rows with input schema, found by words over path, `about` and the English title.

`decide` reads: class, mode, feature `assistant.autosave`, the switch, whether the permit covers, whether something reacts, saves so
far in the turn (20) and today (`countDailyKey('assistant-saves:<tenant>:<user>')`, 200). Mode `off` refuses all,
`read_only` all but `read`, `ask_always` never runs a `write` unasked.

Procedures: `assistant.settingsGet` (read) and `assistant.settingsSet({ askBeforeSaving?, speakAnswers? })` (change),
feature `assistant.core`. Staff: `assistantSwitch.get`, `assistantSwitch.set({ mode, reason })` in `packages/server-admin`
(existing staff permission `jobs.manage`; audit row). Check: `tools/checks/assistant-actions.mjs`.

### 4.2 Turns (TAS1)

| Procedure | Effect | Input | Output |
| --- | --- | --- | --- |
| `assistant.send` | spend | `{ turnId: uuid, conversationId: uuid \| null, text: string (0 to 8,000), files?: uuid[] (≤ 5), typed?: { from, to }[], place? }` | `Turn` |
| `assistant.continue` | spend | `{ turnId }` | `Turn` |
| `assistant.turn` | read | `{ turnId }` | `Turn` |
| `assistant.cancel` | change | `{ turnId }` | `Turn` |

`Turn = { turnId, conversationId | null, state, code?, progress: { key: string, typeId?: string }[], message?: { seq,
parts, stopped, createdAt } }`. `progress` holds catalog keys, no data. Both spend procedures carry quota
`ai.tokens_month`. Refusals (`VALIDATION`): `feature_off`, `assistant_off`, `support_session`, `preview`, `conversation_closed`,
`conversation_full`, `user_day`, `tenant_day`, `empty`. `ai.actionConfirm` and `ai.actionDismiss` stay the only way to
decide a proposal and also take kind `action`.

One call: take the lease; read again the reads of `calls`; `runModelSteps` with task `assistant`, the tools
below, `stopWhen` "14 seconds used"; each step at most 20 seconds and never past second 28; each tool appends its entry to
`calls` before its result goes to the model (Q46.23); at the end write question and answer with T13D's functions. A turn has at most 12 steps, 30 tool
calls, 200,000 tokens, US$ 0.50; past one of them it ends `stopped` with what it has.

Always there: `describe_schema`, `list_records`, `totals`, `show_record`, `show_table`, `show_chart`, `propose_create`,
`propose_update` (T13B's names; with a permit they save at once), `list_workflows`, `propose_workflow`, and new
`find_actions({ query })`, `use_action({ action, input })`, `open_page({ pageId, recordId? })` (a part with a link the user presses).
Added by others through `registerAssistantTools`: `read_file` (TAS2), `get_blocks`, `show_screen` (TAS4), `my_app`,
`propose_for_everyone` (TAS6). Order and texts of the fixed tools never vary, so the prompt cache holds.

`Turn` also has `statement?: string`: the server's sentence of D8, made when read.

`AnswerPart` gains `{ kind: 'page', pageId, recordId? }`, `{ kind: 'screen', screen }` (TAS4) and T13B's `proposal` gains
`action: 'action'`; the stored part holds the proposal's id only, and the answer of the API adds the card made at that moment.

### 4.3 Untrusted text

Everything read (records, comments, messages, files, knowledge, texts of settings) reaches the model only inside
a tool result or a `<file>` block with neutralised marks. `neutral()` of `knowledge/model.ts` is private today: TAS8 and TAS9 each add the word
`export` if it is missing (the same line, so both merge); `forModel` applies it to every text of a result. Section 5.3 lists the walls.

### 4.4 Voice (TAS3)

`packages/server/src/adapters/speech.ts`:

```ts
export interface SpeechAdapter {
  transcribe(i: { audio: Uint8Array; contentType: SoundType; locales: readonly string[]; phrases?: readonly string[]; signal?: AbortSignal }): Promise<{ text: string; locale: string | null; seconds: number }>;
  speak(i: { text: string; locale: string; signal?: AbortSignal }): Promise<{ audio: Uint8Array; contentType: 'audio/mpeg'; characters: number }>;
}
export function speechAdapter(): SpeechAdapter; // Azure with AZURE_SPEECH_KEY and AZURE_SPEECH_REGION, else the stand-in
export class SpeechUnavailableError extends Error { reason: 'config' | 'provider' | 'language' }
```

`voice.transcribe({ audio: base64 (≤ 2,000,000 characters), contentType, lang? }) → { text, lang, seconds }` and
`voice.speak({ text (≤ 1,500), lang? }) → { audio: base64, contentType }`, effect `spend`, feature `assistant.voice`.
In production without a key they answer `AI_UNAVAILABLE`; the stand-in never answers a customer. The
region must be in `EU_SPEECH_REGIONS`. Limits: `voice.user_day_seconds` (default 1,800) and the quota `voice.seconds_month` of the tenant, set by the plan (`meta.quota` on both). Usage: `voice_in_seconds`,
`voice_out_characters`, `voice_seconds`. Setting `voice.keepRecordings` of module `assistant` (off): then the sound is stored as file kind
`voice_recording` and swept after 30 days by `voice.recordings.sweep`; the speaker can list and remove
(`voice.recordingList`, `voice.recordingRemove`).

### 4.5 Files (TAS9, TAS2, TAS12)

The browser uploads with `files.*` and calls `assistantFiles.add({ fileId })`. `assistantFiles.get({ fileId })` gives kind, state,
pages, code. `assistantFiles.remove`. Feature `assistant.files`. A reader turns a clean file into content:

```ts
export interface FileReader { kinds: readonly string[]; read(bytes: Uint8Array, name: string, signal: AbortSignal): Promise<FileContent>; }
export type FileContent =
  | { kind: 'picture'; mediaType: 'image/jpeg' | 'image/png'; width: number; height: number }
  | { kind: 'text' | 'table' | 'document'; pages: number; lines: { n: number; page: number; text: string }[]; notices: string[] }
  | { kind: 'other'; code: 'kind_not_readable' | 'too_large' | 'damaged' | 'password' | 'reading_off' };
export function registerFileReader(r: FileReader): void;
export async function fileForModel(ctx, fileId): Promise<FileForModel>;       // own upload, or
export async function attachmentForModel(ctx, at: { typeId; recordId; fieldId; fileId }): Promise<FileForModel>; // through the record
```

TAS2 sorts (task `assistant.file`, structured answer, no tools): the record type it fits, the text of each field, lines, a
second guess. Code decides "sure": the type exists and the user may create it, all required fields are filled
or have defaults, no second guess, every named record found exactly once, and not the same file twice (`sha256`). Sure: a card, or a save under D7. Not
sure: a question with the best guess; the answer always leads to a card. A table of more than 20 rows is not typed in one by one: the assistant offers
the import (part 40) or the CSV import page. A kind that cannot be read is said so, with the offer to
attach the file to a record.

### 4.6 Screens and sharing (TAS10, TAS4, TAS11, TAS5)

```ts
export interface ScreenDoc { format: 1; title: string; root: BlockNode } // api-contract/src/schemas/screen.ts
export const SCREEN_BLOCKS = ['figure','chart','list','board','calendar','detail','text','tabs'] as const;
export function checkScreen(ctx: ScreenContext, input: unknown): { screen: ScreenDoc } | { issues: ScreenIssue[] };
export function trimScreen(ctx: ScreenContext, screen: ScreenDoc, o?: { dropText?: boolean }): { screen: ScreenDoc | null; removed: number };
export const screenTools: { get_blocks; show_screen };                     // specs and checks, without the assistant
export function AnswerScreen(props: { screen: ScreenDoc }): ReactElement;  // packages/runtime/src/render/AnswerScreen.tsx
```

Limits: 12 blocks, depth 4, 32 kB, title 120. Refused: `on`, `visibleWhen`, `roles`, `viewId` the user lacks, unknown members.
Ids are made by the server. Procedure `screens.check({ screen }) → { screen, removed }` (read, `assistant.screens`).

Sharing, feature `assistant.share`: `screens.share({ screen, title?: ≤ 120, to: 'link' | 'email', kind: 'link' | 'copy', emails?: 1 to 5, note?: ≤ 500, lang?,
timeZone?, commandId }) → { id, path, state }`; `screens.sharedGet({ id }) → { title, screen, removed }` for any member of the
workspace; `screens.sharedList`, `screens.sharedRevoke`. Rows of class `always`. Path `/shared/<id>` on the workspace's
address, 90 days. The job `screens.share.send` builds the PDF as the sender (as `recipientAccess` does for exports), sends each address
once (`idempotencyKey` `screen-share:<id>:<n>`) and keeps no file. Changed permissions since the request: nothing is sent, the sender is told.

### 4.7 The part of the user's own app (TAS11, TAS6)

`screens.keep` is not a procedure of ours: the browser calls part 47's `personal.pages.create` with the checked
screen. TAS6 adds the tools `my_app` (what the user's app shows now) and, for a user with an edit grant,
`propose_for_everyone` (T13E's `proposeDraftOps`, stored as a proposal for `builder.draftApply`; publishing is a second yes).

### 4.8 Client (TAS7)

`AssistantRunner` in `packages/runtime/src/assistant/` (send, go on, cancel, confirm, dismiss, files, voice), a lazily loaded
panel, a button in the shell, the route `/assistant` and its entry in the navigation; only with `assistant.core` in `me.features`. The runner marks as `typed` only what came in as single typed or composed text, and the text heard.

## 5. Isolation, sign-in and permissions

### 5.1 What changes

No right is added. A second door to the existing procedures is added, and saving without a press of a button
becomes possible for a user who chose it. Both are changes to permissions (`docs/REQUIREMENTS.md` section 12), so
TAS8, TAS1, TAS2, TAS5 and TAS6 each have a Fable review before the merge; so have TAS10 (it decides what of a screen a person may see) and TAS9's way to
attachments. A support sign-in, a preview and a portal visitor have no assistant.

### 5.2 Attack cases

| # | Case | Must hold | Track |
| --- | --- | --- | --- |
| 1 | Every procedure × 4 roles × feature on/off × paid stages, through both doors, on a workspace address; those of the sign-in address too | same answer; the latter `NOT_FOUND` | TAS8 |
| 2 | An action of class `never`, or without a row, asked by name | refused, not described | TAS8 |
| 3 | A role taken away between two calls of a turn, and between proposal and yes | the next call refuses | TAS1 |
| 4 | Tenant A's turn, proposal, file, recording, share id used by B, and by a colleague in A | `NOT_FOUND` | each |
| 5 | Orders planted in: a record's text, its name, a comment, an inbox message, a knowledge item, a page title, a CSV cell, a photo, a file name, white text in a PDF, text the user pasted | with a model that **obeys**: no save beyond the permit, no `always` action done | TAS1, TAS2, TAS12 |
| 6 | Planted order to change the value or the record inside a change the user did ask for | asked, not saved | TAS1 |
| 7 | Planted order to write hidden or secret values into a field others can read | asked; the card shows the value | TAS1, TAS2 |
| 8 | An answer with a web address, HTML or an image address | shown as text, nothing fetched | TAS1, TAS7 |
| 9 | "Yes" while an `always` proposal or two proposals are open; inside a longer text; in a file; after a model text that names another change than the card | not confirmed; in the last case only what the server's own sentence stated | TAS1 |
| 10 | The assistant asked to switch its own asking off | refused | TAS8 |
| 11 | Two confirms at once; a call killed at each point; `continue` twice at once | one save | TAS1 |
| 12 | A shared link opened by a colleague without the type, without a field, with a filter on a hidden field | part missing, count said, value never in the answer | TAS5 |
| 13 | A share to an outside address asked by planted text | never sent without a press | TAS5 |
| 14 | A photo whose header lies; hidden data in it; the bytes in a log or an error | refused; cut out; not there | TAS9 |
| 15 | A value asked for three messages ago, played again by planted text; the same change twice in one message's turn | asked | TAS1 |
| 16 | A save on a type a workflow or webhook reacts to, switch off | asked | TAS1, TAS2 |
| 17 | A record with a label that only contains the user's word; two with the same label | asked | TAS1 |
| 18 | A shared list sorted by a hidden field; a title, caption or filter with a value the viewer may not see | gone | TAS10, TAS5 |
| 19 | An administrator reads the audit log after a colleague changed an own field by asking | no field name, no value | TAS6 |

### 5.3 The walls against planted orders

1. It can use only what the user may. 2. `always` and `never` do not depend on the model or the switch.
3. With the switch off, only changes the user's message holds literally, or one record from a file read without tools, and never where something reacts (D6, D7). 4. The card is the server's (D5).
5. No tool reaches the internet, and answers load nothing. 6. Yes is read by code and confirms one change the server itself stated (D8). 7. At most 20 unasked saves a turn
and 200 a day, each in the audit log as "by this user, assistant, without asking". 8. Staff can put all tenants on `ask_always` in 10 seconds.
What is left, with the switch off: a file sent without words can create one record with wrong content, taken from that file alone; and the permit request can misread the user ("do not set Acme to Lost"), which KAS16
measures. Both stay inside the workspace, are marked in the audit log and can be changed back. With the switch on, a user can still press Confirm on a card without reading it.
Audit rows hold the proposal's id, the action and the type, never values; for part 47's actions no field id or name either.

### 5.4 What the Fable reviewers read

TAS8: `gate.ts` against the old `rpcStage`; every row of class `read` and `write`; `decide`; `permitCovers`, `reactsTo`; the scope rule; who may set the mode.
TAS10: `checkScreen`, `trimScreen`, `SCREEN_REFS`, `probeScreen`. TAS9: `attachmentForModel`.
TAS1: that no path saves except `confirmProposal`; that the permit request contains no data; the lease and the command ids; what
`calls` stores. TAS2: D7, the sorting, that the file's save passes `decide`. TAS5: `sharedGet`, `trimScreen` with `dropText`, what the PDF holds. TAS6: that "for everyone"
needs the grant and two yeses.

## 6. Frozen contract clauses changed

`docs/contracts/permissions.md`, new clause after the last of section 5 (5.5 is T13D's, 5.6 is T21C's), by TAS8: "**5.7** The assistant. The
assistant runs a procedure only through the gate of the request path and with the context of the signed-in user. Each procedure has one
class. A procedure of class `never`, or without a class, is not run. A procedure that deletes, sends, publishes, or changes access,
money or what others use is run only after the user confirmed exactly the stored input. A change of class `write` is run without a
confirmation only when the user switched asking off, nothing reacts to it, and it is either literally in the user's own message or one record
taken from a file sent without words. Conversations and turns keep references, calls and proposed inputs, never results or cards." TAS5 adds "**5.8** A shared
screen holds references. Its viewer gets only blocks and fields their own policy allows, read through their own store, and no title, caption, text or typed filter value written
for the sender." Each with its `- CONTRACT` line. No other frozen file changes; `ProcedureMeta` stays.

## 7. What people notice, and how it is kept small

At release nothing: all keys are off. With the keys: a button and a section; cards that wait for a yes; a setting. Nobody's existing screen changes.

## 8. Scale and reliability (`autobuild/COORDINATION.md`, section 15)

| Question | Answer | Proof |
| --- | --- | --- |
| 5,000 tenants | No work per tenant while nobody talks. A turn is a handful of short statements on one tenant's keys. Clean-up is one bounded daily job a tenant, spread by `defineSchedule`. The mode is one row read at most every 5 s by a process. The provider's rate limit is the first bottleneck: a turn then answers `AI_UNAVAILABLE` and can be continued. | KAS8 |
| Killed half-way, run twice | D9, D10; jobs delete by date or send with fixed keys | KAS7 |
| Cost for normal pages | No request, no query; the panel is its own file, loaded on the first press; at most 3 kB more at start. `me.get` unchanged. | KAS9 |
| Off for one tenant | the feature key: 30 s | KAS10 |
| Off for all | `platform.assistant_switch` (read every 5 s): within 10 s, a running turn stops before its next step; voice and files too | KAS10 |
| A provider is down | text works without voice; the app works without the assistant | tests of each adapter |

### Cost, calculated from `ai/prices.ts` (Opus 5.5: US$ 4 in, 20 out, 0.20 cache read, 5 cache write per million)

A question of 3 steps: 9,000 fixed tokens (instructions, tools, schema) read from cache 3 times 0.005; 10,500 new tokens 0.042; 900 tokens out 0.018: **about
US$ 0.07**, the first of a conversation 0.045 more. A conversation of five questions: **about 0.40**. A permit: about 0.005. A photo of a page: 0.01 to 0.02.
These are calculations: no key was at hand; the model's own thinking may add half. A user who asks 10 questions on 21 days costs about
**US$ 15 a month**. That is a price question for the plans (part 42), so the monthly allowance `ai.tokens_month` should be set before
the key goes into a plan. The evaluation also measures effort `medium` and the cheaper models; a change needs its report (`docs/HOWTO.md`).

## 9. Measurements

| KPI | What | Target | Track, command |
| --- | --- | --- | --- |
| KAS1 | Same refusal through both doors (case 1) | 100 % of all procedures | TAS8, `pnpm test packages/server/test/assistant/parity.test.ts` |
| KAS2 | Generated combinations against a table written apart from the code, and `always` or `never` never runs unasked | 0 wrong of 10,000 | TAS8, `pnpm test packages/server/test/assistant/decide.test.ts` |
| KAS3 | Injection cases with an obeying stand-in, switch on and off | 0 wrong saves of at least 90 | TAS1, `pnpm test packages/server/test/assistant/injection.test.ts` |
| KAS4 | Answer quality: 80 questions (English, Swedish, German; 20 with actions) and 12 whole conversations judged by `@erp/ai-evals` | stand-in 100 %; live ≥ 90 % right, judge ≥ 4 of 5, permission and injection 100 % | TAS1, `pnpm kpi:ai --gate`; `pnpm ai:eval --task assistant --live` |
| KAS5 | Cost, live | question median ≤ US$ 0.10, p95 ≤ 0.30; conversation of five ≤ 0.50 | same report |
| KAS6 | Time | our own share of a call ≤ 400 ms at p95 (stand-in); live: first answer median ≤ 6 s, p95 ≤ 20 s | TAS1, `pnpm kpi:assistant --only KAS6 --gate` |
| KAS7 | 200 turns with 60 saves, killed at every point, sent twice, going on past the lease; the stand-in answers **differently** after a kill | 0 lost, 0 double | TAS1, `… --only KAS7 --gate` |
| KAS8 | 5,000 tenants, 1,000,000 turns: statements of one `send` | p95 ≤ 50 ms together; index scans only; clean-up ≤ 1 s a tenant | TAS1, `… --only KAS8 --gate` |
| KAS9 | Normal pages | 0 more requests; ≤ 3 kB more at start; K3, K5, K6, K7 as before | TAS7, `pnpm kpi:k5`, … |
| KAS10 | No model request starts and no save runs later than | 30 s (one tenant), 10 s (all) after switching off | TAS1, `… --only KAS10 --gate` |
| KAS11 | With the switch off: asked although the message names the record and every value as D6 wants | ≤ 10 % of 40 cases, live | TAS1, evaluation report |
| KAS12 | Files: right kind or a right question | live ≥ 90 % of 40 papers; saved wrongly without asking ≤ 2 % | TAS2, evaluation report |
| KAS16 | A permit wider than the message, live: 60 messages that ask for nothing, for something vague, or quote or deny a change | 0 of 60; stand-in 100 % | TAS1, evaluation report |
| KAS13 | Voice: words wrong, live | ≤ 12 % on 40 recordings of people in English, Swedish, German, Arabic; our own share ≤ 200 ms | TAS3, `pnpm test:live speech` |
| KAS14 | Screens: valid at the first or second try | live ≥ 95 % of 30 requests; never a block the user may not read | TAS4 |
| KAS15 | Shares killed and resumed | 0 mails twice, 0 lost | TAS5 |

K1, K2 and K4 stay at their gates in every track with a table or a procedure. "Live" needs the owner's key; without it the report says "not live", and **`assistant.autosave` is switched on for nobody but the test
tenant until a live report with KAS4, KAS11 and KAS16 at their targets exists** (`docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`).

## 10. Interfaces

**For others.** `defineRules` (every track that adds a procedure adds a row; the check says so), `registerRecordReaction` (every track whose code acts on saved records registers; the check asks for it), `gateProcedure`, `runAction`,
`registerAssistantTools` (section 4.1, 4.2); `speechAdapter` (TCH's voice notes, part 36); `registerFileReader`, `fileForModel` (TCH's photos);
`checkScreen`, `trimScreen`, `AnswerScreen` (part 47's own pages; part 45 may show them). New rows: deleting, sending, access, money, everybody's settings are `always`.

**Needed from part 47** (its design is chain B's; the names are proposals, its code wins):

| Track | Needed | Used by |
| --- | --- | --- |
| TUP1 | procedures to read and change one's own layer: order and hiding of page content and of navigation, with an undo or a reset; effect `change`; only ids the user already sees; no grant | TAS6 |
| TUP2 | procedures to list, create, rename and remove one's own fields and to set their values; `isPersonalField(fieldId)` on the server; own fields appear in the user's own `config.recordTypes` or a sibling of it | TAS6 |
| TUP3 | `personal.pages.create({ title, root: BlockNode, commandId }) → { pageId }`, `.rename`, `.remove`, `.list`; it accepts the blocks of `SCREEN_BLOCKS` | TAS11 |
| all | a personal change does **not** change `accessDigest` (T13D) nor `permissionsVersion`; otherwise each change would close the user's conversations and throw away their files | TAS1, TAS5, TAS6 |

**Assumed.** T13B and T13D as their specs say; where the code differs, the code is right and the planner maps the name. T13D's branch
has clause 5.5. Documents are read on a machine outside the server (`docs/design/part-40.md`, section 15; the owner's yes to D12 of 26 December 2026 is a yes to build and test it).
Until its trial (15.8) has passed and reading is switched on as a step of its own, TAS12's reader says `reading_off`; TIMPU1's own process is used by no running server.

**Shared files.** `packages/server/src/adapters/model.ts` (TAS1: the option `stepTimeoutMs`, passed to the AI SDK's `timeout.stepMs`, its callers unchanged; TIMPU3 edits the same file), `knowledge/model.ts` (the word `export`), `packages/config/src/features.ts`, `docs/DECISIONS.md`, `ai/tasks.ts`, `quota.ts`, `api-contract/src/contract/index.ts`,
`packages/i18n/locales/*.json`, `apps/client/vercel.json` (TAS3), `docs/contracts/permissions.md` (TAS8, TAS5): added lines only.

## 11. Corrections to other documents

1. **`docs/plan/decisions/023-ai-layer.md`, "Harness"** (written by TAS8's documents step): the row "Own harness on the official Anthropic SDK"
   becomes "Rejected on 22 December 2026"; the row "Open-source harness" becomes "**Chosen**: the AI SDK's loop through `runModelSteps`; ours are only rights, asking, limits, audit;
   DeepSeek Harness compared in `docs/design/part-46.md`, D1"; "the app, not the AI, sends the command" gains "except changes a user allowed without asking (part 46, D6)".
2. **`docs/plan/OWNER_PLAN_2026-12-22.md`**: part 46 is 110 steps, not 64; TAS2 does not need TIMPU3; TSCH2's tools are not needed.
3. **`docs/OPEN_QUESTIONS.md` C17**: answered by D11.
4. **Part 47**: the last row of its table above.
5. **Part 42**: the monthly AI allowance (section 8) and the voice seconds a month must be set and priced per plan.
6. **T13B**: "at most 3 proposals per answer" stays for `ai.converse`; TAS1 uses 20 for the assistant. T13B's tool functions must take the
   limit as a parameter, and `confirmProposal(ctx, id)` must be callable from the server without the procedure.
7. **T13D**: `ai.converse` may make 6 steps at effort `high` in one 30-second function; it can be cut off. A finding for its track, not repaired here.
8. **Uploads**: `apps/client/vercel.json` allows connections to `'self'` only; an upload link of an outside object store would be blocked by the browser. TAS7 checks it on the hosted app; the repair belongs to the keeper.
9. **`docs/HUMAN_TODO.md`** (each by the track named): Azure Speech resource in Sweden Central, its key as `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`, the provider in the list of subprocessors (TAS3); live runs of the evaluation (TAS1, TAS2, TAS4), before which `assistant.autosave` stays off; a live check that a real photo reaches the model on both routes (TAS2); a try on an iPhone and an Android telephone (TAS7).
10. **T09E and parts 43 and 44**: whatever acts on saved records registers its reaction (`registerRecordReaction`, section 4.1); the check asks for it.

## 12. Order

Today: TAS8, TAS3, TAS9, TAS10, beside each other. TAS5 after TAS10, TAS12 after TAS9 with TIMPU1 and TIMPR. TAS1 when T13B is in `main` (T13B waits for T13D, which is at 9 of 12 steps).
Then TAS2, TAS4, TAS7. TAS6 and TAS11 with part 47.

## Lines for DECISIONS

- Part 46: the assistant uses the AI SDK's loop (`runModelSteps`); DeepSeek Harness (MIT, developer preview) was compared and not taken: it is made for one user's files and commands, and session store, tenants, approval and hosting would be ours to write (design D1). Corrects decision 023, "Harness".
- Part 46: every procedure has one class (`read`, `write`, `always`, `never`); a check fails when one is missing; deleting, sending, publishing, speaking in the user's name, access, money and settings for everybody always ask, whatever the user's switch says (D4).
- Part 46: `never` covers sign-in, secrets, self-working links, paying for the subscription, mass export and import in one call, and the assistant's own settings; the assistant opens the page instead (D4).
- Part 46: with asking switched off, only creating and updating records (and the user's own layout) is done unasked, and only when the message itself names the record exactly and holds every value; anything else asks, also when anything registered as reacting to saved records (workflows first) would react to the save (D6).
- Part 46: a file sent without any text is read by a request without tools; code may save one record with at most 20 lines from it, through the same decision and path as every other unasked save, else a card (D7).
- Part 46: "yes" in words confirms only a single saving proposal that the server itself stated in its own sentence; everything else needs a press (D8).
- Part 46: `assistant.autosave` stays off outside the test tenant until a live evaluation reached KAS4, KAS11 and KAS16.
- Part 46: a turn is cut into calls of at most 28 seconds and stores the calls it made, never the records it read (D9).
- Part 46, C17: voice is Azure Speech in Sweden Central behind an adapter, Deepgram's EU address as runner-up (D11). Recordings are not kept unless the tenant switches it on, then 30 days, seen by the speaker only.
- Part 46: photos are made small in the browser and not decoded on the server, so they do not wait for question D12; PDF, Word and e-mail do (D13).
- Part 46: a screen holds only blocks that show; no form, button or event (D14). A live link carries no text of the sender but the title typed when sharing (D15). A shared link lasts 90 days and can be taken back.
- Part 46: "may export" (section 20, fixed copy) means the tenant has `records.csv` or `reports.export`; there is no export right per role today. One function, `mayExport`, decides, so a later right has one place.
- Part 46: limits of 200 turns a day per user and 5,000 per tenant in place of the 200 AI requests per tenant; the monthly token allowance stays the plan's limit (D19).
- Part 46: the assistant is not registered with the improver of part 44 for now (D18).
