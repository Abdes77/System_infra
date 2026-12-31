// `knowledge`: the knowledge base's procedures (docs/design/part-37.md section 4; autobuild/SPEC.md
// Q37.8). The request path has checked the procedure's feature key (`knowledge.crawl` for the
// source, `knowledge.playbooks` for the playbook, `knowledge.profile` for the public pages, the
// questions and pictures,
// `knowledge.core` for the facts, the profile and
// the search) and, for every procedure but `knowledge.search`, the grant `customize` before a
// handler runs. The handlers are thin: the source store (`../knowledge/sources.ts`), the fact store
// (`../knowledge/items.ts`), the profile store (`../knowledge/profile.ts`), the public pages
// (`../knowledge/public-pages.ts`), the questions (`../knowledge/questions.ts`), the picture store (`../knowledge/pictures.ts`) and the one way to read
// (`../knowledge/read.ts`) do the work in the caller's tenant only, so an id of another tenant is
// `NOT_FOUND` and changes nothing.
//
// The daily crawl cap: at most `CRAWLS_PER_DAY` crawls of one site per UTC day, the first crawl
// of `add` and the readings of public pages on that site included, counted with the shared request counter (`countRequest` of
// `../auth/rate-limit.ts`, as `countDaily` of `ai.ts`). The key names the tenant, the site's bare
// host (`siteHosts`: `www.` and its twin are one site) and the day, never the source id, so
// removing and adding the source again does not reset it. It is counted after the checks that
// refuse the call anyway (an id of another tenant, a crawl under way, an address the gate
// refuses, a second source, a website nobody confirmed) and before the write. A website this platform
// made is never read, so it is not counted (`../knowledge/own-site.ts`).
//
// With the feature `knowledge.profile` a website is read only once an administrator confirmed that
// it is the business's own (`own: true`, Q45.1107); the source store refuses and keeps it, the
// handlers only look first so that a refused call costs no reading of the day.
//
// The playbook (TKNW2S07, Q37.24): the segment is the trade of the tenant's AI settings
// (`readAiSettings`), read here on every call and named by no input; the override store
// (`../knowledge/playbooks.ts`) checks the section and its content.
//
// Answers carry no person id (`edited` is a boolean), no job payload and no page text.
//
// The assistant (part 46) runs these handlers too, and gives what they answer to a model
// (`toModel` of the context). What may leave is then what `assistantReader` may have at the
// setting `ai.sends`: at `off` a list and the profile are `FORBIDDEN` and the search finds
// nothing, at `public` an internal fact is left out of the list. A change is made as for anyone
// (the user confirmed it), and what may not leave is empty in its answer.
import { fairUseOf } from '@erp/config';
import { authDb, ForbiddenError, ValidationError } from '@erp/db';
import { siteHosts } from '@erp/knowledge';
import { applyOverrides, placeholderPlaybook, tradeSegment } from '@erp/knowledge/playbooks';
import { egress } from '../adapters/egress.ts';
import { countRequest } from '../auth/rate-limit.ts';
import { readAiSettings } from '../inbox/ai/settings.ts';
import { KnowledgeConflictError, KnowledgeNotFoundError } from '../knowledge/errors.ts';
import {
  archiveItem,
  createItem,
  type KnowledgeItem,
  listItems,
  pinItem,
  updateItem,
} from '../knowledge/items.ts';
import { type MayLeave, mayLeave } from '../knowledge/may-leave.ts';
import { isOwnSite } from '../knowledge/own-site.ts';
import { hidePicture, listPictures, removePicture } from '../knowledge/pictures.ts';
import {
  publishedPlaybook,
  readOverrides,
  resetOverride,
  setOverride,
} from '../knowledge/playbooks.ts';
import { type ProfileInput, readProfile, saveProfile } from '../knowledge/profile.ts';
import {
  addPublicPage,
  confirmablePage,
  confirmPublicPage,
  listPublicPages,
  type PublicPage,
  READING_FAILED,
  removePublicPage,
} from '../knowledge/public-pages.ts';
import { answerQuestion, type KnowledgeQuestion, listQuestions } from '../knowledge/questions.ts';
import { readKnowledge } from '../knowledge/read.ts';
import { assistantReader, searchReader } from '../knowledge/readers.ts';
import type { KnowledgeFact } from '../knowledge/retrieve.ts';
import { siteOf, sitePolicy } from '../knowledge/site.ts';
import {
  addSource,
  CONFIRM_OWN,
  CRAWL_STALE_MINUTES,
  type KnowledgeSource,
  listSources,
  MAX_SOURCE_URL,
  readSource,
  removeSource,
  requestCrawl,
} from '../knowledge/sources.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

