# 002. Front end: rendering model, routing, design system, PWA

**Status (7 December 2026): Holds, with changes.** The single-page apps on Vite, React 19 and TanStack Router, the design system on Tailwind and shadcn/ui, start/end layout and blocks loaded on demand were built as chosen (`docs/SPEC.md` section 4; `docs/ARCHITECTURE.md` sections 9 and 14). Changed: the builder is in the MVP, and its drag-and-drop page editor uses Puck behind a two-way converter to the platform's own page format (R57), which this record had not adopted. There is no edge router: a subdomain's sign-in page gets its logo and colours from the API (R5), each hostname has its own sign-in page, and the app's manifest is the same on every hostname. The shell budget is 350 kB gzipped (K6), not 200 kB. shadcn/ui components are on Radix. Right-to-left is proven in the generated test language `ar-XB`, because English is the only launch language (`docs/REQUIREMENTS.md` section 7). i18next runs without its ICU plug-in. Push notifications are roadmap group F3, the workflow editor F5.

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** medium. Blocks are ordinary React components and would survive a change of shell; the shell and routing would be rewritten.
- **Covers:** rendering model and routing for nested navigation, sub-pages, modals and drawers; loading block code on demand; design system with theming and right-to-left; PWA installability and notifications.

## In plain language

Both web apps are **single-page applications**: the browser downloads the app once, keeps it, and from then on only data travels over the network. That is what makes moving around feel instant, what allows the app to be installed like a native app, and what makes offline use in v2 an extension rather than a rewrite. The alternative, where a server builds each page on request, was rejected: every page here is behind a login, so there is nothing to gain from it, and it has been the source of repeated serious security problems this year.

## Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| Next.js (server-rendered React) | Version 16.5. The October 2026 security update fixed two critical remote-code-execution flaws and a denial-of-service flaw in server features, after a critical flaw in December 2025. https://nextjs.org/blog/nextjs-security-update-october-14-2026 . Its server-side caching is also a classic place for one tenant's page to be served to another. | Rejected |
| TanStack Start or React Router 8 in framework mode | Both stable (TanStack Start 1.0 on 13 October 2026; React Router 8.0 in June 2026). Capable, but they add a rendering server that this product does not need. https://tanstack.com/blog/tanstack-start-1-0 , https://reactrouter.com/changelog | Not needed |
| **Vite + React single-page app with TanStack Router** | Vite 8.4, React 19.3, TanStack Router 1.170 (stable since 2023). Static files only; no rendering server to secure or scale. | **Chosen** |

## Decision

### Shell and routing

- **React 19 + Vite 8**, output is static files served from the edge.
- **TanStack Router** for type-safe URLs and URL-held state. The app's routes are not written by hand: one catch-all route hands the path to the **runtime**, which resolves it against the tenant's navigation and page configuration and renders the nested layouts.
- **Nested navigation of any depth:** a page can contain a *navigation container* block (tabs, side menu, steps) that hosts sub-pages; a sub-page can contain another. The URL path mirrors the nesting (`/sales/deals/1234/activities`), so every state has a link, and the back button works.
- **Pages opened from a button:** any page can declare that it may be presented as a full page, a modal (a window over the current page) or a drawer (a panel sliding in from the side). The open modal or drawer is recorded in the URL's parameters, so it can be linked to and survives a reload. (In the MVP a page opens as a full page or a drawer only, `drawer=<pageId>` in the address; modal windows are roadmap group F9, `docs/ARCHITECTURE.md` section 9.)
- **The welcome page on a subdomain or custom domain is branded before sign-in:** the edge router recognises the hostname and injects the tenant's name, logo and colours into the first response, so there is no flash of generic branding. Only this public branding is known to the edge. This record put the screens where credentials are typed on a central sign-in page with the platform's name (decision 014); in the MVP each hostname has its own sign-in page (Status above).
- **What the edge may keep:** the app's own files and this public branding. Nothing a signed-in user receives is ever stored by the edge or any shared cache (decisions 003 and 015).

### Loading block code on demand

