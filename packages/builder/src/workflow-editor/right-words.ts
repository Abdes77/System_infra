// A refused publish or rollback, as the screen says it: which of the server's problems are a
// workflow's own (the cards say those), what is left for the general line, and each missing right
// in words. No name is made up: a field or type the draft does not know is "something you may not
// see", never its id.
import type { LiveObject } from '@erp/config';
import { text, type useTranslation } from '@erp/i18n';
import { SYSTEM_FIELDS } from '@erp/records/model';
import type { FormLookups } from '../forms/index.ts';
import { grantCatalogKey } from '../roles-editor/model.ts';
import type { DraftIssue } from '../source.ts';
import {
  type WorkflowMissingRight,
  type WorkflowRefusals,
  workflowPublishRefusals,
} from './issues.ts';

/** The `t` of `useTranslation`. */
type Translate = ReturnType<typeof useTranslation>['t'];

/**
 * The codes the check of a publish or rollback raises for a workflow itself. The rest at a
 * workflow (and everything at another object) keeps the general line and its words.
 */
const CARD_CODES: ReadonlySet<string> = new Set([
  'run_as_exceeds',
  'invalid_formula',
  'missing_ref',
  'feature_off',
]);

/** What only the check of a publish or rollback says. */
const PUBLISH_CODES: ReadonlySet<string> = new Set([
  'run_as_exceeds',
  'invalid_formula',
  'missing_ref',
  'too_many_active',
  'exceeds_own_rights',
  'last_admin',
]);

export interface PartedRefusal extends WorkflowRefusals {
  /** The issues no card says. */
  others: DraftIssue[];
}

/** Whether a workflow card (or the limit above the cards) says the issue. */
const carded = (issue: DraftIssue, objects: readonly LiveObject[]): boolean =>
  issue.path === 'objects'
    ? issue.code === 'too_many_active'
    : CARD_CODES.has(issue.code) &&
      objects.some((o) => o.kind === 'workflow' && issue.path === `objects.${o.id}`);

/**
 * Whether the cards and the builder's general line say the refusal, so that the section's own note
 * is silent: a code of the publish check, what a card says, or a problem at another object than a
 * workflow of the draft (`type_changed` at a field, a role that was removed there). A refused change
 * of a workflow is at `ops.<n>`, or at the workflow with a code of its form.
 */
export const isPublishRefusal = (
  issues: readonly DraftIssue[],
  objects: readonly LiveObject[],
): boolean =>
  issues.some(
    (i) =>
      PUBLISH_CODES.has(i.code) ||
      carded(i, objects) ||
      (i.path.startsWith('objects.') &&
        !objects.some((o) => o.kind === 'workflow' && `${i.path}.`.startsWith(`objects.${o.id}.`))),
  );

/** The issues of a refusal, parted into what the workflow cards say and what is left. */
export function partRefusal(
  issues: readonly DraftIssue[],
  objects: readonly LiveObject[],
): PartedRefusal {
  const own = issues.filter((i) => carded(i, objects));
  const others = issues.filter((i) => !carded(i, objects));
  return { ...workflowPublishRefusals(own, objects), others };
}

/**
 * The error as the general line has to say it: the error itself when no card says any of it,
 * without the carded issues when some are left, and null when the cards say all.
 */
export function onlyOthers(error: unknown, objects: readonly LiveObject[]): unknown {
  const e = error as { message?: unknown; data?: { issues?: unknown } } | null;
  if (!Array.isArray(e?.data?.issues)) return error;
  const issues = e.data.issues as DraftIssue[];
  const { others } = partRefusal(issues, objects);
  if (others.length === issues.length) return error;
  if (others.length === 0) return null;
  return { message: e.message, data: { ...e.data, issues: others } };
}

/** The pickers' lookups, with the name each step of the workflow has. */
export interface RightLookups extends FormLookups {
  steps?: ReadonlyMap<string, string>;
}

const K = 'workflowEditor:right';

function typeWords(t: Translate, typeId: string, lookups: RightLookups, lang: string): string {
  const name = text(lookups.recordTypes.find((r) => r.id === typeId)?.name, lang);
  return name ? t(`${K}.named`, { name }) : t(`${K}.unseen`);
}

/** `typeId` undefined: the field is looked for in every type. */
function fieldWords(
  t: Translate,
  typeId: string | undefined,
  fieldId: string,
  lookups: RightLookups,
  lang: string,
): string {
  // What every record has goes by its name, and has its words.
  if (Object.hasOwn(SYSTEM_FIELDS, fieldId)) return t(`${K}.system.${fieldId}`);
  const field = lookups.recordTypes
    .filter((r) => typeId === undefined || r.id === typeId)
    .flatMap((r) => r.fields)
    .find((f) => f.id === fieldId);
  const name = text(field?.name, lang);
  return name ? t(`${K}.field`, { name }) : t(`${K}.unseen`);
}

/** Where in the workflow a body path is, in words: never the path itself. */
export function placeWords(t: Translate, path: string, lookups: RightLookups): string {
  const [head, second = ''] = path.split('.');
  if (head === 'trigger') return t(`${K}.place.trigger`);
  const step = head === 'steps' ? lookups.steps?.get(second) : undefined;
  return step === undefined ? t(`${K}.place.workflow`) : t(`${K}.place.step`, { step });
}

export function rightWords(
  t: Translate,
  right: WorkflowMissingRight,
  lookups: RightLookups,
  lang: string,
): string {
  const type = (id: string) => typeWords(t, id, lookups, lang);
  const step = (id: string) => placeWords(t, `steps.${id}`, lookups);
  switch (right.kind) {
    case 'grant':
      return t(`${K}.grant`, { grant: t(`builder:roles.grant.${grantCatalogKey(right.grant)}`) });
    case 'action':
      return t(`${K}.action.${right.action}`, { type: type(right.typeId) });
    case 'hidden':
      return t(right.action ? `${K}.hiddenFor.${right.action}` : `${K}.hidden`, {
        type: type(right.typeId),
        field: fieldWords(t, right.typeId, right.fieldId, lookups, lang),
      });
    case 'readonly':
      return t(`${K}.readonly`, {
        type: type(right.typeId),
        field: fieldWords(t, right.typeId, right.fieldId, lookups, lang),
      });
    case 'write':
      return t(`${K}.write.${right.action}`, { place: step(right.step) });
    case 'writeField':
      return t(`${K}.writeField`, {
        field: fieldWords(t, undefined, right.field, lookups, lang),
        place: step(right.step),
      });
    case 'read':
      return t(`${K}.read`, {
        type: type(right.typeId),
        field: fieldWords(t, right.typeId, right.field, lookups, lang),
        place: placeWords(t, right.path, lookups),
      });
    case 'readAny':
      return t(`${K}.readAny`, { place: placeWords(t, right.path, lookups) });
  }
}
