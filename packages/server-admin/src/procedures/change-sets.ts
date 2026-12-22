// `changeSets.*` of the staff API (docs/design/part-11.md 4.5, track T11E,
// autobuild/steps/T11E-contract.md sections 6 and 7): thin handlers over `../config/change-sets.ts`.
// `templates.read` lists, reads and previews; `templates.write` creates and applies. Every handler
// checks its input first: a malformed id or cursor, or a template list outside 1 to 50, answers
// `VALIDATION` before anything is looked up; an unknown change set is `NOT_FOUND`. The ops of
// `create` are checked by `draftOpSchema` in the contract and again by `createChangeSet` before
// anything is stored. The three reads change nothing (`READ_ONLY_PROCEDURES`); `create` and
// `apply` leave their `platform.staff_audit` row with target `changeSet:<id>`.
import type { ChangeSetEntry } from '@erp/api-contract-admin';
import { ConfigConflictError } from '@erp/config';
import { type Actor, ValidationError } from '@erp/db';
import {
  applyChangeSet,
  CHANGE_SET_TEMPLATES_MAX,
  type ChangeSet,
  ChangeSetNotFoundError,
  createChangeSet,
  getChangeSet,
  listChangeSets,
  previewChangeSet,
} from '../config/change-sets.ts';
import { type AdminContext, impl } from './base.ts';

type Issue = { path: string; code: string };
type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const actorOf = (context: AdminContext): Actor => ({
  userId: null,
  staffId: context.staff.staffId,
  requestId: context.requestId,
});

const refuse = (errors: unknown, issues: Issue[]): void => {
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } }) as Error;
};

/** The issues of a change set id and, when given, of a list of 1 to 50 template ids. */
function inputIssues(changeSetId: string, templateIds?: readonly string[]): Issue[] {
  const issues: Issue[] = UUID.test(changeSetId)
    ? []
    : [{ path: 'changeSetId', code: 'invalid_id' }];
  if (templateIds === undefined) return issues;
  if (templateIds.length < 1 || templateIds.length > CHANGE_SET_TEMPLATES_MAX) {
    issues.push({ path: 'templateIds', code: 'out_of_range' });
  }
  templateIds.forEach((id, i) => {
    if (!UUID.test(id)) issues.push({ path: `templateIds.${i}`, code: 'invalid_id' });
  });
  return issues;
}

/** Raises the contract error for what the change set functions refused; anything else is a 500. */
function raised(errors: unknown, error: unknown): never {
  const raise = errors as Raise;
  if (error instanceof ConfigConflictError) {
    throw raise.CONFLICT?.({ data: { reason: error.reason } }) as Error;
  }
  if (error instanceof ValidationError) {
    throw raise.VALIDATION?.({ data: { issues: error.issues } }) as Error;
  }
  if (error instanceof ChangeSetNotFoundError) throw raise.NOT_FOUND?.() as Error;
  throw error;
}

async function guarded<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    return raised(errors, error);
  }
}

/** The stored ops were parsed by `draftOpSchema` when the change set was created. */
const contractOf = <T extends ChangeSet>(changeSet: T) =>
  changeSet as unknown as Omit<T, 'ops'> & { ops: ChangeSetEntry['ops'] };

export const changeSetsCreate = impl.changeSets.create.handler(
  async ({ input, context, errors }) => {
    const made = await guarded(errors, () =>
      createChangeSet(actorOf(context), { name: input.name, ops: input.ops }),
    );
    await context.audit.record(undefined, { target: `changeSet:${made.id}` });
    return contractOf(made);
  },
);

export const changeSetsList = impl.changeSets.list.handler(async ({ input, errors }) => {
  const page = await guarded(errors, () =>
    listChangeSets({
      ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
      ...(input.limit !== undefined ? { limit: input.limit } : {}),
    }),
  );
  return { items: page.items.map(contractOf), nextCursor: page.nextCursor };
});

export const changeSetsGet = impl.changeSets.get.handler(async ({ input, errors }) => {
  refuse(errors, inputIssues(input.changeSetId));
  const found = await guarded(errors, () => getChangeSet(input.changeSetId));
  if (!found) throw (errors as Raise).NOT_FOUND?.() as Error;
  return contractOf(found);
});

export const changeSetsPreview = impl.changeSets.preview.handler(async ({ input, errors }) => {
  refuse(errors, inputIssues(input.changeSetId, input.templateIds));
  const results = await guarded(errors, () =>
    previewChangeSet(input.changeSetId, input.templateIds),
  );
  return { results };
});

export const changeSetsApply = impl.changeSets.apply.handler(async ({ input, context, errors }) => {
  refuse(errors, inputIssues(input.changeSetId, input.templateIds));
  const results = await guarded(errors, () =>
    applyChangeSet(input.changeSetId, input.templateIds, actorOf(context)),
  );
  return {
    results: results.map((r) => ({
      templateId: r.templateId,
      state: r.state,
      ...(r.version !== null ? { version: r.version } : {}),
      ...(r.code !== null ? { code: r.code } : {}),
      ...(r.issues.length > 0 ? { issues: r.issues } : {}),
    })),
  };
});
