
# Audit of the plan documents against the owner's answers (read-only; nothing changed, built or committed)

## Verdict in short

The suspicion is confirmed. Commits 0375040 and 124ac99 touched only `REQUIREMENTS.md`, `OPEN_QUESTIONS.md`, `HUMAN_TODO.md`, `DECISIONS.md`, decision 023, `README.md` and `RUNBOOK.md`. `ROADMAP.md`, the five plan documents and 16 of the 28 decision records still treat answered questions as open.

- **Where an answer equals the old default** (B1, B4, B6, C4, C7, C9, D3, D8), only the "open question" label is stale.
- **Where an answer changed the default** (B3, C2, D2, D4, D6) or was never planned for (B2, B5), the plan now describes the wrong work. Those are the 10 MAJOR findings.

Abbreviations (all absolute):

| Short | File |
| --- | --- |
| REQ | `/home/user/System_infra/docs/REQUIREMENTS.md` |
| OQ | `/home/user/System_infra/docs/OPEN_QUESTIONS.md` |
| TODO | `/home/user/System_infra/docs/HUMAN_TODO.md` |
| RUNBOOK | `/home/user/System_infra/docs/RUNBOOK.md` |
| SPEC | `/home/user/System_infra/docs/SPEC.md` |
| BUILT-ARCH | `/home/user/System_infra/docs/ARCHITECTURE.md` |
| ROADMAP, P-ARCH, DM, STACK, COSTS, RISKS | `/home/user/System_infra/docs/plan/` + `ROADMAP.md`, `ARCHITECTURE.md`, `DATA_MODEL.md`, `STACK.md`, `COSTS.md`, `RISKS.md` |
| Dnnn | the decision record with that number in `/home/user/System_infra/docs/plan/decisions/` |

Decision records cited: `002-front-end-rendering-routing-design-system.md`, `004-hosting-and-runtime-topology.md`, `005-database-engine-and-host.md`, `006-tenancy-and-isolation.md`, `007-storage-of-custom-record-types-and-fields.md`, `008-large-tables-and-the-per-user-database-question.md`, `009-configuration-engine-versions-layers-rollout.md`, `011-admin-boundary-control-plane-workspace-builder.md`, `012-permission-engine-and-enforcement-points.md`, `013-client-data-layer-and-sync.md`, `014-sign-in-sessions-and-identity.md`, `015-hostnames-custom-domains-tls.md`, `016-background-jobs-and-workflow-engine.md`, `018-staff-script-sandbox.md`, `019-billing-entitlements-metering.md`, `022-search-and-reporting.md`, `023-ai-layer.md`, `024-erp-core-primitives.md`, `025-operations-security-recovery-compliance.md`, `027-independent-review.md`, `028-languages-and-translation.md`.

Every line cited below was re-read after the first pass.

---

## MAJOR findings

### 1. Recovery from the loss of a region: the plan builds "within a day", the owner requires 4 hours (D4)
- **Truth:** REQ:107 "**back online within 4 hours**, including when a whole hosting region is lost (D4)".
- **Conflicts:**
  - ROADMAP:214 "Losing the whole Frankfurt region is open question D4; its default is "back within a day""
  - ROADMAP:216 "back in another EU region from those copies within a day"
  - ROADMAP:217 and :602 standby "offered as a priced enterprise option (D4)"
  - ROADMAP:137 and :616 recovery part "before the first enterprise contract" / "with the first enterprise prospects"; also :561
  - P-ARCH:262 "for the loss of a whole hosting region, up to a day"
  - STACK:139 "the default of open question D4 (up to a day, …; a standby region as a priced enterprise option)"; STACK:75 "a nightly independent copy outside Frankfurt"
  - COSTS:258 "Up to a day by default (open question D4)"; COSTS:259 and :270 standby "A priced enterprise option (D4), not in the totals"
  - RISKS:88 "up to a day by default"; RISKS:92 "Recovery from the loss of a region within a day is a target that has **not been proven**"
  - D004:131 "whether the 4 hours also cover the loss of a whole region is open question D4"
  - D005:63 "within 24 hours is a target, not a promise"
  - D025:3, :16 "Default: **up to a day** at launch", :27 "24 hours or less while nightly copies are used", :28, :153–155, :182–183
  - D027:6