// The page checks the same (`apps/client/src/views/settings/inbox-setup/routes.ts`).
registerShellEntries({
  key: 'knowledge',
  place: 'settings',
  labelKey: 'channels:menu.knowledge',
  icon: 'book-open',
  opens: { route: '/settings/knowledge' },
  feature: 'knowledge.core',
  right: 'customize',
  order: 96,
});

/** The crawls of one site a tenant may ask for in one UTC day (the first crawl of `add` counts). */
export const CRAWLS_PER_DAY = 3;
const DAY_SECONDS = 86_400;
/** The feature with which a website needs the confirmation that it is the business's own. */
const CONFIRM_FEATURE = 'knowledge.profile';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** The contract's error for a refusal of the knowledge store; anything else is thrown as it is. */
function mapped(errors: unknown, error: unknown): unknown {
  const raise = errors as Raise;
  if (error instanceof ValidationError) {
    return raise.VALIDATION?.({ data: { issues: error.issues } }) ?? error;
  }
  if (error instanceof KnowledgeConflictError) {
    return raise.CONFLICT?.({ data: { reason: error.reason } }) ?? error;
  }
  if (error instanceof KnowledgeNotFoundError) return raise.NOT_FOUND?.() ?? error;
  if (error instanceof ForbiddenError) return raise.FORBIDDEN?.() ?? error;
  return error;
}

/** Runs a store call and answers its refusals with the contract's errors. */
async function guarded<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw mapped(errors, error);
  }
}

const iso = (at: Date | null): string | null => (at === null ? null : at.toISOString());

/** A website as the contract answers it: no person, no crawl start time. */
function sourceOut(s: KnowledgeSource) {
  return {
    id: s.id,
    // The store gives these procedures websites only.
    kind: 'website' as const,
    url: s.url,
    host: s.host,
    status: s.status,
    lastCrawlAt: iso(s.lastCrawlAt),
    lastErrorCode: s.lastErrorCode,
    pagesFound: s.pagesFound,
    version: s.version,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    confirmedAt: iso(s.confirmedAt),
  };
}

/** Refuses at once what the store would refuse for want of the confirmation. */
function askConfirmed(mustConfirm: boolean, own: boolean | undefined): void {
  if (mustConfirm && own !== true) {
    throw new ValidationError([{ path: 'own', code: CONFIRM_OWN }]);
  }
}

/** A fact as the contract answers it: `edited` and `archived` as booleans, no person, no key. */
function itemOut(i: KnowledgeItem) {
  return {
    id: i.id,
    sourceId: i.sourceId,
    origin: i.origin,
    category: i.category,
    title: i.title,
    content: i.content,
    quote: i.quote,
    pageUrl: i.pageUrl,
    audience: i.audience,
    takenAt: iso(i.takenAt),
    pinned: i.pinned,
    archived: i.archivedAt !== null,
    edited: i.editedBy !== null,
    position: i.position,
    version: i.version,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  };
}

/** What of the knowledge base the answer of this call may hold: all of it on a person's screen. */
async function givenTo(t: TenantContext): Promise<MayLeave> {
  return t.toModel ? mayLeave(t.db, assistantReader) : 'all';
}

