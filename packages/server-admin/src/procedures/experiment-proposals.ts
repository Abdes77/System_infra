// `experiments.proposals.*`, `experiments.results` and `experiments.ai.*` of the staff API (track
// TAB4): what the AI proposed to test, of the platform or of one tenant, declining it, what came of the
// tests in plain words, and whether the AI may ask and for how much a month. Reading needs
// `experiments.read`, the rest `experiments.manage`.
//
// A tenant is opened as in experiments.ts (`opened`, which is `staffTenantDb`, and `lookInto`): its log
// row, and for the list and the results the record of the look, are written before anything of it is
// read. A decline of a platform proposal and its `platform.staff_audit` row are one transaction; one of
// a tenant is a change in the tenant, whose audit row names the staff member, and the staff audit row
// follows it. Neither holds the content of a version or the AI's reason, and no answer of a move does.
import { authDb, type TenantDb } from '@erp/db';
import { ExperimentError, isTestId, unstorableText } from '@erp/server/experiments';
import { PROPOSAL_COLUMNS, type Proposal, proposalClock } from '../experiments/propose/home.ts';
import { monthUse } from '../experiments/propose/money.ts';
import { readAiSettings, saveAiSettings } from '../experiments/propose/settings.ts';
import { declineProposal } from '../experiments/propose/settle.ts';
import { platformHome } from '../experiments/propose/store.ts';
import { tenantHome } from '../experiments/propose/tenant-store.ts';
import { resultsPage } from '../experiments/results.ts';
import { type AdminContext, impl } from './base.ts';
import { actorOf, answered, byStaff, featuresOf, lookInto, opened } from './experiments.ts';
import { idIssues } from './fleet.ts';
import { type Issue, refuse } from './plans.ts';
import { decodeCursor, encodeCursor } from './rollouts.ts';

/** The page size when none is given; the contract allows no larger one. */
const DEFAULT_LIMIT = 50;
/** The same of the results, whose reports are read one by one. */
const RESULTS_LIMIT = 20;
/** The most the AI may cost in a month: 10,000 US dollars. */
const MONTH_MOST_MICRO_USD = 10_000_000_000;
const CENT_MICRO_USD = 10_000;

/** As `answered`; a database that failed is no refusal but an error of ours, which names a code. */
const said = <T>(errors: unknown, work: () => Promise<T>): Promise<T> =>
  answered(errors, async () => {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof ExperimentError && error.code === 'database_failed')) throw error;
      throw new Error('experiments: the database failed', { cause: error });
    }
  });

// ---- lists ----

/** Which list a cursor belongs to: another list refuses it. */
type Shape = 'proposals' | 'tenant_proposals' | 'results' | 'tenant_results';

/** The id a cursor names, null when it is none of this list. */
function placeOf(shape: Shape, cursor: string): string | null {
  const place = decodeCursor(cursor);
  return place?.s === shape && typeof place.i === 'string' && isTestId(place.i) ? place.i : null;
}

/** The place a page begins after, null for the first; `VALIDATION` for what no list can be asked. */
function askedOf(
  errors: unknown,
  shape: Shape,
  { tenantId, kind, cursor }: Record<'tenantId' | 'kind' | 'cursor', string | undefined>,
): string | null {
  const after = cursor === undefined ? null : placeOf(shape, cursor);
  refuse(errors, [
    ...idIssues(tenantId, 'tenantId'),
    ...(kind !== undefined && unstorableText(kind) ? [{ path: 'kind', code: 'format' }] : []),
    ...(cursor !== undefined && after === null ? [{ path: 'cursor', code: 'invalid_cursor' }] : []),
  ]);
  return after;
}

// ---- proposals ----

/** What the runner says of a forecast it keeps; undefined for one without it. */
function basisOf(forecast: Proposal['forecast']): 'tests' | 'past' | undefined {
  const { basis } = (forecast ?? {}) as { basis?: unknown };
  return basis === 'tests' || basis === 'past' ? basis : undefined;
}

const rowOf =
  (scope: 'platform' | 'tenant') =>
  ({ versions, codes, waitsSince, at, ...row }: Proposal) => ({
    scope,
    id: row.id,
    kind: row.kind,
    subject: row.subject,
    state: row.state,
    versions: versions && [...versions],
    reason: row.reason,
    codes: [...codes],
    forecast: row.forecast,
    basis: basisOf(row.forecast),
    amounts: row.amounts,
    testId: row.testId,
    testRev: row.testRev,
    waitsSince: waitsSince?.toISOString() ?? null,
    model: row.model,
    costMicroUsd: row.costMicroUsd,
    at: at.toISOString(),
    rev: row.rev,
  });