- **Why it is wrong work:** the plan itself says a nightly-copy procedure cannot do it. D025:155: "Restoring a database of several hundred gigabytes from an export can by itself take most of a day." COSTS:259 says recovery "within hours" needs the standby region, which "Roughly doubles the database cost it covers". That is about $330 / $1,460 / $6,290 a month on COSTS:89's Neon line, outside the totals.
- **Also missing at launch:** RISKS:92 "At launch there is one region, one database and no standby". TODO has no item for it; item 12.9 (TODO:378) times a same-region restore only.
- **Fix:** rewrite S7's recovery part as a continuously updated standby (databases and files) in a second EU region with a failover rehearsed and timed under 4 hours. State the data-loss window for a region loss. Move its trigger to before the first paying customer, or record the owner's acceptance of an interim gap. Put the cost in the COSTS totals and update every line above.

### 2. Uptime in contracts: the plan says "no contractual figure at launch", the owner promises 99.9 % with service credits from launch (B3)
- **Truth:** REQ:107 "The 99.9 % is **promised in customer contracts from launch, with service credits**"; TODO:354–357 (item 12.3) writes it into the terms.
- **Conflicts:**
  - ROADMAP:238 "(open question B3: no contractual figure at launch)"
  - P-ARCH:262 "no figure is promised in contracts at launch (B3)"
  - STACK:139 "99.9 % is a design target, measured and published, not a contract (open question B3)"
  - COSTS:251 "design targets, measured and published, not a contract"; COSTS:255 "Vercel Pro and Render below Enterprise make no uptime commitment, which is why the figure is a target"; COSTS:271 Vercel Enterprise "Only if a customer requires it"
  - RISKS:88 "No uptime figure is promised in contracts at launch"; RISKS:134
  - D004:131 "by default no contractual figure until a year of measurements shows the target holds"; D004:185
  - D025:3, :15, :24 "Availability promised in contracts | None at launch", :35, :182, :191
- **Knock-on gaps:**
  - Item 12.3 must define "how it is measured", but uptime checks and the status page are "Not built (S8)" (STACK:136), and S8's trigger is "A few hundred tenants" (ROADMAP:138).
  - No group or checklist item computes or issues credits.
  - COSTS has no line for credits or for a hosting plan with an uptime commitment.
  - RISKS has no risk for a contractual promise resting on vendors that give none.
- **Fix:** update the lines. Move the uptime check and status page from S8 to a checklist item before the first paying customer. Add a credit procedure (a runbook step with a Stripe credit note at first), a COSTS line and a RISKS entry.

### 3. The "cannot be met" table the owner accepted (D9) contradicts the owner's other answers
- **Where:**
  - RISKS:134 "no contractual figure at launch (…B3); recovery from the loss of a region marked unproven until rehearsed (D4); a standby region as a later, priced option"
  - RISKS:135 "Above the ceiling staff move the type to its own table (S10), typically on a dedicated database"
  - RISKS:137 "The owner is asked to accept the rows of this table…: open question D9"
  - RISKS:129 "is open (…C7)"
- **Conflicts with:** REQ:107 and REQ:53. REQ:181 says "the departures are accepted as `docs/plan/RISKS.md` lists them", so the source of truth points at two rows that contradict it.
- **Fix:** rewrite rows :134 and :135 to the B3, D4 and D2 answers, and say in :137 that the table was accepted on 7 December 2026. The rewrite only narrows the departures, so it needs no new consent, but it should be recorded.

### 4. Very large record types: the plan has staff move them, the owner wants it automatic (D2)
- **Truth:** REQ:53 "moves to its own table **automatically**: the platform detects it and prepares the move, and staff at most confirm it with one click in the admin app".
- **Conflicts:**
  - ROADMAP:252, the whole of S10: "An online copy into a typed table created for that record type, then a switch of its storage setting." No detection, no preparation, no confirm screen, sized 1–2k lines.
  - ROADMAP:155 "The trade-off the owner is asked to accept is open question D2"
  - DM:181 "(S10) is a staff operation"; DM:210 "staff move the type to its own table"
  - P-ARCH:291 "typed tables, created by migrations only, … for very large record types moved by staff (S10)"
  - RISKS:135 (above)
  - D007:92 "A staff action can promote a custom type… expected mainly for tenants on a dedicated database"; D007:112 "No schema changes at run time."; D007:116 "very large types are moved to their own table by staff"
  - D008:40–42: the ceiling is a trigger to move the tenant to a dedicated database, where "staff may additionally *promote*" the type
