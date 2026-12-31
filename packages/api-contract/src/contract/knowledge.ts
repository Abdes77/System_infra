// `knowledge`: the knowledge base of a workspace (docs/design/part-37.md section 4; autobuild/SPEC.md
// Q37.8). Administrators (grant `customize`) keep its facts (`knowledge.items.*`, feature
// `knowledge.core`), its business profile (`knowledge.profile.*`, docs/design/part-45.md section 6)
// with the public pages about the business (`knowledge.publicPages.*`), the questions still open about
// it (`knowledge.questions.*`) and the pictures of its website (`knowledge.images.*`), all three feature
// `knowledge.profile`, and its website source (`knowledge.sources.*`, feature `knowledge.crawl`); any member of a
// workspace with `knowledge.core` may try what the AI would find (`knowledge.search`).
// They also replace sections of the playbook of their trade (`knowledge.playbook.*`, feature
// `knowledge.playbooks`, Q37.24); the trade is the AI setting `playbook.trade` (`inbox.ai.settings.*`).
// A source or fact id of another workspace answers `NOT_FOUND`, a stale `expectedVersion`
// `CONFLICT`. No answer holds a person's id (`edited` is a boolean), a job payload or a page's
// text. The categories come from the dependency-free `@erp/knowledge/categories`, never a copy.
import { KNOWLEDGE_CATEGORIES } from '@erp/knowledge/categories';
import { z } from 'zod';
import { procedure } from '../meta.ts';

/** The website source: feature `knowledge.crawl`, administrators only. */
const sourceAdmin = { feature: 'knowledge.crawl', scope: 'tenant', grant: 'customize' } as const;
/** The facts and the profile: feature `knowledge.core`, administrators only. */
const itemAdmin = { feature: 'knowledge.core', scope: 'tenant', grant: 'customize' } as const;
/** The public pages, the questions and the pictures: `knowledge.profile`, administrators only. */
const profileAdmin = { feature: 'knowledge.profile', scope: 'tenant', grant: 'customize' } as const;
/** The playbook of the workspace's trade: feature `knowledge.playbooks`, administrators only. */
const playbookAdmin = {
  feature: 'knowledge.playbooks',
  scope: 'tenant',
  grant: 'customize',
} as const;
/** The search: feature `knowledge.core`, any member. */
const member = { feature: 'knowledge.core', scope: 'tenant' } as const;

export const knowledgeCategorySchema = z.enum(KNOWLEDGE_CATEGORIES);
export const knowledgeSourceStatusSchema = z.enum([
  'idle',
  'queued',
  'crawling',
  'ready',
  'failed',
]);
export const knowledgeOriginSchema = z.enum([
  'manual',
  'website',
  'import',
  'file',
  'public',
  'answer',
]);
/** Who may know a fact: anyone, or only the members of the workspace. */
export const knowledgeAudienceSchema = z.enum(['public', 'internal']);

/** The most facts `knowledge.search` answers, and the longest query it reads. */
export const KNOWLEDGE_SEARCH_LIMIT_MAX = 20;
export const KNOWLEDGE_SEARCH_QUERY_MAX = 500;

