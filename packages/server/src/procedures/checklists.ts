// `checklists`: checklists and their templates over the tenant API (docs/design/part-50.md 6.1, track
// TPREP1). The request path has checked the feature `checklists.core` (else NOT_FOUND) and, for
// every change of a template, the grant `customize`, for `erase` the grant `manageMembers` (else
// FORBIDDEN) before a handler runs. The
// handlers are thin: `../checklists/` works in the caller's workspace only, so an id of another one
// is NOT_FOUND. Each change answers the template as it is afterwards, a repeated command the
// template as it is now. Who may read, change, fill in and start a checklist is judged in
// `../checklists/access.ts` with the caller's own record store.
import type { Json } from '@erp/config';
import type { ChecklistDoc } from '@erp/preparation';
import {
  archiveTemplate,
  ChecklistConflictError,
  type ChecklistReader,
  chooseAnswer,
  eraseChecklist,
  listTemplates,
  openChecklist,
  openRecord,
  type PhotoContext,
  photoLinks,
  publishTemplate,
  readTemplate,
  removeDraft,
  reopenChecklist,
  saveChecklist,
  saveTemplate,
  setPhotoAside,
  startOnRecord,
  type TemplateAdmin,
  type TemplateHead,
  takeOrigin,
} from '../checklists/index.ts';
import { type RequestContext, tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';
import { callerOf } from './comments.ts';
import { mapped as mappedByStore } from './records.ts';

/** As `mapped` of the record store, and a stale version of what is changed as `CONFLICT`. */
const mapped = <T>(errors: Record<string, unknown>, run: () => Promise<T>): Promise<T> =>
  mappedByStore(errors, async () => {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof ChecklistConflictError)) throw error;
      const raise = errors as Record<string, (options: { data: unknown }) => Error>;
      throw raise.CONFLICT?.({ data: { reason: error.reason } }) ?? error;
    }
  });

const adminOf = (context: RequestContext): TemplateAdmin => {
  const { db, actor, schema, limits } = tenantContext(context);
  return { db, actor, schema, limits };
};

/** The caller with their record store and the names of members, as the comments have them. */
const readerOf = (context: RequestContext): ChecklistReader & PhotoContext => {
  const { db, store, access, actor, people, features } = callerOf(context);
  const manages = tenantContext(context).grants.manageMembers === true;
  return { db, store, access, actor, people, features, manages };
};

/** Runs a change and answers the template it left. */
async function headAfter(
  context: RequestContext,
  change: (c: TemplateAdmin) => Promise<string>,
): Promise<TemplateHead> {
  const c = adminOf(context);
  return (await readTemplate(c.db, { id: await change(c) })).template;
}

/** A document as the contract has it: plain JSON. */
const asJson = (doc: ChecklistDoc | null) => doc as unknown as Record<string, Json> | null;

export const checklists = {
  on: impl.checklists.on.handler(({ input, context, errors }) =>
    mapped(errors, () => openRecord(readerOf(context), input.subject)),
  ),

  get: impl.checklists.get.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { id, historyOf } = input;
      const { checklist, ...rest } = await openChecklist(readerOf(context), id, historyOf);
      const doc = checklist.doc as unknown as Record<string, Json>;
      return { checklist: { ...checklist, doc }, ...rest };
    }),
  ),

  start: impl.checklists.start.handler(({ input, context, errors }) =>
    mapped(errors, () => startOnRecord(readerOf(context), input)),
  ),

  save: impl.checklists.save.handler(({ input, context, errors }) =>
    mapped(errors, () => {
      // First of all: a context without a member is refused before the input is looked at.
      const reader = readerOf(context);
      const answers = input.answers.map(({ answeredAt, ...answer }) => ({
        ...answer,
        answeredAt: new Date(answeredAt),
      }));
      const photos = input.photos.map(({ takenAt, ...photo }) => ({
        ...photo,
        takenAt: takenAt === null ? null : new Date(takenAt),
      }));
      return saveChecklist(reader, { ...input, answers, photos });
    }),
  ),

  photoLinks: impl.checklists.photoLinks.handler(({ input, context, errors }) =>
    mapped(errors, async () => ({ photos: await photoLinks(readerOf(context), input) })),
  ),

  setPhotoAside: impl.checklists.setPhotoAside.handler(({ input, context, errors }) =>
    mapped(errors, () => setPhotoAside(readerOf(context), input)),
  ),

  choose: impl.checklists.choose.handler(({ input, context, errors }) =>
    mapped(errors, () => chooseAnswer(readerOf(context), input)),
  ),

  reopen: impl.checklists.reopen.handler(({ input, context, errors }) =>
    mapped(errors, () => reopenChecklist(readerOf(context), input)),
  ),

  removeDraft: impl.checklists.removeDraft.handler(({ input, context, errors }) =>
    mapped(errors, () => removeDraft(readerOf(context), input)),
  ),

  erase: impl.checklists.erase.handler(({ input, context, errors }) =>
    mapped(errors, () => eraseChecklist(readerOf(context), input)),
  ),

  templates: {
    list: impl.checklists.templates.list.handler(({ context, errors }) =>
      mapped(errors, async () => ({ templates: await listTemplates(tenantContext(context).db) })),
    ),

    get: impl.checklists.templates.get.handler(({ input, context, errors }) =>
      mapped(errors, async () => {
        const { template, doc, draft } = await readTemplate(tenantContext(context).db, input);
        return { template, doc: asJson(doc), draft: asJson(draft) };
      }),
    ),

    save: impl.checklists.templates.save.handler(({ input, context, errors }) =>
      mapped(errors, () => headAfter(context, (c) => saveTemplate(c, input))),
    ),

    publish: impl.checklists.templates.publish.handler(({ input, context, errors }) =>
      mapped(errors, () => headAfter(context, (c) => publishTemplate(c, input))),
    ),

    archive: impl.checklists.templates.archive.handler(({ input, context, errors }) =>
      mapped(errors, () => headAfter(context, (c) => archiveTemplate(c, input))),
    ),

    takeOrigin: impl.checklists.templates.takeOrigin.handler(({ input, context, errors }) =>
      mapped(errors, () => headAfter(context, (c) => takeOrigin(c, input))),
    ),
  },
};