- **Unresolved design questions:**
  - An automatic move creates a table at run time, which D007:112 and P-ARCH:291 forbid.
  - S10's "Needs first" is S1, S2 (ROADMAP:140), not S6, yet D007, D008 and RISKS place promotion on a dedicated database.
  - S10 is absent from "A suggested order" (ROADMAP:610–620).
- **Fix:** redefine S10 as detection from S1's per-type counts, automatic preparation, a one-click confirm in the admin app, then copy and switch. Decide whether it runs on shared databases (amend D007:92 and :112) or after a move to a dedicated database (add S6 to "Needs first"). Place it in the order and re-estimate.

### 5. AI models and AI cost: the plan prices and gates by plan, the owner wants the best model on every plan (C2)
- **Truth:** REQ:139 "**the best model by default, on every plan** (today Claude Opus 5.5); **Claude Fable 5.2** … where a task needs it; a cheaper model only for a task where measurement shows it performs as well (an evaluation set per task, `docs/plan/ROADMAP.md` F13)". D023:44–46 agrees.
- **Conflicts:**
  - STACK:125 "the default of open question C2 (Claude Sonnet 5.5 for chat at launch); the owner has not chosen yet"
  - COSTS:188 "the default of open question C2, which the owner has not answered yet: Claude Sonnet 5.5 for chat on the launch plan, Opus 5.5 for upper plans later, Haiku 5.5 for background work"
  - COSTS:54 "The default model is Sonnet 5.5"; COSTS:21, :34, :211 (middle case at $0.05); COSTS:219 "**Opus 5.5 only on upper plans**"
  - RISKS:98 "The costly features belong to higher plans: … the best AI model"
  - ROADMAP:382 "(which model for which plan: open question C2)"; ROADMAP:543 "model per plan"
  - ROADMAP:383: the evaluation set is described only as permission and injection tests, not the per-task model comparison REQ:139 says F13 holds
  - D028:98 "the high-volume model of decision 023"
- **Effect on the numbers:** COSTS:204 puts an answer at "about $0.05 on Sonnet 5.5, or about $0.10 on Opus 5.5". On that basis the middle AI case is about $1,040 / $10,400 / $52,000, not $540 / $5,400 / $27,000. Running cost becomes about $1,830 / $14,960 / $71,500 against the stated $1,330 / $9,960 / $46,500 (COSTS:100).
- **Loose ends:** Fable 5.2 ($8 / $40, D023:45) has no row. D023:100 says plans "are priced against the upper end … (`docs/plan/COSTS.md`)", which COSTS does not do. TODO:204–206 (item 5.5) does not say which model id to set.
- **Fix:** re-price COSTS on Opus 5.5 with a Fable row. Delete the by-plan model wording. Make F13's bullet "an evaluation set per task that decides when a cheaper model or Fable is used". Name the model in item 5.5.

### 6. Staff access: tenant admins are not notified and cannot see the log at launch, and F12 does not list it (B5)
- **Truth:** REQ:129 "the tenant's admins are always notified and can see the log; prior approval of each access is an option on enterprise plans".
- **Built:**
  - SPEC:61 (R33) "Audit entries are readable by staff roles only."
  - BUILT-ARCH:761: `audit.list` is a staff procedure.
  - RUNBOOK:166–174: the support sign-in steps contain no notification.
  - TODO has no item.
- **Plan:**
  - ROADMAP:373 lists only "time-limited grants with a reason, with optional prior approval by the tenant (open question B5)". P-ARCH:164 says the same.
  - Notification and a tenant-readable log appear only in D011:73 and D012:114.
  - F12 needs F1 and F11 and is placed "with the first enterprise prospects" (ROADMAP:616).
- **Fix:** add a checklist item before the first paying customer: an email to the tenant's admins when support sign-in starts, and a staff-access list they can read. It changes a frozen contract and needs the independent review. Add both to F12's bullet and gate approval to enterprise plans.

