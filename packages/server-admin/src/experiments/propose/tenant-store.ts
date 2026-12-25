// A tenant's home of proposals (track TAB4): `tenant.experiment_proposals` of one tenant, about its own
// things. It takes kinds of scope `tenant` only, and what it stores of a question stays there: the
// platform keeps the money, and the audit row and the outbox entry of a change hold codes, ids and
// numbers. Every write is one `commitChange`.
//
// The row is in the tenant's database and the money in the platform's, so no transaction holds both.
// Each step is safe to be the last one before a kill: `begin` writes the row and then reserves, so
// that no dollar goes for a question nobody knows of; `finish` settles and then writes the row, so
// that the month holds what was paid. The row that is left is closed by `closeLost` and never asked
// again. A tenant has no `due` rows: what is chosen for it is asked at once.
import {
  type Actor,
  authDb,
  commitChange,
  type TenantDb,
  TenantNotFoundError,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { ExperimentError, isTestId, mustBeAllowed } from '@erp/server/experiments';
import {
  type Change,
  changed,
  type Held,
  type NewValues,
  ownErrors,
  PROPOSAL_COLUMNS,
  PROPOSAL_LEASE_MS,
  type Proposal,
  type ProposalHome,
  proposalReads,
  proposalSets,
  type ReadRows,
  requireKindOf,
  saveAnswer,
  unlessGone,
} from './home.ts';
import {
  booked,
  monthOf,
  RESERVED_MICRO_USD,
  reserve,
  roomFor,
  type Spent,
  settle,
} from './money.ts';

const SCOPE = 'tenant';
const SYSTEM: Actor = { userId: null, staffId: null, requestId: 'experiments.propose' };
type ProposalRow = Proposal & Record<string, unknown>;

/** Of the tenant's proposals nothing is chosen beforehand. */
const noDueRows = async (): Promise<never> => {
  throw new ExperimentError('wrong_home');
};

/** The home of the tenant of `db`, for one turn; `actor` makes its changes. */
export function tenantHome(db: TenantDb, actor: Actor = SYSTEM): ProposalHome {
  const { tenantId } = db;
  /** The holders whose money was settled here. */
  const settled = new Set<string>();

  const readRows: ReadRows = (table, columns, where, params, rest = '') =>
    db.read((tx) =>
      tx.query(
        `select ${columns} from tenant.${table}
          where tenant_id = $${params.length + 1}::uuid and (${where}) ${rest}`,
        [...params, tenantId],
      ),
    );
  const reads = proposalReads(readRows);

  /** One write of the proposal `id` as one change; null when `apply` finds no row to write. */
  const write = (
    what: Proposal['state'] | 'changed',
    id: string,
    apply: (tx: TenantWriteTx) => Promise<Proposal | null>,
  ): Promise<Proposal | null> => {
    const action = `experiments.proposal_${what}`;
    return unlessGone(() =>
      commitChange(db, {
        actor,
        action,
        object: { kind: 'experiment_proposal', id: id.toLowerCase() },
        authorize: async () => mustBeAllowed(actor),
        validate: async () => {},
        apply: async (tx) => {
          const row = await apply(tx);
          if (!row) throw new ExperimentError('gone');
          return row;
        },
        // No subject: it may be a word of the tenant.
        audit: ({ kind, state, codes, testId, rev }) => ({
          kind,
          state,
          codes: [...codes],
          testId,
          rev,
        }),
        events: ({ state, rev }) => [{ topic: action, payload: { proposalId: id, state, rev } }],
      }),
    );
  };

  /** Writes `set` on the row where `where` holds, whose marks count on from $3. */
  async function update(
    tx: TenantWriteTx,
    id: string,
    set: NewValues,
    where: string,
    params: readonly unknown[],
  ): Promise<Proposal | null> {
    const of = [tenantId, id, ...params];
    const { sets, params: values } = proposalSets(set, of.length);
    const [row] = await tx.query<ProposalRow>(
      `update tenant.experiment_proposals set ${sets}
        where tenant_id = $1::uuid and id = $2::uuid and ${where}
        returning ${PROPOSAL_COLUMNS}`,
      [...of, ...values],
    );
    return row ?? null;
  }

  /** The stored row; null when it is gone, and only the deletion of the tenant removes one. */
  async function stored(id: string): Promise<Proposal | null> {
    try {
      return await reads.get(id);
    } catch (error) {
      if (error instanceof TenantNotFoundError) return null;
      throw error;
    }
  }

  /**
   * Settles the money of the question, once however often its answer is saved. It counts as settled
   * from the start: a call whose answer got lost may have been carried out, and settled twice the
   * month would hold less than was paid. When it was not, the dollar stays.
   */
  async function settleOnce({ holder, month, proposal }: Held, spent: Spent): Promise<void> {
    if (settled.has(holder)) return;
    settled.add(holder);
    await ownErrors(() => settle(authDb('admin'), proposal.kind, month, spent));
  }

  async function save(
    held: Held,
    set: NewValues,
    spent: Spent,
    now: Date,
  ): Promise<Proposal | null> {
    const { holder } = held;
    const { id } = held.proposal;
    const row = await stored(id);
    const isHeld = row?.state === 'asking' && row.holder === holder;
    if (row && !(isHeld && row.leaseUntil && row.leaseUntil > now)) return null;
    await settleOnce(held, spent);
    if (!row) return null;
    const values = { ...set, ...booked(spent), holder: null, leaseUntil: null, updatedAt: now };
    return write(set.state ?? 'changed', id, (tx) =>
      update(
        tx,
        id,
        values,
        `state = 'asking' and holder = $3::uuid and lease_until > $4::timestamptz`,
        [holder, now.toISOString()],
      ),
    );
  }

  /** Writes the row of a question that is about to be asked; null beside an unanswered one. */
  async function ask(
    kind: string,
    subject: string,
    holder: string,
    now: Date,
  ): Promise<Proposal | null> {
    const id = newId();
    const until = new Date(now.getTime() + PROPOSAL_LEASE_MS);
    try {
      return await write('asking', id, async (tx) => {
        const [row] = await tx.query<ProposalRow>(
          `insert into tenant.experiment_proposals
             (tenant_id, id, kind, subject, state, holder, lease_until, cost_micro_usd,
              asked_at, at, updated_at)
           values ($1::uuid, $2::uuid, $3, $4, 'asking', $5::uuid, $6::timestamptz, $7::bigint,
                   $8::timestamptz, $8::timestamptz, $8::timestamptz)
           returning ${PROPOSAL_COLUMNS}`,
          [
            tenantId,
            id,
            kind,
            subject,
            holder,
            until.toISOString(),
            RESERVED_MICRO_USD,
            now.toISOString(),
          ],
        );
        return row ?? null;
      });
    } catch (error) {
      if (error instanceof ExperimentError && error.code === 'subject_busy') return null;
      throw error;
    }
  }

  return {
    scope: SCOPE,
    read: { scope: SCOPE, tenantId, db },
    ...reads,

    addDue: noDueRows,
    dropDue: noDueRows,
    nextDue: async () => null,
    chosenOn: async () => 0,

    async begin({ kind, subject }, holder, now) {
      requireKindOf(SCOPE, kind);
      // Asked first, so that nothing is written in a tenant while there is no room.
      const room = await roomFor(SCOPE, now);
      if (room !== 'ok') return room;
      const proposal = await ask(kind, subject, holder, now);
      if (!proposal) return 'taken';
      const answer = await ownErrors(() =>
        authDb('admin').transaction((tx) => reserve(tx, kind, SCOPE, now)),
      );
      if (answer === 'ok') return { proposal, holder, month: monthOf(now) };
      // Another process took the last dollar in between. Nothing went out, so it was no question.
      await write('refused', proposal.id, (tx) =>
        update(
          tx,
          proposal.id,
          {
            state: 'refused',
            codes: ['not_asked'],
            costMicroUsd: 0,
            holder: null,
            leaseUntil: null,
            updatedAt: now,
          },
          `state = 'asking' and holder = $3::uuid`,
          [holder],
        ),
      );
      return answer;
    },

    async finish(held, saved, now) {
      requireKindOf(SCOPE, held.proposal.kind);
      return saveAnswer(saved, (set) => save(held, set, saved.spent, now));
    },

    async closeLost(now) {
      const over = `state = 'asking' and lease_until <= `;
      const at = now.toISOString();
      const lost = await ownErrors(() =>
        readRows<{ id: string }>('experiment_proposals', 'id', `${over} $1::timestamptz`, [at]),
      );
      const set: NewValues = {
        state: 'refused',
        codes: ['lost'],
        holder: null,
        leaseUntil: null,
        updatedAt: now,
      };
      let closed = 0;
      for (const { id } of lost) {
        const row = await write('refused', id, (tx) =>
          update(tx, id, set, `${over} $3::timestamptz`, [at]),
        );
        if (row) closed += 1;
      }
      return closed;
    },

    async move(id, rev, change: Change, now, tx) {
      // It would be of the platform's database, or go round the audit row.
      if (tx) throw new ExperimentError('wrong_home');
      if (!isTestId(id)) return null;
      return write(change.state ?? 'changed', id, async (own) => {
        const [row] = await own.query<ProposalRow>(
          `select ${PROPOSAL_COLUMNS} from tenant.experiment_proposals
            where tenant_id = $1::uuid and id = $2::uuid and rev = $3::int for update`,
          [tenantId, id, rev],
        );
        return row ? update(own, id, changed(row, change, now), 'rev = $3::int', [rev]) : null;
      });
    },
  };
}
