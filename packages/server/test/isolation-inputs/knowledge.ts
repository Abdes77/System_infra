// Isolation inputs of the knowledge base's procedures (TKNWS09; docs/design/part-37.md sections 4
// and 5; autobuild/SPEC.md Q37.8): every procedure that takes a source or fact id swaps in B's,
// which must answer NOT_FOUND and leave B's source and fact unchanged. The world gives each tenant
// a website source (`knowledgeSourceId`, seeded `ready` with plain SQL, so no crawl is queued and
// the valid `crawl` is not refused `knowledge_crawl_running`) and a fact (`knowledgeItemId`); both
// versions are read again before every call.
//
// The valid `add` runs in path order, before the valid calls with ids: its `prepare` removes A's
// source through `knowledge.sources.remove`, so it is not refused `knowledge_one_source`, and it
// adds `added.<subdomain>.example.com` (its first crawl queued; no job runs in this suite). The
// valid `crawl` and `remove` then find A's world source again: their `prepare` writes it back
// (`ready`, same id) when it is gone. `remove` comes last. `knowledge.search` has no id: its valid
// call asks for A's own fact. `knowledge.profile.*` has no id either: the valid `update`, called
// once, writes A's first profile. `knowledge.playbook.*` (TKNW2S07) takes no id, no tenant and no
// segment: the valid `override` writes A's own section, which the valid `reset` removes.
// `knowledge.images.*` (TWS11S06b) works on a picture of the world (`knowledgePictureId`), which the
// `prepare` of `hide` and `remove` puts back as it was seeded.
// `knowledge.publicPages.*` (TWS11S07) works on a proposal of the world (`knowledgePublicPageId`), put
// back in the same way by `confirm` and `remove`; `add` lists an address of its own.
// `knowledge.questions.*` (TWS11S08) works on an open question of the world (`knowledgeQuestionId`),
// which the `prepare` of `answer` opens again.
//
// The world has every feature on, `knowledge.profile` too: `add` and `crawl` confirm that the website
// is the business's own (`own`), without which a valid call is refused `knowledge_confirm_own`.
import {
  seedKnowledge,
  seedKnowledgePicture,
  seedKnowledgePublicPage,
  seedKnowledgeQuestion,
} from '../isolation/world.ts';
import type { PrepareCall, ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

/** A's world source back in place (`ready`, same id, same fact) when a call removed it. */
const ensureSource = async (_call: PrepareCall, t: TenantIds): Promise<void> => {
  await seedKnowledge(t.tenantId, t.subdomain, {
    sourceId: t.knowledgeSourceId,
    itemId: t.knowledgeItemId,
  });
};

const bySource = (
  extra: (t: TenantIds) => Record<string, unknown> = () => ({}),
): ProcedureEntry => ({
  input: (t) => ({ id: t.knowledgeSourceId, ...extra(t) }),
  swap: { knowledgeSourceId: 'knowledgeSourceId' },
  prepare: ensureSource,
});

/** A's world proposal as it was seeded: the version of a call and its swap to B's is 1. */
const byPublicPage: ProcedureEntry = {
  input: (t) => ({ id: t.knowledgePublicPageId, expectedVersion: 1 }),
  swap: { knowledgePublicPageId: 'knowledgePublicPageId' },
  prepare: (_call, t) => seedKnowledgePublicPage(t.tenantId, t.subdomain, t.knowledgePublicPageId),
};

/** A's world picture as it was seeded: the version of a call and its swap to B's is 1. */
const byPicture = (extra: Record<string, unknown> = {}): ProcedureEntry => ({
  input: (t) => ({ id: t.knowledgePictureId, expectedVersion: 1, ...extra }),
  swap: { knowledgePictureId: 'knowledgePictureId' },
  prepare: (_call, t) => seedKnowledgePicture(t.tenantId, t.subdomain, t.knowledgePictureId),
});

const byItem = (extra: (t: TenantIds) => Record<string, unknown> = () => ({})): ProcedureEntry => ({
  input: (t) => ({ id: t.knowledgeItemId, expectedVersion: t.knowledgeItemVersion, ...extra(t) }),
  swap: { knowledgeItemId: 'knowledgeItemId' },
});

export const procedures: ProcedureInputs = {
  'knowledge.sources.list': { input: () => undefined, swap: {} },
  'knowledge.sources.add': {
    input: (t) => ({ url: `https://added.${t.subdomain}.example.com/`, own: true }),
    swap: {},
    prepare: async (call, t) => {
      await call('knowledge.sources.remove', {
        id: t.knowledgeSourceId,
        expectedVersion: t.knowledgeSourceVersion,
      });
    },
  },
  'knowledge.profile.get': { input: () => undefined, swap: {} },
  'knowledge.profile.update': {
    input: (t) => ({ expectedVersion: null, fields: { names: [`${t.subdomain} Roofing`] } }),
    swap: {},
  },
  'knowledge.publicPages.list': { input: () => undefined, swap: {} },
  'knowledge.publicPages.add': {
    input: (t) => ({ url: `https://${t.subdomain}.places.example.net/firm` }),
    swap: {},
  },
  'knowledge.publicPages.confirm': byPublicPage,
  'knowledge.publicPages.remove': byPublicPage,
  'knowledge.questions.list': { input: () => undefined, swap: {} },
  'knowledge.questions.answer': {
    input: (t) => ({
      id: t.knowledgeQuestionId,
      expectedVersion: 1,
      answer: `${t.subdomain} asks 950 for a roof.`,
    }),
    swap: { knowledgeQuestionId: 'knowledgeQuestionId' },
    prepare: (_call, t) => seedKnowledgeQuestion(t.tenantId, t.subdomain, t.knowledgeQuestionId),
  },
  'knowledge.images.list': { input: () => undefined, swap: {} },
  'knowledge.images.hide': byPicture({ hidden: true }),
  'knowledge.images.remove': byPicture(),
  'knowledge.items.list': { input: () => ({ includeArchived: true }), swap: {} },
  // The valid call adds a second fact of A.
  'knowledge.items.create': {
    input: (t) => ({
      category: 'faq',
      title: `${t.subdomain} added fact`,
      content: 'Estimates are free within the county.',
    }),
    swap: {},
  },
  'knowledge.search': { input: () => ({ query: 'Do you repair roofs and gutters?' }), swap: {} },
  'knowledge.playbook.get': { input: () => undefined, swap: {} },
  'knowledge.playbook.override': {
    input: (t) => ({
      section: 'vocabulary',
      content: [{ term: `${t.subdomain} ridge vent`, definition: 'A vent along the ridge.' }],
    }),
    swap: {},
  },
  'knowledge.playbook.reset': { input: () => ({ section: 'vocabulary' }), swap: {} },
  'knowledge.items.update': byItem((t) => ({ title: `${t.subdomain} roof and gutter repairs` })),
  'knowledge.items.pin': byItem(() => ({ pinned: true })),
  'knowledge.items.archive': byItem(() => ({ archived: true })),
  'knowledge.sources.crawl': bySource(() => ({ own: true })),
  'knowledge.sources.remove': bySource((t) => ({ expectedVersion: t.knowledgeSourceVersion })),
};