### 7. Tenant addresses on their own domain: the roadmap's launch list omits it and the design records still keep one domain (D6, D5)
- **Truth:** REQ:44 "`acme.vanyreapp.com`… Tenant subdomains live on their own domain name"; REQ:46 "they never change"; TODO:81–88 (item 1.11).
- **Conflicts:**
  - ROADMAP:13, :98 and :610 "items 1.1 to 1.10"; ROADMAP:111 "Four more items"; the :119 total has no 1.11
  - ROADMAP:121 "Open questions to answer before launch (…; checklist section 0): D6 … C1 … D5 …"
  - RISKS:16 "items 1.8 to 1.10"; RISKS:62 "Tenant subdomains share one parent domain … a separate domain name … is recommended before launch"
  - D015:3 "Still open: D6 (…; until answered the build keeps one domain)"; D015:110 "question D6, which is still open"; D015:133
  - STACK:113 "Before launch: whether tenant addresses get their own domain name (open question D6)"
  - P-ARCH:137 "`acme.<domain>`"
  - D027:11 "Still current: finding 40 … is open question D6"
- **Fix:** add 1.11 to ROADMAP's pre-launch table with a size and correct the totals. Delete the "open questions to answer" paragraph. Mark D6 adopted in D015, STACK and RISKS. Use `<tenant-domain>` in P-ARCH.

### 8. Sign-in methods (F11): no current design for passkeys and Google or Microsoft across three kinds of domain
- **Where:**
  - D014:17 "Passwords, codes and passkeys are only ever typed on one page, run by WorkOS (`login.mydomain.com`)"
  - D014:45 central service "**Chosen** here; not built"
  - D014:156 "The screens where credentials are typed show the platform's brand and address, not the tenant's."
- **Conflicts with:**
  - D014:3 "no central sign-in service … Each hostname has its own sign-in page"
  - ROADMAP:369 "Most of this is plugins of the sign-in library already in use"
  - REQ:47 "Passkey prompts always show the platform's domain"
  - RISKS:129 "On a client's own domain, passkey sign-in needs a platform address (decision 014)"
- **Why it matters:** after D6 there are three registrable domains in play: the main one, the tenant one and each custom domain. A passkey is bound to one of them, and Google and Microsoft need fixed return addresses. The only written design that handles this is the one marked not built. Plugins added per hostname would give passkeys that work only where they were registered.
- **Fix:** add one paragraph to D014's status and to F11. It should name the single platform address where these ceremonies run, state that the existing one-time hand-off (`/home/user/System_infra/docs/contracts/tenancy.md` section 6) carries the result to the tenant's host, and say what a custom-domain user sees. Replace D014:156 with the C7 answer.

### 9. The gate for outgoing calls exists only in the last platform group, and F5's connectors come from a later group (C6)
- **Truth:** REQ:64 "through connectors the platform has approved (C6)"; D025:81 "All tenant-configured outbound calls leave through one gate that blocks private addresses and applies allow-lists (decision 018)".
- **Conflicts:**
  - The gate is built only in F18: ROADMAP:415 "a gate for outgoing calls that adds secrets without showing them".
  - F5's "call a webhook" step (ROADMAP:313), F6's "Outgoing webhooks" (ROADMAP:322) and F8's connectors (ROADMAP:333) all come earlier.
  - F5 "Needs first" is "S2, F3, F4" (ROADMAP:266), yet the connectors it calls are F8. The suggested order builds F5 at step 5 (ROADMAP:614) and leaves F8 to "when customers ask" (ROADMAP:620).
- **Fix:** move the gate (private-address block, allow-list, secret injection) into the first of F5, F6 and F8, and name it in each. Add F8's connector part to F5's "Needs first", or move it into F5. Say the connector step is switched on by plan.

### 10. Canada: the plan says "not planned", the owner decided how it is served (B2)
- **Truth:** REQ:50 "a tenant that requires Canada gets a dedicated database at a host with a Canadian region (B2)".
- **Conflicts:**
  - ROADMAP:228 "Canadian hosting is not planned (open question B2)."
  - STACK:76 "Canada is not planned (B2)"
  - D005:3 "Canadian residency is open question B2."; D005:87
  - ROADMAP:206: S6 creates dedicated databases only "through the database host's API", and that host has no Canadian region (D005:21)
- **Consistent:** RISKS:131 already states the answer.
- **Fix:** replace "not planned" with the answer. Add to S6 that a dedicated database can sit at a second PostgreSQL host; the same ability serves E3.

---

## MINOR findings

