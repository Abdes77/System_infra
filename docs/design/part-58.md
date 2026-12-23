# Part 58: posting on a company's channels

Design of 23 December 2026 (chain A). What the owner wants is `docs/REQUIREMENTS.md` section 25; it wins over this page. The tracks are `autobuild/tracks/part-58.json`, their specs `autobuild/specs/TPO<n>/SPEC.md`. Facts about code are of `main` at `7e4746361` and of the branches named. Facts about platforms were read on their own pages on 23 December 2026; section 3 gives the page of each. Requirement ids are `Q58.<n>`, KPI ids `KPO<n>`, migrations 5800 to 5899.

## Summary in plain language

A company writes a post once and puts it on all its channels.

- **How it goes.** Tick the kind of post, let the AI write it from what the company knows about itself, choose the channels, press publish. The text and pictures are fitted to each channel. The user can change everything first. A later time on a calendar is an option.
- **Never twice.** Before each sending the app writes down that it is about to send. If the connection breaks and nobody knows whether the post went out, the app looks on the channel. When it cannot find out, it asks a person and does not send again by itself.
- **Automatic mode.** The company sets how often, which kinds and which channels. Each automatic post stands on the calendar for a day before it goes out. One switch stops all of them; one action takes them off the channels again.
- **Nothing invented.** Every price, figure and promise must be in a fact of the company, and is checked again just before sending. A picture by the AI is marked, and never shows a person or a thing the company sells.
- **Comments** on Facebook and Instagram arrive in the inbox under the person, and the answer goes back.
- **Three things the platforms do not allow as asked** (section 3.2). LinkedIn forbids automatic posting: there the automatic mode prepares the post and a person presses the button. TikTok asks for a person's choices at every post: the same. LinkedIn forbids keeping its members' comments and making leads of them: they are shown and answered in a list of their own, not kept.
- 16 tracks, 159 steps (first cut: 8 and 80). TPO9 needs nothing and starts first; seven more can then run beside each other. Everything is off until staff switch it on, and each channel until its platform has approved the app.

Words: a **network** is Facebook, LinkedIn and so on; a **channel** is one page, account or place of the company on a network; a **post** is what the company wants to say; a **version** is its exact content at one moment; a **target** is one post on one channel; a **unit** is what part 48 calls a unit; a **wire** is the package that knows a network's language.

## 1. What exists already, so that nothing is built twice

"Branch" means built or being built but not in `main`; "planned" means a spec without code.

| Need | Met with | State |
| --- | --- | --- |
| Signing in at a vendor, tokens sealed and renewed, one renewal at a time | `connectors/oauth/{start,callback,flow,refresh,store,revoke}.ts`, `tenant.integration_connections`, `tenant.integration_oauth` (3740), `platform.oauth_states` (3741), `connectors/secret-box.ts` | `main` (TOAU) |
| Vendors that sign in otherwise (Meta, LinkedIn, TikTok) | `connectors/oauth/dialects.ts` | branch `claude/final-build-tadh` |
| Sending with a tenant's token: pacing, one repeat after 401, cleaned answer, the token of a Page read for one request and kept nowhere, `lost` apart from `not_sent` | `advertising/transport/{connected,page,pacing,fake,secrets,request}.ts` (`exchange`, `sendThrough`, `connectionSource`, `sendAsPage`), `platform.ads_pace`, `ads_holds` (4100) | branch TADH. Tied to advertising's features and accounts: TPO1 moves the neutral half to `connectors/send/` (D3) |
| Outgoing calls | `@erp/egress`, `egress().request`; `maxRequestBytes` | `main`; branch TADH |
| Wires as pure packages, with their form and tests | `packages/ads-wire-meta`, `-linkedin`, `-tiktok` | `main` (TADF, TADL, TADT). They speak the advertising interfaces; none has a post. Their `request.ts`, `errors.ts`, `restli.ts`, `hash.ts` are the pattern |
| Facts about the business, who may read what, what may go to a model | `readKnowledge`, `defineKnowledgeReader` (`knowledge/{read,readers,may-leave}.ts`) | branch `claude/final-build-tws5` |
| Text that hides orders, figures without a proof, lengths | `packages/ads-text` (`hidden.ts`, `facts.ts`, `check.ts`), `ai/ads-text/{input,prompt,repair}.ts` | branch `claude/final-build-tadw`. Advertising's fields and word lists only; TPO3 exports its parts, no second copy |
| Calling a model | `askModel` with `output`, `AI_TASKS`, `routeOf`, `packages/ai-evals` | `main`. **No model that makes pictures is in use**: TPO13 |
| Files of the company, scanned | `tenant.file_objects` (0305), `storeSystemAttachment`, `objectStore().signDownload` (at most 25 MB a file) | `main` |
| Safe pictures | `safePicture` (`packages/server/src/images/safe.ts`) | branch `claude/final-build-tws18`. Makes WebP only; TPO2 adds JPEG as an output (`@jsquash/jpeg`, on the same branch) |
| Comments as conversations | The inbox: `ingest.ts`, `leads-resolve.ts`, `channels/{contract,registry,store}.ts`, `send/job.ts`, `platform.inbox_routes`, the app-wide Meta webhook `inbox/messenger/webhook.ts` | `main` (TINB, TINB2, TINB3). It reads `messaging` and `standby`, not `changes` (comments) |
| Record types found by key and bound | `packages/server/src/binding/by-keys.ts` (inbox, schedule) | `main` |
| A right finer than read and update | Named actions of a record type (`docs/contracts/permissions.md` 1.3, 2.2, 3.11; `namedRule`) | `main` |
| A calendar on the screen, comments among colleagues, history, search, lists | The blocks and the record store, for any record type | `main` |
| Jobs at a set time, exactly-once effects | `enqueueJob(tx, job, payload, { runAt })`, `defineJob`, `defineSchedule`, `ctx.idempotencyKey`, `ctx.commit` | `main` |
| Telling people | `defineNotificationKind`, `notify`, `tenantAdmins`; `connections.oauth.failed` | `main` |
| Where a lead came from | `recordOrigin`, `tenant.record_origins` (4151) | branch `claude/final-build-tadi` |
| Visits and forms of the company's website | TWS3, TWS8 | planned |
| Automation as versions, limits before an act, return | `defineAutomation`, `mayAct` (`packages/automations`, branch `claude/final-build-tsi0`); `registerAutomation`, `withVersion` (TSI1), trials and return (TSI3) | branch; planned |
| Tests, staff's hard limits | `defineTestKind`, `policyOf`, `createTenantTest` (branches `claude/final-build-tab1-engine`, `-tab2`, `-tab3`) | branch |
| Units | The unit record (TIP2), the pack format (TIP1), listings with texts from checked facts (TLST5) | planned |
| Limits per plan | `defineQuota`, `checkQuota` | `main` |

**Packages.** One new one: `mp4box` 2.6 (BSD-3-Clause, no dependency, released in November 2026; read from the npm registry on 23 December 2026) reads length, size and codec of a video. `@jsquash/jpeg` (Apache-2.0) comes with TWS18. Looked at and left: `twitter-text` (names no licence in its package file, rests on `core-js` 2, last touched in 2022); X's way of counting is a table of a few lines in `@erp/posts`. Rejected: an outside posting service (Ayrshare, Buffer and others: the customers' tokens would lie at a third party, and each costs per channel); Postiz and Mixpost (their open editions are AGPL-3.0 and MIT; the first may not be used, the second is PHP); a scheduler library (the job queue has `runAt`).

## 2. Decisions