/** A website source as the administrator sees it: never who added or confirmed it nor a page's text. */
export const knowledgeSourceSchema = z.object({
  id: z.string(),
  kind: z.enum(['website']),
  /** The start page (`https:`, the host in lower case). */
  url: z.string(),
  host: z.string(),
  status: knowledgeSourceStatusSchema,
  lastCrawlAt: z.string().nullable(),
  /**
   * The code of the last crawl's failure; `ai_off` beside the status `ready` when the website was
   * read but the setting `ai.sends` lets nothing go to the AI; else null.
   */
  lastErrorCode: z.string().nullable(),
  pagesFound: z.number().int(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** When an administrator confirmed that the website and its pictures are the business's own. */
  confirmedAt: z.string().nullable(),
});

/**
 * The confirmation that the website and its pictures belong to the business. Needed once per source
 * in a workspace with the feature `knowledge.profile`; without the feature it is ignored.
 */
const ownWebsite = z.literal(true).optional();

/** A fact: `edited` says a person changed it (the crawl leaves it alone), never who. */
export const knowledgeItemSchema = z.object({
  id: z.string(),
  /** The website source of a fact the crawl read; null for a fact a person wrote. */
  sourceId: z.string().nullable(),
  origin: knowledgeOriginSchema,
  category: knowledgeCategorySchema,
  title: z.string(),
  content: z.string(),
  /** The words of the page a website fact rests on; null for a fact a person wrote. */
  quote: z.string().nullable(),
  pageUrl: z.string().nullable(),
  audience: knowledgeAudienceSchema,
  /** When the source of the fact was read; null when nothing recorded it. */
  takenAt: z.string().nullable(),
  pinned: z.boolean(),
  archived: z.boolean(),
  edited: z.boolean(),
  position: z.number().int(),
  version: z.number().int(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** A fact as the AI would be given it. */
export const knowledgeFactSchema = z.object({
  id: z.string(),
  category: knowledgeCategorySchema,
  title: z.string(),
  content: z.string(),
});

const openingHours = z.array(z.object({ open: z.string(), close: z.string() }));
/**
 * What each field of the business profile holds. The store checks and tidies the values
 * (`parseProfileValue` of `@erp/knowledge`); `test/types.ts` holds the types equal to its own.
 */
const profileValues = {
  names: z.array(z.string()),
  legalName: z.string(),
  registerNumber: z.string(),
  vatNumber: z.string(),
  address: z.object({
    lines: z.array(z.string()),
    postalCode: z.string().nullable(),
    city: z.string().nullable(),
    region: z.string().nullable(),
    /** Two capital letters (ISO 3166-1). */
    country: z.string().nullable(),
  }),
  phone: z.string(),
  email: z.string(),
  /** All seven days, times as `HH:MM`; a day without intervals is closed. */
  hours: z.object({
    monday: openingHours,
    tuesday: openingHours,
    wednesday: openingHours,
    thursday: openingHours,
    friday: openingHours,
    saturday: openingHours,
    sunday: openingHours,
  }),
  /** BCP 47 language tags. */
  languages: z.array(z.string()),
  /** `#rrggbb`. */
  colors: z.array(z.string()),
  /** The id of a picture of the workspace. */
  logoId: z.string(),
  /** `https:` addresses. */
  social: z.array(z.string()),
};

/** A field as it is answered: its value, where it came from, the address and the time of it. */
const profileField = <T extends z.ZodType>(value: T) =>
  z
    .object({
      value,
      from: z.enum(['website', 'public', 'answer', 'person']),
      url: z.string().nullable(),
      at: z.string(),
    })
    .optional();
/** A field as a person gives it: the value alone, null clears it, left out it stays. */
const profileChange = <T extends z.ZodType>(value: T) => value.nullable().optional();

/** The business profile: only the fields that are there; `version` is null before the first write. */
export const knowledgeProfileSchema = z.object({
  version: z.number().int().nullable(),
  fields: z.object({
    names: profileField(profileValues.names),
    legalName: profileField(profileValues.legalName),
    registerNumber: profileField(profileValues.registerNumber),
    vatNumber: profileField(profileValues.vatNumber),
    address: profileField(profileValues.address),
    phone: profileField(profileValues.phone),
    email: profileField(profileValues.email),
    hours: profileField(profileValues.hours),
    languages: profileField(profileValues.languages),
    colors: profileField(profileValues.colors),
    logoId: profileField(profileValues.logoId),
    social: profileField(profileValues.social),
  }),
});

/** A person's change of the profile. It cannot say where a value came from: the server does. */
export const knowledgeProfileUpdateSchema = z.object({
  /** The version read before; null when there was no profile yet. */
  expectedVersion: z.number().int().nullable(),
  fields: z.object({
    names: profileChange(profileValues.names),
    legalName: profileChange(profileValues.legalName),
    registerNumber: profileChange(profileValues.registerNumber),
    vatNumber: profileChange(profileValues.vatNumber),
    address: profileChange(profileValues.address),
    phone: profileChange(profileValues.phone),
    email: profileChange(profileValues.email),
    hours: profileChange(profileValues.hours),
    languages: profileChange(profileValues.languages),
    colors: profileChange(profileValues.colors),
    logoId: profileChange(profileValues.logoId),
    social: profileChange(profileValues.social),
  }),
});

/** A public page about the business as an administrator sees it: never who confirmed it. */
export const knowledgePublicPageSchema = z.object({
  id: z.string(),
  /** `https:`, the host in lower case. */
  url: z.string(),
  host: z.string(),
  /** Who named it: the business's own website, the workspace, or a search. */
  foundBy: z.enum(['website', 'tenant', 'search']),
  /** `suggested`: nobody confirmed it, so nothing was asked for. */
  state: z.enum(['suggested', 'reading', 'read', 'failed']),
  /** When an administrator said that the page is about this business. */
  confirmedAt: z.string().nullable(),
  lastReadAt: z.string().nullable(),
  /** The code of the last reading; `ai_off` beside the state `read` when no text goes to the AI. */
  lastErrorCode: z.string().nullable(),
  version: z.number().int(),
});

/** A question about the business; its words are `knowledge.question.<key>` of the catalog. */
export const knowledgeQuestionKeySchema = z.enum([
  'profile.legalName',
  'profile.registerNumber',
  'profile.vatNumber',
  'profile.address',
  'profile.email',
  'profile.phone',
  'profile.names',
  'profile.hours',
  'fact.services',
  'fact.service_area',
  'fact.pricing',
  'fact.licenses',
  'fact.differentiators',
]);
/** An answer: a text, or for the opening hours, the address and the names what the profile holds. */
const questionAnswer = z.union([
  z.string(),
  profileValues.hours,
  profileValues.address,
  profileValues.names,
]);

/** A question as an administrator sees it: never what was answered, nor who did. */
export const knowledgeQuestionSchema = z.object({
  id: z.string(),
  key: knowledgeQuestionKeySchema,
  /** The module that asks, such as `profile` or `site`. */
  askedFor: z.string(),
  state: z.enum(['open', 'answered', 'skipped']),
  /** The values pages gave, at most 5, the likeliest first; empty when no page gave one. */
  choices: z.array(questionAnswer),
  version: z.number().int(),
  answeredAt: z.string().nullable(),
});

/** A picture of the business as an administrator sees it: never where its file lies. */
export const knowledgeImageSchema = z.object({
  id: z.string(),
  source: z.enum(['website', 'file']),
  /** What it is used for: `logo` or `photo`. */
  role: z.string(),
  alt: z.string().nullable(),
  width: z.number().int(),
  height: z.number().int(),
  /** The page it was found on. */
  pageUrl: z.string().nullable(),
  /** Hidden by a person: no reader gets it, its file stays. */
  hidden: z.boolean(),
  version: z.number().int(),
  /** A link to the picture that ends soon; null while the server keeps no files. */
  url: z.string().nullable(),
});

/**
 * The sections of a playbook a workspace can replace, in document order: every one but the sources
 * (`OVERRIDABLE_SECTIONS` of `@erp/knowledge/playbooks`, which the server checks again).
 */
export const playbookSectionSchema = z.enum([
  'commonJobs',
  'customerLanguage',
  'urgencySignals',
  'qualificationQuestions',
  'objections',
  'seasonalPatterns',
  'priceNorms',
  'permitsAndRegulations',
  'vocabulary',
]);

/** The playbook the AI works with. `document` is a `PlaybookDocument` of `@erp/knowledge/playbooks`. */
export const knowledgePlaybookSchema = z.object({
  /** The segment of the trade in the AI settings; null when they name none. */
  segment: z.string().nullable(),
  /** The published version; null when the segment has none. */
  version: z.number().int().nullable(),
  /** Nothing is published for the segment: `document` is the built-in one of the trade. */
  placeholder: z.boolean(),
  document: z.unknown(),
  /** The sections of `document` that are the workspace's own. */
  overriddenSections: z.array(z.string()),
  /** Every stored replacement, also while nothing is published; never who wrote it. */
  overrides: z.array(
    z.object({
      section: playbookSectionSchema,
      version: z.number().int(),
      /** The published version it was written against. */
      baseVersion: z.number().int().nullable(),
      /** False: its content breaks a rule, so the AI follows the published section. */
      valid: z.boolean(),
      updatedAt: z.string(),
    }),
  ),
});

const idVersion = z.object({ id: z.string(), expectedVersion: z.number().int() });

export const knowledge = {
  sources: {
    list: procedure({ ...sourceAdmin, effect: 'read' }).output(
      z.object({ sources: z.array(knowledgeSourceSchema) }),
    ),
    /**
     * Adds the workspace's website and queues its first crawl, which counts against the daily
     * cap. `VALIDATION` (path `url`): `knowledge_url_refused` (the gate's code in `message`),
     * `knowledge_one_source`, `knowledge_crawl_limit` (3 crawls of the site this UTC day);
     * (path `own`): `knowledge_confirm_own` without the confirmation the workspace needs.
     */
    add: procedure({ ...sourceAdmin, effect: 'spend' })
      .input(z.object({ url: z.string(), own: ownWebsite }))
      .output(knowledgeSourceSchema),
    /**
     * Removes the source at `expectedVersion`: its pages are deleted and its website facts no
     * person edited are archived.
     */
    remove: procedure({ ...sourceAdmin, effect: 'change' })
      .input(idVersion)
      .output(z.object({ removed: z.literal(true) })),
    /**
     * Reads the website again. `VALIDATION` (path `id`): `knowledge_crawl_running` while a crawl
     * is queued or under way, `knowledge_crawl_limit` after 3 crawls of the site this UTC day;
     * (path `own`): `knowledge_confirm_own` while the workspace needs a confirmation of the source
     * and has none.
     */
    crawl: procedure({ ...sourceAdmin, effect: 'spend' })
      .input(z.object({ id: z.string(), own: ownWebsite }))
      .output(knowledgeSourceSchema),
  },
  profile: {
    /** The business profile, field by field, each with where its value came from. */
    get: procedure({ ...itemAdmin, effect: 'read' }).output(knowledgeProfileSchema),
    /**
     * Sets or clears (null) the given fields as a person's own values, which no reading of the web
     * and no answer replaces. `VALIDATION` (path `fields.<name>`): `knowledge_profile_invalid`;
     * nothing is written then. A stale `expectedVersion` is `CONFLICT`.
     */
    update: procedure({ ...itemAdmin, effect: 'change' })
      .input(knowledgeProfileUpdateSchema)
      .output(knowledgeProfileSchema),
  },
  publicPages: {
    /** The public pages, oldest first: those that are read and those that wait for "Is this you?". */
    list: procedure({ ...profileAdmin, effect: 'read' }).output(
      z.object({ pages: z.array(knowledgePublicPageSchema) }),
    ),
    /**
     * Lists an address, which is asked for only once it is confirmed; one that is listed already is
     * answered as it is. With every place taken it gets that of the youngest page nobody confirmed.
     * `VALIDATION` (path `url`): `knowledge_url_refused` (the gate's code in `message`),
     * `knowledge_network_refused` (a social network, a search or review site, a register of people,
     * a link shortener), `knowledge_own_website`, `knowledge_public_page_limit`.
     */
    add: procedure({ ...profileAdmin, effect: 'change' })
      .input(z.object({ url: z.string() }))
      .output(knowledgePublicPageSchema),
    /**
     * "This is us": confirms the page and queues its reading; of a confirmed page it asks for a new
     * reading. `VALIDATION` (path `id`): `knowledge_crawl_running`, `knowledge_crawl_limit` after 3
     * readings of a site this UTC day, `feature_off` without `knowledge.crawl` (nothing would read
     * it), or a code of `add` when the address is no longer allowed or the limit was lowered.
     */
    confirm: procedure({ ...profileAdmin, effect: 'spend' })
      .input(idVersion)
      .output(knowledgePublicPageSchema),
    /**
     * "This is not us": takes the page off the list for good (nothing proposes it again; the
     * workspace may add it), archives its facts that no person edited, and clears what it gave the
     * business profile unless another confirmed page says the same.
     */
    remove: procedure({ ...profileAdmin, effect: 'change' })
      .input(idVersion)
      .output(z.object({ removed: z.literal(true) })),
  },
  questions: {
    /** The first open questions in the order of asking, at most 5, and how many are open. */
    list: procedure({ ...profileAdmin, effect: 'read' }).output(
      z.object({ questions: z.array(knowledgeQuestionSchema), open: z.number().int() }),
    ),
    /**
     * Answers a question: a field of the profile or a fact, which no reading of the web replaces.
     * Null says that it does not apply. `VALIDATION` (path `answer`): `knowledge_profile_invalid`,
     * `knowledge_invalid_content` (1 to 4000 characters), `knowledge_item_limit`; nothing is written
     * then. `CONFLICT`: the question changed or was answered meanwhile, or a person wrote or cleared
     * the field, which stands: the answer was not taken.
     */
    answer: procedure({ ...profileAdmin, effect: 'change' })
      .input(idVersion.extend({ answer: questionAnswer.nullable() }))
      .output(knowledgeQuestionSchema),
  },
  images: {
    /** The pictures, those shown first, then the hidden ones, oldest first; at most 200. */
    list: procedure({ ...profileAdmin, effect: 'read' }).output(
      z.object({ images: z.array(knowledgeImageSchema) }),
    ),
    /**
     * Hides a picture from every reader, or shows it again. `VALIDATION` (path `hidden`):
     * `knowledge_picture_limit` when 60 pictures of the website are shown already.
     */
    hide: procedure({ ...profileAdmin, effect: 'change' })
      .input(idVersion.extend({ hidden: z.boolean() }))
      .output(z.object({ id: z.string(), hidden: z.boolean(), version: z.number().int() })),
    /** Removes a picture and its file for good, the logo too; no reading brings it back. */
    remove: procedure({ ...profileAdmin, effect: 'change' })
      .input(idVersion)
      .output(z.object({ removed: z.literal(true) })),
  },
  items: {
    /** The facts in display order; the archived ones only with `includeArchived`. */
    list: procedure({ ...itemAdmin, effect: 'read' })
      .input(
        z.object({
          category: knowledgeCategorySchema.optional(),
          includeArchived: z.boolean().optional(),
        }),
      )
      .output(z.object({ items: z.array(knowledgeItemSchema) })),
    /**
     * Adds a fact written by a person. `VALIDATION`: `knowledge_invalid_title`,
     * `knowledge_invalid_content`, `knowledge_invalid_position`, `knowledge_item_limit` (path
     * `items`: 500 facts that are not archived). `audience` is `public` when left out.
     */
    create: procedure({ ...itemAdmin, effect: 'change' })
      .input(
        z.object({
          category: knowledgeCategorySchema,
          title: z.string(),
          content: z.string(),
          pinned: z.boolean().optional(),
          position: z.number().int().optional(),
          audience: knowledgeAudienceSchema.optional(),
        }),
      )
      .output(knowledgeItemSchema),
    /** Changes a fact and marks it as edited, so the crawl never changes it again. */
    update: procedure({ ...itemAdmin, effect: 'change' })
      .input(
        idVersion.extend({
          category: knowledgeCategorySchema.optional(),
          title: z.string().optional(),
          content: z.string().optional(),
          position: z.number().int().optional(),
          audience: knowledgeAudienceSchema.optional(),
        }),
      )
      .output(knowledgeItemSchema),
    /** Archives (`true`) or restores (`false`) a fact; a restore counts against the 500. */
    archive: procedure({ ...itemAdmin, effect: 'change' })
      .input(idVersion.extend({ archived: z.boolean() }))
      .output(knowledgeItemSchema),
    /** Pins a fact (in every prompt) or unpins it. */
    pin: procedure({ ...itemAdmin, effect: 'change' })
      .input(idVersion.extend({ pinned: z.boolean() }))
      .output(knowledgeItemSchema),
  },
  playbook: {
    /** The playbook in force: the published one of the workspace's trade with its own sections. */
    get: procedure({ ...playbookAdmin, effect: 'read' }).output(knowledgePlaybookSchema),
    /**
     * Replaces one section. `VALIDATION`, one issue per problem, `path` its place in the document
     * (`objections[3].response`): `schema`, `money_outside_price_norms`, `instruction_text`,
     * `duplicate`, or `playbook_not_storable` (path: the section) for a content too large to keep.
     */
    override: procedure({ ...playbookAdmin, effect: 'change' })
      .input(z.object({ section: playbookSectionSchema, content: z.unknown() }))
      .output(z.object({ section: playbookSectionSchema, version: z.number().int() })),
    /** Follows the published section again; `reset` is false when it was not replaced. */
    reset: procedure({ ...playbookAdmin, effect: 'change' })
      .input(z.object({ section: playbookSectionSchema }))
      .output(z.object({ section: playbookSectionSchema, reset: z.boolean() })),
  },
  /** The workspace's facts a message would bring to the AI, best first (no archived fact). */
  search: procedure({ ...member, effect: 'read' })
    .input(
      z.object({
        query: z.string().min(1).max(KNOWLEDGE_SEARCH_QUERY_MAX),
        limit: z.number().int().min(1).max(KNOWLEDGE_SEARCH_LIMIT_MAX).optional(),
      }),
    )
    .output(z.object({ facts: z.array(knowledgeFactSchema) })),
};