**11. References to things that do not exist.**
- ROADMAP:121 and :610 cite "checklist section 0". TODO has sections 1 to 12 only; the old section 0 was deleted in commit 0375040.
- P-ARCH:125 cites RISKS, "not met literally". The heading there is "Requirements that cannot be met exactly as written" (RISKS:120).
- Fix: delete the first, correct the second.

**12. Stale "open question" labels where the content already matches the answer.** Fix all by replacing with "`docs/REQUIREMENTS.md` section N" and deleting "default" and "not decided yet" wording.

| Question | Lines |
| --- | --- |
| B1 | ROADMAP:384; COSTS:221; RISKS:108, :131; STACK:113, :125; D004:178; D014:155; D015:120 |
| B4 | ROADMAP:196, :377; DM:281 "the defaults until the owner answers … B4"; D019:72; D025:142 |
| B5 | DM:77; STACK:112; D012:3 |
| B6 | ROADMAP:420 "is open question B6"; D018:3 "still applies"; D018:122 |
| C1 | ROADMAP:318, :372, :398; COSTS:267, :268; DM:78; STACK:120; D019:3 |
| C4 | ROADMAP:442; STACK:126; D024:3, :79, :82 "Until the owner answers open question C4", :94 |
| C6 | ROADMAP:313 |
| C7 | ROADMAP:369, :598 |
| C9 | DM:293 and D019:91 "the owner has not decided yet" |
| D2 | STACK:77; RISKS:72; D007:3; D022:3 |
| D3 | ROADMAP:179, :596; P-ARCH:262; STACK:58; D013:3, :114 "the owner's default on open question D3"; D025:33 |
| D4 | D027:6 |
| D5, D6 | COSTS:97 |
| D8 | ROADMAP:359, :419, :494; P-ARCH:125; RISKS:125; D011:3, :22 "the owner's agreement is open question D8" |

**13. The launch price is recorded nowhere.**
- COSTS:16 "The price itself is still open (open question C1)"; also COSTS:245.
- REQ:169 lists C1 "Plans and prices at launch" as answered, but REQ:24 gives no amount and TODO:181 only creates "one recurring monthly price per unit".
- Fix: record the amount, or say it is set by the owner in Stripe, and rerun the fee example.

**14. "What unlocks what" diagram against the "Needs first" column.**
- S1 is drawn under S2 (ROADMAP:501) and also listed under "No prerequisites" (ROADMAP:516); the column says "S2 recommended" (ROADMAP:131).
- F13 and M1 appear nowhere in the diagram.
- Missing edges: S1→F4 (:265), S4→F6 (:267), F6, F8, F11 and F12→F18 (:279), F7→L2 (:429), F5 and F15→M2 (:453), F5→M3 (:454), F1→V1 (:464), S4→V2 (:465).
- Fix: redraw from the column.

**15. "A suggested order" (ROADMAP:610–620).**
- S9 is never placed (S10 is in finding 4).
- F15, F17 and F8 are "when customers ask", although M2 (step 8) needs F15, V1 (step 9) needs F17, and F5 (step 5) uses F8's connectors.
- Fix: place S9 by its trigger and note those three as pulled forward by their dependants.

**16. Prerequisites missing from "Needs first".**
- L2 stored PDFs (ROADMAP:441) need file storage F2 (D021:3); the column has "F1, F7, L1" (:429).
- S5 "Moving months older than 13 to file storage" (ROADMAP:193) needs F2; the column has "S2" (:135).
- F12's audit chain is "copied to write-once storage" (D024:43), which is F2; the column has "F1, F11" (:273).
- M3 warehouses are org units of F10 (D024:69, DM:103); the column has "L2, F5" (:454).
- F18's console layout rests on F10 (ROADMAP:419); the column lacks it (:279).
- S6's move tool catches up "through the change feed" (D006:60), which is S3; the column has "S2" (:136).

**17. Tenant move read-only window.** ROADMAP:205 "a few seconds of read-only". D006:59 "Minutes to a couple of hours, announced in advance" and D006:60 "a read-only window of minutes". Fix: one figure in both.

**18. A meter listed as to-do is built.** ROADMAP:240 "More usage meters: storage, emails, AI tokens". DM:83 "AI requests and tokens (built)"; confirmed at `/home/user/System_infra/packages/server/src/procedures/ai.ts:246`. DM:83 also gives S8 "workflow runs", which S8 does not list. Fix: align the two lists.