/** `givenTo` for a read; refused with `FORBIDDEN` when nothing may be given. */
async function readable(t: TenantContext): Promise<MayLeave> {
  const may = await givenTo(t);
  if (may === 'nothing') throw new ForbiddenError('the setting ai.sends lets nothing leave');
  return may;
}

/** The source a change answers with. */
async function changedSource(t: TenantContext, s: KnowledgeSource) {
  const out = sourceOut(s);
  return (await givenTo(t)) === 'nothing' ? { ...out, url: '', host: '' } : out;
}

/** The feature of the job that reads a website and a public page. */
const READING_FEATURE = 'knowledge.crawl';
const reads = (t: TenantContext): boolean => t.features.includes(READING_FEATURE);

/**
 * A public page as the contract answers it: no person. With the reading switched off nothing goes on
 * with one that is queued, so it is not given out as read just now.
 */
const pageOut = (t: TenantContext, p: PublicPage) => ({
  id: p.id,
  url: p.url,
  host: p.host,
  foundBy: p.foundBy,
  state: p.state,
  confirmedAt: iso(p.confirmedAt),
  lastReadAt: iso(p.lastReadAt),
  lastErrorCode: p.lastErrorCode,
  version: p.version,
  ...(p.state === 'reading' && !reads(t)
    ? { state: 'failed' as const, lastErrorCode: READING_FAILED }
    : {}),
});

/** The public page a change answers with. */
async function changedPage(t: TenantContext, p: PublicPage) {
  const out = pageOut(t, p);
  return (await givenTo(t)) === 'nothing' ? { ...out, url: '', host: '' } : out;
}

/** A question as the contract answers it; `choices` holds answers in the form the store keeps them. */
const questionOut = (q: KnowledgeQuestion) => ({
  id: q.id,
  key: q.key,
  askedFor: q.askedFor,
  state: q.state,
  choices: q.choices as string[],
  version: q.version,
  answeredAt: iso(q.answeredAt),
});

/** The question a change answers with. */
async function changedQuestion(t: TenantContext, q: KnowledgeQuestion) {
  const out = questionOut(q);
  return (await givenTo(t)) === 'nothing' ? { ...out, choices: [] } : out;
}

/** The fact a change answers with. */
async function changedItem(t: TenantContext, i: KnowledgeItem) {
  const out = itemOut(i);
  const may = await givenTo(t);
  return may === 'all' || (may === 'public' && i.audience === 'public')
    ? out
    : { ...out, title: '', content: '', quote: null, pageUrl: null };
}

/** The given fields as a person's own: null clears one, a field left out stays as it is. */
function byPerson(fields: Record<string, unknown>): ProfileInput {
  return Object.fromEntries(
    Object.entries(fields)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [name, { value, from: 'person', url: null }]),
  ) as ProfileInput;
}

/** A refusal of the profile store with the paths of the procedure's input (`fields.<name>`). */
function underFields(error: unknown): unknown {
  if (!(error instanceof ValidationError)) return error;
  return new ValidationError(error.issues.map((i) => ({ ...i, path: `fields.${i.path}` })));
}

/** A crawl queued or under way that started less than `CRAWL_STALE_MINUTES` ago. */
function crawlRunning(s: KnowledgeSource, now = Date.now()): boolean {
  return (
    (s.status === 'queued' || s.status === 'crawling') &&
    s.crawlStartedAt !== null &&
    s.crawlStartedAt.getTime() > now - CRAWL_STALE_MINUTES * 60_000
  );
}

/**
 * Counts one crawl of the site of `host` for the tenant today; refuses with
 * `knowledge_crawl_limit` at `path` when the day's `CRAWLS_PER_DAY` are used up.
 */
async function countCrawl(
  tenantId: string,
  host: string,
  path: 'id' | 'url',
  at: Date = new Date(),
): Promise<void> {
  const [site] = siteHosts(host);
  const day = at.toISOString().slice(0, 10);
  const decision = await countRequest(
    authDb(),
    'auth',
    `knowledge-crawl:${tenantId}:${site}:${day}`,
    {
      window: DAY_SECONDS,
      max: CRAWLS_PER_DAY,
    },
  );
  if (!decision.allowed) throw new ValidationError([{ path, code: 'knowledge_crawl_limit' }]);
}

