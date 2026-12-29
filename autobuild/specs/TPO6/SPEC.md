# Spec of track TPO6: comments and answers

Part 58, posting on a company's channels (`docs/REQUIREMENTS.md` section 25). Design: `docs/design/part-58.md`; **read sections 2 (D15 to D17, D24), 3.2, 7.3, 7.8, 8, 9, 14 of it.** What strangers write in public comes in, reaches the right company once, and can do nothing but be read.

Step ids are `TPO6S01` and so on; requirement ids `Q58.601` to `Q58.612`. Migrations: 5850 to 5859. Feature keys: `posts.comments`. Branch `claude/final-build-tpo6`.
Needs: TPO2, TADI, TUI17.

## Where the track starts

- The app-wide Meta route checks the signature and hands entries to `parseMetaMessagingEntry` (`inbox/messenger/webhook.ts`), which reads `messaging` and `standby`; `changes` is ignored today. Routes: `platform.inbox_routes`, `inbox_route_claim`; the daily `inbox.routes.reconcile` releases routes without a channel.
- `CHANNEL_KINDS` (`inbox/channels/contract.ts`), `PROVEN_KEY_KINDS` (`leads-resolve.ts`), `CHANNEL_KIND_FEATURES`, `META_KIND_CONNECTORS` (`channels/store.ts`) are complete maps over the kinds: the compiler finds every place.
- `inbox.send` sends a stale claim again with the same key; Meta drops no repeated comment, so the rule of design section 6 is added for these kinds.
- **Subscribing**: the inbox writes no list; an administrator subscribes `messages` by hand (`docs/HOWTO.md`, "Connect a Meta channel", step 3). Advertising sends `subscribed_fields: leadgen` alone (`packages/ads-wire-meta/src/leads.ts`, `subscribeLeads`), which replaces the list. Its routes are in `platform.ads_routes`.
- **Three senders beside a member**: the AI in the mode `auto`; the confirmation of a stop word (`inbox/handoff/opt-out.ts`, author `system`, in every mode but `off`); the notice of a handover (`inbox/ai/reply/generate.ts`, author `system`).
- TINB4 (branch) adds `VERIFIED_KEY_KINDS`, built from `CHANNEL_KINDS`: no conflict but the one line of a map.

## Rules that hold for every step