**19. F9 mechanism named two ways.**
- P-ARCH:186 "App profiles (F9) add a navigation and a home page per role, group or user"; P-ARCH:174; DM:107 `profile_assignment`; DM:127 `profile`; D011:100.
- ROADMAP:340 "A home page per role … the tenant sets an order" and D009:3 "which replaces the one-profile-at-a-time selection below".
- The behaviour described is the same; the data design differs. Fix: choose one and mark the other superseded.

**20. Builder permissions.** ROADMAP:346 "edit, publish, edit roles" (three). D011:93–101 lists five capabilities, and D011:3 says "F9 splits it". Fix: state the number once.

**21. Billing states.** D019:13 "exactly **one of five states**" (D019:71: `suspended` covers read-only, restricted and shut). DM:82 "**one** state per stage" lists six. Also D019:51 usage pushed "once a day" against D004:127 "at least hourly". Fix: align.

**22. Script log retention.** DM:289 "Script run logs | 30 days" (D018:100 agrees). DM:327 `script_invocation` "detail dropped after 90 days". Fix: one figure.

**23. STACK section 4 "Choice" column describes parts the other plan documents call dropped.**
- STACK:89 "Merged layers: platform base → template versions → tenant" against P-ARCH:184 "a separate platform base layer; it is not built, and shared objects live in the templates".
- STACK:94 "Translation catalogues as configuration objects" against DM:136 "Translations are not objects of their own" and P-ARCH:202.

**24. Neon facts superseded by the 7 December re-check.** D005:21 "compute scales automatically up to 56 CU" and the uptime figure "not published", against STACK:70 "fixed up to 56 CU, autoscaling up to 16 CU" and STACK:139 "commits to 99.95 %". Fix: a note in D005.

**25. E4 described as what it no longer is.** D015:3 "E4 (Vercel's custom-domain limits at thousands of tenants…)"; also D015:11 and :135. OQ:24: E4 is whether traffic can stay in the EU, and the domain limit is already checked (100,000).

**26. Design items of D015 and D002 that are not built and have no group.**
- The "long reserved list … (several hundred entries)" (D015:45), against "the reserved names are the five of R31" (D015:3).
- The install manifest per hostname: D002:53 "(Not built: the MVP's manifest is the same on every hostname.)" and D015:83. It bears on C7 (REQ:47, "the app … carry the tenant's brand").
- Fix: add both to a group, or say they are dropped.

**27. F13 against D023 and D016.**
- The move of `askModel` to the official SDK "when F13 starts" (D023:56) and the AI workflow step that "comes with F13" (D016:57) are absent from ROADMAP:379–384.
- ROADMAP:384 lists an EU model route as standing scope, though REQ:51 accepts AI processing outside the EU until a signed customer requires otherwise.
- Fable 5.2 "requires Anthropic's 30-day data retention" (D023:45), which F13 does not carry.

**28. Staff passkeys.** D018:3 "relies on passkeys for staff (F11)". ROADMAP:365 covers tenant users only. Fix: add staff sign-in methods to F11, or change D018.

**29. When the platform database separates.** COSTS:64 and :137 price a separate platform database at 100 tenants. DM:9 and :57 and TODO:159 have one database at launch. D004:91 "Separate projects with the second cell or the move to the Scale plan". No group or checklist item does the split. Fix: name the moment.

**30. Private networking.** D004:118 has cell databases accept connections "only from its own region's API and worker over private networking". COSTS:48 "Vercel reaches Neon over the public internet". No group bridges it. Fix: mark D004:118 as not applicable on the kept stack, or name the group.

**31. Target tables with no group.** DM:108 `user_preference` "Not built"; DM:87 `block_type_catalogue`.

**32. COSTS arithmetic nit.** Neon compute uses three month lengths: $203 is 730 hours, $1,249 is 750, $4,928 is 740 (COSTS:136, :142, :146). That is under 3 %.

---

## Tempting suspicions that turned out not to be problems