export const knowledge = {
  sources: {
    list: impl.knowledge.sources.list.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await readable(t);
        return { sources: (await listSources(t.db)).map(sourceOut) };
      });
    }),

    add: impl.knowledge.sources.add.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      const mustConfirm = t.features.includes(CONFIRM_FEATURE);
      return guarded(errors, async () => {
        // An address `addSource` refuses (no website, the gate's refusal, too long) is refused
        // there without counting; so is a second source.
        const site = siteOf(input.url);
        if (
          site !== null &&
          !(await isOwnSite(site.host)) &&
          egress().check(site.url, sitePolicy(site)).ok &&
          [...site.url].length <= MAX_SOURCE_URL
        ) {
          if ((await listSources(t.db)).length > 0) {
            throw new ValidationError([{ path: 'url', code: 'knowledge_one_source' }]);
          }
          askConfirmed(mustConfirm, input.own);
          await countCrawl(t.db.tenantId, site.host, 'url');
        }
        const { url, own } = input;
        return changedSource(t, await addSource(t.db, t.actor, { url, own, mustConfirm }));
      });
    }),

    remove: impl.knowledge.sources.remove.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await removeSource(t.db, t.actor, { id: input.id, expectedVersion: input.expectedVersion });
        return { removed: true as const };
      });
    }),

    crawl: impl.knowledge.sources.crawl.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      const mustConfirm = t.features.includes(CONFIRM_FEATURE);
      return guarded(errors, async () => {
        const source = await readSource(t.db, input.id);
        if (source === null) throw new KnowledgeNotFoundError();
        if (crawlRunning(source)) {
          throw new ValidationError([{ path: 'id', code: 'knowledge_crawl_running' }]);
        }
        // A website of ours is closed by `requestCrawl`: it is not read, so nothing is counted.
        if (!(await isOwnSite(source.host))) {
          askConfirmed(mustConfirm && source.confirmedAt === null, input.own);
          await countCrawl(t.db.tenantId, source.host, 'id');
        }
        const { own } = input;
        const crawl = { id: source.id, own, mustConfirm };
        return changedSource(t, await requestCrawl(t.db, t.actor, crawl));
      });
    }),
  },

  profile: {
    get: impl.knowledge.profile.get.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await readable(t);
        const { version, profile } = await readProfile(t.db);
        return { version, fields: profile };
      });
    }),

    update: impl.knowledge.profile.update.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const { version, profile } = await saveProfile(t.db, t.actor, byPerson(input.fields), {
          expectedVersion: input.expectedVersion,
        }).catch((error: unknown) => {
          throw underFields(error);
        });
        return { version, fields: (await givenTo(t)) === 'nothing' ? {} : profile };
      });
    }),
  },

  publicPages: {
    list: impl.knowledge.publicPages.list.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await readable(t);
        return { pages: (await listPublicPages(t.db)).map((page) => pageOut(t, page)) };
      });
    }),

    add: impl.knowledge.publicPages.add.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const max = fairUseOf(t.limits).knowledgePublicPages;
        return changedPage(t, await addPublicPage(t.db, t.actor, { url: input.url, max }));
      });
    }),

    confirm: impl.knowledge.publicPages.confirm.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        // What `confirmPublicPage` would refuse costs no reading of the day.
        const max = fairUseOf(t.limits).knowledgePublicPages;
        const { host } = await confirmablePage(t.db, { ...input, max });
        // Nothing would read it: the page stays as it is.
        if (!reads(t)) throw new ValidationError([{ path: 'id', code: 'feature_off' }]);
        if (!(await isOwnSite(host))) await countCrawl(t.db.tenantId, host, 'id');
        return changedPage(t, await confirmPublicPage(t.db, t.actor, { ...input, max }));
      });
    }),

    remove: impl.knowledge.publicPages.remove.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await removePublicPage(t.db, t.actor, input);
        return { removed: true as const };
      });
    }),
  },

  questions: {
    list: impl.knowledge.questions.list.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await readable(t);
        const { questions, open } = await listQuestions(t.db);
        return { questions: questions.map(questionOut), open };
      });
    }),

    answer: impl.knowledge.questions.answer.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const { id, expectedVersion, answer } = input;
        const given = { id, expectedVersion, answer };
        return changedQuestion(t, await answerQuestion(t.db, t.actor, given));
      });
    }),
  },

  images: {
    list: impl.knowledge.images.list.handler(async ({ context, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await readable(t);
        return { images: await listPictures(t.db) };
      });
    }),

    hide: impl.knowledge.images.hide.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, () => hidePicture(t.db, t.actor, input));
    }),

    remove: impl.knowledge.images.remove.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        await removePicture(t.db, t.actor, input);
        return { removed: true as const };
      });
    }),
  },

  items: {
    list: impl.knowledge.items.list.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const may = await readable(t);
        const items = await listItems(t.db, {
          category: input.category,
          includeArchived: input.includeArchived,
        });
        const given = may === 'all' ? items : items.filter((i) => i.audience === 'public');
        return { items: given.map(itemOut) };
      });
    }),

    create: impl.knowledge.items.create.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => changedItem(t, await createItem(t.db, t.actor, input)));
    }),

    update: impl.knowledge.items.update.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => changedItem(t, await updateItem(t.db, t.actor, input)));
    }),

    archive: impl.knowledge.items.archive.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => changedItem(t, await archiveItem(t.db, t.actor, input)));
    }),

    pin: impl.knowledge.items.pin.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => changedItem(t, await pinItem(t.db, t.actor, input)));
    }),
  },

  playbook: {
    get: impl.knowledge.playbook.get.handler(async ({ context }) => {
      const t = tenantContext(context);
      const { trade } = (await readAiSettings(t.db)).settings.playbook;
      const segment = tradeSegment(trade);
      const published = await publishedPlaybook(segment);
      const overrides = await readOverrides(t.db);
      const base = published?.document ?? placeholderPlaybook(trade).document;
      const applied = applyOverrides(base, overrides);
      const valid = new Set<string>(applied.overridden);
      return {
        segment,
        version: published?.version ?? null,
        placeholder: published === null,
        // The inbox uses the placeholder as it is, so the answer shows it without the overrides.
        document: published === null ? base : applied.document,
        overriddenSections: published === null ? [] : [...applied.overridden],
        overrides: overrides.map((o) => ({
          section: o.section,
          version: o.version,
          baseVersion: o.baseVersion,
          valid: valid.has(o.section),
          updatedAt: o.updatedAt.toISOString(),
        })),
      };
    }),

    override: impl.knowledge.playbook.override.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, async () => {
        const { trade } = (await readAiSettings(t.db)).settings.playbook;
        const published = await publishedPlaybook(tradeSegment(trade));
        return setOverride(t.db, t.actor, {
          section: input.section,
          content: input.content,
          baseVersion: published?.version ?? null,
        });
      });
    }),

    reset: impl.knowledge.playbook.reset.handler(async ({ context, input, errors }) => {
      const t = tenantContext(context);
      return guarded(errors, () => resetOverride(t.db, t.actor, { section: input.section }));
    }),
  },

  search: impl.knowledge.search.handler(async ({ context, input }) => {
    const t = tenantContext(context);
    const { facts } = await readKnowledge(t.db, t.toModel ? assistantReader : searchReader, {
      query: input.query,
      limit: input.limit,
    });
    return {
      facts: facts.map((f) => ({
        id: f.id,
        category: f.category as KnowledgeFact['category'],
        title: f.title,
        content: f.content,
      })),
    };
  }),
};
