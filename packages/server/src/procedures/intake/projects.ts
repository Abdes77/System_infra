// `intake.projects.*` and `intake.runs.*` (docs/design/part-40-core.md section 4.3;
// autobuild/SPEC.md Q40.103). The request path has checked the feature `intake.core` and that the
// caller is a member; there is no grant to check. Whose a project is, and every read and write,
// is `../../intake/store.ts`: the first thing it asks is `ownProject`, so an administrator is
// told of a colleague's project what an unknown id is told.
//
// Runs leave through `runsShown` only: what they name is decided with the caller's rights of now.
//
// Any other error of a call is a failure, and goes to the reporter. The database's own holds what was
// written, a name of a file or a cell of a plan, so `answered` lets none out as it came (Q40.113).
//
// What changes something answers `FORBIDDEN` from a preview before it looks at anything (section
// 4.3): the job behind it would act with the person's real rights, not with the previewed ones.
import { DatabaseMismatchError, isDbUnavailable, TenantBusyError } from '@erp/db';
import { reportableError } from '@erp/jobs';
import { ORPCError } from '@orpc/server';
import { runShown, runsShown } from '../../intake/preview-read.ts';
import {
  cancelRun,
  createProject,
  getProject,
  IntakeConflictError,
  listProjects,
  ownRun,
  removeProject,
  updateProject,
} from '../../intake/store.ts';
import { type TenantContext, tenantContext } from '../../middleware/context.ts';
import { hostingRefusal } from '../../middleware/hosting.ts';
import { impl } from '../base.ts';
import { readOnlyPreview } from '../preview-guard.ts';
import { mapped } from '../records.ts';

const PAGE = 25;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** Whether the request path has an answer of its own for the error: those hold ids and codes only. */
const isAnswer = (error: unknown): boolean =>
  error instanceof ORPCError ||
  error instanceof TenantBusyError ||
  error instanceof DatabaseMismatchError ||
  hostingRefusal(error) !== null ||
  isDbUnavailable(error);

/** The error of a call that failed as it may be reported: its name, code and frames, not its text. */
function withheld(error: unknown): Error {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  const known = typeof code === 'string' && /^\w{1,40}$/.test(code);
  return reportableError(error, `intake: the call failed${known ? ` (${code})` : ''}`);
}

/**
 * Runs a call of the intake's store and answers its refusals with the contract's errors. Every other
 * error leaves without its text, cause and parameters.
 */
export async function answered<T>(
  errors: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await mapped(errors, async () => {
      try {
        return await run();
      } catch (error) {
        if (!(error instanceof IntakeConflictError)) throw error;
        throw (errors as Raise).CONFLICT?.({
          data: { reason: error.reason, fields: error.fields },
        });
      }
    });
  } catch (error) {
    throw isAnswer(error) ? error : withheld(error);
  }
}

/** `answered` for a call that changes something: refused from a preview. */
export function changing<T>(
  t: TenantContext,
  errors: Record<string, unknown>,
  run: () => Promise<T>,
): Promise<T> {
  return answered(errors, async () => {
    if (readOnlyPreview(t)) throw (errors as Raise).FORBIDDEN?.();
    return run();
  });
}

/** A project of the caller as the contract answers it: no plan, no owner, no source's account. */
async function projectOut(t: TenantContext, projectId: string) {
  const { project, sources, objects, runs } = await getProject(t.db, t.user.id, projectId);
  return {
    id: project.id,
    name: project.name,
    state: project.state,
    sourceKind: project.sourceKind,
    options: project.options,
    planVersion: project.planVersion,
    createdAt: project.createdAt.toISOString(),
    touchedAt: project.touchedAt.toISOString(),
    sources: sources.map((s) => ({ ...s, createdAt: s.createdAt.toISOString() })),
    objects,
    runs: await runsShown(t, project.id, runs),
  };
}

export const projects = {
  create: impl.intake.projects.create.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => ({
      projectId: await createProject(t.db, t.actor, {
        userId: t.user.id,
        name: input.name,
        options: input.options,
        limits: t.limits,
      }),
    }));
  }),

  list: impl.intake.projects.list.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, async () => {
      const { projects, nextCursor } = await listProjects(t.db, t.user.id, {
        cursor: input.cursor,
        limit: input.limit ?? PAGE,
      });
      return {
        projects: projects.map((p) => ({
          ...p,
          createdAt: p.createdAt.toISOString(),
          touchedAt: p.touchedAt.toISOString(),
        })),
        nextCursor,
      };
    });
  }),

  get: impl.intake.projects.get.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, () => projectOut(t, input.projectId));
  }),

  update: impl.intake.projects.update.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => {
      await updateProject(t.db, t.actor, t.user.id, input.projectId, {
        name: input.name,
        options: input.options,
        close: input.state === 'closed',
      });
      return projectOut(t, input.projectId);
    });
  }),

  remove: impl.intake.projects.remove.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () => {
      await removeProject(t.db, t.actor, t.user.id, input.projectId);
      return { state: 'removing' as const };
    });
  }),
};

export const runs = {
  get: impl.intake.runs.get.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return answered(errors, async () =>
      runShown(t, await ownRun(t.db, t.user.id, input.projectId, input.runId)),
    );
  }),

  cancel: impl.intake.runs.cancel.handler(({ input, context, errors }) => {
    const t = tenantContext(context);
    return changing(t, errors, async () =>
      runShown(t, await cancelRun(t.db, t.actor, t.user.id, input.projectId, input.runId)),
    );
  }),
};