Each block type is built as a separate file. The app starts with a small index of block types; a block's code is fetched the first time a page needs it and kept by the service worker. Prefetching warms the blocks of pages the user is likely to open next. A build check fails if the initial download exceeds its budget (350 kB gzipped for the shell in the MVP, K6; this record first set 200 kB).

### Design system

- **Tailwind CSS 4** with **shadcn/ui** components (now built on Base UI by default; right-to-left support added in January 2026: https://ui.shadcn.com/docs/changelog). shadcn/ui components are copied into the repository rather than installed as a black box, which suits a coding agent and avoids lock-in. The MVP's components are built on Radix (`docs/SPEC.md` section 4).
- **Theming for tenant branding** through design tokens (named values for colours, corner radius, fonts) set as CSS variables at start-up from the tenant's theme. A theme is checked for readable contrast when saved.
- **Right-to-left from day one:** only *logical* layout properties are used ("start" and "end", never "left" and "right"); a lint rule forbids the physical ones; the browser tests run the app in the generated right-to-left test language `ar-XB` (`e2e/rtl.spec.ts`); Arabic itself is not a launch language (`docs/REQUIREMENTS.md` section 7).
- **Accessibility (WCAG 2.2 AA):** components built on accessible primitives; automated axe checks in the browser tests; before enterprise sales, an independent Claude review of accessibility in place of a manual audit by a person (`docs/REQUIREMENTS.md` section 1), together with the owner's walk-through with a screen reader before launch (`docs/HUMAN_TODO.md` item 9.5), which needs a person.
- **Tables and lists:** TanStack Table 9 with virtual scrolling (MIT licence). AG Grid Enterprise was rejected: its pivoting and grouping features need a commercial licence negotiated per customer-facing deployment (https://www.ag-grid.com/license-pricing/).
- **Charts:** the shadcn/ui chart components (Recharts), which also render cleanly to PDF.
- **Builder canvas** (in the MVP): an outline (tree) editor with a live preview beside it, and a drag-and-drop page editor using Puck (MIT, version 0.24, still pre-1.0) behind a two-way converter to the platform's own page format, so Puck's format is never stored (R57; `docs/DECISIONS.md`, S093). This record first did not adopt Puck because its page format would have to be translated to and from the layered configuration model; the converter is that translation. The workflow builder (roadmap group F5) is to use `@xyflow/react` 13 (MIT).

### Translations

- **i18next 27** with its ICU message plug-in for built-in texts, with catalogues loaded at run time. English ships in the build; other languages, and all configured labels, are loaded per locale from the configuration release, which is how "any language can be added from the admin app" is met. The comparison with other libraries and the full translation design are in decision 028.
- Plural rules, dates, numbers and currencies use the browser's built-in internationalisation functions, which cover Arabic's six plural forms.

### Installable app and notifications

- **vite-plugin-pwa 2** generates the service worker. The web app manifest (name, icon, colours) is produced per hostname by the edge router, so an installed app carries the tenant's branding. (Not built: the MVP's manifest is the same on every hostname.)
- **Notifications:** an in-app notification centre for everyone; standard Web Push for installed apps, sent by the platform's worker with no additional vendor (roadmap group F3).
- **What "installable on all platforms" means in practice:** Chrome, Edge and Samsung Internet on Android and desktop install from a prompt; Safari on iPhone, iPad and Mac installs from the Share menu and supports push for installed apps (iOS 16.4 and later); **desktop Firefox does not install web apps from a manifest** (https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable). The app works in Firefox as a normal site. This is recorded in `docs/plan/RISKS.md` as a requirement that cannot be met literally.

## Consequences

- No rendering server: fewer moving parts, a smaller attack surface, and hosting cost close to zero for the front end.
- The first visit downloads the shell before anything appears; the budget and the edge-injected branding keep that short, and later visits start from the service worker.
- Search engines see nothing, which is correct for an application behind a login. The public marketing site is a separate, simple site outside this architecture.

## When to revisit

- The v2 portal and public links need pages that load fast for anonymous visitors and are visible to search engines: add a small server-rendered app for those routes only, sharing blocks and the design system.