export const experimentsProposalsList = impl.experiments.proposals.list.handler(
  async ({ input, errors, context }) => {
    const { kind, state, cursor, limit = DEFAULT_LIMIT } = input;
    const tenantId = input.tenantId?.toLowerCase();
    const shape: Shape = tenantId === undefined ? 'proposals' : 'tenant_proposals';
    const after = askedOf(errors, shape, { tenantId, kind, cursor });
    // By the id alone: it sorts by time and never changes, so no row moves between two pages.
    const where = `($2::text is null or kind = $2) and ($3::text is null or state = $3)
      and ($4::uuid is null or id < $4)`;
    const rest = 'order by id desc limit $1::int';
    const params = [limit + 1, kind ?? null, state ?? null, after];
    type ProposalRow = Proposal & Record<string, unknown>;
    let rows: Proposal[];
    if (tenantId === undefined) {
      rows = await authDb('admin').query<ProposalRow>(
        `select ${PROPOSAL_COLUMNS} from platform.experiment_proposals where ${where} ${rest}`,
        params,
      );
    } else {
      const db: TenantDb = await lookInto(errors, context, tenantId);
      rows = await db.read((tx) =>
        tx.query<ProposalRow>(
          `select ${PROPOSAL_COLUMNS} from tenant.experiment_proposals
            where tenant_id = $5::uuid and ${where} ${rest}`,
          [...params, tenantId],
        ),
      );
    }
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      rows: page.map(rowOf(tenantId === undefined ? 'platform' : 'tenant')),
      nextCursor: rows.length > limit && last ? encodeCursor({ s: shape, i: last.id }) : null,
    };
  },
);

/** The proposal after a move of it, or why there was none. */
async function movedOr(
  moved: Proposal | null,
  get: () => Promise<Proposal | null>,
): Promise<Proposal> {
  if (moved) return moved;
  throw new ExperimentError((await get()) ? 'changed_since' : 'not_found');
}

async function declinePlatform(context: AdminContext, id: string, rev: number): Promise<Proposal> {
  const home = platformHome();
  const moved = await authDb('admin').transaction(async (tx) => {
    const row = await declineProposal(home, id, byStaff(context), await proposalClock(tx), {
      rev,
      tx,
    });
    if (row) {
      await context.audit.record(tx, {
        target: `experiment_proposal:${id}`,
        ...(row.state === 'started' ? { detail: { state: row.state } } : {}),
      });
    }
    return row;
  });
  // After the transaction: it takes no second connection.
  const row = await movedOr(moved, () => home.get(id));
  // Its test had left the draft: that is noted and stays noted, and nothing was declined.
  if (row.state === 'started') throw new ExperimentError('wrong_state');
  return row;
}

async function declineTenant(
  errors: unknown,
  context: AdminContext,
  tenantId: string,
  id: string,
  rev: number,
): Promise<Proposal> {
  await featuresOf(errors, tenantId);
  const db = await opened(context, tenantId, 'tests_write');
  const home = tenantHome(db, actorOf(context));
  const row = await movedOr(
    await home.move(
      id,
      rev,
      { state: 'declined', decidedBy: context.staff.staffId },
      await proposalClock(),
    ),
    () => home.get(id),
  );
  await context.audit.record(undefined, {
    target: `tenant:${tenantId}`,
    detail: { proposalId: id },
  });
  return row;
}

export const experimentsProposalsDecide = impl.experiments.proposals.decide.handler(
  async ({ input, errors, context }) => {
    refuse(errors, [
      ...idIssues(input.proposalId, 'proposalId'),
      ...idIssues(input.tenantId, 'tenantId'),
    ]);
    const id = input.proposalId.toLowerCase();
    const tenantId = input.tenantId?.toLowerCase();
    return said(errors, async () => {
      const { rev } =
        tenantId === undefined
          ? await declinePlatform(context, id, input.rev)
          : await declineTenant(errors, context, tenantId, id, input.rev);
      return { rev };
    });
  },
);

// ---- results ----

export const experimentsResults = impl.experiments.results.handler(
  async ({ input, errors, context }) => {
    const { kind, lang, cursor, limit = RESULTS_LIMIT } = input;
    const tenantId = input.tenantId?.toLowerCase();
    const shape: Shape = tenantId === undefined ? 'results' : 'tenant_results';
    const after = askedOf(errors, shape, { tenantId, kind, cursor });
    const db = tenantId === undefined ? null : await lookInto(errors, context, tenantId);
    const { rows, more } = await resultsPage(db, {
      ...(kind === undefined ? {} : { kind }),
      ...(lang === undefined ? {} : { lang }),
      after,
      limit,
      now: new Date(),
    });
    const last = rows.at(-1);
    return {
      rows,
      nextCursor: more && last ? encodeCursor({ s: shape, i: last.testId }) : null,
    };
  },
);

// ---- the AI ----

export const experimentsAiGet = impl.experiments.ai.get.handler(async ({ errors }) =>
  said(errors, async () => {
    const settings = await readAiSettings(authDb('admin'));
    const { kinds, ...use } = await monthUse(await proposalClock());
    return { ...settings, use: { ...use, kinds: [...kinds] } };
  }),
);

/** The issues of a month's amount: 0 to 10,000 US dollars in whole cents. */
function amountIssues(microUsd: number): Issue[] {
  const path = 'monthMostMicroUsd';
  if (!(microUsd >= 0 && microUsd <= MONTH_MOST_MICRO_USD)) return [{ path, code: 'range' }];
  return microUsd % CENT_MICRO_USD === 0 ? [] : [{ path, code: 'whole_cents' }];
}

export const experimentsAiSet = impl.experiments.ai.set.handler(
  async ({ input, errors, context }) => {
    refuse(errors, amountIssues(input.monthMostMicroUsd));
    return said(errors, () =>
      authDb('admin').transaction(async (tx) => {
        const saved = await saveAiSettings(tx, input);
        await context.audit.record(tx, { target: 'experiment_ai_settings' });
        return saved;
      }),
    );
  },
);