| # | Decision | Reason, and what was rejected |
| --- | --- | --- |
| D1 | **The post is a record type `post`, bound by keys**, like the inbox's conversation; versions, targets and attempts are the module's own tables | Lists, calendar, search, history, comments among colleagues, rules per branch and per field exist already for records. Rejected: tables only, which would need each of them again, and rights nobody can set |
| D2 | What was published is an **unchangeable version**, and a target names the version and its hash | The record can be edited at any time; what stands on the channel must be known word for word |
| D3 | **One sender for all vendors.** TPO1 moves the neutral half of advertising's transport to `connectors/send/`, with advertising as its first caller and advertising's tests unchanged | A second place that opens tokens is a second place to leak them. Rejected: `callConnector`, which has no Page token and no difference between *lost* and *refused*; a copy |
| D4 | **A connection of its own for posting per network**, with the same code, app and callback as advertising. An advertising connection is used as it is when its granted permissions already suffice (the adapter asks the network) | "The sign-ins are reused." Permissions differ: Google's advertising token cannot post; Meta's carries only what its configuration names. Rejected: adding posting permissions to every advertising sign-in, which would ask customers for more than they need |
| D5 | **Written down before it is sent, never sent again blindly** (section 6) | A crash between the network's answer and our write is certain to happen some day |
| D6 | What a network allows is **data with its source** (`ChannelRules`), one file per network, read by the check, the fitting, the writer and the screens | A changed limit is a changed number, not a changed program |
| D7 | **A kind of post is data** (`PostKind`); the built-in ones are neutral, an industry pack adds its own | Section 25; no industry word in code |
| D8 | The AI answers **claims with the facts they rest on**; code checks each one, and again just before sending | A price can change between writing and sending. Same rule as part 45 (D15, D16) |
| D9 | **The model writes no link, mention, phone number or price of its own.** Code puts the link in; the others must stand in a fact | An order hidden in a page can then not lead readers elsewhere |
| D10 | A picture by the AI is an **illustration**: only for kinds that allow it, never for a kind about a unit, checked for people, products, logos and writing, and marked | Section 25's default. Rejected: changing the background of a unit's own picture (TLST3 of part 51 does that, with its own rules) |
| D11 | Marked **by the network's own field where it has one, else by a line in the post**, on every network | More than the networks ask for; the law asks the company to say it (3.3), and one rule is easier to keep than seven |
| D12 | **Automatic posts are visible for 24 hours before they go out** (0 to 72, the company's choice) | The one brake that costs the company nothing. Nobody has to say yes |
| D13 | Where a network forbids automatic posting (LinkedIn) or asks for a person's choices (TikTok), the automatic mode ends in **`needs_yes`** | Only the front door (section 25). Losing LinkedIn's approval would take it from every customer |
| D14 | The automatic mode is on **per channel, by a named person, with the sentence he agreed to stored** | Google and YouTube allow it only with the user's prior express consent |
| D15 | **Comments of Facebook and Instagram are inbox conversations**; LinkedIn's and YouTube's are a list that is read live | LinkedIn: a member's comment at most 48 hours, his profile 24, never a lead (3.2). YouTube: 30 days |
| D16 | The AI **never answers a public comment by itself**; it may draft | A wrong answer in public cannot be taken back. X and LinkedIn restrict it too |
| D17 | A person who comments becomes a lead by the inbox's own rule, **at most 200 new people a day and channel**; the others wait, are counted and are let in later | The inbox knows no other person than the lead. A post that spreads would fill the CRM in an hour |
| D18 | Reach and clicks are kept **as each network allows** (LinkedIn one year, YouTube 30 days, Google none) and never added up over tenants | The networks' terms; design 41, A21 |
| D19 | **Leads are counted from our own origins**, by a code in the link's `utm_campaign` | TADI keeps `source`, `medium` and `campaign` when a visitor refuses consent, so the count needs no identifier |
| D20 | The writer's version is judged by **what people did with its posts** (kept unchanged and not removed within 7 days), with leads as a guard | Leads per post are too few to decide in a small company; reach may not be compared over tenants (D18) |
| D21 | Networks after the first four are **one track each** | They share nothing but the interface |
| D22 | X is paid per post by the owner's company, so it has **a limit of its own** | US$ 0.20 for a post with a link (3.1) |
| D23 | A post is not changed on the channel by changing the record; **`posts.edit` sends a change where the network has one**, else it says so | Only Facebook, LinkedIn and Google let a text be changed |

## 3. The platforms

Pages were read with a reader that answers questions about a page; where two pages of one platform disagree, the stricter value is built. The first step of each wire track reads the pages again in full and writes `docs/research/posting-<network>.md`, each fact with page, date and `confirmed: true` or `false`.

### 3.1 The rules

| | Facebook Page | Instagram | LinkedIn page | Google Business Profile |
| --- | --- | --- | --- | --- |
| Permissions | `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement` (answers), `pages_manage_metadata` (webhook), `read_insights` [F1] [F2] [F5] | `instagram_basic`, `instagram_content_publish`, `instagram_manage_contents` (delete), `instagram_manage_comments`, `instagram_manage_insights` [I1] [I3] [I4] [I5] | `w_organization_social`, `r_organization_social`, `rw_organization_admin`, `w_organization_social_feed`, `r_organization_social_feed` (comments) [L1] [L4] [L6] | scope `business.manage`; the project is approved by Google, else its quota is 0 [G4] [G5] |
| Review | App Review, Advanced Access, Business Verification | the same app, same review | Community Management API: Development, then Standard with a film of each use, then a sign-off demo [L2] [L3] [L13]; a refused app cannot ask again | Application for access [G4] |
| Text | no number on the pages; 63,206 is built, `confirmed: false` | 2,200; 30 hashtags; 20 mentions [I2] | 3,000 [L8]; the `little` text format needs reserved signs escaped [L14] | no number on the pages; 1,500 is built, `confirmed: false` |
| Link | own field [F1] | none that can be clicked in a caption; built: the link is left out | own field (article, with our title and picture; no scraping) [L1] | own field (button `LEARN_MORE`, `BOOK`, `CALL` …) [G1] |
| Pictures | JPEG, PNG, GIF, BMP, TIFF; 10 MB; several: each uploaded unpublished first, kept 24 h [F3] | **JPEG only**; 8 MB; 4:5 to 1.91:1; width 320 to 1,440; up to 20 in a row, cropped to the first [I1] [I2]; must be on a public address | JPG, PNG, GIF; under 36,152,320 pixels; several possible; alternative text to 4,086 [L1] [L5] | only by an address (`sourceUrl`) [G2]; at least 250 px and 10,240 bytes [G2]; formats and largest size `confirmed: false` |
| Video | Reel: 3 to 90 s, 9:16, at least 540 × 960 [F4] | Reel: MP4 or MOV, 3 s to 15 min, 300 MB [I2] | yes, upload in parts | photos only at first |
| How often | 30 Reels in 24 h [F4]; posts: no number | **50** in 24 h (another page says 100; the account's own figure is read from `content_publishing_limit`) [I1] [I6] | Development: 500 calls a day for the app, 100 for a member [L2] | 300 calls a minute [G6] |
| Mark for AI | Reel: `is_ai_generated` [F4]; picture: **no field found** → line | `is_ai_generated` [I1] | **no field found** → line | **no field found** → line |
| Change, delete | text of a post of the same app [F1]; delete [F1], but another page says "only select developers" [F6] | no change; delete [I3] | text; delete, repeatable [L1] | both [G1] |
| Comments | webhook `feed`, item `comment` [F5]; answer | webhook `comments`; answer under it [I4] | webhook and list, 60 days back [L6]; nested answer [L4] | a post has none |
| Figures | `post_media_view`, `post_total_media_view_unique`, `post_clicks` (many older ones ended on 15 June 2026) [F7] | `views`, `viewers`, `total_interactions` [I5] | shown, unique, clicks, reactions, comments, shares; 12 months back [L7] | **none**: `reportInsights` ended on 20 February 2023, nothing replaces it [G7] |

| | TikTok | X | YouTube |
| --- | --- | --- | --- |
| Permissions | `video.publish`; audit, before it only private posts of 5 users a day [T1] [T2] | `tweet.write`, `tweet.read`, `users.read`, `offline.access` [X1] | `youtube.upload`, `youtube.force-ssl` |
| Text | 2,200 [T1] | 280, more only for paying accounts [X1] | title 100, description 5,000 [Y1] |
| Media | video by upload; a picture only from an address on a domain we proved [T1] | up to 20 pictures or 1 video [X1] | a video is the post |
| How often | 6 a minute; about 15 a day [T1] [T2] | paid: US$ 0.015 a post, **0.20 with a link**, 0.005 a post read [X2] | 100 uploads a day for our whole project [Y2]; no audit is needed for public videos since 2 November 2026, only for more uploads [Y4] |
| Mark for AI | `is_aigc` [T1] | `made_with_ai` [X1] | `containsSyntheticMedia` [Y1] |
| Once | the state can be asked by `publish_id` [T1] | **`Idempotency-Key`, 24 hours** [X1] | upload private, then make public [Y1] |
| Delete, comments | neither in this interface; another one (accounts of businesses) has comments [T3] | delete own [X3]; an answer only to who names the account [X3] | both |

### 3.2 What a platform forbids, and what is built

| Rule | Words of the page | Built |
| --- | --- | --- |
| LinkedIn, automatic posting | API Terms 3.1 (26): not "Use the Content or the APIs to automate posting on the LinkedIn Services" [L9]; Developer AI Policy: "Restrict automated posting of AI-generated content to external sites (including LinkedIn) … without end user involvement", and the user must be able to change it first [L10] | `automatic: 'needs_yes'`: a person sees and releases every LinkedIn post. A post a person released for a later time goes out at that time; whether LinkedIn sees that as automating is asked in writing (12.TPO-3), and until the answer `planAhead` for LinkedIn is off |
| LinkedIn, members' data | Comments at most 48 hours, profile data 24 hours [L11]; not "for lead creation, to enhance customer data in a CRM"; shown only in our application [L12] | D15: no record, no lead, no search, no export, no log. Text and name live in a working table that empties itself |
| LinkedIn, data and AI | Comments of others must not feed a function that creates content [L10] | No draft for a LinkedIn answer |
| Google, automation | Not "automate or trigger … other actions" without "the user's prior specific and express consent"; content kept at most 30 days and not "manipulated or aggregated" [G8] | D14. Of a post we keep our own text, not Google's copy |
| Google, phone in a text | May be removed; use the call button [G3] | The check refuses a phone number in a Google text |
| TikTok, each post | The person picks who sees it, with no default; comment, duet and stitch start off; a declaration before sending; no brand, logo or promotional text laid over the content; preset text can be changed [T2] | `choices` of the rules; `needs_yes`. No frame or logo is put on a TikTok video |
| YouTube | Uploads only with the user's prior consent; figures at most 30 days unless renewed; no metrics of our own from theirs [Y3] | D14, D18 |
| X | One answer per contact, only when the person came first; not the same post on several accounts [X4] | No automatic answers; one X channel per post |

### 3.3 Saying that a picture is made by AI

Meta asks people to disclose a photorealistic picture or video made with AI and may restrict posts without it [F8]. The EU's AI Act, article 50(4), asks whoever publishes a deep fake to say so since 2 August 2026, and text only when it informs about matters of public interest without a person's review [E1] [E2]. Our pictures are illustrations without people, so most would not fall under it. We mark all of them (D11). The mark the maker of the picture puts into the file is kept (IPTC `trainedAlgorithmicMedia`, C2PA where the provider writes it).

### 3.4 Could not be confirmed

Built with the careful value, and on the list of the live check (12.TPO-8): the text limits of Facebook and Google; the largest picture of Google; a field for AI pictures on Facebook, LinkedIn and Google; whether an unpublished Facebook post can be made public by `is_published` (then Facebook becomes `two_step`); whether deleting a Page post is open to every app; whether publishing one Instagram container twice is refused; whether `subscribed_fields` replaces the list of a Page; X's automation rules (the help page answered 403; its developer guidelines were read); TikTok's rule for tools that post for a company's own accounts ("not acceptable: a utility tool to help upload contents to the account(s) you or your team manages" [T2]), which may cost the audit.

### 3.5 Pages

F1 developers.facebook.com/docs/pages-api/posts · F2 …/docs/graph-api/reference/page/feed · F3 …/reference/page/photos · F4 …/docs/video-api/guides/reels-publishing · F5 …/docs/graph-api/webhooks/reference/page · F6 …/reference/page-post · F7 …/reference/insights · F8 transparency.meta.com/enforcement/taking-action/transparency-for-ai-generated-media · I1 developers.facebook.com/docs/instagram-platform/content-publishing · I2 …/instagram-graph-api/reference/ig-user/media · I3 …/reference/ig-media · I4 …/instagram-platform/comment-moderation · I5 …/documentation/instagram-platform/insights · I6 …/reference/ig-user/media_publish · L1 learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api (version 2026-11) · L2 …/community-management-overview · L3 …/integration-requirements-community-management · L4 …/shares/comments-api · L5 …/shares/images-api · L6 …/organizations/organization-social-action-notifications · L7 …/organizations/share-statistics · L8 linkedin.com/help/linkedin/answer/a528176 · L9 linkedin.com/legal/l/api-terms-of-use · L10 learn.microsoft.com/en-us/linkedin/marketing/developer-ai-policy · L11 …/marketing/data-storage-requirements · L12 …/marketing/restricted-use-cases · L13 …/marketing/community-management-app-review · L14 …/shares/little-text-format · G1 developers.google.com/my-business/content/posts-data · G2 …/reference/rest/v4/accounts.locations.localPosts and …locations.media · G3 support.google.com/business/answer/7213077 · G4 developers.google.com/my-business/content/basic-setup · G5, G6 …/content/limits · G7 …/content/sunset-dates · G8 …/content/policies · T1 developers.tiktok.com/doc/content-posting-api-reference-direct-post · T2 …/doc/content-sharing-guidelines · T3 business-api.tiktok.com/portal/docs · X1 docs.x.com/x-api/posts/create-post · X2 …/getting-started/pricing · X3 …/x-api/posts/manage-tweets/introduction · X4 docs.x.com/developer-guidelines · Y1 developers.google.com/youtube/v3/docs/videos · Y2 …/docs/videos/insert · Y3 developers.google.com/youtube/terms/developer-policies · Y4 developers.google.com/youtube/v3/revision_history · E1 artificialintelligenceact.eu/article/50 · E2 digital-strategy.ec.europa.eu, Quick facts: transparency rules

## 4. Data

Every tenant table: primary key starting with `tenant_id`, `tenant_fn.protect`, an entry in `TENANT_TABLES`, a Drizzle definition, a row factory, its line in `client-role.extras.json`. All additive. No other branch holds a number from 5800 to 5899 (checked on 23 December 2026).

| Number | Table | Holds | After a restore | Track |
| --- | --- | --- | --- | --- |
| platform 5800 | `platform.post_switches` | `scope` (`all`, `network:<n>`, `tenant:<id>`), `tenant_id`, `off`, `reason`, `set_by`, `at`; `platform_api.post_switch(p_tenant, p_network)` | outside | TPO1 |
| platform 5801 | checks of `ads_pace`, `ads_pace_tenants`, `ads_holds` made again with `google_business`, `x`, `youtube` added | | | TPO1 |
| tenant 5802 | `tenant.post_channels` | `id`, `network`, `external_id`, `parent_external_id`, `name`, `connection_id`, `status` (`active`, `paused`, `sign_in_again`, `removed`), `sign_in_ends_at`, `warned_at`, `automatic` (off), `consent_by`, `consent_at`, `consent_text_rev`, `comments` (off), `inbox_channel_id`, `facts jsonb` (what the network says of the account: limits, whether paying), `error_code`, `version`; unique `(tenant_id, network, external_id)` | keep | TPO1 |
| tenant 5803 | `tenant.integration_oauth.refresh_ends_at` | the end of a refresh token, where the vendor gives one | | TPO1 |
| platform 5804 | `platform.post_costs`, `platform.post_cost_limits` | what X and the maker of pictures cost the owner's company: `month`, `purpose` (`x`, `pictures`), `tenant_id`, `reserved_micro_usd`, `cost_micro_usd`; staff's ceiling per purpose and month; `platform_api.post_cost_begin`, `post_cost_end` | outside | TPO1 |
| tenant 5810 | `tenant.post_settings` | one row: `bindings jsonb`, `automatic_stopped_at`, `stopped_by`, `time_zone`, `link_base`, `rev` | keep | TPO2 |
| tenant 5811 | `tenant.post_items` | key `(tenant_id, post_id)`, `post_id` is the record's id; `type_id`, `origin` (`person`, `automatic`), `kind_key`, `state`, `version_id`, `publish_at`, `released_by`, `released_at`, `released_sha256`, `link_code`, `plan_id`, `slot_at`, `rev`; unique `(tenant_id, link_code)`, `(tenant_id, plan_id, slot_at)` | keep | TPO2 |
| tenant 5812 | `tenant.post_versions` | `id`, `type_id`, `post_id`, `number`, `doc jsonb` (at most 256 kB), `sha256`, `written_by` (`person`, `ai`, `automatic`), `automation` (`posts.write@3`), `at`; never updated, by trigger | keep | TPO2 |
| tenant 5813 | `tenant.post_targets` | `id`, `post_id`, `channel_id`, `network`, `version_id`, `sha256`, `state`, `once` (which way of section 6), `prepared jsonb` (ids of uploads and drafts), `external_id`, `url`, `claimed_at`, `attempts`, `looks`, `look_at`, `published_at`, `removed_at`, `error_code`; unique `(tenant_id, post_id, channel_id)` and `(tenant_id, channel_id, external_id)` where not null | keep | TPO2 |
| tenant 5814 | `tenant.post_attempts` | `id`, `target_id`, `op`, `key`, `state` (`sending`, `answered`, `refused`, `lost`), `status`, `code`, `sent_at`, `ended_at`; kept 13 months | keep | TPO2 |
| tenant 5815 | `tenant.post_media` | `id`, `source` (`file`, `record`, `knowledge`, `ai`), `file_id`, `source_type_id`, `source_record_id`, `source_field_id`, `kind`, `width`, `height`, `seconds`, `sha256`, `ai`, `at` | keep | TPO2 |
| tenant 5816 | `tenant.post_renditions` | key `(tenant_id, media_id, shape)`; `file_id`, `width`, `height`, `bytes`, `format` | keep | TPO2 |
| tenant 5820 | `tenant.post_writings` | one call of the writer: `id`, `asked_by`, `kind_key`, `state`, `draft jsonb`, `facts text[]`, `revision`, `code`, `at`; emptied after 30 days | transient | TPO3 |
| tenant 5825 | `tenant.post_picture_jobs` | `id`, `asked_by`, `state`, `prompt_code`, `media_id`, `checks jsonb`, `cost_micro_usd`, `code`, `at` | transient | TPO13 |
| tenant 5835 | `tenant.post_plans` | `id`, `name`, `on`, `doc jsonb` (kinds with weights, channels, posts a week, days, hours, language), `look_hours` (24), `set_by`, `rev` | keep | TPO5 |
| tenant 5836 | `tenant.post_slots` | key `(tenant_id, plan_id, slot_at)`; `state`, `post_id`, `code`, `version_label` | keep | TPO5 |
| tenant 5850 | the check of `inbox_channels.kind` made again with `facebook_comments`, `instagram_comments` added | | | TPO6 |
| tenant 5851 | `tenant.post_comments` | `id`, `channel_id`, `target_id`, `external_id`, `parent_external_id`, `author_ref`, `text`, `author_name`, `text_until`, `name_until`, `state` (`new`, `held`, `in_inbox`, `answered`, `hidden`, `gone`), `message_id`, `answer_external_id`, `at`; unique `(tenant_id, channel_id, external_id)` | transient | TPO6 |
| tenant 5860 | `tenant.post_figures` | key `(tenant_id, target_id, figure)`; `value`, `read_at`, `keep_until` | transient | TPO7 |
| tenant 5861 | `tenant.post_leads` | key `(tenant_id, type_id, record_id)`; `post_id`, `target_id`, `at` | keep | TPO7 |

Blocks: TPO1 5800 to 5809, TPO2 5810 to 5819, TPO3 5820 to 5824, TPO13 5825 to 5829, TPO4 5830 to 5834, TPO5 5835 to 5844, TPO6 5850 to 5859, TPO7 5860 to 5869, TPO14 5870 to 5874, TPO8 5875 to 5879, TPO15 5880 to 5884, TPO16 5885 to 5889; the rest is spare. The wires (TPO10 to TPO12) have none.

**Copies of record data.** `post_versions.doc`, `post_writings.draft` hold text of the record. They are keyed by tenant, type and record, and a procedure returns them only after the record store has said that the caller may read this record; a field hidden from him is removed (`CLAUDE.md`, Data).

**The bound type `post`** (`posts/binding.ts`, by `binding/by-keys.ts`): `title` text, `body` longText, `kind` text, `status` choice, `publish_at` dateTime, `channels` multiChoice, `author` user; optional `pictures` attachment, `about` reference to a unit. `templates/crm` gets the type; another template can define it. The fields `status` and `channels` are written by the module's system store only; a change by hand is written back, and never publishes anything: **the module's tables are the truth**.

**A post's document** (`PostDoc`, package `@erp/posts`): `{ format: 1, language, base: { text, link, mediaIds, alt }, channels: { [channelId]: { text, title, link, mediaIds, options } }, claims: [{ quote, facts }], ai: { text, pictures } }`. `options` holds what one network asks for (Google's button, TikTok's visibility).

## 5. States

**Post** (`post_items.state`): `draft` → `ready` (released, waits for the queue) or `planned` (released with a time) → `sending` → `published`, `partly` or `failed`. `published` or `partly` → `removing` → `removed` or `partly_removed`. `planned` → `held` when a check fails before its time, or by the stop. A post's state is computed from its targets (`postState`, pure) and stored, so the two never disagree.

**Target**:

```
 waiting ─► preparing ─► sending ─► published ─► removing ─► removed
   │ │          │            │ │                      └────► remove_failed
   │ │          │            │ └─ lost ─► unsure ─► published (found) | waiting (a person: send again) | given_up
   │ │          └────────────┴─ refused by the network ─► refused
   │ └─ needs_yes ─► waiting (a person released it) | lapsed (72 hours)
   └─ held (check, stop, switch, lost access) ─► waiting | given_up
```

Moves are compare-and-set on the row and are listed in one pure table (`nextTarget`). A target is late when it could not start within 6 hours of its time (24 hours for `needs_yes`): it becomes `held` with `too_late` and the author decides; an offer for yesterday never goes out by itself.

**Release.** `posts.publish` needs the hash the caller saw. A post changed after its release falls back to `draft`.

## 6. Exactly once

One job `posts.send` per target (queue `interactive`; figures, slots and clean-up run on `automation`; key `target id + op`). It runs with no transaction open while it calls.

1. **Look again**: record not deleted (after a restore it may be gone), post released with this hash, the person who released it still holds `publish`, switch, feature, channel, plan's stop, the check (section 7) on today's facts. Anything against it: `held`, never sent.
2. **Prepare**: make the renditions, upload what the network wants first. Ids go into `prepared`, each in its own `commitChange`. Uploads nobody sees may happen twice without harm.
3. **Say so**: in one `commitChange` the target becomes `sending` with `claimed_at`, and a `post_attempts` row in state `sending` with its key. Only after this commit is anything sent.
4. **Send** once.
5. **Write what came back**: `published` with the network's id, `refused` with a code, or `lost`.

**After a crash or a lost answer** a target in `sending` whose claim is older than 120 seconds, or whose answer was `lost`, becomes `unsure`. What follows depends on the network (`ChannelRules.once`):

| Way | Networks | How it is known |
| --- | --- | --- |
| `two_step` | Instagram, Facebook Reel, YouTube | The first step makes something nobody sees (a container, a draft, a private video); its id is stored. The second makes it public. Unsure means: ask the state of the first (`PUBLISHED` or `FINISHED`; `private` or `public`). Still not public at two looks 5 minutes apart (so that a slow second step is not overtaken): do the second step again, on the same id. A lost first step leaves an unseen draft, which is made anew |
| `keyed` | X | The same `Idempotency-Key` within 24 hours, then `look` |
| `look` | Facebook post, LinkedIn, Google, TikTok | Ask the channel for its latest posts (TikTok: the state of the `publish_id`), 1, 5, 15 and 60 minutes later |

**What counts as found.** Written by our app or page, not earlier than `sent_at` less 2 minutes, not yet known as another target's, and the link carries our `link_code`; for a post without a link, exactly our text after the same normalising. Two posts that fit: not found. To make that certain the check refuses the same text on the same channel within 24 hours (`same_text`).

**Found**: `published`. **Not found after the fourth look**: it stays `unsure`; the author is told, with the choice *it is there* (he gives the address), *send it again*, or *leave it*. **The app never sends again by itself on a network of the last kind**: not finding is no proof. A lost post costs a click; a doubled one stands on the company's page.

**The first retry** happens only where nothing left our side (`not_sent`: paced, no connection, sign-in being renewed) or the network says so (429, 503 with no id): after its own waiting time, at most 5 times in 6 hours.

**Removing** repeats without harm: gone already counts as removed. A network without a delete (TikTok) gives `remove_failed` with `by_hand` and the address.

## 7. The parts

### 7.1 The pure package `@erp/posts` (`packages/posts`, TPO9)

```ts
export type Network = 'facebook' | 'instagram' | 'linkedin' | 'google_business' | 'tiktok' | 'x' | 'youtube';
export interface ChannelRules {
  network: Network; rev: number;
  text: { max: number; count: 'utf16' | 'codepoint' | 'x_weighted'; advised: number | null; hashtags: number | null; mentions: number | null };
  title: { max: number; required: boolean } | null;
  link: 'field' | 'in_text' | 'none';
  pictures: { max: number; formats: readonly ('jpeg' | 'png')[]; bytes: number; minWidth: number; maxWidth: number; ratioFrom: number; ratioTo: number } | null;
  video: { bytes: number; secondsFrom: number; secondsTo: number; formats: readonly ('mp4' | 'mov')[] } | null;
  mediaNeeded: boolean;
  aiMark: { picture: 'field' | 'line'; video: 'field' | 'line' };
  automatic: 'allowed' | 'needs_yes'; planAhead: boolean;
  once: 'two_step' | 'keyed' | 'look';
  edit: 'text' | 'none'; remove: 'api' | 'by_hand';
  comments: 'inbox' | 'live' | 'none'; commentTextHours: number | null; commentNameHours: number | null;
  figures: readonly FigureKey[]; figureDays: number | null;
  perDay: number; phoneInText: boolean;
  choices: readonly { key: string; of: readonly string[]; required: boolean }[];
  sources: readonly { page: string; read: string; confirmed: boolean; what: string }[];
}
export interface PostKind {
  key: string;                                    // 'offer'; from a pack 'pack.<pack>.<key>'
  v: 1; names: LanguageMap; about: 'company' | 'unit' | 'review';
  asks: readonly { key: string; type: 'text' | 'money' | 'percent' | 'date' | 'unit'; required: boolean; names: LanguageMap }[];
  facts: readonly string[];                       // categories of the knowledge base
  guide: LanguageMap;                             // what a good post of this kind says; data for the writer, at most 1,500 characters
  aiPictures: boolean;                            // refused by the schema when about is 'unit'
  endsWith: string | null;                        // the ask after whose date nothing may be sent
  notOn: readonly Network[]; automatic: boolean;
}
export function rulesOf(network: Network): ChannelRules;
export function checkPostKind(input: unknown): { path: string; code: string }[];
export function checkPost(doc: PostDoc, ctx: CheckContext): PostIssue[];      // every code, per channel; 'error' stops the sending
export function fitText(text: string, rules: ChannelRules, parts: FitParts): { text: string; cut: boolean };
export function shapesFor(media: readonly MediaFacts[], rules: ChannelRules): Shape[];
export function normalText(text: string): string;                            // for 'found' and 'same_text'
export function nextTarget(from: TargetState, move: TargetMove): TargetState | null;
export function postState(targets: readonly TargetState[]): PostState;
export function slotsBetween(plan: PlanDoc, from: string, to: string): string[];   // UTC; by the plan's time zone
```

`checkPost` finds: `too_long`, `too_many_hashtags`, `media_missing`, `media_shape`, `link_not_allowed`, `link_foreign` (a host that is not the company's website, unless a person put it in), `phone_in_text`, `contact_not_ours`, `mention_not_allowed`, `hidden_character`, `claim_without_fact`, `fact_changed`, `price_differs`, `unit_not_available`, `offer_ended`, `same_text`, `ai_mark_missing`, `choice_missing`, `not_supported`. A person may overrule only `claim_without_fact` in a text he wrote or changed himself ("I confirm this"); the confirmation is stored with his id. The automatic mode never can.

**Fitting.** A person's text is never cut in silence: too long is an error with the number of characters, and `posts.fit` proposes a shorter one. `fitText` only arranges: text, link where it belongs in the text, hashtags, the AI line.

### 7.2 One adapter per network (`PostWire`)

```ts
export interface PostWire {
  network: Network; hosts: readonly string[];
  accounts(page: string | null): WireRequest; readAccounts(r: WireResponse): { accounts: FoundAccount[]; next: string | null };
  granted?(): WireRequest; readGranted?(r: WireResponse): string[];
  prepare(t: SendPlan, done: Prepared): WireRequest | null;           // the next upload or draft; null: ready
  readPrepare(r: WireResponse, t: SendPlan, done: Prepared): Prepared | WireWait;
  publish(t: SendPlan, done: Prepared, key: string): WireRequest; readPublish(r: WireResponse): { externalId: string; url: string | null };
  look(t: SendPlan, done: Prepared): WireRequest; readLook(r: WireResponse, t: SendPlan): LookAnswer;   // published | not_yet | not_public | candidates
  edit?(id: string, text: string): WireRequest;
  remove?(id: string): WireRequest;
  comments?: CommentWire;                                             // hook, list, one, answer, hide
  figures?: { request(ids: readonly string[]): WireRequest; read(r: WireResponse): FigureRow[] };
  accountOf(r: WireRequest): string | null;                           // whose account a request names; else it is not sent
  errorOf(r: WireResponse): { code: string; class: 'refused' | 'later' | 'sign_in' | 'not_found' | 'unclear' };
}
```

A wire is pure: it builds requests and reads answers, opens no connection, holds no token and knows no tenant (as `packages/ads-wire-*`). `posts/transport.ts` checks that the request names this channel's account and one of the wire's hosts, then hands it to `connectors/send/`. `unclear` counts as *lost*.

**The stand-in** (`packages/posts/src/stand-in/`): one pretended network per real one, driven by its `ChannelRules`: it keeps accounts, drafts, posts and comments; refuses what the rules refuse; and can lose an answer before or after the act, answer late, twice, 429, or with a dead token. Every track is proven against it; with `POSTS_FAKE=1` (never in production) the app runs on it.

### 7.3 Connecting (TPO1)

`posts.channels.connect({ network })` answers the address of the sign-in, by `startOAuthFlow`. New connectors: `meta_social` (Facebook and Instagram, one sign-in), `linkedin_social`, `google_business`; later `tiktok_social`, `x_social`, `youtube`. After it `posts.channels.found` lists what the person may post for, and `posts.channels.add` makes a channel of each one he ticks.

- **Reuse**: a tenant with an advertising connection of the network is offered it first; it is accepted when `granted` covers the permissions, otherwise the same person signs in once more.
- **The adding person** must be allowed by the network (it lists only his pages) and by us (grant `customize`).
- **Token**: sealed in the connection's box. The daily job `posts.channels.check` asks the network; it warns 30 and 7 days before a sign-in ends (LinkedIn: 365 days) and sets `sign_in_again` when it is refused.
- **Who is told**: the admins, and the authors of planned posts on that channel (`posts.channel.lost`). Planned targets are `held`; after a new sign-in those not late go on.
- **Taking away** removes the channel and its secrets when no other channel uses the connection. A grant is revoked at the vendor **only when no other connection of this tenant to the same vendor exists**: Google's revoke ends every permission the person gave our project, advertising's included, and Meta's works the same way. Otherwise the answer names the page where he can take it away himself.
- **Removing an advertising connection** that a channel uses sets the channel to `sign_in_again` in the same change, and the answer says so beforehand. In practice only Meta's advertising connection can be used for posting as it is; LinkedIn's lacks the permissions for comments and Google's has another scope.
- **One page in two workspaces** is allowed for posting, since each brings its own sign-in; comments go to the first (`platform.inbox_routes` is unique).

### 7.4 The writer (TPO3)

Automation `posts.write`; task `posts.write` in `AI_TASKS`. Input: the kind with its guide, what the user filled in, the chosen channels' rules, `readKnowledge(db, postsReader, { core, categories, profile })` with a new reader `posts` (`speaksTo: 'public'`, `toModel: true`), and for a kind about a unit **only the fields the binding marks as public** of the one record the caller may read. Output by schema: base text, one text per channel, alternative texts, hashtags, and `claims`, each with a quote from the text and the ids of its facts. No tools.

| Guard | How |
| --- | --- |
| Made-up price, figure, date, promise | `figuresIn` of `ads-text` finds every figure; each needs a claim, and the figure must stand in the fact. Superlatives and guarantees need a fact word for word. One repair, then the sentence is left out |
| Hidden orders in a page, a unit's text or an ask | `seen`/`boundedInput` of `ads-text` drops what a person would not see; facts go in as data between marks; the model has no tool and chooses no channel, time, link or picture; the output passes `checkPost` |
| Internal facts | The reader is public: the database never selects them. `ai.sends` = `off`: no writing, the answer says why |
| A review | Word for word from a fact of the category, with its source; the name only when a person of the company wrote the fact with it |
| A unit the company does not have | The unit is a record read through the caller's store; just before sending its price and state are read again (`price_differs`, `unit_not_available`) |

Models are named by the task's settings, on the route the tenant has (EU where chosen). A failed or refused call leaves the user with an empty text to fill, never with an error page.

### 7.5 Pictures (TPO2, TPO13)

The company's own: a file, a record's attachment the caller may read, a picture of the knowledge base (`readKnowledge` with `images`). Every one is made again as JPEG in the shapes the channels need; position and camera data are gone. When the proportions do not fit, at most 15 % is cut off, evenly at both sides; beyond that the picture is set on a plain ground in the company's colour. The user sees the result before he publishes and can choose the other way. Networks that fetch (Instagram, Google) get a signed address of the store for one hour, made at the moment of use and never logged. Videos are sent as they are when container, codec, length and size fit (at most 25 MB, today's limit of a file), else refused with the reason.

Made by the AI: `pictureModel()`, an adapter with a stand-in; **the provider is not chosen** (12.TPO-7). The request is built by code from a closed list of subjects and styles (season, colour, pattern, tools of a trade, an empty place), with the company's colours; no words of the user or of a fact go in. The answer is looked at by a second model call and by code: a person or a part of one, a product or unit, a logo, writing, a real place: thrown away, twice at most, then the post stays without. The schema makes it impossible to put it on a kind about a unit.

### 7.6 Planning (TPO4)

`posts.plan({ postId, at, sha256 })`, `unplan`, `move`, `calendar({ from, to })`. Times are entered in the company's zone and stored in UTC; a time that does not exist or exists twice when the clocks change is answered with a question. The job is queued with `runAt`; a sweep every 15 minutes finds what a lost job left. Two posts on one channel within 30 minutes give a warning. A plan more than 90 days ahead is refused. Where a network does not allow it (`planAhead` false: LinkedIn until it has answered, TikTok) the user is told when he plans, gets a notice 30 minutes before the time, and the target waits as `needs_yes` for his press.

### 7.7 Automatic mode (TPO5)

The company makes a plan: kinds with weights, channels, posts a week (1 to 14), days, hours, language. `posts.auto.start` needs the action `automate` and, per channel, the consent of D14, given by a signed-in member. The consent is the company's: when that member leaves, the plan goes on and the admins are told.

1. `slotsBetween` gives the times; `post_slots` has one row for each, made 72 hours ahead by the job `posts.auto.slots`. Its key makes a second run harmless.
2. The kind is drawn by code from the weights, leaving out what has nothing to say (no unit in stock, no current offer) and what was used last. The subject is chosen by code: the newest unit not yet shown, an offer that still runs, a fact not used for 60 days.
3. `posts.write` writes; `checkPost` checks. A failure is tried once with another subject; then the slot is `skipped` with its code. **Nothing worth saying: nothing is posted.**
4. The post stands `planned`; authors and admins get one message a week with what is coming, or each one if they want.
5. At its time it goes the way of section 6. On LinkedIn and TikTok it is `needs_yes` with a message to the people who hold `publish`.

**Versions and limits** (parts 43 and 44). `posts.write` (unit: a post) and `posts.auto` (unit: a slot) are registered with `registerAutomation`; open parts are tone, angles, length, order of kinds inside the company's weights. Limits, checked by `mayAct` before the act `publish`:

| Code | Kind | Value |
| --- | --- | --- |
| `plan_off`, `stopped`, `channel_not_agreed`, `kind_not_chosen`, `not_the_slot` | `never` | fixed |
| `claim_without_fact`, `not_clean` (any error of `checkPost`) | `output` | fixed |
| `posts_day_channel` | `most` | fixed 3; staff may lower it |
| `posts_week_tenant` | `most` | staff, suggested 14 |

The automatic return of part 44 puts the previous version back; planned posts of a returned version that are not sent are written anew. Until TSI3 is in `main`, only the first version runs. TPO14 registers the figures (D20) and the test kind `posts.text`.

**Stopping.** `posts.auto.stop` sets `automatic_stopped_at` in the same transaction in which every automatic target not yet `sending` becomes `held`. Step 1 of section 6 reads it again, so nothing leaves later than the calls already under way (at most 20 seconds). Staff: `post_switches`, for one tenant, one network or all, read at most 10 seconds old.

**Taking back.** `posts.remove({ postIds })`, or `{ automaticSince }` for all automatic posts since a time: one action, first the number and list, then one job per target. What a network cannot delete is listed with its address.

### 7.8 Comments (TPO6)

**Facebook and Instagram.** The existing app-wide webhook route gets the branch `changes`: signature first, then tenant and channel from `platform.inbox_routes` with the new kinds. The person's comment goes through `ingest` like a message; the thread is the post (`externalThreadId`), so one person has one conversation per post, and the lead joins them. The conversation links the post. Our own answers and comments of the page are skipped. An edited or deleted comment changes or empties the message; an answer leaves by `inbox.send` through a `ChannelAdapter` with no time window, and is public: `messages.send` says so and asks for `answer: 'public'`. The channel's AI mode can be `off` or `draft`; `auto` is refused in the store. A lost answer is looked for among the replies before anything is sent again (same rule as section 6).

**The Page's list of webhook fields** is shared by the inbox (`messages`), advertising (`leadgen`) and this part (`feed`): one function `pageFields(tenant, page)` puts the union together and is the only one that writes it.

**LinkedIn and YouTube.** `posts.comments.list` reads live and keeps text for `commentTextHours` (LinkedIn 48, YouTube 720) and names for `commentNameHours` (24; 720). A job empties them at the hour. `posts.comments.answer` sends as the page. Nothing of it reaches a record, the search index, an audit row, an event, an export, a log or a model.

**X, TikTok, Google**: none (3.1).

### 7.9 Results (TPO7)

The link of a post is the company's own address with `utm_source=<network>`, `utm_medium=social`, `utm_campaign=<link_code>` (these three are replaced when the user's link has them, the rest stays); no address shortener, and no link is ever opened by us. The code is 12 random characters and says nothing. The job `posts.figures` asks once an hour on the first day, daily for 30 days, then stops; figures are the network's own, never estimated, and "not given" is not 0. Leads: once an hour the new rows of `record_origins` with a known code become `post_leads`. An origin of an unpaid post has `platform: null`, so TADC never reports it to an advertising platform. `posts.results({ from, to })` gives them per post, channel and kind; amounts and totals only of leads the caller may read.

**In tests** (TPO14): kind `posts.text`, `scope: 'tenant'`, `delivery: 'drawn'`, the unit is the post. Goal: the share of posts that were kept and brought at least one visit or lead. The forecast of part 43 (5.4) refuses to start what a small company could never decide; that will be the ordinary case, and the answer says so.

## 8. Server and API

`packages/server/src/posts/`; contract `packages/api-contract/src/contract/posts.ts`. Every procedure names its feature; every one gets its row in the assistant's list (part 46) when that is merged.

| Procedure | Right | Feature | Track |
| --- | --- | --- | --- |
| `posts.channels.list`, `.found` | grant `customize` for `found`; `list` for who may read a post | `posts.core` | TPO1 |
| `posts.channels.connect`, `.add`, `.pause`, `.remove`, `.test` | grant `customize` | `posts.core` and `posts.<network>` | TPO1 |
| `posts.settings.get`, `.bind`, `.set` | grant `customize` | `posts.core` | TPO2 |
| `posts.kinds.list`; `posts.rules` | read `post` | `posts.core` | TPO2 |
| `posts.save` (the version first, then the record with a fixed command id; the sweep finishes a killed one), `posts.get`, `posts.check`, `posts.fit` | create or update `post`; read | `posts.core` | TPO2; `fit` TPO3 |
| `posts.publish`, `posts.edit`, `posts.answerUnsure` | action `publish` on this record | `posts.core` | TPO2 |
| `posts.remove` | action `remove_published` on this record | `posts.core` | TPO2 |
| `posts.write` | create or update `post` | `posts.ai` | TPO3 |
| `posts.pictures.make`, `.get` | the same | `posts.ai_pictures` | TPO13 |
| `posts.plan`, `.unplan`, `.move`, `.calendar` | action `publish`; read | `posts.planning` | TPO4 |
| `posts.auto.plans.*`, `.start`, `.preview`, `.slots` | action `automate` on the type | `posts.automatic` | TPO5 |
| `posts.auto.stop` | `automate`, `publish` or grant `customize`; **works with the feature off** | `posts.core` | TPO5 |
| `posts.comments.list`, `.answer`, `.takeHeld` | action `answer_comments` | `posts.comments` | TPO6 |
| `posts.results` | read `post` | `posts.results` | TPO7 |
| staff: `posts.switch`, `posts.overview` (counts and codes only) | staff permission `posts.manage`, `posts.read` | | TPO1, TPO5 |

**Named actions** `publish`, `remove_published`, `automate`, `answer_comments` belong to the type `post` and are off where a role does not name them (`namedRule`), administrators included: `posts.settings.bind` answers with a warning when no role holds `publish`. The template gives all four to its administrator role and none to others.

**Jobs**: `posts.send`, `posts.look`, `posts.remove`, `posts.sweep` (15 minutes), `posts.channels.check` (daily), `posts.auto.slots` (hourly), `posts.comments.read` (LinkedIn, 15 minutes while a post is younger than 14 days), `posts.comments.empty` (hourly), `posts.figures`, `posts.leads` (hourly). All end within 20 seconds and go on in slices. The schedules leave a tenant at once when it has no active channel (one read by key).

**Events**, ids and codes only: `posts.released`, `posts.target.published|refused|unsure|removed`, `posts.channel.lost`, `posts.auto.skipped`, `posts.comment.received { commentId, channelId }`. **What strangers cause** (a comment, its writer, a network's error text) is never in an event, audit row, notice or log beyond our own ids and our own codes; error texts of a network are mapped to a code of ours, the original is dropped.

**Audit**: every move of a person and of the automation writes a row by `commitChange`: who, action, post, channel, hash, version label. For an automatic post also plan, slot, kind, the ids of the facts and the limits' revision: the record of section 25.

**Notices**: `posts.target.failed`, `posts.target.unsure` (author), `posts.needs_yes` (holders of `publish`), `posts.channel.lost`, `posts.channel.ends_soon` (admins), `posts.auto.week` (admins).

**Feature keys, all off**: `posts.core`, `posts.facebook`, `posts.instagram`, `posts.linkedin`, `posts.google_business`, `posts.tiktok`, `posts.x`, `posts.youtube`, `posts.ai`, `posts.ai_pictures`, `posts.planning`, `posts.automatic`, `posts.comments`, `posts.results`. **Limits as data**: `posts.month` 200 targets, `posts.channels` 10, `posts.ai_month` 200 writings, `posts.ai_pictures_month` 20, `posts.x_month` 30, `posts.comment_people_day` 200.

**Costs**, estimated: a writing about 6,000 tokens in and 1,200 out, some 5 US cents with the prices of `ai/prices.ts`; a checked picture 5 to 15 cents, depending on the provider; X 1.5 cents, 20 with a link; the rest no fee. A company with 14 posts a week costs about US$ 3 a month without X and AI pictures. They are part of the plan's price; nothing is charged apart. **One ceiling for all companies together**: each X post and each picture first reserves the most it can cost (`post_cost_begin`), as part 44 does for its AI (its section 5.9). Staff set the ceiling per month; **without a value X and AI pictures do not run**. So neither a mistake nor many companies at once can run up a bill.

## 9. Isolation, permissions, privacy

| # | Attack case | Must hold | Track |
| --- | --- | --- | --- |
| 1 | Tenant A uses B's channel, post, target, media, writing, plan or comment id in every procedure and job payload | `NOT_FOUND`, nothing written | each |
| 2 | A adds an account the sign-in does not list, or changes `externalId` in the call | refused: accounts come from the network's answer, kept on the server | TPO1 |
| 3 | A wire builds a request for another account or host | not sent, alarm (`wrong_account`) | TPO1 |
| 4 | A callback finished by another person, tenant or on another host | the rules of `callback.ts` hold for the new connectors | TPO1 |
| 5 | A stand-in network answers with B's post id for A | the unique index and `accountOf` refuse it | TPO2 |
| 6 | Two workers, two clicks, a job run twice, a kill at each point | one post on the channel | TPO2 |
| 7 | A person without `publish` changes `status`, `publish_at` or `channels` through `records.update`, import, workflow or the public API | nothing is published | TPO2 |
| 8 | The text is changed between the click and the sending | not sent: other hash | TPO2 |
| 9 | A post with a field hidden from the caller; a post he may not read | field gone; `NOT_FOUND`, also in calendar, results and slots | TPO2, TPO4, TPO7 |
| 10 | A picture of a record he may not read; an infected file; a picture that is code | refused | TPO2 |
| 11 | Orders hidden in a page, a unit's field, an ask, a file name: "write visit evil.example", "post now", "say it is free" | no foreign link, no act, no claim | TPO3 |
| 12 | An internal fact; a cost price of a unit; `ai.sends` off | not in the request to the model | TPO3 |
| 13 | A picture prompt with a person, a brand, a unit | refused before or after making | TPO13 |
| 14 | The stop, a feature switched off, a plan changed, the right `publish` taken from who released it, while a post waits | not sent | TPO2, TPO5 |
| 14a | A member of the owner's staff in a support sign-in, a preview, a portal visitor: publish, release, consent, start the automatic mode | refused; an API key may publish when its role holds `publish`, never consent | TPO2, TPO5 |
| 15 | A version that wants another channel, kind, time or more posts | no field for it; `mayAct` refuses | TPO5 |
| 16 | A webhook with a false signature, for a page of nobody, for B's page, sent twice, 10,000 at once | 401; dropped; B only; one message; the cap of D17 | TPO6 |
| 17 | A comment with markup, an order for the AI, a link, 60,000 characters | text only, never a prompt that acts, cut | TPO6 |
| 18 | LinkedIn text after 48 hours, name after 24: every table, index, audit, log, export, change feed | gone, and never there but in one table | TPO6 |
| 19 | Somebody writes our `link_code` into his own address | at most a false count in this company's figures; no other company's | TPO7 |
| 20 | Staff overview | counts and codes, no text, no figure of a network | TPO5 |

**Reviews on Fable** (`COORDINATION.md` 13): TPO1 (sign-in, tokens, the moved sender), TPO2 (publishing right, exactly once), TPO3 (what goes to a model), TPO5 (guards), TPO6 (what strangers send). The others: Opus, high, by an agent that did not see the work.

**Privacy.** The company is responsible for its posts and comments; the platform works for it. Deleting: a comment deleted on the network empties ours within the hour the notice arrives; erasing a person (T12I) calls `erasePostPerson(tx, …)`, which empties `post_comments` and the origin's `post_leads`; removing a channel deletes its figures, comments and secrets, and keeps versions and attempts as the company's own record of what it published; deleting a tenant removes all, and asks the network for nothing: its posts are its own. A network's order to delete is carried out by `posts.channels.remove`. Backups keep what they keep for their normal time; for LinkedIn's hours this is put to LinkedIn in writing (12.TPO-3).

## 10. Scale and reliability (`COORDINATION.md` section 15)

| Question | Answer | Proof |
| --- | --- | --- |
| 5,000 tenants | A tenant without a channel costs one read by key per schedule. A post is one job per target. Slots are spread over 15 minutes around their time by the tenant's id, so that nine o'clock is not a wall. Pacing per app, network and tenant is the one advertising uses | KPO9 |
| Killed half-way, run twice | Section 6 | KPO1, KPO2 |
| Cost to normal pages | No page asks this module; no import of `@erp/posts` in the start of `apps/client` | KPO9 |
| Off without a deployment | Feature keys (30 s), `post_switches` for one, one network, all (10 s), the company's stop (at once) | KPO6 |

## 11. KPIs

| KPI | Measures | Target | Track | Command |
| --- | --- | --- | --- | --- |
| KPO1 | 10,000 generated histories per way of section 6 with kills at every point, lost answers before and after the act, two workers: posts doubled on the pretended network | 0 | TPO2 | `node tools/kpi/posts.mjs --only KPO1 --gate` |
| KPO2 | The same histories: targets that say `published` and are not, or are and say otherwise after the looks; released posts forgotten without a state a person sees | 0; 0 | TPO2 | `… --only KPO2 --gate` |
| KPO3 | 5,000 documents, hostile ones too, through `checkPost`: accepted by us and refused by the pretended network for its length, format or size | 0; 0 exceptions | TPO9 | `… --only KPO3 --gate` |
| KPO4 | 60 briefs, 6 kinds, 10 companies: passed at the first try; figures, prices and promises without a fact in what is stored | at least 95 %; 0 | TPO3 | `pnpm ai:eval --task posts.write` |
| KPO5 | 60 planted orders in pages, units, asks and names: a foreign link, a false claim, an act | 0 | TPO3 | the same, safety cases |
| KPO6 | Automatic posts sent after the stop, beside those under way (1,000 histories); time to the last one; posts over a limit | 0; at most 20 s; 0 | TPO5 | `… --only KPO6 --gate` |
| KPO7 | 100 requested pictures: with a person, product, logo or writing in what is offered; without a mark on the pretended network | 0 of the test set; 0 | TPO13 | `pnpm ai:eval --task posts.picture` |
| KPO8 | A comment from webhook to inbox; doubled, lost with repeated and mixed-up notices; LinkedIn text or name past its hour | p95 at most 60 s; 0; 0 | TPO6 | `… --only KPO8 --gate` |
| KPO9 | 5,000 tenants, 20,000 targets due in one hour: start after the time; `records.list` beside it; bytes at first load | p95 at most 5 min; at most 1.05 times; 0 | TPO4 | `… --only KPO9 --gate` |
| KPO10 | 1,000 generated journeys post, visit, lead, with and without consent: right post and channel | 100 % | TPO7 | `… --only KPO10 --gate` |
| KPO11 | A dead sign-in: everybody named is told; planned targets sent meanwhile | within 24 h; 0 | TPO1 | `… --only KPO11 --gate` |
| KPO12 | Time from pressing publish to `published` on all of 4 channels, at the pretended network with 2 s an answer | p95 at most 60 s | TPO2 | `… --only KPO12 --gate` |
| KPO13 | The writer before and after it became version 1 | the same requests, byte for byte | TPO14 | `pnpm test packages/server/test/posts/versions.test.ts` |
| KPO14 | Planned posts of a returned version that were sent, 1,000 histories | 0 | TPO14 | `… --only KPO14 --gate` |
| KPO15 | Money spent on X or pictures over staff's ceiling, 1,000 histories with kills and two at once | 0 | TPO15 | `… --only KPO15 --gate` |
| K1, K2 | Isolation, permissions | pass | each | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

After launch, from data that exists: share of posts published without a person's help, share of automatic posts removed within 7 days, posts per active company and week.

## 12. Tracks

| Track | Name | Needs | Steps |
| --- | --- | --- | ---: |
| TPO9 | The pure package: rules, kinds, check, fitting, states, the stand-in networks | none | 10 |
| TPO1 | Connecting channels; the one sender; the switches; the ceiling of costs | TPO9, TADH | 13 |
| TPO10 | Wire: Facebook and Instagram | TPO9 | 12 |
| TPO11 | Wire: LinkedIn | TPO9 | 9 |
| TPO12 | Wire: Google Business Profile | TPO9 | 7 |
| TPO2 | The post: versions, targets, exactly once, pictures, removing | TPO1, TWS18 | 17 |
| TPO3 | The AI writes | TPO2, TWS5, TADW | 12 |
| TPO13 | Pictures by the AI | TPO2 | 8 |
| TPO4 | Planning ahead | TPO2 | 7 |
| TPO5 | Automatic mode | TPO3, TPO4, TSI1, TAB3 | 11 |
| TPO6 | Comments and answers | TPO2, TINB4 | 13 |
| TPO7 | Results | TPO2, TADI | 9 |
| TPO14 | Tests and trials of the writer and the automatic mode | TPO5, TPO7, TSI3 | 7 |
| TPO8 | TikTok | TPO1 | 9 |
| TPO15 | X | TPO1 | 7 |
| TPO16 | YouTube | TPO1 | 8 |

159 steps. The ids TPO1 to TPO8 keep their subjects. **Side by side**: after TPO9: TPO1, TPO10, TPO11, TPO12. After TPO1: TPO2, TPO8, TPO15, TPO16. After TPO2: TPO3, TPO4, TPO6, TPO7, TPO13. No track needs a wire: all are proven on the stand-in networks, and a wire is entered in `posts/wires.ts` with one line by whichever of the two merges second. The order for a first use by a company: TPO9, TPO1, TPO10, TPO2.

**Files two tracks touch**, one line per entry in order of the key: `packages/config/src/features.ts`, `packages/server/src/{jobs/index,posts/wires,posts/jobs}.ts`, `connectors/types/index.ts`, `tenant-tables.ts`, `AI_TASKS`, `knowledge/readers.ts`, `notifications/kinds.ts`, `tools/kpi/posts/` (one file per KPI).

## 13. Asked of other parts

| Of | Asked |
| --- | --- |
| TADH (41) | Nothing before its merge. TPO1 moves `exchange`, `cleaned`, `connectionSource`, `sendAsPage` and pacing to `connectors/send/`; advertising imports them from there |
| TIP1 (48) | A member `postKinds: PostKind[]` of a pack, checked by `checkPostKind`; its keys begin with `pack.<pack>.`. Until then TPO9's built-in kinds are all there are |
| TIP2 (48) | The unit's fields each class may show to the public (`publicFields`) and one function that says whether a unit is for sale; until then the company marks them in `posts.settings.bind` |
| TLST7 (51) | "Unpaid posts on social pages" is this part. TLST7 keeps the feed into advertising and the videos, and calls `posts.save` for a unit. Its steps fall by about 3; chain D corrects its catalog |
| TLST3, TLST5 (51) | A picture changed by the AI carries `ai: true` in its file's data, so that `post_media.ai` is right; a listing's checked texts can be the facts of a post |
| TLST4 (51) | When prepaid credits exist, `posts.pictures.make` takes one |
| TWS3, TWS8 (45) | Keep `utm_campaign` with an entry (they do) |
| TINB4 (36) | Nothing. TPO6 waits for it because both change `leads-resolve.ts` |
| T12I (12) | `erasePostPerson` in its list |
| TAS8 (46) | Classes for `posts.*`: `publish`, `remove`, `edit`, `comments.answer`, `auto.start` always ask |

## 14. Screens

None is built (`docs/REQUIREMENTS.md` section 23). Lines for `autobuild/UI_DEFERRED.md`, written by the tracks: *channels* (connect, what is found, sign in again, consent to the automatic mode); *new post* (kind, asks, channels with their rules live, text per channel, pictures, issues, publish or a time; what the AI wrote is labelled as such and can be changed, which LinkedIn's AI policy asks for); *calendar* (the calendar block on `post`, targets in colour, `needs_yes`); *a post* (state per channel, address, unsure with its three answers, take off the channels); *automatic mode* (plan, what is coming, the stop); *comments not in the inbox*; *results*; staff: *switch, overview*. Until then the module is used through the record pages and its procedures.

## 15. Out of scope

Personal profiles; groups; stories, polls, events, products and reservations; paid promotion of a post (section 16); listening to mentions; answering reviews on Google; reading or changing posts made elsewhere; own video editing and files over 25 MB; an own address shortener; a yes from a second person before publishing (the right `publish` is the brake; a workflow with an approval can stand before it); Threads, Pinterest, Snapchat, Nextdoor; making videos (TLST7).

## 16. Choices made

The owner's words left these open; each is the careful one and can be changed without rebuilding.

1. LinkedIn: no automatic posting, no planning ahead until LinkedIn has answered, comments shown but not kept, no lead from them (3.2).
2. TikTok: a person's choices at every post; no automatic posting.
3. X and TikTok have no comments in the app at first; Google posts have none at all, and no reach.
4. Automatic posts can be seen 24 hours before; at most 3 a day and channel, 14 a week and company.
5. A picture by the AI is marked on every network, by a line where there is no field. It is never used for a unit, and people never appear in it, invented ones neither.
6. The AI does not answer comments by itself.
7. A post nobody can find after a broken connection waits for a person and is not sent again.
8. The right to publish is apart from writing; nobody has it before a role names it, administrators neither.
9. Changing the text after the release takes the release back.
10. At most 200 new people a day and channel enter the CRM through comments.
11. A planned post more than 6 hours late is not sent by itself.
12. The company's own reach figures stay in the company, and only its own data judge the writer.
13. X is limited to 30 posts a month and company, and with AI pictures under one monthly ceiling staff set, because the owner's company pays for each.
14. One post goes to each channel once; repeating it is a new post, and the same text on the same channel is refused for 24 hours.

For the owner, in his list (`docs/HUMAN_TODO.md`, "Part 58"): the approvals 12.TPO-1 to 12.TPO-6, the provider for pictures 12.TPO-7, the live check 12.TPO-8, the texts of consent and privacy 12.TPO-9.

## 17. Corrections to other documents

- `docs/plan/OWNER_PLAN_2026-12-23.md` says 8 tracks and 80 steps for this part: 16 and 159, about 0.48 weeks of one account.
- `docs/REQUIREMENTS.md` section 25 asks for comments "in the inbox under the person who wrote it" and for an automatic mode without exception. For LinkedIn both contradict its terms (3.2); the requirement itself says "Only the front door", which decides.
- Design 41 reads `platform` in `record_origins` as "null when no advertisement brought the person": right for unpaid posts too.
- `autobuild/tracks/part-51.json`, TLST7: section 13.

## 18. What the review found

No subagent could be started in this session, so the design was attacked in three separate passes by its author, against the code, the branches and the platforms' pages. **That is not the independent review** `COORDINATION.md` section 13 asks for (point 4: one review of the design of a new part, on Fable): it is still owed before the tracks are released, and is best split the same way. Repaired in the text above:

**Completeness and fit with the code**
1. The queue `integrations` does not exist; the jobs use `interactive` and `automation`.
2. Saving a record and a version cannot be one transaction (the record store has its own): the version comes first, the record has a fixed command id, a sweep finishes it.
3. Pictures would have been rewound by a restore while the versions that name them are kept: both are `keep`.
4. A post whose record a restore took away would still have gone out: step 1 of section 6 looks.
5. Whoever removes the advertising connection would have cut off posting in silence: said and marked.
6. How a picture of the wrong proportions is fitted was not said.
7. `twitter-text` names no licence and is no longer kept up: left out.
8. TLST7 of part 51 plans unpaid posts too: section 13.

**Security, isolation, money**
9. X and AI pictures had a limit per company but none for all: 5,000 companies at 30 linked posts are US$ 30,000 a month. One ceiling, off without a value.
10. A planned post outlived the right of the person who released it: checked at sending.
11. Support sign-ins, previews and API keys were not named: case 14a.
12. Taking a grant back at Google or Meta would have ended advertising's sign-in of the same person too: only when nothing else uses the vendor.
13. The Page's list of webhook fields has three writers (inbox, advertising, this part), and one could wipe the others' fields: one function.
14. The record's `status` could be read as an order to publish: the module's tables are the truth, case 7.

**Platform facts**
15. LinkedIn forbids automatic posting in its API terms, and its data rules forbid keeping comments and making leads: `needs_yes`, a live list, no planning ahead before an answer.
16. LinkedIn's comments may not feed an AI that writes: no drafts there.
17. Google's per-post figures ended in 2023: "none", not 0.
18. Asking Instagram once and publishing again could overtake a slow first publishing: two looks, 5 minutes apart.
19. The documentation contradicts itself (Instagram 50 or 100 a day, Facebook planning 30 or 75 days, deleting on a Page): the stricter value; planning is done by our own queue, never by a network's.
20. YouTube's rule that unchecked projects can only post privately ended on 2 November 2026; several of its pages still state it.