- **Totals.** Every table total in ROADMAP adds up (scale, features, L, M, V, "left to build", the two pre-launch tables, 340 steps, 27 feature groups), as do COSTS's breakdown sums, apart from finding 32.
- **"Three times" versus "four times".** "About three times the MVP's size" (P-ARCH:33, RISKS:26) and "roughly four times" (ROADMAP:14) agree: what is left is about 3.2 times the MVP, the finished platform about 4.2 times.
- **S2's "unlocks" sentence.** ROADMAP:169 matches the "Needs first" column.
- **Closed accounts before S5.** RUNBOOK:63–67 covers deletion with a weekly manual step.
- **Answers equal to the old defaults.** The content is consistent everywhere for the sign-in method list, non-payment at 14 and 30 days, trials by staff, API on higher plans, English only at launch, the North American region with the first customer (S7), polling at 30 s then 15 s, B1, B6, C4 and C9.
- **Per-role apps and staff roles.** One app per role, no fixed role limits, staff roles as data and a console layout per staff role agree across ROADMAP F9, F10 and F18, P-ARCH:186, the statuses of D009, D011 and D012, and RISKS:125, apart from finding 19.
- **DM:286.** "history of non-financial types can be shortened" is within REQ:128 ("not shorten them below legal minimums").
- **Shared figures.** 32 parts, 25,000 and 50,000 guard, "10,000+", four dimensions, 15 s and 60 s polling, the custom-domain rules, and the library versions (Chevrotain 13, Gotenberg 9, pg-boss 12, i18next 27.2.11) agree.
- **References.** Every cited decision number, group ID, checklist item, SPEC R and K number, contract clause and file path exists, except the two in finding 11. `MVP_TO_FINAL.md` and C8 are cited as removed, correctly.
- **Clean decision records.** 001, 003, 009, 010, 017, 020, 021 and 026 need no edit. D023 is in line with C2.

---

## (a) Findings by severity

| # | Severity | Finding | Main places to edit |
| --- | --- | --- | --- |
| 1 | MAJOR | Region loss: plan builds "within a day", requirement is 4 hours; nothing off-region at launch; cost outside totals | ROADMAP S7 and order; P-ARCH:262; STACK:75, :139; COSTS:258–259; RISKS:88, :92; D004, D005, D025, D027 |
| 2 | MAJOR | 99.9 % promised in contracts from launch, plan says no contract; no measurement at launch, no credits, no cost or risk line | ROADMAP:238 and S8; P-ARCH:262; STACK:139; COSTS:251, :255; RISKS:88; D004; D025; TODO |
| 3 | MAJOR | RISKS "cannot be met" table, accepted by reference in REQ:181, contradicts B3, D4, D2 | RISKS:129, :134, :135, :137 |
| 4 | MAJOR | Very large record types: staff move versus automatic; run-time table creation and dedicated-database assumption unresolved | ROADMAP S10, :155, order; DM:181, :210; P-ARCH:291; D007; D008 |
| 5 | MAJOR | AI model by plan versus best model on every plan; AI cost understated about twofold; no Fable row | STACK:125; COSTS AI section; RISKS:98; ROADMAP:382–383, :543; D028:98; TODO 5.5 |
| 6 | MAJOR | Tenant admins not notified of staff access and cannot see the log at launch; F12 omits it | TODO (new item); RUNBOOK; ROADMAP:373; P-ARCH:164 |
| 7 | MAJOR | Item 1.11 missing from ROADMAP's launch list; one-domain design still stated | ROADMAP:13, :98, :111–121, :610; RISKS:16, :62; D015; STACK:113; P-ARCH:137 |
| 8 | MAJOR | F11 has no cross-domain design for passkeys and Google or Microsoft | D014; ROADMAP F11; RISKS:129 |
| 9 | MAJOR | Outgoing-call gate only in F18; F5 depends on F8's connectors | ROADMAP F5, F6, F8, F18, order |
| 10 | MAJOR | Canada "not planned" versus dedicated database at a host with a Canadian region | ROADMAP:228, S6; STACK:76; D005:3, :87 |
| 11 | MINOR | "checklist section 0" and a wrong heading name | ROADMAP:121, :610; P-ARCH:125 |
| 12 | MINOR | Stale "open question" labels (list in finding 12) | ROADMAP, P-ARCH, DM, STACK, COSTS, RISKS, 13 decisions |
| 13 | MINOR | Launch price recorded nowhere | REQ or TODO; COSTS:16, :245 |
| 14 | MINOR | Diagram disagrees with "Needs first" | ROADMAP:500–517 |
| 15 | MINOR | Suggested order omits S9; F15, F17, F8 placed after their dependants | ROADMAP:610–620 |
| 16 | MINOR | Missing prerequisites (F2 for L2, S5, F12; F10 for M3, F18; S3 for S6) | ROADMAP tables |
| 17 | MINOR | Tenant move: seconds versus minutes to hours | ROADMAP:205; D006:59–60 |
| 18 | MINOR | AI tokens meter listed as to-do though built | ROADMAP:240; DM:83 |
| 19 | MINOR | F9 mechanism: app profiles versus home page per role | P-ARCH:174, :186; DM:107, :127 |
| 20 | MINOR | Three versus five builder permissions | ROADMAP:346; D011 |
| 21 | MINOR | Five states versus six stages; daily versus hourly usage push | D019; DM:82; D004:127 |
| 22 | MINOR | Script logs 30 versus 90 days | DM:289, :327 |
| 23 | MINOR | STACK section 4 lists a platform base layer and translation catalogues that are dropped | STACK:89, :94 |
| 24 | MINOR | Neon compute and uptime facts differ | D005:21 |
| 25 | MINOR | E4 described as domain limits | D015:3, :11, :135 |
| 26 | MINOR | Long reserved list and per-hostname manifest have no group | D015; D002; ROADMAP |
| 27 | MINOR | F13 omits the SDK switch and AI workflow step; EU route and Fable retention wording | ROADMAP F13; STACK:125 |
| 28 | MINOR | Staff passkeys have no group | ROADMAP F11; D018:3 |
| 29 | MINOR | When the platform database separates | COSTS:64, :137; D004:91; DM:9 |
| 30 | MINOR | Private-network barrier not reachable on the kept stack | D004:118 |
| 31 | MINOR | `user_preference` and `block_type_catalogue` have no group | DM:87, :108 |
| 32 | MINOR | Neon month lengths | COSTS:136–146 |

