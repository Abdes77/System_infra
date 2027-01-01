// Isolation inputs of `checklists.*` (docs/design/part-50.md 6.1, track TPREP1): every procedure
// that takes a template id swaps in B's, which must answer NOT_FOUND and leave B's template and its
// versions unchanged; `save` also names B's own record type, which is no type of A's. The world
// gives each tenant a template with a published version and a draft (`checklistTemplateId`), whose
// version is read again before every call. The valid calls run in the order of this file: `save`
// writes a draft, `publish` publishes it, `archive` comes last, for an archived one takes no change.
// `on`, `get` and `start` (TPREP1S04) come before them: `save` offers the template for a class the
// world's record does not have. They swap in B's record, its own record type, its checklist and its
// template; the world starts a checklist on the record of each tenant (`checklistId`).
// `photoLinks` and `setPhotoAside` (TPREP1S07b) swap in B's checklist and B's photo; a photo of B asked
// for beside A's own checklist is answered with a reason, which names no id. `save` (TPREP1S05) swaps
// in B's checklist and answers the one point the world's template has.
// `choose`, `reopen` and `removeDraft` (TPREP1S06) swap in B's checklist, whose point has two answers
// and B's own draft. The order matters: `choose` decides between the two answers, so `reopen` can
// complete the checklist before it opens it again. `erase` (TPREP1S09) swaps in B's checklist and comes
// after everything that uses A's, which its valid call erases.
// `takeOrigin` has no id: its valid call, made once, writes A's own copy of a neutral template.
import { newId } from '@erp/db/id';
import { checklistDocOf } from '../isolation/world.ts';
import type { ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const change = (extra: (t: TenantIds) => Record<string, unknown> = () => ({})): ProcedureEntry => ({
  input: (t) => ({
    commandId: newId(),
    id: t.checklistTemplateId,
    expectedVersion: t.checklistTemplateVersion,
    ...extra(t),
  }),
  swap: { checklistTemplateId: 'checklistTemplateId' },
});

export const procedures: ProcedureInputs = {
  'checklists.templates.list': { input: () => undefined, swap: {} },
  'checklists.templates.get': {
    input: (t) => ({ id: t.checklistTemplateId }),
    swap: { checklistTemplateId: 'checklistTemplateId' },
  },
  'checklists.templates.takeOrigin': {
    input: () => ({ commandId: newId(), originKey: 'neutral.arrival', expectedVersion: null }),
    swap: {},
  },
  'checklists.on': {
    input: (t) => ({ subject: { typeId: t.sharedTypeId, id: t.recordId } }),
    swap: { recordId: 'recordId', sharedTypeId: 'typeId' },
  },
  'checklists.get': {
    input: (t) => ({ id: t.checklistId, historyOf: 'damage' }),
    swap: { checklistId: 'checklistId' },
  },
  'checklists.start': {
    input: (t) => ({
      commandId: newId(),
      id: newId(),
      template: { templateId: t.checklistTemplateId },
      subject: { typeId: t.sharedTypeId, id: t.recordId },
    }),
    swap: {
      checklistTemplateId: 'checklistTemplateId',
      recordId: 'recordId',
      sharedTypeId: 'typeId',
    },
  },
  'checklists.save': {
    input: (t) => ({
      ...{ commandId: newId(), id: t.checklistId, photos: [] },
      answers: [
        {
          ...{ itemKey: 'damage', base: null, state: 'ok', value: null },
          ...{ note: `${t.subdomain} looked at twice`, answeredAt: '2026-05-06T07:08:09.123Z' },
        },
      ],
    }),
    swap: { checklistId: 'checklistId' },
  },
  'checklists.photoLinks': {
    input: (t) => ({ id: t.checklistId, photoIds: [t.checklistPhotoId] }),
    swap: { checklistId: 'checklistId', checklistPhotoId: 'checklistPhotoId' },
  },
  'checklists.setPhotoAside': {
    input: (t) => ({
      ...{ commandId: newId(), id: t.checklistId, photoId: t.checklistPhotoId },
      reason: `${t.subdomain} blurred`,
    }),
    swap: { checklistId: 'checklistId', checklistPhotoId: 'checklistPhotoId' },
  },
  'checklists.choose': {
    input: (t) => ({
      ...{ commandId: newId(), id: t.checklistId, itemKey: 'damage', take: 'stored' },
      expectedVersion: t.checklistAnswerVersion,
    }),
    swap: { checklistId: 'checklistId' },
  },
  'checklists.reopen': {
    input: (t) => ({
      ...{ commandId: newId(), id: t.checklistId, reason: `${t.subdomain} forgot a point` },
      expectedVersion: t.checklistVersion,
    }),
    swap: { checklistId: 'checklistId' },
    prepare: async (call, t) => {
      const save = { commandId: newId(), id: t.checklistId, answers: [], photos: [] };
      const { status } = await call('checklists.save', { ...save, complete: true });
      if (status !== 200) throw new Error(`checklists.reopen: the save answered ${status}`);
    },
  },
  'checklists.removeDraft': {
    input: (t) => ({ commandId: newId(), id: t.checklistDraftId }),
    swap: { checklistDraftId: 'checklistDraftId' },
  },
  'checklists.erase': {
    input: (t) => ({ commandId: newId(), id: t.checklistId, reason: 'person_asked' }),
    swap: { checklistId: 'checklistId' },
  },
  'checklists.templates.save': {
    ...change((t) => ({
      name: { en: `${t.subdomain} delivery check` },
      typeIds: [t.sharedTypeId, t.typeId],
      classKeys: ['van'],
      doc: checklistDocOf(t.subdomain, 'no scratches'),
    })),
    swap: { checklistTemplateId: 'checklistTemplateId', typeId: 'typeId' },
  },
  'checklists.templates.publish': change(),
  'checklists.templates.archive': change(() => ({ archived: true })),
};