- The tenant comes from the handle, the job or the host, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange`; records only through the record store; ids from `newId()`; times in UTC; money in minor units with a currency; conditions are JSON.
- A new tenant table: key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, an entry in `TENANT_TABLES` with the kind of design section 4, a Drizzle definition, a row factory, its line in `client-role.extras.json`. A platform table that names a tenant goes into `RESTORE_OUTSIDE` and the deletion of a tenant. Migrations are additive and use this track's numbers only.
- A job may be killed at any point and may run twice; it ends within 20 seconds and goes on in slices; it has its isolation case. No transaction is open while a network is called.
- What strangers and networks send never appears in an event, audit row, notice, error or log: only our own ids and codes.
- No industry word and no CRM word in code or keys (`no-crm-code`); built-in text from the catalog; new feature keys start off; every procedure names its key and gets its row in the permission matrix (K2) and in the assistant's list when part 46 is merged.
- **Screens** (`docs/REQUIREMENTS.md` section 23, order 79; rule 16 of `autobuild/RULES.md` no longer applies): a track builds the screens its requirements name, from design section 14 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard, with `start`/`end`, texts from the catalog, a browser test and a scan in both directions. Rights come from the server's `can`. The shell, the navigation and the tokens are never changed here: design 14.5. A track that names none has none.
- Data with a legal life span: the hour is in every query, not only in the clean-up (design D24). Limits are those of `posts/limits.ts` and hold without a value (design section 8), never `checkQuota`.
- Staff-only code only in `server-admin` and `api-contract-admin`.
- Nothing is sent to a real network. Every proof runs on the pretended networks of `@erp/posts`; the live tool is written, not run (`docs/HUMAN_TODO.md` 12.TPO-8).
- Before writing a piece that is not of this product, look for a maintained package under an allowed licence. Fix the code, never weaken a test.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command.

## Requirements

- **Q58.601 Kinds and channels.** `facebook_comments`, `instagram_comments`: 5850, feature `posts.comments`, made and removed with `comments` of a post channel; the route is claimed. A page held by another workspace: `inbox_route_taken`, posting goes on, `comments_wanted` stays. **`sign_in_again`, `paused`, `removed` pause the comment channel and give the route back in the same change** (`onChannelDown` of TPO1); an entry for a channel that is not `active` is dropped.
- **Q58.602 The Page's fields.** `pageFields(pageId)`: a subscription belongs to our app and the Page, so the union is over **all live routes of the Page in every workspace** (`platform_api.page_route_kinds(p_page)`: kinds, never a tenant), with what Meta's list holds and we do not know; read, compared, written; the only writer. `subscribeLeads` is called through it. Made again when a route is given back.
- **Q58.603 In.** `changes` after the signature: every entry goes into `post_comments` with the network's id, 100 in one change, before the route answers 200; the job `posts.comments.in` gives them to `ingest`. Own comments skipped. Text cut at 20,000, plain. One conversation per person and post, with a link to the post.
- **Q58.604 New people.** At most `posts.comment_people_day` (200) new leads a day and channel, counted in the database; the rest `held`, shown as a number, let in the next day or by `posts.comments.takeHeld`.
- **Q58.605 Nothing answers by itself.** `queueOutbound` refuses every author but `member` for the two kinds, in the store and in the job; a stop or start word in a comment changes no opt-out and is not answered; a handover tells the members only. Tested in the modes `off`, `draft` and with a hand-set `auto`.
- **Q58.606 Changed and gone.** Edited: the message is changed, with a mark. Deleted or hidden on the network: the text is emptied in the message and in `post_comments`, and in the record's history by the redaction of T12I (until that is merged the spec's builder names what is left); the mark stays.
- **Q58.607 Out.** `ChannelAdapter` for both kinds, no window, one part, 8,000 characters (Instagram 2,200). The procedure asks for `answer: 'public'`. Lost: the answers under the comment are read before anything is sent again; not found: the member decides.
- **Q58.608 The AI.** `auto` refused by the store for these kinds, `draft` allowed. A comment is data for the draft, as every message.
- **Q58.609 LinkedIn, YouTube.** `posts.comments.list`, `.answer`; 5851 with `text_until`, `name_until` **in every query**, each row written after its `post_expiry_put`; a live read when a screen opens; no AI. A test writes one LinkedIn comment and searches every table, the outbox, the change feed, logs and exports for its words.
- **Q58.610 Life spans.** The function `comments` of TPO1's sweep (feature off, tenant closed: still run); the same emptying in the change that switches `posts.comments` or a channel's `comments` off or removes the channel; `held` comments emptied after 30 days, the number kept. `erasePostPerson(tx, …)` in the list of T12I.
- **Q58.611 Rights.** LinkedIn and YouTube lists and all answers: `answer_comments`; inbox conversations: the inbox's own rights as well. `posts.comments.list`, `.answer` and `.takeHeld` are refused with `channel_not_yours` for a channel outside the caller's units; a list over all channels leaves those out. Comments are switched by `posts.channels.set({ commentsWanted })`; `posts.channels.removePreview` gets the number of comments that will be deleted.
- **Q58.612 Screens.** Screen 6: in the conversation of TUI17 the post it stands under and "Everybody can read your answer" above the reply box, no private answer offered, held people; block `postComments` for LinkedIn and YouTube with the sentence on the 48 hours. Without `can.answer` the list is not there: one sentence names who answers. The tab *Comments* in `templates/crm/objects/pages.json`. The two places in the conversation of TUI17 are a request on the board (design section 13). Browser file `e2e/posts-comments.spec.ts`, scans.

## KPIs of this track

| KPI | Measures | Target | Command |
| --- | --- | --- | --- |
| KPO8 | webhook to inbox; doubled or lost with repeated and mixed-up notices; LinkedIn text or name readable or stored past its hour, also with the feature off, the channel removed, the tenant closed | p95 at most 60 s; 0; 0 | `node tools/kpi/posts.mjs --only KPO8 --gate` |
| K1, K2 | cases 1, 14d, 16 to 18, 16a, 18b | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing at release: the feature keys are off. With the keys on: the screens named above.

## Independent review

**Fable, high** (`autobuild/COORDINATION.md` section 13; `docs/REQUIREMENTS.md` section 12), before the merge: A false or foreign notice; a storm; what a comment can make the app do; whether any word of a LinkedIn member outlives its hours; whether an answer can go out twice, to another company's post, or without a member's press; whether anybody reads on after his sign-in died.

## Frozen clauses changed

None expected. If the work needs one, record the clause and the reason in `docs/DECISIONS.md` and have it reviewed.

## Owns

`packages/blocks/src/blocks/postComments/**`, `packages/server/src/posts/comments/**`, `packages/server/src/inbox/{facebook-comments,instagram-comments}/**`, 5850, 5851, `posts.comments.*`, one branch in `inbox/messenger/webhook.ts`. In lists several tracks share it adds one line, in order of the key.

## Out of scope

Private answers to a comment (needs `instagram_manage_messages`, later), reviews, mentions, comments of TikTok and X, hiding and blocking people.

## Decisions taken by default

- A comment makes a lead as a message does; many are never customers, and the company can switch `comments` off per channel.
- Comments under advertisements of the same page come in too and carry the mark `ad`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. A review is done by an agent that did not see the work.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TPO6S01 | Kinds, table, channels | build | 5850, 5851, every map, the route given back | Opus, high | Opus, high | Q58.601 |
| TPO6S02 | The Page's fields | build | `pageFields`, two workspaces, advertising's call | Opus, high | Opus, high | Q58.602 |
| TPO6S03 | In: webhook | build | `changes`, staging, signature first, dropped | Opus, high | Opus, high | Q58.603 |
| TPO6S04 | In: inbox | build | conversation, lead, link to the post | Opus, high | Opus, high | Q58.603 |
| TPO6S05 | New people | build | the cap under 10,000 at once | Opus, high | Opus, high | Q58.604 |
| TPO6S06 | Nothing answers by itself | build | `queueOutbound`, stop words, modes, draft | Opus, high | Opus, high | Q58.605, Q58.608 |
| TPO6S07 | Changed and gone | build | edit, delete, hide | Sonnet, medium | Opus, high | Q58.606 |
| TPO6S08 | Out | build | adapter, lost answers | Opus, high | Opus, high | Q58.607 |
| TPO6S09 | Read live | build | LinkedIn, YouTube | Opus, high | Opus, high | Q58.609 |
| TPO6S10 | Life spans, erasing, rights | build | sweep, switching off, T12I's list | Opus, high | Opus, high | Q58.610, Q58.611 |
| TPO6S11 | Screen: in the inbox | build | the post above, public answer, draft | Sonnet, medium | Opus, high | Q58.612 |
| TPO6S12 | Screen: live comments | build | `postComments`, 48 hours, answer | Sonnet, medium | Opus, high | Q58.612 |
| TPO6S13 | Screen: people held, lost sign-in, phone | build | states, scans | Sonnet, medium | Opus, high | Q58.612 |
| TPO6S14 | Measuring and attack cases | test | KPO8, 16 to 18 | Opus, high | Opus, high | all |
| TPO6S15 | Independent review | review | the questions above | Opus, high | Fable, high | all |
| TPO6S16 | Acceptance | accept | documents | Sonnet, medium | Opus, high | all |