## (b) Requirements with no home in the plan

1. **Region recovery in 4 hours (REQ:107, D4).** No group builds anything that can meet it, and nothing exists at launch.
2. **Uptime measured from launch and service credits (REQ:107, B3).** Measurement sits in S8 at "a few hundred tenants"; credits have no group, runbook step or cost line.
3. **Tenant admins always notified of staff access and able to see the log (REQ:129, B5).** No launch item, and not in F12's list.
4. **Automatic detection, preparation and one-click confirmation for very large record types (REQ:53, D2).** S10 has only the copy and the switch.
5. **A dedicated database at a host with a Canadian region (REQ:50, B2).** Stated as "not planned".
6. **An evaluation set per task that decides the model, and the use of Fable 5.2 (REQ:139, C2).** F13's evaluation bullet is about permissions and planted instructions only.
7. **The installed app carrying the tenant's brand (REQ:47, C7).** The per-hostname manifest is not built and has no group.
8. **The launch price (C1).** Marked answered; no amount is written anywhere.

The launch checklist itself (TODO) is therefore missing items for points 2 and 3, for whatever part of point 1 the owner wants before the first customer, and for the model id of finding 5.

## (c) Are the plan documents safe to build from once fixed?

Mostly yes, with four exceptions that need a design decision and not only a text edit.

The roadmap's structure is sound: groups, sizes, totals, the built-versus-target statements and nearly every cross-reference hold. On everything the answers did not change, the documents agree with each other and with the built MVP. Findings 11 to 32 are mechanical edits.

Four findings are different, because the correct text cannot be derived from the requirement alone:

- **Finding 1 (region recovery).** Needs a standby design and a decision on when it must exist and what it may cost.
- **Finding 4 (large record types).** Needs a decision on whether tables may be created at run time on shared databases.
- **Finding 8 (sign-in across domains).** Needs a decision on where passkey and Google or Microsoft sign-in happen.
- **Finding 2 (contractual uptime).** Needs the owner to see that the promise rests on a hosting plan with no uptime commitment.

Once the ten MAJOR findings are settled and the RISKS table is rewritten (finding 3), the launch list, S1 to S5 and F1 to F10 are safe to build from as written. S7, S10, F11 and F13 should not start until their paragraphs are redone.

Until then, a builder following ROADMAP and the decision records literally would launch on one domain, with no uptime measurement and no staff-access notification, and would build the wrong S7 and S10. The cost model would also understate AI by about half.
